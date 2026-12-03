---
name: Dev DB routing — shell scripts vs running backend
description: Why a script run from the bash shell can write to a DIFFERENT (Atlas/shared) Mongo than the dev backend reads, and how to avoid polluting prod.
---

# Dev DB routing: shell ≠ backend (and may be Atlas/prod)

Running a one-off script from the bash shell (e.g. `python scripts/seed_*.py`) does
**not** necessarily hit the same Mongo database the dev backend serves from.

Observed (2026-06-15):
- `backend/.env` has `MONGO_URL` pointing at LOCAL `127.0.0.1:27017` and `DB_NAME=ultradia`.
- The running uvicorn **backend process** env (`/proc/<pid>/environ`) has `MONGO_URL` pointing at an **Atlas (`mongodb+srv`/`mongodb.net`) cluster** — i.e. the Replit Secret overrides `.env` in the workflow. The dev API was reading an (empty) Atlas `ultradia`, returning `[]`.
- A script run from the **bash shell** resolved `MONGO_URL` to yet another Atlas value (the Replit-injected secret), NOT `.env`'s local URL — because `python-dotenv` `load_dotenv()` defaults to `override=False`, so any already-set process/shell env var wins over `.env`.
- Net: seed/cleanup run from the shell wrote/deleted in an Atlas DB that the local mongod and (apparently) the dev API were not the same as. The local `ultradia` had 0 testimonials the whole time.

**Why it matters:** writes from shell scripts in dev can silently land in a shared/production Atlas database. A seed of "placeholder" data can therefore pollute prod; a delete can remove prod data.

**How to apply:**
- Before any shell DB write, confirm the target: `tr '\0' '\n' < /proc/$(pgrep -f 'uvicorn server:app'|head -1)/environ | grep -cE '^MONGO_URL=.*(mongodb\.net|mongodb\+srv)'` (1 ⇒ backend on Atlas). Check the shell's own resolution too (`load_dotenv(override=False)` keeps shell value).
- To force LOCAL: `load_dotenv('.env', override=True)` or explicitly pass the local URL; or unset the injected `MONGO_URL` for that invocation.
- `mongosh` is NOT installed — only the legacy `mongo` shell (`mongo --quiet --port 27017 <db> --eval "..."`).
- Treat dev DB writes as potentially-prod until proven local. Testimonials live in the `testimonials` collection; public `/api/testimonials` returns featured only (cap 6). The landing renders them only when non-empty (admin-curated via /admin) — do NOT seed fake ones into a shared DB to "demo" it.
