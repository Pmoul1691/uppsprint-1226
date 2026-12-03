"""Feature flags for the signed-in member."""
from fastapi import APIRouter, Request

from routes.teams import _get_user
from services.feature_flags import flags_for

router = APIRouter(prefix="/api/me", tags=["features"])


@router.get("/features")
async def my_features(request: Request):
    user = await _get_user(request)
    return {"features": flags_for(user)}
