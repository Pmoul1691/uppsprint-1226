---
name: Commitment duplicate pile-up (two spawners)
description: Why identical open commitments multiply daily and the guards that stop it
---

Identical open commitments pile up because "Today's Commitments" shows ALL open rows (by design) and TWO systems spawn a fresh same-title row daily:

1. **Google "repeat" tasks** — each occurrence is a brand-NEW Google task id, so id-based linking can't dedupe them; every uncompleted occurrence imported as its own open commitment (real incident: 21 open copies). Guard: reconcile step-2 import skip — never create a second OPEN `imported_from_google` copy of an identical (lowercased) title in the synced list. **Prevention only**: never auto-complete or delete same-title rows — title match doesn't prove same recurrence series (Google Tasks API exposes NO recurrence metadata), and auto-completions pollute completion stats/`completed_24h`.
2. **"My Plan" daily seeder** — seeds the plan's core action every morning; `_retire_stale_seeds` (operating_plan_daily.py) now deletes still-open `source=operating_plan` rows from previous days for that plan before seeding, with best-effort Google delete-push (marker reconcile finishes orphans).

**Why deletion is OK for seeds but not imports:** seeds are machine-generated copies with clear provenance (plan_id + scheduled_date); imports may be real user tasks.

**Cleanup gotcha:** deleting a local imported row while its Google task survives ⇒ reconcile re-imports it (imported tasks carry no notes marker). One-time cleanups must delete the Google task too (push "delete") before the local row.

**Prod script access:** dev `db.py` forces local mongod; run one-off prod scripts with `REPLIT_DEPLOYMENT=1` so MONGO_URL stays Atlas. Fire-and-forget pushes need `await asyncio.gather(*_bg_pushes)` before script exit.

**One-time cleanup (2026-08-06):** reusable dry-run-first script `backend/scripts/dedupe_open_commitments.py` (--prod --yes to write; backs up deletions to `commitments_dedupe_backup` before delete; Google-linked surplus deleted remotely first or skipped). Prod pile-up had largely self-healed via the guards; only one duplicate remained and was removed.
