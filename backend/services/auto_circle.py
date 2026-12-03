"""
Auto Circle Assignment
Automatically places new users into default circles.
Circles max at 25 members; when full, a new one is created.
"""
import uuid
import secrets
import logging
from datetime import datetime, timezone
from motor.motor_asyncio import AsyncIOMotorDatabase

logger = logging.getLogger(__name__)

DEFAULT_CIRCLE_PREFIX = "New Member Group"
DEFAULT_CIRCLE_MAX = 25
DEFAULT_CIRCLE_TYPE = "accountability"
DEFAULT_CIRCLE_DESCRIPTION = "Welcome to UpSprint.io! This is your accountability circle, a small group of focused executors working alongside you every day."


async def assign_user_to_default_circle(db: AsyncIOMotorDatabase, user_id: str, user_name: str = ""):
    """
    Assign a new user to a default circle.
    Finds the newest default circle with open spots.
    If all are full, creates a new one.
    Returns the circle_id the user was added to.
    """
    try:
        # Check if user is already in a default circle
        existing = await db.circle_memberships.find_one({
            "user_id": user_id,
            "status": "active",
            "is_default_assignment": True
        }, {"_id": 0})
        if existing:
            logger.info(f"User {user_id} already in default circle {existing['circle_id']}")
            return existing["circle_id"]

        # Find default circles with available spots
        default_circles = await db.circles.find(
            {"is_default_circle": True},
            {"_id": 0}
        ).sort("created_at", -1).to_list(length=100)

        target_circle = None

        for circle in default_circles:
            member_count = await db.circle_memberships.count_documents({
                "circle_id": circle["circle_id"],
                "status": "active"
            })
            if member_count < circle.get("max_members", DEFAULT_CIRCLE_MAX):
                target_circle = circle
                break

        # No circle with space found, create a new one
        if not target_circle:
            circle_number = len(default_circles) + 1
            target_circle = await _create_default_circle(db, circle_number)

        # Add user to the circle
        membership = {
            "membership_id": f"mem_{uuid.uuid4().hex[:12]}",
            "circle_id": target_circle["circle_id"],
            "user_id": user_id,
            "role": "member",
            "status": "active",
            "is_default_assignment": True,
            "joined_at": datetime.now(timezone.utc).isoformat()
        }
        await db.circle_memberships.insert_one(membership)

        logger.info(f"User {user_id} auto-assigned to circle {target_circle['circle_id']} ({target_circle['name']})")
        return target_circle["circle_id"]

    except Exception as e:
        logger.error(f"Failed to auto-assign user {user_id} to circle: {e}")
        return None


async def _create_default_circle(db: AsyncIOMotorDatabase, number: int) -> dict:
    """Create a new default circle."""
    circle_id = f"circle_{uuid.uuid4().hex[:12]}"
    invite_code = secrets.token_urlsafe(8)

    circle_doc = {
        "circle_id": circle_id,
        "name": f"{DEFAULT_CIRCLE_PREFIX} #{number}",
        "description": DEFAULT_CIRCLE_DESCRIPTION,
        "owner_id": "system",
        "circle_type": DEFAULT_CIRCLE_TYPE,
        "max_members": DEFAULT_CIRCLE_MAX,
        "is_public": False,
        "is_default_circle": True,
        "invite_code": invite_code,
        "created_at": datetime.now(timezone.utc).isoformat()
    }

    await db.circles.insert_one(circle_doc)
    circle_doc.pop("_id", None)
    logger.info(f"Created default circle: {circle_doc['name']} ({circle_id})")
    return circle_doc
