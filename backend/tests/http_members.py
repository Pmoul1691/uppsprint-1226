"""Disposable authenticated members for local HTTP regression tests."""
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt


class LocalMembers:
    def __init__(self, database):
        if not database.name.startswith("ultradia_test_"):
            raise ValueError("Test members require the disposable harness database.")
        self.database = database
        self.user_ids = []

    def create(self, *, user_id=None, email=None, session_token=None, **values):
        user_id = user_id or f"http_member_{uuid4().hex}"
        now = datetime.now(timezone.utc)
        member = {
            "user_id": user_id,
            "email": email or f"{user_id}@example.com",
            "name": "Local test member",
            "auth_type": "google",
            "subscription_tier": "pro",
            "subscription_status": "active",
            "created_at": now.isoformat(),
            "timezone": "UTC",
            **values,
        }
        if self.database.users.find_one({"user_id": user_id}):
            raise ValueError("A test fixture must not replace an existing member.")
        self.database.users.insert_one(dict(member))
        self.user_ids.append(user_id)
        token = session_token or jwt.encode(
            {
                "user_id": user_id, "email": member["email"],
                "exp": now + timedelta(hours=1),
            },
            os.environ["JWT_SECRET"],
            algorithm="HS256",
        )
        self.database.user_sessions.insert_one({
            "user_id": user_id, "session_token": token,
            "expires_at": now + timedelta(hours=1), "created_at": now,
        })
        return {
            **member,
            "session_token": token,
            "token": token,
            "headers": {"Authorization": f"Bearer {token}"},
        }

    def cleanup(self):
        if not self.user_ids:
            return
        owners = [
            {key: {"$in": self.user_ids}}
            for key in ("user_id", "owner_id", "owner_user_id", "host_user_id", "created_by")
        ]
        for name in self.database.list_collection_names():
            if not name.startswith("system."):
                self.database[name].delete_many({"$or": owners})
