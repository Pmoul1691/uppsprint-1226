"""
Community interactivity routes:
- Free-form commitment posts to circle feed
- Reactions (emoji) on feed items
- Comments on feed items
- Milestone callouts (auto-generated when streaks/sprint counts cross thresholds)

These routes augment the existing /api/feed endpoints in server_legacy_routes.py
without modifying that monolith. The frontend's LiveCircleFeed component talks
directly to these endpoints.
"""
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone, timedelta
import os
import logging
import uuid
import jwt

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/feed", tags=["community-feed"])

from db import db

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"

# Allowed reactions. Frontend renders the same set.
ALLOWED_REACTIONS = ["fire", "clap", "muscle", "check", "target"]


# ============================================
# Auth helper (mirrors server_legacy_routes.get_user_from_request)
# ============================================
async def _get_user(request: Request) -> dict:
    auth = request.headers.get("Authorization", "")
    token = None
    if auth.startswith("Bearer "):
        token = auth.split(" ", 1)[1].strip()
    if not token:
        token = request.cookies.get("session_token")
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("user_id")
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid session")
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid session")
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


async def _user_circle_ids(user_id: str) -> List[str]:
    memberships = await db.circle_memberships.find(
        {"user_id": user_id, "status": "active"},
        {"_id": 0, "circle_id": 1},
    ).to_list(100)
    return [m["circle_id"] for m in memberships]


async def _ensure_member_of_feed_item(user_id: str, feed_item: dict) -> None:
    membership = await db.circle_memberships.find_one(
        {"circle_id": feed_item["circle_id"], "user_id": user_id, "status": "active"},
        {"_id": 0},
    )
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")


async def _hydrate_reactions_and_comments(user_id: str, feed_items: List[dict]) -> List[dict]:
    """Attach a `reactions` summary {emoji: count}, `my_reactions: [emoji]`, and `comment_count` to each feed item."""
    if not feed_items:
        return feed_items

    feed_ids = [f.get("feed_id") for f in feed_items if f.get("feed_id")]

    # Aggregate reactions by feed_id
    reactions_pipeline = [
        {"$match": {"feed_id": {"$in": feed_ids}}},
        {"$group": {
            "_id": {"feed_id": "$feed_id", "emoji": "$emoji"},
            "count": {"$sum": 1},
        }},
    ]
    rxn_counts = {}  # feed_id -> {emoji: count}
    async for row in db.feed_reactions.aggregate(reactions_pipeline):
        fid = row["_id"]["feed_id"]
        emoji = row["_id"]["emoji"]
        rxn_counts.setdefault(fid, {})[emoji] = row["count"]

    # My reactions
    my_rows = await db.feed_reactions.find(
        {"feed_id": {"$in": feed_ids}, "user_id": user_id},
        {"_id": 0, "feed_id": 1, "emoji": 1},
    ).to_list(2000)
    my_map: Dict[str, List[str]] = {}
    for row in my_rows:
        my_map.setdefault(row["feed_id"], []).append(row["emoji"])

    # Comment counts
    comment_counts_pipeline = [
        {"$match": {"feed_id": {"$in": feed_ids}}},
        {"$group": {"_id": "$feed_id", "count": {"$sum": 1}}},
    ]
    comment_counts: Dict[str, int] = {}
    async for row in db.feed_comments.aggregate(comment_counts_pipeline):
        comment_counts[row["_id"]] = row["count"]

    for f in feed_items:
        fid = f.get("feed_id")
        f["reactions"] = rxn_counts.get(fid, {})
        f["my_reactions"] = my_map.get(fid, [])
        f["comment_count"] = comment_counts.get(fid, 0)
    return feed_items


# ============================================
# REQUEST MODELS
# ============================================
class CommitmentPostBody(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)


class ReactionBody(BaseModel):
    emoji: str  # one of ALLOWED_REACTIONS


class CommentBody(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)


# ============================================
# 1. POST a free-form commitment to user's circle feeds
# ============================================
@router.post("/post")
async def post_commitment_to_feed(body: CommitmentPostBody, request: Request):
    """Post a free-form commitment that fans out to all the user's active circles.
    
    Use this when a user wants to publicly commit to something in front of their Circle
    without it being a full task in their commitment list.
    """
    user = await _get_user(request)
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Commitment text is required")

    circle_ids = await _user_circle_ids(user["user_id"])
    if not circle_ids:
        raise HTTPException(status_code=400, detail="You are not in any circle yet")

    now = datetime.now(timezone.utc).isoformat()
    feed_ids: List[str] = []
    for cid in circle_ids:
        feed_id = f"feed_{uuid.uuid4().hex[:12]}"
        doc = {
            "feed_id": feed_id,
            "circle_id": cid,
            "user_id": user["user_id"],
            "user_name": user.get("name", "Member"),
            "user_picture": user.get("picture"),
            "action": text,
            "action_type": "commitment_post",
            "metadata": {"text": text},
            "created_at": now,
        }
        await db.feed_items.insert_one(doc)
        feed_ids.append(feed_id)

    return {"posted": True, "feed_ids": feed_ids, "fanned_out_to": len(feed_ids)}


# ============================================
# 2. Reactions
# ============================================
@router.post("/{feed_id}/react")
async def toggle_reaction(feed_id: str, body: ReactionBody, request: Request):
    """Toggle a reaction on a feed item. Reacting twice with the same emoji removes it."""
    user = await _get_user(request)
    if body.emoji not in ALLOWED_REACTIONS:
        raise HTTPException(status_code=400, detail=f"Reaction must be one of: {ALLOWED_REACTIONS}")

    feed_item = await db.feed_items.find_one({"feed_id": feed_id}, {"_id": 0})
    if not feed_item:
        raise HTTPException(status_code=404, detail="Feed item not found")
    await _ensure_member_of_feed_item(user["user_id"], feed_item)

    existing = await db.feed_reactions.find_one(
        {"feed_id": feed_id, "user_id": user["user_id"], "emoji": body.emoji},
        {"_id": 0},
    )
    if existing:
        await db.feed_reactions.delete_one(
            {"feed_id": feed_id, "user_id": user["user_id"], "emoji": body.emoji}
        )
        action = "removed"
    else:
        await db.feed_reactions.insert_one({
            "reaction_id": f"rxn_{uuid.uuid4().hex[:12]}",
            "feed_id": feed_id,
            "user_id": user["user_id"],
            "user_name": user.get("name", "Member"),
            "emoji": body.emoji,
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        action = "added"

    # Return updated counts
    counts: Dict[str, int] = {}
    async for row in db.feed_reactions.aggregate([
        {"$match": {"feed_id": feed_id}},
        {"$group": {"_id": "$emoji", "count": {"$sum": 1}}},
    ]):
        counts[row["_id"]] = row["count"]

    my_rows = await db.feed_reactions.find(
        {"feed_id": feed_id, "user_id": user["user_id"]},
        {"_id": 0, "emoji": 1},
    ).to_list(50)

    return {
        "action": action,
        "reactions": counts,
        "my_reactions": [r["emoji"] for r in my_rows],
    }


# ============================================
# 3. Comments
# ============================================
@router.get("/{feed_id}/comments")
async def list_comments(feed_id: str, request: Request, limit: int = 50):
    user = await _get_user(request)
    feed_item = await db.feed_items.find_one({"feed_id": feed_id}, {"_id": 0})
    if not feed_item:
        raise HTTPException(status_code=404, detail="Feed item not found")
    await _ensure_member_of_feed_item(user["user_id"], feed_item)

    comments = await db.feed_comments.find(
        {"feed_id": feed_id}, {"_id": 0}
    ).sort("created_at", 1).limit(max(1, min(limit, 200))).to_list(200)
    return {"comments": comments}


@router.post("/{feed_id}/comments")
async def post_comment(feed_id: str, body: CommentBody, request: Request):
    user = await _get_user(request)
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Comment text is required")

    feed_item = await db.feed_items.find_one({"feed_id": feed_id}, {"_id": 0})
    if not feed_item:
        raise HTTPException(status_code=404, detail="Feed item not found")
    await _ensure_member_of_feed_item(user["user_id"], feed_item)

    comment = {
        "comment_id": f"cmt_{uuid.uuid4().hex[:12]}",
        "feed_id": feed_id,
        "user_id": user["user_id"],
        "user_name": user.get("name", "Member"),
        "user_picture": user.get("picture"),
        "text": text,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.feed_comments.insert_one(comment)
    # MongoDB mutates `comment` by adding `_id`; strip before returning so FastAPI can serialize.
    comment.pop("_id", None)
    return comment


@router.delete("/{feed_id}/comments/{comment_id}")
async def delete_comment(feed_id: str, comment_id: str, request: Request):
    """Soft delete: only the comment author can remove their comment."""
    user = await _get_user(request)
    comment = await db.feed_comments.find_one(
        {"comment_id": comment_id, "feed_id": feed_id}, {"_id": 0}
    )
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    if comment["user_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Not your comment")
    await db.feed_comments.delete_one({"comment_id": comment_id})
    return {"deleted": True}


# ============================================
# 4. Hydrated feed list (with reactions + comment_count), convenience endpoint
# ============================================
@router.get("/hydrated")
async def get_hydrated_user_feed(request: Request, limit: int = 30):
    """Return the user's cross-circle feed enriched with reactions and comment counts.
    Frontend uses this for the LiveCircleFeed component.
    """
    user = await _get_user(request)
    circle_ids = await _user_circle_ids(user["user_id"])
    if not circle_ids:
        return {"items": []}

    items = await db.feed_items.find(
        {"circle_id": {"$in": circle_ids}}, {"_id": 0}
    ).sort("created_at", -1).limit(max(1, min(limit, 100))).to_list(100)

    items = await _hydrate_reactions_and_comments(user["user_id"], items)
    return {"items": items}


@router.get("/hydrated/{circle_id}")
async def get_hydrated_circle_feed(circle_id: str, request: Request, limit: int = 30):
    """Single-circle hydrated feed."""
    user = await _get_user(request)
    membership = await db.circle_memberships.find_one(
        {"circle_id": circle_id, "user_id": user["user_id"], "status": "active"},
        {"_id": 0},
    )
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")

    items = await db.feed_items.find(
        {"circle_id": circle_id}, {"_id": 0}
    ).sort("created_at", -1).limit(max(1, min(limit, 100))).to_list(100)

    items = await _hydrate_reactions_and_comments(user["user_id"], items)
    return {"items": items}


# ============================================
# 5. Milestone helper (callable from outside this router after sprint completion)
# ============================================
MILESTONE_THRESHOLDS = {
    "streak": [3, 7, 14, 30, 60, 100],
    "sprint_count": [10, 25, 50, 100, 250, 500],
}


async def _post_milestone_to_circles(user: dict, kind: str, value: int, label: str) -> None:
    circle_ids = await _user_circle_ids(user["user_id"])
    if not circle_ids:
        return
    now_iso = datetime.now(timezone.utc).isoformat()
    for cid in circle_ids:
        await db.feed_items.insert_one({
            "feed_id": f"feed_{uuid.uuid4().hex[:12]}",
            "circle_id": cid,
            "user_id": user["user_id"],
            "user_name": user.get("name", "Member"),
            "user_picture": user.get("picture"),
            "action": label,
            "action_type": "milestone",
            "metadata": {"milestone_kind": kind, "value": value},
            "created_at": now_iso,
        })


async def check_and_post_milestones(user_id: str) -> List[str]:
    """Inspect a user's recent activity, post milestone feed items for any newly-crossed thresholds.
    Idempotent: tracks crossed thresholds in `user_milestones` collection.
    Returns the list of milestone keys posted in this call.
    """
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        return []

    posted: List[str] = []

    # Streak: count consecutive days with at least one completed sprint, ending today (UTC).
    today = datetime.now(timezone.utc).date()
    streak = 0
    cursor_day = today
    while True:
        day_str = cursor_day.isoformat()
        has_completion = await db.sprint_logs.find_one(
            {"user_id": user_id, "date": day_str, "completed": True},
            {"_id": 0, "log_id": 1},
        )
        if has_completion:
            streak += 1
            cursor_day = cursor_day - timedelta(days=1)
            if streak >= 365:
                break
        else:
            break

    for thr in MILESTONE_THRESHOLDS["streak"]:
        if streak >= thr:
            key = f"streak_{thr}"
            already = await db.user_milestones.find_one(
                {"user_id": user_id, "key": key}, {"_id": 0}
            )
            if not already:
                await db.user_milestones.insert_one({
                    "user_id": user_id,
                    "key": key,
                    "kind": "streak",
                    "value": thr,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                })
                await _post_milestone_to_circles(
                    user, "streak", thr, f"hit a {thr}-day sprint streak"
                )
                posted.append(key)

    # Total sprint count milestones
    sprint_count = await db.sprint_logs.count_documents(
        {"user_id": user_id, "completed": True}
    )
    for thr in MILESTONE_THRESHOLDS["sprint_count"]:
        if sprint_count >= thr:
            key = f"sprints_{thr}"
            already = await db.user_milestones.find_one(
                {"user_id": user_id, "key": key}, {"_id": 0}
            )
            if not already:
                await db.user_milestones.insert_one({
                    "user_id": user_id,
                    "key": key,
                    "kind": "sprint_count",
                    "value": thr,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                })
                await _post_milestone_to_circles(
                    user, "sprint_count", thr, f"completed {thr} total sprints"
                )
                posted.append(key)

    return posted


@router.post("/milestones/check")
async def manual_milestone_check(request: Request):
    """Manually trigger a milestone check. Mostly for tests and admin tooling.
    Auto-invoked from sprint completion routes via check_and_post_milestones.
    """
    user = await _get_user(request)
    posted = await check_and_post_milestones(user["user_id"])
    return {"posted_milestones": posted}
