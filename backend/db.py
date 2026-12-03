"""
Shared MongoDB client.

Every module imports the single ``db`` (and ``client``) from here so the whole
process uses ONE connection pool instead of ~20 independent ones. Bounding the
pool keeps total sockets to MongoDB Atlas well under the tier connection cap,
even when running several uvicorn workers during a traffic spike.
"""
import os
from pathlib import Path
from urllib.parse import urlparse

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

# Load backend/.env without clobbering anything already in the environment
# (mirrors server.py: real env / deployment secrets win over the .env file).
load_dotenv(Path(__file__).parent / ".env", override=False)

# The production Atlas MONGO_URL lives in a GLOBAL Replit Secret so it is never
# committed in plaintext. Global Secrets are injected in development too, so
# WITHOUT this guard the dev server would read/write the PRODUCTION database.
#
# AUTHORITATIVE PROD SIGNAL: REPLIT_DEPLOYMENT only.
#
# We deliberately do NOT treat a local `frontend/build` directory as a prod
# signal for DB-URL choice. That directory can be left behind after a local
# `npm run build` verification, and was the root cause of an incident where the
# dev backend silently connected to Atlas and polluted the live cluster with
# test data (2026-08-06). The frontend/build check is still acceptable for
# *feature gating* (SMS, email, IndexNow — fail-open in dev is fine), but it
# must never drive which database the server talks to.
#
# In prod: REPLIT_DEPLOYMENT is always set by the Replit deployment VM, so
#          the Atlas MONGO_URL secret is used exactly as before.
# In dev:  REPLIT_DEPLOYMENT is never set, so we force the local mongod.
#          The Backend API workflow also hard-pins MONGO_URL=mongodb://127.0.0.1:27017
#          as a belt-and-suspenders guard.
if not os.environ.get("REPLIT_DEPLOYMENT"):
    os.environ["MONGO_URL"] = os.environ.get("DEV_MONGO_URL", "mongodb://127.0.0.1:27017")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ.get("DB_NAME", "ultradia")

# Print which DB this process will use — credentials redacted, so it is safe to
# appear in workflow logs and crash reports. Uses print() rather than the logging
# module because db.py is imported before logging.basicConfig() runs in server.py,
# and INFO messages would be silently dropped by the unconfigured root logger.
def _redact_mongo_url(url: str) -> str:
    """Return host:port only — strip credentials from the URL."""
    try:
        parsed = urlparse(url)
        host = parsed.hostname or "unknown"
        port = f":{parsed.port}" if parsed.port else ""
        return f"{host}{port}"
    except Exception:
        return "<unparseable>"

_DB_TARGET = "PRODUCTION (Atlas)" if os.environ.get("REPLIT_DEPLOYMENT") else "LOCAL (dev mongod)"
print(
    f"[db] MongoDB target: {_DB_TARGET} | host={_redact_mongo_url(MONGO_URL)} | db={DB_NAME}",
    flush=True,
)

# maxPoolSize caps connections-per-process. With N uvicorn workers the ceiling
# is N * maxPoolSize, so keep this modest: the default 25 means 2 workers peak
# at ~50 connections — safe on every Atlas tier (even M0's 500 cap). Override
# with MONGO_MAX_POOL if a bigger DB tier and more workers warrant it.
_MAX_POOL = int(os.environ.get("MONGO_MAX_POOL", "25"))

# Resilience during an Atlas primary outage / failover (ReplicaSetNoPrimary):
#  - serverSelectionTimeoutMS: fail fast instead of hanging on the 30s default.
#    When there is no reachable server for the operation, requests error in ~5s
#    so pages return quickly instead of freezing the whole site.
#  - readPreference=primaryPreferred: normal reads still hit the primary (so
#    read-your-writes consistency is preserved), but if the primary is gone
#    (mid-election / node down) reads transparently fall back to the healthy
#    secondaries, so read-only pages keep loading. Writes still require a
#    primary and will fail fast until one is re-elected.
# Both are env-overridable for ops tuning without a code change.
_SERVER_SELECTION_TIMEOUT_MS = int(os.environ.get("MONGO_SERVER_SELECTION_TIMEOUT_MS", "5000"))
_READ_PREFERENCE = os.environ.get("MONGO_READ_PREFERENCE", "primaryPreferred")

client = AsyncIOMotorClient(
    MONGO_URL,
    maxPoolSize=_MAX_POOL,
    serverSelectionTimeoutMS=_SERVER_SELECTION_TIMEOUT_MS,
    readPreference=_READ_PREFERENCE,
)
db = client[DB_NAME]
