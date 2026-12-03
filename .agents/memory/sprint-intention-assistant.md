---
name: Sprint intention assistant (Focus-page AI coach)
description: POST /api/focus/suggest-intention contract — id-must-exist validation, honest 503, and how the frontend start path keeps the commitment id.
---

# Sprint intention assistant

`POST /api/focus/suggest-intention` (routes/focus_ai.py + services/
sprint_intention.py): one Claude call picks the open commitment most worth the
next sprint and sharpens it into a concrete intention.

- **Contract:** `commitment_id` returned by the model MUST exist in the user's
  open list — `parse_and_validate` rejects invented/null ids and the route 503s
  (never fabricates). Zero open commitments → `{"suggestion": null}` (200), so
  the UI distinguishes "nothing to suggest" from "coach down".
- **Why:** an invented id would silently start a sprint against nothing or PUT
  to a phantom commitment; honest failure beats a made-up suggestion.
- **Frontend start path:** `startCoachSuggestion` (useFocusState.js) keeps the
  MATCHED commitment's id (so the existing start path still marks it
  in_progress) but swaps the title for the sharpened intention. If the local
  commitment is stale/gone it falls back to `{id: null}` — safe because
  `handleSprintStart` guards the PUT on `task.id`.
- Commitments come in two shapes (see commitment-shapes-and-add-modal.md);
  `normalize_commitment` flattens both for the prompt, ISO `deadline` wins over
  fuzzy legacy `due`.
- Rhythm context comes from services/rhythm_stats.py (best/worst 3h windows,
  MIN_SAMPLE=10; worst suppressed when overall rate ≥ 0.8). It degrades to
  "not enough history" — never blocks the suggestion.
