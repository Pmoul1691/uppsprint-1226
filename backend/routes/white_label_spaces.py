"""Platform-only, read-only branded-space inventory."""
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from db import db
from routes import partner_organizations
from services.white_label_spaces import inventory

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/white-label-spaces")
async def white_label_spaces(request: Request):
    await partner_organizations._platform(request)
    return JSONResponse(await inventory(db), headers={"Cache-Control": "no-store"})
