---
name: Sprint stats route
description: Which backend route actually serves /api/sprints/stats and what shape it returns — there are two competing implementations.
---

# /api/sprints/stats is served by the legacy exec'd routes

There are TWO implementations of the sprint-stats endpoint:

- `routes/sprints.py` — returns a `by_day` array. This router is NOT mounted in
  server.py, so it never serves traffic.
- The legacy blob in `server_legacy_routes.py` (loaded via `exec()` from
  server.py) — this is the one actually mounted. It returns
  `{ daily_breakdown: [{ day, sprints, commitments, focusHours }, ...] }`,
  zero-filled for every day in the requested range.

**Why:** This bit a Results fold-in — code that assumed `by_day` (from the
visible, modern-looking routes/sprints.py) would have read undefined. The served
shape is `daily_breakdown`, and `day` is a weekday name string (e.g. "Mon"),
not a date.

**How to apply:** When touching sprint-stats consumers, trust the mounted legacy
shape (`daily_breakdown`). Confirm which router is mounted in server.py before
trusting a route file's response shape — unmounted route files exist.
