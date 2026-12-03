---
name: DB index creation live path
description: Which startup path actually creates Mongo indexes, and the misleadingly-named dead module that does not.
---

# Mongo index creation: the live path vs the trap

The ONLY index-creation code that runs is `server.py::create_db_indexes()`, an
`@app.on_event("startup")` hook. Add or change indexes there.

`backend/utils/db_indexes.py` used to sit here as a trap — a dead, never-imported
module whose name implied it was the index module; it has since been deleted in a
code-bloat cleanup. The live path remains `server.py::create_db_indexes()`.

**Why:** the verified-student anti-replay unique index
(`users.student_verification.verification_id`, unique + partial
`{$exists: true}`) was defined only in `utils/db_indexes.py`, so it was never
actually created, and the `DuplicateKeyError` anti-replay branch in
`routes/student_verification.py` POST `/confirm` was dead until the index was
also added to `server.py::create_db_indexes()`.

**How to apply:** when adding/altering a Mongo index, edit
`server.py::create_db_indexes()` — it is now the only index path. It uses an
`_idx()`-style wrapper that swallows creation errors, so a failed index shows up
only as a debug/warning log, not an exception.
