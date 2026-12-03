"""Team invitations store digests only; delivery tokens exist only in memory."""
import hashlib
import uuid


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def new_invite_fields() -> dict:
    return {"invite_id": uuid.uuid4().hex}


async def find_invite(collection, token: str):
    digest = token_hash(token)
    invite = await collection.find_one({"token_hash": digest}, {"_id": 0})
    if invite:
        return invite
    # Upgrade an old link without breaking its recipient's existing email.
    return await collection.find_one_and_update(
        {"token": token},
        {"$set": {"token_hash": digest}, "$unset": {"token": ""}},
        projection={"_id": 0, "token": 0},
        return_document=True,
    )


async def migrate_invite_tokens(db):
    async for invite in db.team_invites.find({"token": {"$exists": True}}):
        await db.team_invites.update_one(
            {"_id": invite["_id"], "token": invite["token"]},
            {"$set": {"token_hash": token_hash(invite["token"]),
                      "invite_id": invite.get("invite_id") or uuid.uuid4().hex},
             "$unset": {"token": ""}},
        )
    await db.team_invites.create_index("token_hash", unique=True, sparse=True)
