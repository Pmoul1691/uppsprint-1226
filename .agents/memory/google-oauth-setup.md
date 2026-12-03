---
name: Google OAuth setup
description: How Ultradia's "Sign in with Google" is wired — own Google Cloud client (not a Replit connector), required secrets, route paths, and per-environment redirect URI registration.
---

# Google OAuth ("Sign in with Google")

Ultradia uses its **own Google Cloud OAuth 2.0 "Web application" client**, NOT a Replit
connector/blueprint. Login is a hand-built flow that creates Ultradia sessions and also
requests Calendar scope (`openid email profile .../auth/calendar`).

**Why not a connector:** swapping to Replit Auth / a Google connector would mean ripping out
the existing custom auth + session + calendar wiring. For a credential fix, plug the user's
own client in instead.

## Requirements to make login work
- Secrets `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` must be set (read via `os.environ` at
  backend module load → **restart Backend API after setting them**). If unset, the auth URL
  has an empty `client_id` and Google returns **`invalid_client`**.
- The **redirect URI is derived per-environment** from forwarded headers as
  `https://<host>/api/auth/google/callback`. Each environment's callback URI must be added to
  the OAuth client's *Authorized redirect URIs* in Google Cloud Console, or you get
  **`redirect_uri_mismatch`**. Dev domain ≠ prod (`https://ultradia.io/...`).

## Route paths (non-obvious)
- Login start: `GET /api/oauth/start/google` (NOT `/api/auth/google/login`).
- Callback: `GET /api/auth/google/callback`.

## Verify quickly
`curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" http://localhost:8000/api/oauth/start/google`
→ expect 307 to `accounts.google.com/...` with a real `client_id=` present.
