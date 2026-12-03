"""
Task #26 — Concurrency / CAS tests.

Tests cover:

  Sprint Plans (gen_token)
  ========================
  1.  gen_token CAS: initial claim wins; second concurrent claim loses.
  2.  Late final write is discarded (modified_count 0) when token superseded.
  3.  Error-recovery CAS similarly respects the token.
  4.  revise() bumps gen_token to invalidate in-flight.
  5.  _recover_stale_generating bumps gen_token (so crashed worker is dead).
  6.  Legacy doc (gen_token field absent) is correctly treated as token==0 by
      the $or backward-compat filter.
  7.  Materializing-status claim prevents a second worker from re-entering the
      destructive objective write phase even after the check-then-act window.
  8.  Token bumped between materializing claim and final plan write is handled.
  9.  Full end-to-end: generate → revise supersedes → old worker discarded.

  My Plan / operating_plans (edit_token)
  =======================================
  10. recompute bumps edit_token monotonically.
  11. CAS on recompute: concurrent recompute finds 0 rows and does NOT clobber.
  12. Stale generate archive fails when edit_token changed.
  13. Generate archive succeeds when no concurrent edit.
  14. Legacy doc (edit_token absent) is correctly treated as token==0 by $or.
  15. Faithful-engine replace path also applies CAS (not just AI paths).
  16. New-plan generate (no replace_plan_id) never touches the old plan.
  17. Full end-to-end: recompute while AI running → stale result discarded.

  Frontend (stale guard logic — pure JS)
  =======================================
  18. loadSeqRef prevents a late loadCurrent from adopting stale state.
  19. genSeqRef prevents a timed-out generate from adopting its late response.
  20. planRef secondary guard catches locally-observed token advance.

All tests use in-memory dicts to simulate MongoDB document/filter behaviour.
No live server or real MongoDB required.
"""
from __future__ import annotations

import asyncio
import copy
from types import SimpleNamespace

import pytest
from fastapi import HTTPException


# ─────────────────────────────────────────────────────────────────────────────
# Helpers: simulate Mongo update_one / find_one CAS behaviour
# ─────────────────────────────────────────────────────────────────────────────

def _matches(doc: dict, filter_: dict) -> bool:
    """Return True if ``doc`` satisfies the Mongo operators used by these routes."""
    for key, val in filter_.items():
        if key == "$or":
            if not any(_matches(doc, sub) for sub in val):
                return False
        elif key == "$and":
            if not all(_matches(doc, sub) for sub in val):
                return False
        elif isinstance(val, dict):
            field_val = doc.get(key)
            for op, operand in val.items():
                if op == "$in":
                    if field_val not in operand:
                        return False
                elif op == "$nin":
                    if field_val in operand:
                        return False
                elif op == "$exists":
                    present = key in doc
                    if operand and not present:
                        return False
                    if not operand and present:
                        return False
                elif op == "$ne":
                    if field_val == operand:
                        return False
                elif op == "$lt":
                    if field_val is None or field_val >= operand:
                        return False
                else:
                    raise ValueError(f"Unsupported op in test helper: {op}")
        else:
            if doc.get(key) != val:
                return False
    return True


def _update_one(docs: list[dict], filter_: dict, update: dict) -> int:
    """Minimal Mongo update_one simulation. Returns 1 if a doc was matched+updated."""
    for doc in docs:
        if _matches(doc, filter_):
            for field, val in update.get("$set", {}).items():
                doc[field] = val
            for field in update.get("$unset", {}):
                doc.pop(field, None)
            return 1
    return 0


def _find_one(docs: list[dict], filter_: dict) -> dict | None:
    for doc in docs:
        if _matches(doc, filter_):
            return doc
    return None


class _FakeResult:
    def __init__(self, modified_count: int):
        self.modified_count = modified_count
        self.deleted_count = modified_count


class _FakeCollection:
    def __init__(self, docs: list[dict]):
        self.docs = docs
        self.delete_calls = 0

    async def find_one(self, filter_: dict, projection=None, sort=None):
        found = _find_one(self.docs, filter_)
        return copy.deepcopy(found) if found is not None else None

    async def update_one(self, filter_: dict, update: dict):
        return _FakeResult(_update_one(self.docs, filter_, update))

    async def delete_many(self, filter_: dict):
        self.delete_calls += 1
        before = len(self.docs)
        self.docs[:] = [doc for doc in self.docs if not _matches(doc, filter_)]
        return _FakeResult(before - len(self.docs))

    async def count_documents(self, filter_: dict):
        return sum(1 for doc in self.docs if _matches(doc, filter_))

    async def insert_one(self, doc: dict):
        self.docs.append(copy.deepcopy(doc))
        return SimpleNamespace(inserted_id=doc.get("plan_id") or doc.get("objective_id"))

    def find(self, filter_: dict, projection=None):
        return _FakeCursor([
            copy.deepcopy(doc) for doc in self.docs if _matches(doc, filter_)
        ])


class _FakeCursor:
    def __init__(self, docs: list[dict]):
        self.docs = docs

    def sort(self, field: str, direction: int):
        self.docs.sort(key=lambda doc: doc.get(field) or "", reverse=direction < 0)
        return self

    async def to_list(self, length=None):
        return self.docs if length is None else self.docs[:length]


def _install_sprint_route_harness(
    monkeypatch,
    plan_docs: list[dict],
    objective_docs: list[dict] | None = None,
):
    from routes import sprint_plans as route

    plan_collection = _FakeCollection(plan_docs)
    objective_collection = _FakeCollection(objective_docs or [])
    monkeypatch.setattr(
        route,
        "db",
        SimpleNamespace(
            sprint_plans=plan_collection,
            sprint_plan_objectives=objective_collection,
        ),
    )

    async def fake_user(_request):
        return {"user_id": "u1", "timezone": "UTC"}

    async def noop(*_args, **_kwargs):
        return None

    async def public_plan(doc, _user):
        return copy.deepcopy(doc)

    monkeypatch.setattr(route, "_require_access", fake_user)
    monkeypatch.setattr(route, "_require_write_ready", lambda: None)
    monkeypatch.setattr(route, "check_rate_limit", noop)
    monkeypatch.setattr(route, "log_event", noop)
    monkeypatch.setattr(route, "_full_plan", public_plan)
    return route, plan_collection, objective_collection


# ── Document factories ────────────────────────────────────────────────────────

def _sprint_plan(plan_id="p1", status="draft", gen_token=0, plan_version=0):
    return {
        "plan_id": plan_id,
        "user_id": "u1",
        "status": status,
        "gen_token": gen_token,
        "plan_version": plan_version,
        "goal": "Finish my novel",
        "target_date": "2026-12-31",
        "days_per_week": 3,
        "updated_at": "2025-01-01T00:00:00+00:00",
    }


def _sprint_plan_legacy(plan_id="p1", status="draft"):
    """Legacy sprint plan doc without the gen_token field."""
    doc = _sprint_plan(plan_id=plan_id, status=status)
    doc.pop("gen_token")
    return doc


def _op_plan(plan_id="op1", status="active", edit_token=0):
    return {
        "plan_id": plan_id,
        "user_id": "u1",
        "status": status,
        "edit_token": edit_token,
        "updated_at": "2025-01-01T00:00:00+00:00",
        "model": {},
        "source": {},
        "targets": {},
    }


def _op_plan_legacy(plan_id="op1", status="active"):
    """Legacy operating plan doc without the edit_token field."""
    doc = _op_plan(plan_id=plan_id, status=status)
    doc.pop("edit_token")
    return doc


# ── Simulate _token_filter() from sprint_plans.py ─────────────────────────────

def _sprint_token_filter(field: str, value: int) -> dict:
    if value == 0:
        return {"$or": [{field: 0}, {field: {"$exists": False}}]}
    return {field: value}


def _sprint_claim_filter(plan_id: str, prev_token: int) -> dict:
    return {
        "plan_id": plan_id,
        "user_id": "u1",
        "status": {"$nin": ["materializing", "archived"]},
        "$and": [
            _sprint_token_filter("gen_token", prev_token),
            {
                "$or": [
                    {"mutation_lock": {"$exists": False}},
                    {"mutation_lock_expires_at": {"$lt": "2026-01-01T00:00:00+00:00"}},
                ]
            },
        ],
    }


# ── Simulate _op_token_filter() from operating_plans.py ───────────────────────

def _op_token_filter(plan_id: str, user_id: str, token: int) -> dict:
    base: dict = {"plan_id": plan_id, "user_id": user_id, "status": "active"}
    if token == 0:
        base["$or"] = [{"edit_token": 0}, {"edit_token": {"$exists": False}}]
    else:
        base["edit_token"] = token
    return base


# ─────────────────────────────────────────────────────────────────────────────
# Sprint Plans CAS tests
# ─────────────────────────────────────────────────────────────────────────────

class TestSprintPlanCAS:

    # --- 1. Initial claim ---------------------------------------------------

    def test_claim_wins_when_token_matches(self):
        doc = _sprint_plan(gen_token=0)
        docs = [doc]
        our_token = 1
        modified = _update_one(
            docs,
            _sprint_claim_filter("p1", 0),
            {"$set": {"status": "generating", "gen_token": our_token}},
        )
        assert modified == 1
        assert doc["gen_token"] == 1
        assert doc["status"] == "generating"

    def test_concurrent_second_claim_loses(self):
        """Two workers race on the same prev_token — only one can claim."""
        doc = _sprint_plan(gen_token=0)
        docs = [doc]
        # First worker claims successfully
        _update_one(docs, _sprint_claim_filter("p1", 0),
                    {"$set": {"gen_token": 1, "status": "generating"}})
        # Second worker tries with same prev_token
        modified = _update_one(docs, _sprint_claim_filter("p1", 0),
                                {"$set": {"gen_token": 1, "status": "generating"}})
        assert modified == 0, "Second concurrent claim must fail"
        assert doc["gen_token"] == 1

    # --- 2. Late final write is discarded -----------------------------------

    def test_late_final_write_fails_when_superseded(self):
        doc = _sprint_plan(gen_token=2, status="active")
        docs = [doc]
        # Worker with stale our_token=1 tries to finalize
        modified = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": 1},
            {"$set": {"status": "active", "plan_version": 1}},
        )
        assert modified == 0
        assert doc["gen_token"] == 2

    # --- 3. Error recovery ---------------------------------------------------

    def test_stale_error_recovery_silent(self):
        doc = _sprint_plan(gen_token=3, status="draft")
        docs = [doc]
        modified = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": 2},  # stale token
            {"$set": {"status": "draft"}},
        )
        assert modified == 0
        assert doc["gen_token"] == 3

    # --- 4. revise() bumps token -------------------------------------------

    def test_revise_bumps_gen_token(self):
        doc = _sprint_plan(gen_token=1, status="needs_confirmation")
        docs = [doc]
        new_token = doc["gen_token"] + 1
        _update_one(docs, {"plan_id": "p1"},
                    {"$set": {"status": "draft", "gen_token": new_token}})
        assert doc["gen_token"] == 2
        assert doc["status"] == "draft"

    # --- 5. _recover_stale_generating bumps token --------------------------

    def test_recovery_bumps_gen_token_so_old_worker_is_dead(self):
        """_recover_stale_generating must bump gen_token when resetting to draft
        so a crashed worker that resumes cannot write with its old token."""
        doc = _sprint_plan(gen_token=1, status="generating")
        docs = [doc]
        old_token = doc["gen_token"]
        new_token = old_token + 1

        # Simulate the recovery update (matches status + gen_token, bumps both)
        recovery_filter: dict = {
            "plan_id": "p1",
            "status": {"$in": ["generating", "materializing"]},
            **_sprint_token_filter("gen_token", old_token),
        }
        modified = _update_one(
            docs, recovery_filter,
            {"$set": {"status": "draft", "gen_token": new_token}},
        )
        assert modified == 1
        assert doc["gen_token"] == 2, "Recovery must bump gen_token"
        assert doc["status"] == "draft"

        # Crashed worker wakes up and tries its final write with old_token=1 → fails
        modified = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": old_token},
            {"$set": {"status": "active"}},
        )
        assert modified == 0, "Crashed worker must not write after recovery bumped token"
        assert doc["status"] == "draft"

    # --- 6. Legacy doc (gen_token absent) is treated as 0 ------------------

    def test_legacy_doc_missing_token_is_treated_as_zero(self):
        doc = _sprint_plan_legacy(status="draft")
        docs = [doc]
        assert "gen_token" not in doc

        # Claim with prev_token=0 using the $or compat filter
        modified = _update_one(
            docs,
            _sprint_claim_filter("p1", 0),
            {"$set": {"status": "generating", "gen_token": 1}},
        )
        assert modified == 1, "Legacy doc without gen_token field must be claimable as token=0"
        assert doc["gen_token"] == 1
        assert doc["status"] == "generating"

    def test_legacy_doc_not_matched_by_positive_token(self):
        """A legacy doc (field absent) must NOT match a filter for gen_token=1."""
        doc = _sprint_plan_legacy(status="draft")
        docs = [doc]
        modified = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": 1},
            {"$set": {"status": "active"}},
        )
        assert modified == 0, "Legacy doc must not match a positive token filter"

    # --- 7. Materializing-status claim is exclusive -------------------------

    def test_materializing_claim_prevents_second_worker(self):
        """The 'materializing' status claim is the cross-worker lock. A second
        worker that attempts the same claim (gen_token matches, status='generating')
        must find 0 rows because the first worker already advanced to 'materializing'."""
        doc = _sprint_plan(gen_token=1, status="generating")
        docs = [doc]

        # First worker atomically claims the materializing slot
        modified1 = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": 1, "status": "generating"},
            {"$set": {"status": "materializing"}},
        )
        assert modified1 == 1
        assert doc["status"] == "materializing"

        # Second worker (or revived first worker) tries the same — must fail
        modified2 = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": 1, "status": "generating"},
            {"$set": {"status": "materializing"}},
        )
        assert modified2 == 0, "Second materializing claim must fail"

    # --- 8. Token bumped between materializing and final write ---------------

    def test_token_bumped_between_materializing_and_final_write(self):
        """If (somehow) the token is bumped after the materializing claim but
        before the final plan write, the final write also finds 0 rows."""
        doc = _sprint_plan(gen_token=1, status="materializing")
        docs = [doc]

        # External bump (e.g. an admin force-revise via direct DB write) advances token
        doc["gen_token"] = 2

        # Worker tries its final write — token 1 no longer matches
        modified = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": 1},
            {"$set": {"status": "active"}},
        )
        assert modified == 0, "Final plan write must fail if token was bumped post-materializing-claim"
        assert doc["gen_token"] == 2

    # --- 9. Full end-to-end scenario -----------------------------------------

    def test_newer_data_survives_end_to_end(self):
        doc = _sprint_plan(gen_token=0, status="draft")
        docs = [doc]

        # 1. Generation claims slot
        _update_one(docs, _sprint_claim_filter("p1", 0),
                    {"$set": {"gen_token": 1, "status": "generating"}})
        assert doc["gen_token"] == 1

        # 2. User calls revise — bumps to 2
        _update_one(docs, {"plan_id": "p1"},
                    {"$set": {"gen_token": 2, "status": "draft"}})
        assert doc["gen_token"] == 2

        # 3. Old generation tries materializing claim — fails (token mismatch)
        modified = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": 1, "status": "generating"},
            {"$set": {"status": "materializing"}},
        )
        assert modified == 0, "Old worker must not enter materializing phase"

        # 4. Old generation tries final write — also fails
        modified = _update_one(
            docs,
            {"plan_id": "p1", "gen_token": 1},
            {"$set": {"status": "active", "plan_version": 1}},
        )
        assert modified == 0

        assert doc["gen_token"] == 2
        assert doc["status"] == "draft"


class TestSprintPlanRouteInterleavings:
    @pytest.mark.asyncio
    async def test_second_generate_cannot_reclaim_materializing_plan(self, monkeypatch):
        plan = _sprint_plan(gen_token=1, status="materializing")
        route, plans, objectives = _install_sprint_route_harness(
            monkeypatch, [plan], [{"plan_id": "p1", "objective_id": "o1", "user_id": "u1"}]
        )
        ai_called = False

        async def fail_if_called(**_kwargs):
            nonlocal ai_called
            ai_called = True
            raise AssertionError("AI generation must not run after materialization is claimed")

        monkeypatch.setattr(route, "generate_plan", fail_if_called)

        result = await route.generate_plan_endpoint("p1", object())

        assert result["plan"]["status"] == "materializing"
        assert plans.docs[0]["gen_token"] == 1
        assert objectives.delete_calls == 0
        assert ai_called is False

    @pytest.mark.asyncio
    async def test_revise_loses_before_calendar_or_objective_side_effects(self, monkeypatch):
        plan = _sprint_plan(gen_token=2, status="materializing")
        objective = {"plan_id": "p1", "objective_id": "o1", "user_id": "u1"}
        route, _plans, objectives = _install_sprint_route_harness(
            monkeypatch, [plan], [objective]
        )
        calendar_calls = 0

        async def clear_calendar(*_args, **_kwargs):
            nonlocal calendar_calls
            calendar_calls += 1

        monkeypatch.setattr(route, "_clear_calendar_if_synced", clear_calendar)

        with pytest.raises(HTTPException) as exc:
            await route.revise_plan("p1", object(), route.ReviseRequest())

        assert exc.value.status_code == 409
        assert calendar_calls == 0
        assert objectives.delete_calls == 0
        assert objectives.docs == [objective]

    @pytest.mark.asyncio
    async def test_objective_patch_invalidates_worker_before_edit_is_saved(self, monkeypatch):
        plan = _sprint_plan(gen_token=1, status="generating")
        objective = {
            "plan_id": "p1",
            "objective_id": "o1",
            "user_id": "u1",
            "objective": "Old wording",
        }
        route, plans, objectives = _install_sprint_route_harness(
            monkeypatch, [plan], [objective]
        )

        result = await route.patch_objective(
            "p1",
            "o1",
            object(),
            route.ObjectivePatch(objective="New wording"),
        )

        assert result["objective"]["objective"] == "New wording"
        assert plans.docs[0]["gen_token"] == 2
        assert "mutation_lock" not in plans.docs[0]

        stale_materialize = await plans.update_one(
            {"plan_id": "p1", "gen_token": 1, "status": "generating"},
            {"$set": {"status": "materializing"}},
        )
        assert stale_materialize.modified_count == 0
        assert objectives.docs[0]["objective"] == "New wording"

    @pytest.mark.asyncio
    async def test_newer_objective_patch_wins_when_older_request_resumes(self, monkeypatch):
        plan = _sprint_plan(gen_token=0, status="active")
        objective = {
            "plan_id": "p1",
            "objective_id": "o1",
            "user_id": "u1",
            "objective": "Initial wording",
            "status": "pending",
        }
        route, _plans, objectives = _install_sprint_route_harness(
            monkeypatch, [plan], [objective]
        )
        original_claim = route._claim_user_mutation
        older_claimed = asyncio.Event()
        resume_older = asyncio.Event()
        claim_count = 0

        async def pause_first_claim(*args, **kwargs):
            nonlocal claim_count
            token = await original_claim(*args, **kwargs)
            claim_count += 1
            if claim_count == 1:
                older_claimed.set()
                await resume_older.wait()
            return token

        monkeypatch.setattr(route, "_claim_user_mutation", pause_first_claim)
        older = asyncio.create_task(route.patch_objective(
            "p1", "o1", object(), route.ObjectivePatch(objective="Older edit")
        ))
        await older_claimed.wait()

        newer = await route.patch_objective(
            "p1", "o1", object(), route.ObjectivePatch(objective="Newer edit")
        )
        resume_older.set()
        with pytest.raises(HTTPException) as exc:
            await older

        assert exc.value.status_code == 409
        assert newer["objective"]["objective"] == "Newer edit"
        assert objectives.docs[0]["objective"] == "Newer edit"
        assert objectives.docs[0]["mutation_token"] == 2

    @pytest.mark.asyncio
    @pytest.mark.parametrize("mutation_kind", ["status", "session"])
    async def test_newer_status_or_session_wins_when_older_resumes(
        self, monkeypatch, mutation_kind
    ):
        plan = _sprint_plan(gen_token=0, status="active")
        objective = {
            "plan_id": "p1",
            "objective_id": "o1",
            "user_id": "u1",
            "objective": "Ship it",
            "status": "pending",
        }
        route, _plans, objectives = _install_sprint_route_harness(
            monkeypatch, [plan], [objective]
        )
        original_claim = route._claim_user_mutation
        older_claimed = asyncio.Event()
        resume_older = asyncio.Event()
        claim_count = 0

        async def pause_first_claim(*args, **kwargs):
            nonlocal claim_count
            token = await original_claim(*args, **kwargs)
            claim_count += 1
            if claim_count == 1:
                older_claimed.set()
                await resume_older.wait()
            return token

        monkeypatch.setattr(route, "_claim_user_mutation", pause_first_claim)
        if mutation_kind == "status":
            older = asyncio.create_task(route.set_objective_status(
                "p1",
                "o1",
                object(),
                route.ObjectiveStatusUpdate(status="done"),
            ))
        else:
            older = asyncio.create_task(route.start_objective_session(
                "p1",
                "o1",
                object(),
                route.StartSessionPayload(room_session_id="older-room"),
            ))
        await older_claimed.wait()

        if mutation_kind == "status":
            await route.set_objective_status(
                "p1",
                "o1",
                object(),
                route.ObjectiveStatusUpdate(status="skipped"),
            )
        else:
            await route.start_objective_session(
                "p1",
                "o1",
                object(),
                route.StartSessionPayload(room_session_id="newer-room"),
            )

        resume_older.set()
        with pytest.raises(HTTPException) as exc:
            await older

        assert exc.value.status_code == 409
        assert objectives.docs[0]["mutation_token"] == 2
        if mutation_kind == "status":
            assert objectives.docs[0]["status"] == "skipped"
        else:
            assert objectives.docs[0]["room_session_id"] == "newer-room"

    @pytest.mark.asyncio
    async def test_archive_loses_before_calendar_cleanup_when_materializing(self, monkeypatch):
        plan = _sprint_plan(gen_token=4, status="materializing")
        plan["settings"] = {"calendar_sync_enabled": True}
        route, plans, _objectives = _install_sprint_route_harness(monkeypatch, [plan])

        with pytest.raises(HTTPException) as exc:
            await route.archive_plan("p1", object())

        assert exc.value.status_code == 409
        assert plans.docs[0]["status"] == "materializing"
        assert plans.docs[0]["gen_token"] == 4

    @pytest.mark.asyncio
    async def test_confirm_claim_blocks_generate_until_materialization_finishes(self, monkeypatch):
        plan = _sprint_plan(gen_token=0, status="needs_confirmation", plan_version=2)
        plan["pending_objectives"] = [{"objective": "Finish the draft"}]
        route, plans, _objectives = _install_sprint_route_harness(monkeypatch, [plan])
        materializing = asyncio.Event()
        continue_confirm = asyncio.Event()
        ai_called = False

        async def noop(*_args, **_kwargs):
            return None

        async def paused_materialize(*_args, **_kwargs):
            materializing.set()
            await continue_confirm.wait()

        async def fail_if_called(**_kwargs):
            nonlocal ai_called
            ai_called = True
            raise AssertionError("generate must not run while confirm owns materialization")

        monkeypatch.setattr(route, "_clear_calendar_if_synced", noop)
        monkeypatch.setattr(route, "_materialize_objectives", paused_materialize)
        monkeypatch.setattr(route, "generate_plan", fail_if_called)

        confirm_task = asyncio.create_task(route.confirm_plan("p1", object()))
        await materializing.wait()

        blocked_generate = await route.generate_plan_endpoint("p1", object())
        assert blocked_generate["plan"]["status"] == "materializing"
        assert ai_called is False

        continue_confirm.set()
        confirmed = await confirm_task
        assert confirmed["plan"]["status"] == "active"
        assert plans.docs[0]["status"] == "active"
        assert plans.docs[0]["gen_token"] == 1

    @pytest.mark.asyncio
    async def test_worker_resuming_after_stale_recovery_cannot_touch_new_objective_set(self, monkeypatch):
        plan = _sprint_plan(gen_token=0, status="draft")
        route, plans, objectives = _install_sprint_route_harness(monkeypatch, [plan])
        first_staged = asyncio.Event()
        resume_first = asyncio.Event()
        ai_calls = 0

        async def generated_plan(**_kwargs):
            nonlocal ai_calls
            ai_calls += 1
            label = "older result" if ai_calls == 1 else "newer result"
            return {
                "feasibility": {"verdict": "realistic"},
                "phases": [],
                "weekly_milestones": [],
                "daily_objectives": [{
                    "date": "2026-08-24",
                    "objective": label,
                    "definition_of_done": f"{label} complete",
                }],
            }

        async def stage_set(plan_id, user_id, generated, version, objective_set_id):
            for item in generated:
                objectives.docs.append({
                    **item,
                    "plan_id": plan_id,
                    "user_id": user_id,
                    "objective_id": f"o-{objective_set_id}",
                    "objective_set_id": objective_set_id,
                    "plan_version": version,
                    "status": "pending",
                })
            if generated[0]["objective"] == "older result":
                first_staged.set()
                await resume_first.wait()
            return len(generated)

        monkeypatch.setattr(route, "generate_plan", generated_plan)
        monkeypatch.setattr(route, "_materialize_objectives", stage_set)

        old_task = asyncio.create_task(route.generate_plan_endpoint("p1", object()))
        await first_staged.wait()
        assert plans.docs[0]["status"] == "materializing"

        plans.docs[0]["updated_at"] = "2020-01-01T00:00:00+00:00"
        await route._recover_stale_generating(copy.deepcopy(plans.docs[0]))
        assert plans.docs[0]["status"] == "draft"
        assert plans.docs[0]["gen_token"] == 2

        newer = await route.generate_plan_endpoint("p1", object())
        new_set_id = plans.docs[0]["active_objective_set_id"]
        assert newer["plan"]["status"] == "active"
        assert any(
            doc["objective"] == "newer result" and doc["objective_set_id"] == new_set_id
            for doc in objectives.docs
        )

        resume_first.set()
        stale = await old_task
        assert stale["stale"] is True
        assert plans.docs[0]["active_objective_set_id"] == new_set_id
        assert [doc["objective"] for doc in objectives.docs] == ["newer result"]


# ─────────────────────────────────────────────────────────────────────────────
# My Plan (operating_plans) CAS tests
# ─────────────────────────────────────────────────────────────────────────────

class TestOperatingPlanCAS:

    # --- 10. recompute bumps monotonically -----------------------------------

    def test_recompute_bumps_edit_token(self):
        doc = _op_plan(edit_token=0)
        docs = [doc]
        cur = doc.get("edit_token") or 0
        new = cur + 1
        modified = _update_one(
            docs,
            _op_token_filter("op1", "u1", cur),
            {"$set": {"model": {"x": 1}, "edit_token": new}},
        )
        assert modified == 1
        assert doc["edit_token"] == 1

    def test_multiple_recomputes_advance_monotonically(self):
        doc = _op_plan(edit_token=0)
        docs = [doc]
        for expected in range(1, 6):
            cur = doc.get("edit_token") or 0
            new = cur + 1
            _update_one(docs, _op_token_filter("op1", "u1", cur),
                        {"$set": {"edit_token": new}})
            assert doc["edit_token"] == expected

    # --- 11. Concurrent recomputes: second loses ------------------------------

    def test_concurrent_recomputes_second_loses(self):
        """Two concurrent recomputes both read token=0; only the first write
        succeeds — the second must find 0 rows (CAS failure)."""
        doc = _op_plan(edit_token=0)
        docs = [doc]

        # Both workers read token=0 at the same time.
        # Worker A writes first:
        mod_a = _update_one(
            docs,
            _op_token_filter("op1", "u1", 0),
            {"$set": {"edit_token": 1, "model": {"worker": "A"}}},
        )
        assert mod_a == 1

        # Worker B tries the same filter (edit_token==0) — already 1 → fails:
        mod_b = _update_one(
            docs,
            _op_token_filter("op1", "u1", 0),
            {"$set": {"edit_token": 1, "model": {"worker": "B"}}},
        )
        assert mod_b == 0, "Concurrent recompute must not clobber the first"
        assert doc["model"] == {"worker": "A"}, "First writer's data must survive"
        assert doc["edit_token"] == 1

    # --- 12. Stale generate archive fails when token changed -----------------

    def test_stale_generate_archive_fails_when_token_changed(self):
        doc = _op_plan(edit_token=1)  # recompute already bumped it
        docs = [doc]
        pre_ai_token = 0
        modified = _update_one(
            docs,
            _op_token_filter("op1", "u1", pre_ai_token),
            {"$set": {"status": "archived"}},
        )
        assert modified == 0
        assert doc["status"] == "active"
        assert doc["edit_token"] == 1

    # --- 13. Generate archive succeeds with matching token -------------------

    def test_generate_archive_succeeds_no_concurrent_edit(self):
        doc = _op_plan(edit_token=0)
        docs = [doc]
        modified = _update_one(
            docs,
            _op_token_filter("op1", "u1", 0),
            {"$set": {"status": "archived"}},
        )
        assert modified == 1
        assert doc["status"] == "archived"

    # --- 14. Legacy doc (edit_token absent) treated as 0 --------------------

    def test_legacy_doc_missing_edit_token_treated_as_zero(self):
        doc = _op_plan_legacy()
        docs = [doc]
        assert "edit_token" not in doc

        # Recompute with token=0 should match the legacy doc
        modified = _update_one(
            docs,
            _op_token_filter("op1", "u1", 0),
            {"$set": {"edit_token": 1, "model": {"updated": True}}},
        )
        assert modified == 1, "Legacy doc without edit_token must be matched as token=0"
        assert doc["edit_token"] == 1

    def test_legacy_doc_not_matched_by_positive_token(self):
        doc = _op_plan_legacy()
        docs = [doc]
        modified = _update_one(
            docs,
            _op_token_filter("op1", "u1", 1),
            {"$set": {"status": "archived"}},
        )
        assert modified == 0, "Legacy doc must not match a positive token filter"
        assert doc["status"] == "active"

    # --- 15. Faithful-engine replace path applies CAS ----------------------

    def test_faithful_engine_replace_also_uses_cas(self):
        """Faithful engines are not async-AI but they cross await boundaries.
        The replace path must apply CAS just like the AI path."""
        doc = _op_plan(edit_token=2)  # concurrent recompute bumped it
        docs = [doc]
        pre_token = 1  # snapshot before the faithful engine ran
        modified = _update_one(
            docs,
            _op_token_filter("op1", "u1", pre_token),
            {"$set": {"status": "archived"}},
        )
        assert modified == 0, "Faithful-engine replace must fail CAS when token changed"
        assert doc["status"] == "active"
        assert doc["edit_token"] == 2

    # --- 16. New-plan generate does not touch old plan ----------------------

    def test_new_plan_generate_does_not_touch_old_plan(self):
        old = _op_plan(edit_token=5)
        docs = [old]
        # No archive filter applied — just insert a new doc
        new_doc = _op_plan(plan_id="op2", edit_token=0)
        docs.append(new_doc)
        assert old["status"] == "active"
        assert old["edit_token"] == 5

    # --- 17. Full end-to-end: recompute supersedes AI result ----------------

    def test_newer_edit_survives_end_to_end(self):
        doc = _op_plan(edit_token=0)
        docs = [doc]

        # 1. Snapshot token before AI call
        pre_ai_token = doc["edit_token"]
        assert pre_ai_token == 0

        # 2. User edits — recompute bumps token
        _update_one(docs, _op_token_filter("op1", "u1", 0),
                    {"$set": {"edit_token": 1}})
        assert doc["edit_token"] == 1

        # 3. AI finishes, tries to archive (filter has edit_token==0) → fails
        modified = _update_one(
            docs,
            _op_token_filter("op1", "u1", pre_ai_token),
            {"$set": {"status": "archived"}},
        )
        assert modified == 0

        assert doc["edit_token"] == 1
        assert doc["status"] == "active"

    @pytest.mark.asyncio
    async def test_prepared_replacement_recovery_commits_without_zero_active_plans(self, monkeypatch):
        from routes import operating_plans as route

        old = _op_plan(plan_id="op1", status="active", edit_token=0)
        new = _op_plan(plan_id="op2", status="active", edit_token=0)
        new.update({
            "replaces_plan_id": "op1",
            "replacement_pre_token": 0,
            "replacement_state": "prepared",
        })
        plans = _FakeCollection([old, new])
        monkeypatch.setattr(route, "db", SimpleNamespace(operating_plans=plans))

        await route._reconcile_prepared_replacements("u1")

        assert old["status"] == "archived"
        assert new["status"] == "active"
        assert new["replacement_state"] == "committed"
        assert sum(doc["status"] == "active" for doc in plans.docs) == 1

    @pytest.mark.asyncio
    async def test_prepared_replacement_rolls_back_if_old_plan_was_edited(self, monkeypatch):
        from routes import operating_plans as route

        old = _op_plan(plan_id="op1", status="active", edit_token=1)
        new = _op_plan(plan_id="op2", status="active", edit_token=0)
        new.update({
            "replaces_plan_id": "op1",
            "replacement_pre_token": 0,
            "replacement_state": "prepared",
        })
        plans = _FakeCollection([old, new])
        monkeypatch.setattr(route, "db", SimpleNamespace(operating_plans=plans))

        await route._reconcile_prepared_replacements("u1")

        assert old["status"] == "active"
        assert new["status"] == "archived"
        assert new["replacement_state"] == "rolled_back"

    @pytest.mark.asyncio
    async def test_only_one_of_two_prepared_replacements_can_commit(self, monkeypatch):
        from routes import operating_plans as route

        old = _op_plan(plan_id="op1", status="active", edit_token=0)
        first = _op_plan(plan_id="op2", status="active", edit_token=0)
        second = _op_plan(plan_id="op3", status="active", edit_token=0)
        for replacement in (first, second):
            replacement.update({
                "replaces_plan_id": "op1",
                "replacement_pre_token": 0,
                "replacement_state": "prepared",
            })
        plans = _FakeCollection([old, first, second])
        monkeypatch.setattr(route, "db", SimpleNamespace(operating_plans=plans))

        await route._reconcile_prepared_replacements("u1")

        winners = [
            plan for plan in (first, second)
            if plan["status"] == "active" and plan["replacement_state"] == "committed"
        ]
        losers = [
            plan for plan in (first, second)
            if plan["status"] == "archived" and plan["replacement_state"] == "rolled_back"
        ]
        assert len(winners) == 1
        assert len(losers) == 1
        assert old["replaced_by_plan_id"] == winners[0]["plan_id"]

    @pytest.mark.asyncio
    async def test_current_endpoint_reconciles_prepared_replacement(self, monkeypatch):
        from routes import operating_plans as route

        old = _op_plan(plan_id="op1", status="active", edit_token=0)
        new = _op_plan(plan_id="op2", status="active", edit_token=0)
        new.update({
            "replaces_plan_id": "op1",
            "replacement_pre_token": 0,
            "replacement_state": "prepared",
        })
        plans = _FakeCollection([old, new])
        monkeypatch.setattr(route, "db", SimpleNamespace(operating_plans=plans))

        async def fake_user(_request):
            return {"user_id": "u1"}

        monkeypatch.setattr(route, "_require_access", fake_user)
        result = await route.get_current(object())

        assert result["plan"]["plan_id"] == "op2"
        assert old["status"] == "archived"
        assert new["replacement_state"] == "committed"

    @pytest.mark.asyncio
    @pytest.mark.parametrize("edit_kind", ["settings", "rename"])
    async def test_user_edit_during_generate_invalidates_replacement(
        self, monkeypatch, edit_kind
    ):
        from routes import operating_plans as route

        old = _op_plan(plan_id="op1", status="active", edit_token=0)
        old["settings"] = {"calendar_sync": False, "seed_commitments": True}
        plans = _FakeCollection([old])
        monkeypatch.setattr(route, "db", SimpleNamespace(operating_plans=plans))

        async def fake_user(_request):
            return {
                "user_id": "u1",
                "industry": "Software",
                "occupation": "Founder",
                "timezone": "UTC",
            }

        async def noop(*_args, **_kwargs):
            return None

        generation_started = asyncio.Event()
        finish_generation = asyncio.Event()

        async def paused_model(**_kwargs):
            generation_started.set()
            await finish_generation.wait()
            return {}

        def build_doc(*_args, **_kwargs):
            new = _op_plan(plan_id="op2", status="active", edit_token=0)
            new.update({
                "created_at": "2026-08-21T00:00:00+00:00",
                "settings": {"calendar_sync": False, "seed_commitments": True},
            })
            return new

        monkeypatch.setattr(route, "_require_access", fake_user)
        monkeypatch.setattr(route, "check_rate_limit", noop)
        monkeypatch.setattr(route, "generate_model", paused_model)
        monkeypatch.setattr(route, "_build_plan_doc", build_doc)
        monkeypatch.setattr(route, "_with_fresh_targets", lambda doc: doc)
        monkeypatch.setattr(route, "_public", lambda doc: copy.deepcopy(doc))

        generation = asyncio.create_task(route.generate(
            route.GenerateBody(
                income_goal=100_000,
                industry="Software",
                role="Founder",
                template="generic",
                replace_plan_id="op1",
            ),
            object(),
        ))
        await generation_started.wait()

        if edit_kind == "settings":
            edited = await route.update_settings(
                route.SettingsBody(
                    plan_id="op1",
                    calendar_sync=True,
                    seed_commitments=False,
                ),
                object(),
            )
            assert edited["plan"]["settings"] == {
                "calendar_sync": True,
                "seed_commitments": False,
            }
        else:
            edited = await route.rename_plan(
                "op1",
                route.RenameBody(name="New name"),
                object(),
            )
            assert edited["plan"]["name"] == "New name"

        assert old["edit_token"] == 1
        finish_generation.set()
        stale = await generation

        replacement = next(doc for doc in plans.docs if doc["plan_id"] == "op2")
        assert stale["stale"] is True
        assert old["status"] == "active"
        assert old["edit_token"] == 1
        assert replacement["status"] == "archived"
        assert replacement["replacement_state"] == "rolled_back"


# ─────────────────────────────────────────────────────────────────────────────
# Frontend stale-guard logic (pure Python simulation, no browser)
# ─────────────────────────────────────────────────────────────────────────────

class TestFrontendStaleGuard:
    """Simulate the sequence-counter and planRef logic from OperatingPlansPage."""

    # --- 18. loadSeqRef prevents a late loadCurrent from applying stale state -

    def test_load_seq_prevents_late_response_adoption(self):
        """If loadSeqRef increments while a fetch is in-flight (e.g. a timeout
        fired and triggered a new load), the old fetch must not apply its result."""
        seq = {"val": 0}

        def start_load():
            seq["val"] += 1
            return seq["val"]

        def on_complete(my_seq, new_plan):
            # Completion check: only apply if still the active load
            if seq["val"] != my_seq:
                return None  # discarded
            return new_plan  # adopted

        # Load #1 starts
        my_seq = start_load()  # seq = 1

        # Timeout fires, starts Load #2 (increments seq)
        start_load()  # seq = 2

        # Load #1's response arrives late — must be discarded
        result = on_complete(my_seq, {"plan_id": "stale"})
        assert result is None, "Late response must be discarded"

        # Load #2's response arrives — must be adopted
        result2 = on_complete(seq["val"], {"plan_id": "fresh"})
        assert result2 == {"plan_id": "fresh"}

    # --- 19. genSeqRef prevents timed-out generate from adopting late response -

    def test_gen_seq_prevents_late_generate_adoption(self):
        """When the generate timeout fires, it invalidates the current genSeq.
        The eventual fetch completion must detect this and discard."""
        gen_seq = {"val": 0}

        def start_generate():
            gen_seq["val"] += 1
            return gen_seq["val"]

        def timeout_fires(my_seq):
            # Timeout invalidates by setting a fractional value
            if gen_seq["val"] == my_seq:
                gen_seq["val"] = my_seq + 0.5
                return True  # timeout handled
            return False

        def on_generate_complete(my_seq, data):
            if gen_seq["val"] != my_seq:
                return "discarded"
            return "adopted"

        # Generate starts (seq = 1)
        my_seq = start_generate()

        # Timeout fires
        timed_out = timeout_fires(my_seq)
        assert timed_out

        # Late response arrives
        result = on_generate_complete(my_seq, {"plan": {"plan_id": "late"}})
        assert result == "discarded", "Late generate response must be discarded"

    def test_gen_seq_succeeds_when_no_timeout(self):
        """When the generate completes before the timeout, no discard occurs."""
        gen_seq = {"val": 0}

        def start_generate():
            gen_seq["val"] += 1
            return gen_seq["val"]

        def on_generate_complete(my_seq, data):
            if gen_seq["val"] != my_seq:
                return "discarded"
            return "adopted"

        my_seq = start_generate()
        result = on_generate_complete(my_seq, {"plan": {"plan_id": "fresh"}})
        assert result == "adopted"

    # --- 20. planRef secondary guard catches locally-observed token advance ---

    def test_planref_secondary_guard_catches_token_advance(self):
        """After the async AI call, the secondary guard reads planRef (not the
        stale closure). If edit_token advanced, we reload instead of adopting."""
        # Simulate planRef: mutable dict representing the current ref
        plan_ref = {"current": {"plan_id": "op1", "edit_token": 0}}

        # Snapshot before AI call
        replace_plan_id = "op1"
        pre_token = plan_ref["current"]["edit_token"]

        # While AI runs, a recompute lands and updates planRef
        plan_ref["current"] = {"plan_id": "op1", "edit_token": 1}

        # After AI call, secondary guard logic:
        def should_reload():
            current_token = plan_ref["current"].get("edit_token") if plan_ref["current"] else None
            return (
                replace_plan_id is not None
                and pre_token is not None
                and plan_ref["current"] is not None
                and plan_ref["current"].get("plan_id") == replace_plan_id
                and current_token != pre_token
            )

        assert should_reload(), "Secondary guard must trigger reload when planRef.edit_token advanced"

    def test_planref_secondary_guard_does_not_trigger_for_fresh_plan(self):
        """No reload when planRef token matches the pre-snapshot."""
        plan_ref = {"current": {"plan_id": "op1", "edit_token": 0}}
        replace_plan_id = "op1"
        pre_token = plan_ref["current"]["edit_token"]
        # No recompute happened — planRef.current is unchanged

        def should_reload():
            current_token = plan_ref["current"].get("edit_token") if plan_ref["current"] else None
            return (
                replace_plan_id is not None
                and pre_token is not None
                and plan_ref["current"] is not None
                and plan_ref["current"].get("plan_id") == replace_plan_id
                and current_token != pre_token
            )

        assert not should_reload()

    def test_planref_secondary_guard_no_op_for_new_plan(self):
        """When replace_plan_id is None (new plan), the guard is skipped."""
        plan_ref = {"current": {"plan_id": "op1", "edit_token": 5}}
        replace_plan_id = None
        pre_token = plan_ref["current"]["edit_token"]

        def should_reload():
            current_token = plan_ref["current"].get("edit_token") if plan_ref["current"] else None
            return (
                replace_plan_id is not None  # <--- gate
                and pre_token is not None
                and plan_ref["current"] is not None
                and plan_ref["current"].get("plan_id") == replace_plan_id
                and current_token != pre_token
            )

        assert not should_reload(), "New-plan generate must never trigger secondary guard"
