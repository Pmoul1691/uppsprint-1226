---
name: Production deployment & launch (Atlas + Google OAuth)
description: Going-live specifics for Ultradia — cloud DB on Atlas, OAuth redirect registration, Resend transactional email, and Replit-shell testing gotchas.
---

# Production launch specifics

## Database: MongoDB Atlas (cloud), production-scoped only
- Production uses a cloud MongoDB Atlas cluster, NOT the local `mongod`. `MONGO_URL` (+ `DB_NAME=ultradia`, `JWT_SECRET`) are set as **production-scoped** env vars so development keeps using the local mongod from `backend/.env`.
- **Why scoped:** `server.py` does `load_dotenv(..., override=False)`, so Replit-injected (production) env vars win over `backend/.env`; scoping to production keeps dev untouched.

### CRITICAL: `load_dotenv` MUST stay `override=False` (recurring regression)
- The Replit deploy ships a **snapshot of the workspace**, so the gitignored `backend/.env` (which points `MONGO_URL` at the LOCAL dev mongod) **IS present in production** — it is NOT absent there. Any reasoning that "deploys have no .env" is wrong.
- If `load_dotenv` is set to `override=True`, the deploy overwrites the injected Atlas `MONGO_URL` with the `.env` localhost value. The deploy runs no local mongod, so every DB call hangs, the startup hook (`create_db_indexes`) never finishes, port 5000 never opens, and the published site shows a bare **"Internal Server Error"** (healthcheck `/ returned status 500`, "required port was never opened").
- **Symptom signature in deploy logs:** repeated `healthcheck / returned status 500` + `a port configuration was specified but the required port was never opened, expected port 5000`, and you never see `Database indexes created/verified` / `Application startup complete`.
- Dev has **no** injected `MONGO_URL` (it's production-scoped), so `override=False` still loads dev values from `.env`. There is no dev benefit to `override=True`; it only breaks prod. **Do not flip it.**

### Secret posture: owner declined moving/rotating prod secrets (do not re-attempt unprompted)
- `MONGO_URL`/`JWT_SECRET` (production-scoped) and `RESEND_API_KEY` (shared) live as **plaintext in the tracked `.replit`** (and thus in git history). An attempt to move them into encrypted Secrets + rotate — including a dev-side `override=True` gated on `REPLIT_DEPLOYMENT`/`frontend/build` existence — was **explicitly declined by the owner** ("current keys work") and fully reverted to this documented state.
- **Why:** the owner accepts the exposure; the lockdown churns config/logs everyone out (JWT rotation) for a running launch. Don't re-propose relocation unprompted. If ever revisited, the real fix is **rotation** (new Atlas password + new Resend key + new JWT), not mere relocation — relocation alone leaves the old values live in git history.

### Atlas operational gotchas (not derivable from code)
- **Network Access must include `0.0.0.0/0`.** Replit deployments have no single fixed outbound IP, so allowlisting a specific IP is not enough. The IP-list UI lives under **Security → "Database & Network Access"** in the current Atlas console (not a standalone "Network Access" item).
- **`pymongo` `ServerSelectionTimeoutError: TLSV1_ALERT_INTERNAL_ERROR` == the client IP is NOT in the Atlas access list.** It is NOT a TLS/cert problem. Fixing Network Access clears it.
- **`OperationFailure: bad auth`** == wrong DB username or password (handshake/network are fine by then).
- Prefer DB-user passwords with **letters+digits only** to avoid URL-encoding the connection string.

## Google OAuth in production
- Login is a **redirect-based** OAuth flow. `redirect_uri` is built dynamically from `X-Forwarded-Host` / `X-Forwarded-Proto` (defaults to `https`), so behind Replit's proxy it becomes `https://<live-domain>/api/auth/google/callback`.
- **Each live domain must be registered** in the Google Cloud Console OAuth client's *Authorized redirect URIs* as `https://<domain>/api/auth/google/callback`, or login fails with `redirect_uri_mismatch`. This applies separately to the `.replit.app` domain AND any custom (GoDaddy) domain.
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are **global secrets** (present in both dev and production deployments) — no need to re-add them per environment.
- Do NOT hardcode the redirect URL or add fallback redirect URLs in the OAuth route (there's an explicit code comment warning this breaks auth).

## Sprint Rooms: LiveKit Cloud (live video coworking)
- Sprint Rooms / scheduled rooms mint LiveKit access tokens and provision rooms via LiveKit Cloud. Gated by `LIVEKIT_URL` (wss://), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`; if any is missing the join endpoint returns 500 "LiveKit is not configured on the server." (SDK-missing → 503.)
- **No Replit integration/connector exists for LiveKit** — credentials come from a LiveKit Cloud project (free tier; URL on dashboard, key/secret under Settings → Keys). Stored as **global secrets** (work in dev + prod).
- **Why republish matters:** secrets added after a deploy do NOT reach the already-running production deployment until you **republish**. Validate creds end-to-end from the shell with `livekit.api.LiveKitAPI(...).room.list_rooms(...)` (a real Cloud call) — token mint alone only proves key/secret format, not that the URL/project is valid.

## Testing a cloud DB from the Replit shell
- `python3` is NOT on `PATH` in the bash/code_execution sandbox; the interpreter that has the project's `pymongo` is the one in the `uvicorn` script's shebang (a `python-wrapped` nix path). Find it via `head -1 "$(command -v uvicorn)"`.
- `child_process.spawnSync` inside `code_execution` trips "Script execution blocked the event loop" and restarts the notebook — run shell/python tests via the **bash tool** instead.
- **FOOTGUN — the agent's bash/code_execution shell has `MONGO_URL` set to the Atlas (PROD) value**, even though the dev *backend* uses the LOCAL `mongod` (via `backend/.env` + `override=False`). So a standalone test script that reads `os.environ['MONGO_URL']` connects to **production Atlas**, NOT the dev DB the backend reads/writes. Inserts/updates silently land in prod, and a webhook test against the dev backend will look like it "didn't activate" (backend wrote to local mongod, your script read Atlas → 0-match). The `update_one` success log fires unconditionally, so it won't tell you the write missed. To hit the **same** DB as the dev backend, hardcode `mongodb://127.0.0.1:27017` (db `ultradia`). Quick check: `('localhost' in MONGO_URL or '127.0.0.1' in MONGO_URL)` true = local, `MONGO_URL.startswith('mongodb+srv')` true = Atlas/prod. If you accidentally write test docs to Atlas, clean them up.

## Transactional email: Resend
- The app sends transactional email via the **official `resend` Python SDK + a static `RESEND_API_KEY`** (module-level `resend.api_key`), read at import time — so the backend must be **restarted** after the key is set. Default sender is `notifications@ultradia.io`.
- This does NOT use the Replit Resend *connector/proxy* pattern. A Replit Resend connection exists at the account level but is proxy-based (`replit-connectors` SDK) — a paradigm mismatch with the app's SDK code, so it was intentionally not wired; a static key is the lower-risk, code-matching path.
- The owner's Resend account already has **`ultradia.io` verified for sending** (also `thehousingnews.com`, `ultradianpartners.com`), so no DNS work is needed for app email. Validate a key + check domain status with `GET https://api.resend.com/domains` (Bearer auth); send-test with `POST /emails`.
- **Why a shared env var (not production-scoped like the DB):** the same key works in dev and prod, so `RESEND_API_KEY` lives in the `shared` scope. (Contrast: `MONGO_URL`/`DB_NAME`/`JWT_SECRET` are production-scoped because dev uses local mongod.)
