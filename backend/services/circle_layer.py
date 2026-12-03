"""The Circle layer reuses legacy Circles without broadening organization sharing."""
import re
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from math import ceil
from zoneinfo import ZoneInfo

from fastapi import HTTPException, Request
from pymongo.errors import DuplicateKeyError
from db import db


# D3: per-member opt-in (users.preferences.<key>, default False). Without it a
# member's Sprint intention *text* is withheld from circle-mates and recap
# emails; names, avatars, streaks, presence and results stay visible as before.
# Toggle: POST /api/circle-layer/preferences {"share_intentions": true|false}.
INTENTION_SHARE_PREF = "circle_share_intentions"


def now():
    return datetime.now(timezone.utc)


# match() stores the requester's UTC start time ("HH:MM") as the slot, or a
# room id; only the former is a regular time slot.
SLOT_PATTERN = re.compile(r"^([01]?\d|2[0-3]):[0-5]\d$")


def first_name(name, fallback="A member"):
    """Circle notices only ever carry a member's first name."""
    parts = (name or "").strip().split()
    return parts[0] if parts else fallback


def week_start():
    """Monday 00:00 UTC of the current week (the Circle's weekly recap window)."""
    today = now().astimezone(timezone.utc).date()
    monday = today - timedelta(days=today.weekday())
    return datetime(monday.year, monday.month, monday.day, tzinfo=timezone.utc)


def shares_intention_text(person, viewer_id, circle):
    """Whether ``viewer_id`` may read ``person``'s intention text in ``circle``."""
    if person.get("user_id") == viewer_id:
        return True
    # Group-space circles already require an explicit, per-week share of each
    # Commitment before a session is visible at all (see ``visible``).
    if circle.get("sharing_policy") == "shared_commitments":
        return True
    return (person.get("preferences") or {}).get(INTENTION_SHARE_PREF) is True


def stamp(value):
    if isinstance(value, datetime):
        return value.replace(tzinfo=value.tzinfo or timezone.utc)
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).replace(
            tzinfo=datetime.fromisoformat(value.replace("Z", "+00:00")).tzinfo or timezone.utc)
    except (ValueError, TypeError, AttributeError):
        return None


@asynccontextmanager
async def mutation_lock():
    """Cross-worker lease: matching, joining, splitting, and maintenance serialize."""
    token = secrets.token_hex(16)
    try:
        await db.circle_layer_leases.insert_one({"_id": "membership", "token": token,
                                                "expires_at": now() + timedelta(seconds=90)})
    except DuplicateKeyError:
        row = await db.circle_layer_leases.find_one_and_update(
            {"_id": "membership", "expires_at": {"$lt": now()}},
            {"$set": {"token": token, "expires_at": now() + timedelta(seconds=90)}},
            return_document=True)
        if not row:
            raise HTTPException(409, "Your Circle is updating. Try again in a moment.")
    try:
        yield
    finally:
        await db.circle_layer_leases.delete_one({"_id": "membership", "token": token})


async def organization(user_id, requested=None):
    user = await db.users.find_one({"user_id": user_id})
    team_id = (user or {}).get("team_id")
    if team_id and (not requested or requested == f"team:{team_id}"):
        team = await db.teams.find_one({"team_id": team_id, "status": "active"})
        if team and requested:
            return {"organization_id": f"team:{team_id}", "name": team.get("name", "Your Circle"),
                    "status": "active", "logo_url": team.get("logo_url")}
    if requested and requested != "public":
        if requested == "oneday":
            from services.oneday_membership import resolve_oneday_membership
            if await resolve_oneday_membership(await db.users.find_one({"user_id": user_id}) or {}):
                return {"organization_id": "oneday", "name": "OneDay", "status": "active", "slug": "oneday"}
        else:
            member = await db.partner_memberships.find_one({
                "organization_id": requested, "user_id": user_id, "status": "active"})
            org = await db.partner_organizations.find_one({"organization_id": requested, "status": "active"})
            if member and org:
                return org
        raise HTTPException(403, "This Circle is for its organization's members.")
    memberships = await db.partner_memberships.find(
        {"user_id": user_id, "status": "active"}).sort("joined_at", 1).to_list(100)
    for member in memberships:
        org = await db.partner_organizations.find_one({
            "organization_id": member["organization_id"], "status": "active"})
        if org:
            return org
    if team_id:
        team = await db.teams.find_one({"team_id": team_id, "status": "active"})
        if team:
            return {"organization_id": f"team:{team_id}", "name": team.get("name", "Your Circle"),
                    "status": "active", "logo_url": team.get("logo_url")}
    if user:
        from services.oneday_membership import resolve_oneday_membership
        if await resolve_oneday_membership(user):
            return {"organization_id": "oneday", "name": "OneDay", "status": "active", "slug": "oneday"}
    return None


async def organization_ids(org_id):
    if org_id.startswith("team:"):
        team_id = org_id[5:]
        if not await db.teams.find_one({"team_id": team_id, "status": "active"}):
            return []
        return await db.users.distinct("user_id", {"team_id": team_id})
    if org_id != "oneday":
        return await db.partner_memberships.distinct("user_id", {
            "organization_id": org_id, "status": "active"})
    canonical = await db.oneday_memberships.distinct("user_id", {"status": "active"})
    legacy = await db.users.distinct("user_id", {"oneday_cohort_member": True})
    from services.oneday_membership import resolve_oneday_membership
    result = []
    async for user in db.users.find({"user_id": {"$in": list(set(canonical + legacy))}}):
        if await resolve_oneday_membership(user):
            result.append(user["user_id"])
    return result


async def new_circle(cid, name, owner, org_id=None, kind="circle", **extra):
    await db.circles.update_one({"circle_id": cid}, {"$setOnInsert": {
        "_id": cid, "circle_id": cid, "name": name, "owner_id": owner,
        "organization_id": org_id, "kind": kind, "circle_type": "private",
        "is_public": False, "max_members": 2 if kind == "partner" else 8,
        "invite_code": secrets.token_urlsafe(18), "created_at": now().isoformat(),
        "status": "active", "layer_managed": True, **extra,
    }}, upsert=True)
    return await db.circles.find_one({"circle_id": cid})


async def enroll(cid, uid, anchor=False, restore=False):
    query = {"circle_id": cid, "user_id": uid}
    values = {"membership_id": f"{cid}:{uid}", **query, "status": "active",
              "role": "member", "joined_at": now().isoformat(), "is_anchor": anchor,
              "layer_managed": True}
    if restore:
        await db.circle_memberships.update_one(query, {"$set": values}, upsert=True)
    else:
        await db.circle_memberships.update_one(query, {"$setOnInsert": {
            "_id": values["membership_id"], **values}}, upsert=True)
    await db.circle_exposures.update_one({"_id": uid}, {"$setOnInsert": {
        "user_id": uid, "first_joined_at": now().isoformat()}}, upsert=True)


async def ensure_organization(org):
    """Small organizations are one Circle; larger ones get balanced groups of ~5."""
    oid = org["organization_id"]
    await db.circles.update_many({"organization_id": oid, "layer_managed": True}, {"$set": {
        "sharing_policy": "shared_commitments" if org.get("group_space_enabled") else "intentions"}})
    ids = sorted(await organization_ids(oid))
    all_circles = await db.circles.distinct("circle_id", {
        "organization_id": oid, "layer_managed": True, "kind": "circle"})
    inactive = set(await db.circle_memberships.distinct("user_id", {
        "circle_id": {"$in": all_circles}, "status": "inactive"}))
    active = set(await db.circle_memberships.distinct("user_id", {
        "circle_id": {"$in": all_circles}, "status": "active"}))
    ids = [uid for uid in ids if uid not in inactive - active]
    if not ids:
        return
    count = 1 if len(ids) <= 8 else ceil(len(ids) / 5)
    existing = await db.circles.find({"organization_id": oid, "layer_managed": True,
                                     "kind": "circle", "status": "active"}).to_list(2000)
    # Preserve people when the organization has not crossed a size boundary.
    if len(existing) == count:
        active_ids = [c["circle_id"] for c in existing]
        members = await db.circle_memberships.find({
            "circle_id": {"$in": active_ids}}).to_list(20000)
        known = {m["user_id"] for m in members}
        sizes = {cid: sum(m["circle_id"] == cid and m.get("status") == "active" for m in members)
                 for cid in active_ids}
        for uid in ids:
            if uid not in known:
                cid = min(sizes, key=sizes.get)
                await enroll(cid, uid, anchor=sizes[cid] == 0)
                sizes[cid] += 1
        return
    desired = []
    for index in range(count):
        cid = f"org_circle_{oid}_{index}"
        desired.append(cid)
        chunk = ids[index::count]
        name = org.get("name", "Your Circle") + (f" · Circle {index + 1}" if count > 1 else "")
        await new_circle(cid, name, chunk[0], oid,
                         sharing_policy="shared_commitments" if org.get("group_space_enabled") else "intentions")
        await db.circles.update_one({"circle_id": cid}, {"$set": {"status": "active", "name": name}})
        for uid in chunk:
            await db.circle_memberships.update_many({
                "user_id": uid, "circle_id": {"$in": [c["circle_id"] for c in existing if c["circle_id"] != cid]},
                "status": "active"}, {"$set": {"status": "moved"}})
            # Never restore a member removed for inactivity automatically.
            previous = await db.circle_memberships.find_one({"circle_id": cid, "user_id": uid})
            if not previous or previous.get("status") == "moved":
                await enroll(cid, uid, anchor=uid == chunk[0], restore=bool(previous))
    await db.circles.update_many({"organization_id": oid, "layer_managed": True,
                                 "circle_id": {"$nin": desired}},
                                {"$set": {"status": "replaced"}})


async def current(user, provision=True, organization_id=None):
    # D3 note: GET /me still provisions organization Circles. The Circle UI
    # only offers an explicit match action after a first Done Sprint and has no
    # "join my organization's Circle" action, so moving provisioning would
    # strand organization members. Privacy is handled by the intention opt-in.
    org = await organization(user["user_id"], organization_id)
    if org and provision:
        try:
            async with mutation_lock():
                await ensure_organization(org)
        except HTTPException as exc:
            if exc.status_code != 409 or not await db.circle_memberships.find_one({
                "user_id": user["user_id"], "status": "active"}):
                raise
    rows = await db.circle_memberships.find({
        "user_id": user["user_id"], "status": "active"}).sort("joined_at", -1).to_list(100)
    for membership in rows:
        query = {"circle_id": membership["circle_id"], "status": {"$nin": ["merged", "replaced"]}}
        if org:
            query["organization_id"] = org["organization_id"]
        circle = await db.circles.find_one(query)
        if circle:
            if circle.get("organization_id"):
                if user["user_id"] not in await organization_ids(circle["organization_id"]):
                    continue
            return circle
    return None


async def visible(circle, viewer_id, session):
    if str(session.get("room_id") or "").startswith("fg-"):
        room = await db.scheduled_rooms.find_one({
            "id": session["room_id"], "organization_id": "partner_org_fulton_grace",
            "fulton_room_kind": "private",
        }, {"owner_user_id": 1, "invited_user_ids": 1})
        if room and viewer_id != room.get("owner_user_id") and viewer_id not in room.get("invited_user_ids", []):
            return False
    if (session["user_id"] == viewer_id or not circle.get("organization_id") or
        circle.get("sharing_policy") == "intentions"):
        return True
    # Existing RG/Sober privacy is explicit, week-scoped sharing, including coaches.
    org = await db.partner_organizations.find_one({"organization_id": circle["organization_id"]})
    if not org:
        return False
    try:
        tz = ZoneInfo(org.get("timezone") or "America/Chicago")
    except (ValueError, KeyError):
        tz = ZoneInfo("America/Chicago")
    day = (stamp(session.get("started_at")) or now()).astimezone(tz).date()
    week = (day - timedelta(days=day.weekday())).isoformat()
    return bool(await db.group_space_commitments.find_one({
        "space_id": circle["organization_id"], "user_id": session["user_id"],
        "commitment_id": session.get("commitment_id"), "week_start": week}))


async def roster(circle):
    memberships = await db.circle_memberships.find({
        "circle_id": circle["circle_id"], "status": "active"}).to_list(100)
    ids = [m["user_id"] for m in memberships]
    if circle.get("organization_id"):
        allowed = set(await organization_ids(circle["organization_id"]))
        ids = [uid for uid in ids if uid in allowed]
    return await db.users.find({"user_id": {"$in": ids}},
                              {"_id": 0, "user_id": 1, "name": 1, "picture": 1,
                               f"preferences.{INTENTION_SHARE_PREF}": 1}).to_list(100)


async def member_circles(user, organization_id=None):
    """List only active memberships with current organization access."""
    if organization_id:
        await organization(user["user_id"], organization_id)
    rows = await db.circle_memberships.find({
        "user_id": user["user_id"], "status": "active"}).sort("joined_at", -1).to_list(100)
    circles, seen = [], set()
    for row in rows:
        cid = row["circle_id"]
        if cid in seen:
            continue
        seen.add(cid)
        query = {"circle_id": cid, "status": {"$nin": ["merged", "replaced"]}}
        if organization_id:
            query["organization_id"] = organization_id
        circle = await db.circles.find_one(query)
        if not circle:
            continue
        if circle.get("organization_id") and user["user_id"] not in await organization_ids(circle["organization_id"]):
            continue
        circles.append({"circle_id": cid, "name": circle.get("name") or "Your Circle"})
    return circles


async def board(user, provision=True, organization_id=None, circle_id=None):
    if circle_id:
        allowed = await member_circles(user, organization_id)
        if not any(c["circle_id"] == circle_id for c in allowed):
            raise HTTPException(403, "This Circle is for its members.")
        circle = await db.circles.find_one({"circle_id": circle_id})
    else:
        circle = await current(user, provision, organization_id)
    first = await db.sprint_day_sessions.find_one({
        "user_id": user["user_id"], "result": "done"})
    prefs = user.get("preferences") or {}
    response = {"circle": None, "members": [], "viewer_id": user["user_id"], "can_match": bool(first),
                "first_done": bool(first), "recap_enabled": prefs.get("circle_recap_enabled", True),
                "share_intentions": prefs.get(INTENTION_SHARE_PREF) is True,
                "notifications": [], "waiting": False}
    lifecycle = await db.circle_notifications.find({
        "recipient_id": user["user_id"], "kind": "membership", "read": False},
        {"_id": 0}).sort("created_at", -1).limit(5).to_list(5)
    response["notifications"] = [{k: n.get(k) for k in ("id", "text", "created_at")} for n in lifecycle]
    if not circle:
        return response
    people = await roster(circle)
    response["circle"] = {k: circle.get(k) for k in (
        "circle_id", "name", "organization_id", "kind", "invite_code")}
    branded = await db.partner_organizations.find_one({"organization_id": circle.get("organization_id")}) if circle.get("organization_id") else None
    response["circle"]["logo_url"] = (branded or {}).get("logo_url")
    response["circle"]["member_count"] = len(people)
    response["waiting"] = len(people) < 2
    slot = circle.get("slot")
    response["circle"]["slot"] = slot if isinstance(slot, str) and SLOT_PATTERN.match(slot) else None
    response["circle"]["week"] = await week_summary(circle, user["user_id"], people)
    cutoff =(now() - timedelta(days=1)).isoformat()
    for person in people:
        sessions = await db.sprint_day_sessions.find({
            "user_id": person["user_id"], "started_at": {"$gte": cutoff}},
            {"_id": 0}).sort("started_at", -1).to_list(20)
        safe = [s for s in sessions if await visible(circle, user["user_id"], s)]
        active = next((s for s in safe if not s.get("result") and
                       stamp(s.get("ends_at")) and stamp(s["ends_at"]) > now() and
                       (s.get("mode") == "solo" or s.get("joined_at"))), None)
        days = await db.sprint_logs.distinct("date", {"user_id": person["user_id"], "completed": True,
            "date": {"$gte": (now() - timedelta(days=90)).date().isoformat()}})
        streak, day = 0, now().date()
        if day.isoformat() not in days:
            day -= timedelta(days=1)
        while day.isoformat() in days:
            streak += 1
            day -= timedelta(days=1)
        share_text = shares_intention_text(person, user["user_id"], circle)
        response["members"].append({
            "user_id": person["user_id"], "name": person.get("name") or "Member",
            "avatar_url": person.get("picture"), "streak": streak,
            "presence": ("recovering" if active.get("focus_completed_at") or
                         (active.get("mode") != "solo" and stamp(active["focus_ends_at"]) <= now())
                         else "focusing") if active else "offline",
            # D3: the session (presence/result) stays visible; only the text is
            # withheld unless this member opted in to sharing it.
            "intentions": [{"session_id": s["id"], **{k: s.get(k) for k in (
                "ordinal", "result", "mode", "started_at")},
                "intention": s.get("intention") if share_text else None,
                "intention_shared": share_text} for s in reversed(safe)]})
    # Cheers: one query for every visible session on the board (no N+1).
    shown = [item for member in response["members"] for item in member["intentions"]]
    counts, mine = {}, set()
    if shown:
        async for row in db.circle_cheers.find(
                {"session_id": {"$in": [item["session_id"] for item in shown]}},
                {"_id": 0, "session_id": 1, "cheerer_id": 1}):
            counts[row["session_id"]] = counts.get(row["session_id"], 0) + 1
            if row.get("cheerer_id") == user["user_id"]:
                mine.add(row["session_id"])
    for item in shown:
        item["cheers"] = counts.get(item["session_id"], 0)
        item["cheered_by_me"] = item["session_id"] in mine
    notes = await db.circle_notifications.find({
        "recipient_id": user["user_id"], "circle_id": circle["circle_id"], "read": False
    }, {"_id": 0}).sort("created_at", -1).limit(30).to_list(30)
    # Recheck sharing after retrieval; an unshare must also hide an old notice.
    for note in notes:
        if note.get("kind") == "membership":
            continue
        session = await db.sprint_day_sessions.find_one({"id": note.get("session_id")})
        if not session or await visible(circle, user["user_id"], session):
            response["notifications"].append({k: note.get(k) for k in ("id", "text", "created_at")})
    return response


async def week_summary(circle, viewer_id, people):
    """Done Sprints since Monday 00:00 UTC across the current roster, as ``viewer_id`` may see them."""
    ids = [p["user_id"] for p in people]
    done, active = 0, set()
    if ids:
        async for session in db.sprint_day_sessions.find({
                "user_id": {"$in": ids}, "result": "done",
                "started_at": {"$gte": week_start().isoformat()}}, {"_id": 0}):
            if await visible(circle, viewer_id, session):
                done += 1
                active.add(session["user_id"])
    return {"sprints_done": done, "members_active": len(active)}


async def match(user, kind, organization_id=None):
    async with mutation_lock():
        org = await organization(user["user_id"], organization_id)
        if org and kind == "circle":
            inactive = await db.circle_memberships.find_one({
                "user_id": user["user_id"], "status": "inactive",
                "circle_id": {"$in": await db.circles.distinct("circle_id", {
                    "organization_id": org["organization_id"], "status": "active", "kind": "circle"})}})
            if inactive:
                await enroll(inactive["circle_id"], user["user_id"], restore=True)
            await ensure_organization(org)
        else:
            existing = await current(user, provision=False, organization_id=organization_id)
            if existing and existing.get("kind", "circle") == kind:
                return
            if not await db.sprint_day_sessions.find_one({"user_id": user["user_id"], "result": "done"}):
                raise HTTPException(409, "Finish a Sprint and mark it Done first.")
            recent = await db.sprint_day_sessions.find_one(
                {"user_id": user["user_id"]}, sort=[("started_at", -1)])
            slot = (recent or {}).get("room_id") or (stamp((recent or {}).get("started_at")) or now()).strftime("%H:%M")
            query = {"layer_managed": True, "status": "active", "kind": kind,
                     "organization_id": org["organization_id"] if org else None}
            candidates = await db.circles.find(query).to_list(500)
            candidates.sort(key=lambda c: (c.get("slot") != slot,
                                           c.get("industry") != user.get("industry", "")))
            target = None
            for candidate in candidates:
                size = await db.circle_memberships.count_documents({
                    "circle_id": candidate["circle_id"], "status": "active"})
                if size < (2 if kind == "partner" else 5):
                    # Require an actually active anchor; no fabricated participants.
                    anchor = await db.circle_memberships.find_one({
                        "circle_id": candidate["circle_id"], "status": "active", "is_anchor": True})
                    active = anchor and await db.sprint_day_sessions.find_one({
                        "user_id": anchor["user_id"], "started_at": {
                            "$gte": (now() - timedelta(days=7)).isoformat(), "$lte": now().isoformat()},
                        "$or": [{"mode": "solo"}, {"joined_at": {"$ne": None}}]})
                    if active:
                        target = candidate
                        break
            if target is None:
                # The requester has completed a Sprint and explicitly opted in.
                # They are the real active anchor while the next person is matched.
                target = await new_circle("circle_" + secrets.token_hex(10),
                    "Accountability partners" if kind == "partner" else "Your Circle",
                    user["user_id"], org["organization_id"] if org else None, kind,
                    slot=slot, industry=user.get("industry", ""),
                    sharing_policy="shared_commitments" if (org or {}).get("group_space_enabled") else "intentions")
            if existing:
                await db.circle_memberships.update_one({
                    "circle_id": existing["circle_id"], "user_id": user["user_id"]},
                    {"$set": {"status": "moved"}})
            await enroll(target["circle_id"], user["user_id"],
                         anchor=target["owner_id"] == user["user_id"], restore=True)
            await db.circle_exposures.update_one({"_id": user["user_id"]}, {"$setOnInsert": {
                "user_id": user["user_id"], "first_joined_at": now().isoformat()}}, upsert=True)


async def post_start(session):
    if session.get("mode") != "solo" and not session.get("joined_at"):
        return
    user = await db.users.find_one({"user_id": session["user_id"]})
    circle = await current(user, provision=False,
        organization_id=session.get("scope") if session.get("scope") not in (None, "public") else None) if user else None
    if not circle:
        return
    for person in await roster(circle):
        uid = person["user_id"]
        if uid == session["user_id"] or not await visible(circle, uid, session):
            continue
        identifier = f"start:{session['id']}:{uid}"
        await db.circle_notifications.update_one({"_id": identifier}, {"$setOnInsert": {
            "id": identifier, "recipient_id": uid, "circle_id": circle["circle_id"],
            "session_id": session["id"], "read": False, "created_at": now().isoformat(),
            "text": f"{first_name(session.get('name'))} started sprint {session['ordinal']}",
        }}, upsert=True)


async def post_done(session):
    """Tell circle-mates who may see ``session`` that it was finished as Done.

    The intention text is appended only when the owner opted in to sharing it
    with that recipient (``shares_intention_text``). Idempotent per recipient.
    """
    if session.get("result") != "done":
        return
    owner = await db.users.find_one({"user_id": session["user_id"]})
    if not owner:
        return
    scope = session.get("scope")
    circle = await current(owner, provision=False,
                           organization_id=scope if scope not in (None, "public") else None)
    if not circle:
        return
    name = first_name(session.get("name") or owner.get("name"))
    intention = (session.get("intention") or "").strip()
    for person in await roster(circle):
        uid = person["user_id"]
        if uid == session["user_id"] or not await visible(circle, uid, session):
            continue
        text = f"{name} finished sprint {session['ordinal']}"
        if intention and shares_intention_text(owner, uid, circle):
            text += f": {intention}"
        identifier = f"done:{session['id']}:{uid}"
        await db.circle_notifications.update_one({"_id": identifier}, {"$setOnInsert": {
            "id": identifier, "recipient_id": uid, "circle_id": circle["circle_id"],
            "session_id": session["id"], "kind": "done", "read": False,
            "created_at": now().isoformat(), "text": text,
        }}, upsert=True)


async def cheer(user, session_id, organization_id=None):
    """One cheer per (session, circle-mate); notifies the owner once."""
    uid = user["user_id"]
    session = await db.sprint_day_sessions.find_one({"id": session_id})
    if not session:
        raise HTTPException(404, "Sprint not found.")
    if session["user_id"] == uid:
        raise HTTPException(400, "You can't cheer your own Sprint.")
    circle = await current(user, provision=False, organization_id=organization_id)
    mates = {p["user_id"] for p in await roster(circle)} if circle else set()
    if (uid not in mates or session["user_id"] not in mates or
            not await visible(circle, uid, session)):
        raise HTTPException(403, "Only your Circle can cheer this Sprint.")
    if session.get("result") != "done":
        raise HTTPException(409, "Cheers are for finished Sprints.")
    try:
        await db.circle_cheers.insert_one({
            "_id": f"{session_id}:{uid}", "session_id": session_id, "cheerer_id": uid,
            "owner_id": session["user_id"], "circle_id": circle["circle_id"],
            "created_at": now().isoformat()})
    except DuplicateKeyError:
        pass  # Already cheered; a repeat is a no-op.
    identifier = f"cheer:{session_id}:{uid}"
    await db.circle_notifications.update_one({"_id": identifier}, {"$setOnInsert": {
        "id": identifier, "recipient_id": session["user_id"], "circle_id": circle["circle_id"],
        "session_id": session_id, "kind": "cheer", "read": False,
        "created_at": now().isoformat(),
        "text": f"{first_name(user.get('name'))} cheered your sprint",
    }}, upsert=True)
    return {"session_id": session_id, "cheered_by_me": True,
            "cheers": await db.circle_cheers.count_documents({"session_id": session_id})}


async def legacy_boundary(request: Request):
    """Legacy endpoints must not bypass the newer Circle privacy/capacity rules."""
    if not request.url.path.startswith("/api/circles"):
        return
    cid = request.path_params.get("circle_id") or request.query_params.get("circle_id")
    code = request.path_params.get("invite_code")
    if not cid and not code and request.method in ("POST", "PUT", "PATCH"):
        try:
            body = await request.json()
            cid = body.get("circle_id") if isinstance(body, dict) else None
        except Exception:
            pass
    query = {"circle_id": cid} if cid else {"invite_code": code} if code else None
    if query and await db.circles.find_one({**query, "layer_managed": True}):
        raise HTTPException(410, "Open your Circle at /circles to continue.")
