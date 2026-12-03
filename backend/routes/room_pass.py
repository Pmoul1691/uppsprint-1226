"""Free weekly Room pass status."""
from fastapi import APIRouter, Request

from db import db
from routes.teams import _get_user
from services import room_pass

router = APIRouter(prefix="/api/room-pass", tags=["room-pass"])


@router.get("")
async def get_room_pass(request: Request):
    user = await _get_user(request)
    return await room_pass.status(user, db)
