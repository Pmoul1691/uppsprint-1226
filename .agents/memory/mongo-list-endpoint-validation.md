---
name: Mongo list endpoints + response_model validation
description: Why list endpoints returning raw Mongo docs under response_model=List[X] are all-or-nothing, and how to harden them.
---

# Mongo list endpoints are all-or-nothing under response_model

A FastAPI route with `response_model=List[X]` over raw Mongo docs fails the
**entire** response (500 ResponseValidationError) if **one** stored doc
violates the schema — common after schema drift / legacy rows where a
non-optional field was written as `null`.

**Why:** one bad legacy row 500'd the whole `/api/commitments` page in prod
even though the DB was healthy — looked like an outage, wasn't.

**How to apply:**
- Validate per-doc in the handler instead of trusting the bulk response_model:
  strip `None`-valued keys so schema defaults apply (recovers legacy nulls;
  Optional fields default to None anyway), build `X(**cleaned)`, append on
  success, `logger.warning`+skip on failure. Genuinely-broken rows (missing a
  required field) are skipped, not fatal.
- Log only field names from `e.errors()[].loc` — NOT `str(e)`, which embeds the
  raw user-entered value (privacy leak). Needs `from pydantic import
  ValidationError` (legacy file is exec'd into server.py's globals, so add the
  import there).
- Many other legacy list endpoints still use the raw all-or-nothing pattern;
  apply the same hardening if they start 500ing on legacy data. NOTE: an audit
  found `response_model=List[X]` is used in exactly ONE place (`/api/commitments`),
  so the all-or-nothing class is essentially limited to it — don't assume others.

## Reusable helper + admin data-health report/repair (added 2026-06-15)
- Per-doc validation now lives in `backend/utils/data_health.py`:
  `validate_docs(model, docs) -> (valid, problems[{id,fields}])` (read path),
  `analyze_doc` (classifies ok / recoverable / broken), `summarize_health`, and a
  one-entry registry `{commitments: Commitment}`. Imported in server.py BEFORE the
  legacy `exec()` so legacy handlers resolve it. `/api/commitments` uses it.
- Admin-gated `GET /api/admin/data-health` (report) + `POST /api/admin/data-health/repair`
  (dry-run unless `apply=true`).
- **Repair-safety rule (the easy-to-get-wrong one):** "strip every null key and
  call it recoverable" is WRONG. A field whose default is a `default_factory`
  (here `id`, `created_at`, `updated_at`) regenerates a NEW value when absent, so
  `$unset`-ing a null one makes every future read fabricate a fresh uuid/"now".
  Only auto-recover null fields with a **static** default — compute via
  `model_fields[f].is_required() is False and .default_factory is None`. Required
  + factory-backed nulls are classified **broken**: reported only, never
  auto-modified or deleted.
- Repair `$unset`s only the offending null fields, guarded by a filter requiring
  each field still `== None` (concurrent edits never clobbered; no-match →
  modified 0). Each run writes a summary to `data_health_audit` (admin email +
  counts + ids, no raw values).
