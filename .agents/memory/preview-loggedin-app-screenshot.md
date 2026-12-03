---
name: Screenshotting the logged-in app (preview/dev)
description: How to capture the logged-in SPA in the Replit preview and handle the current first-run activation gate.
---

# Screenshotting the logged-in app

Google login fails inside the Replit preview iframe (Google refuses iframes; the rotating dev URL is usually not a registered redirect_uri). To get a logged-in screenshot, use the magic-link endpoint `GET /api/auth/magic-link/{magic_token}` (server_legacy_routes.py): mint a `{magic:True, user_id, exp}` JWT signed with `JWT_SECRET` (HS256, read from env, never print it) and screenshot that path. It drops a real 7-day JWT into localStorage and redirects to `/app`.

The current FirstRunFlow is shown for a new solo member with zero completed
sprints after they choose to start a sprint. For a clean dashboard screenshot,
use an account with a completed sprint, or set the session-scoped
`ultradia-first-run-launched` flag in a temporary same-origin bridge before
loading `/home`.
