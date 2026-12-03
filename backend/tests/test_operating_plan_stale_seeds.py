"""Regression tests for daily-seed stale-copy retirement.

The "My Plan" daily seeder creates a fresh commitment for the plan's core
action each morning but historically never cleared yesterday's unfinished
copy, so identical open commitments piled up day after day (real incident:
10 open copies of one daily action). ``_retire_stale_seeds`` must delete
still-open seeds from PREVIOUS days for the same plan while never touching
completed history, today's seed, other plans, or non-seeded commitments.

    env -u MONGO_URL python -m pytest tests/test_operating_plan_stale_seeds.py -q
"""
import uuid

import pytest
from pymongo import MongoClient

from db import MONGO_URL, DB_NAME  # noqa: E402
from services.operating_plan_daily import _retire_stale_seeds  # noqa: E402
from services import operating_plan_daily as opd  # noqa: E402

pytestmark = pytest.mark.asyncio(loop_scope="module")

UID = "__op_stale_seed_test_user__"
PLAN = "plan_test_a"


def _seed(date, *, completed=False, plan=PLAN, source="operating_plan", gid=None):
    return {
        "id": f"commit_{uuid.uuid4().hex[:12]}",
        "user_id": UID,
        "title": "Have outreach conversations",
        "completed": completed,
        "status": "completed" if completed else "pending",
        "source": source,
        "operating_plan_id": plan,
        "scheduled_date": date,
        **({"google_task_id": gid} if gid else {}),
    }


@pytest.fixture(autouse=True)
def _cleanup():
    mc = MongoClient(MONGO_URL)
    mc[DB_NAME].commitments.delete_many({"user_id": UID})
    yield
    mc[DB_NAME].commitments.delete_many({"user_id": UID})
    mc.close()


async def test_retires_only_stale_open_seeds_for_plan(monkeypatch):
    pushes = []
    monkeypatch.setattr(
        opd, "db", opd.db  # no-op; keep real db (local dev mongo)
    )
    from services import google_tasks_sync as gts
    monkeypatch.setattr(
        gts, "schedule_push_change",
        lambda uid, cid, op, commitment_doc=None, user=None: pushes.append((cid, op)),
    )

    docs = [
        _seed("2026-08-01", gid="g1"),            # stale open -> deleted (+push)
        _seed("2026-08-02"),                      # stale open, unlinked -> deleted
        _seed("2026-08-03", completed=True),      # completed history -> kept
        _seed("2026-08-04"),                      # today -> kept
        _seed("2026-08-01", plan="plan_other"),   # other plan -> kept
        _seed("2026-08-01", source=None),         # not a plan seed -> kept
    ]
    docs[5].pop("source")
    await opd.db.commitments.insert_many([dict(d) for d in docs])

    n = await _retire_stale_seeds({"user_id": UID}, PLAN, "2026-08-04")
    assert n == 2

    remaining = await opd.db.commitments.find({"user_id": UID}, {"_id": 0, "id": 1}).to_list(50)
    remaining_ids = {r["id"] for r in remaining}
    assert docs[0]["id"] not in remaining_ids
    assert docs[1]["id"] not in remaining_ids
    assert {docs[i]["id"] for i in (2, 3, 4, 5)} <= remaining_ids
    # only the Google-linked stale row got a delete push
    assert pushes == [(docs[0]["id"], "delete")]


async def test_noop_when_nothing_stale():
    await opd.db.commitments.insert_one(_seed("2026-08-04"))
    n = await _retire_stale_seeds({"user_id": UID}, PLAN, "2026-08-04")
    assert n == 0
