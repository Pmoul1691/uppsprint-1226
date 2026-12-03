"""
Single-leader election for in-process background loops.

When the API runs under ``uvicorn --workers N`` every worker process runs the
FastAPI startup events, which would start N copies of each background loop
(duplicate notifications, duplicate writes). Because all workers live on the
same VM, a simple advisory file lock (``flock``) is enough to elect exactly one
leader: whichever process grabs the lock runs the loops; the rest stand by.

If the leader process dies, the OS releases the lock automatically and a
standby worker acquires it on its next poll (~60s), so the loops resume without
manual intervention. uvicorn also restarts crashed workers, which then rejoin
the poll.
"""
import asyncio
import fcntl
import logging
import os

logger = logging.getLogger(__name__)

_LOCK_PATH = os.environ.get("BG_LEADER_LOCK", "/tmp/ultradia-bg-leader.lock")
_POLL_SECONDS = 60

# Held for the lifetime of the leader process. Keep a module-level reference so
# the file (and therefore the lock) is never garbage-collected/closed early.
_lock_fh = None


def _try_acquire() -> bool:
    """Attempt to grab the exclusive, non-blocking lock. Returns True if held.

    Any OSError (lock already held by another process, or the lock file can't be
    opened — e.g. /tmp permissions) returns False so the caller simply retries
    on the next poll rather than crashing the election task."""
    global _lock_fh
    try:
        if _lock_fh is None:
            _lock_fh = open(_LOCK_PATH, "w")
        fcntl.flock(_lock_fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


async def run_when_leader(on_elected):
    """Poll for leadership; once this process wins the lock, call ``on_elected``
    exactly once and then hold the lock for the rest of the process lifetime.

    ``on_elected`` is an async callable that starts the background loops (it
    should itself be quick — e.g. spawn tasks — and idempotent).
    """
    while True:
        if _try_acquire():
            logger.info(f"background-loop leader acquired (pid {os.getpid()})")
            try:
                await on_elected()
            except Exception as e:
                logger.warning(f"on_elected failed after acquiring leadership: {e}")
            return
        await asyncio.sleep(_POLL_SECONDS)
