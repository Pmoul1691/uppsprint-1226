---
name: Commitment data shapes + unified Add-Commitment modal
description: Two coexisting commitment object shapes and the single rich modal now used to create them on both Focus and Commitments surfaces.
---

# Add-Commitment UI is unified on the rich modal

There is ONE rich add-commitment popup, `components/focus/AddCommitmentModal.jsx`. It is
used by BOTH the Focus tab (via `useFocusState.handleAddCommitment`) and the Commitments
tab (`CommitmentsPage` inside `components/AppShell.jsx`, which got its own faithful copy of
the handler/state). The Commitments tab previously had a separate, simpler inline form that
only did local `setState` (no POST) — that drift is what made desktop look different from
mobile and silently dropped persistence.

**Why:** user reported the "Add a Commitment" popup differed mobile (Focus) vs desktop
(Commitments) and preferred the rich one.

**How to apply:** if you change the add-commitment flow, change it in BOTH
`useFocusState.handleAddCommitment` and `AppShell.CommitmentsPage.handleAddCommitment`
(they are duplicated, currently aligned; Focus also clears AI state + tracks analytics).
Consider extracting a shared builder/post helper if you touch this again.

# Commitments exist in TWO shapes — display code must handle both

- **Legacy ledger shape:** `priority` is `"High"/"Med"/"Low"`, deadline shown via a `due`
  string field.
- **Focus-shaped (from the rich modal):** `priority` is `"peak"/"high"/"medium"/"low"`,
  deadline is an ISO `deadline` field (no `due`), plus `category`, `sprintSlot`,
  `cognitiveLoad` ("high"/"moderate"), `estimatedMins`, `recurrence`.

The Commitments-tab list renderer `CommitmentLedger` (in `AppShell.jsx`) was written for the
legacy shape: `priorityStyles[item.priority]` (keyed High/Med/Low) and `{item.due}`. Feeding
it Focus-shaped items yields an unstyled lowercase priority pill and an empty due pill. It now
normalizes via `priorityMeta(priority)` (case-insensitive, peak→High style) and
`dueLabel(item)` (falls back to `deadline`, only renders when present).

**Why:** unifying the add flow made the Commitments tab itself produce Focus-shaped items,
exposing pre-existing drift that already affected Focus-created commitments shown in this view.

**How to apply:** any component that renders a commitment (badges, pills, filters) must accept
BOTH shapes — never assume `due` exists or that `priority` is capitalized.

# Ledger grouping + display rules (durable decisions)

**Rule:** the Ledger groups by the CANONICAL six sprints, never the member's
truncated personal schedule. **Why:** the personal schedule hook is cut to the
selected sprint count, so grouping on it silently hides commitments routed to
later sprints on reduced day shapes. Slot fields come in both camelCase and
snake_case; unrouted items go to "Unassigned" (never default a missing slot to 1).

**Rule:** `[Ultradia]` prefixes are stripped at display time only, never in
stored data. **Why:** the Google sync round-trip matches on them.

**Rule:** shared Add-modal coaching content (icons, questions, milestone
message) lives in one constants module consumed by BOTH duplicated add
handlers — any milestone/side-effect must be added to both in lockstep.
