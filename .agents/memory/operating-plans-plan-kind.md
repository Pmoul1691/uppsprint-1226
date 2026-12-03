---
name: Operating Plans (My Plan) plan_kind seam
description: How the "My Plan" feature branches deterministic real-estate vs AI-generic, and the two cross-cutting invariants that silently break if ignored.
---

# "My Plan" plan_kind seam

The in-app "My Plan" reverse-engineering calculator supports multiple plan kinds
behind a `plan_kind` field on each plan doc (default `"generic"` for back-compat).

- `real_estate` => **deterministic** faithful template, NO Claude
  (`services/operating_plan_realestate.py`: default/validate/compute). Generate and
  recompute branch on it in `routes/operating_plans.py`.
- `generic`/unset => the single-Claude-call funnel (`generate_model` / `compute_targets`).

## Invariant 1 — the daily seeder is plan_kind-agnostic
`services/operating_plan_daily.py` consumes ONLY `targets.daily_action`
(`label`, `category`, `minutes_per_day`, `units_per_day`, `minutes_per_unit`).
**Why:** it never looks at the model or plan_kind. **How to apply:** any new
plan_kind MUST emit that exact `daily_action` shape or daily seeding silently
no-ops/breaks — there is no other contract between the engine and the seeder.

## Invariant 2 — two separate income_goal states on the frontend
`OperatingPlansPage.jsx` keeps `form.income_goal` (intake + regenerate body) and
`inputs.income_goal` (live editing of the active plan) as SEPARATE state.
**Why:** regenerate/generate read `form.income_goal`, but the active-plan goal
editor writes `inputs.income_goal`. Editing the active goal must mirror back into
`form` (done inside `patchInputs`) or "regenerate / reset to template" silently
uses the pre-edit goal. **How to apply:** keep the mirror whenever you touch the
goal-editing or regenerate paths.

## Editing/recompute contract (RE view)
`OperatingPlanRealEstate.jsx` -> parent: income goal via `patchInputs` (backend
treats `body.income_goal` as authoritative); all other RE fields via `patchModel`.
Percentages are stored as fractions; the UI multiplies by 100 for display and
divides on edit. `daily_action` = "Live Flow contacts" = MAX(required, delivers),
so raising deal economics (e.g. avg_sales_price) can leave `units_per_day` pinned
at the `delivers` floor even though transaction count drops — not a bug.

## Cadence ladder invariant (generic engine)
`_rollup` monthly/quarterly are CLAMPED (`max(annual/12, weekly)`, `max(annual/4, monthly)`)
so daily ≤ weekly ≤ monthly ≤ quarterly ≤ annual always holds — short working years
(<12 wks) otherwise render weekly > monthly ("impossible math" user report, 2026-07-08).
**Why:** redefining monthly/quarterly as working-calendar fractions would change every
normal plan's numbers; the clamp is a no-op for wpy ≥ 12. Accepted wrinkle: when clamped,
buckets stop being additive (monthly×12 > annual) — they mean "target in any month
containing working weeks"; footnote in the generic view explains it. Frontend warns
(not caps) when daily_action.minutes_per_day > 720. Tests: test_operating_plan_math.py
pins monotonicity + normal-case-unchanged. Daily seeder already caps at 480 min/day.

## Hours-per-workday input (2026-07-08)
- Generic engine has a third capacity input: `hours_per_day` (default 8, clamp 1-16, float). Stored in `source`, echoed in `targets`, passed through _norm_inputs (now returns FOUR values — any new caller must unpack 4).
- It does NOT change funnel arithmetic — it is only the workday-capacity denominator: the frontend workload warning triggers at `minutes_per_day > hours_per_day*60` (was hardcoded 720). Plans needing 8-12h/day now warn where they previously didn't (intentional).
- Legacy plans lack `source.hours_per_day`; every read path defaults it to 8 (`src.get(...,8)` backend, `|| 8` frontend). Faithful kinds ignore it (their compute takes no capacity inputs) but harmlessly store it.
- Daily seeder MAX_MINUTES=480 coincidentally equals the 8h default; it does not read hours_per_day.
- Frontend bounded-input normalize rounds to integers, so fractional workdays (7.5h) aren't enterable from the UI even though the backend accepts floats.

## Multi-plan support (2026-08-07)
- Users can run up to 5 ACTIVE plans at once. GET /list is the multi-plan read; /current stays for legacy (newest active). recompute/settings take optional plan_id; generate takes replace_plan_id (regenerate archives ONLY that plan). **Why:** members run multiple businesses/roles.
- Daily seeder loops ALL active plans; per-plan dedupe kind is `daily_seed:{plan_id}` with a legacy bare-`daily_seed` compat check honored only for the newest plan (prevents a double calendar block on migration day). Calendar blocks for multiple plans stagger across successive sprint windows (window_offset skip).
- Projects grouping layer: db.projects + optional commitments.project_id (routes/projects.py — has its OWN JWT auth helper because server_legacy_routes is exec-only and cannot be imported). PUT /commitments explicitly supports clearing project_id via model_fields_set + $unset (the generic None-filter would eat it).
