---
name: My Plan faithful template kinds
description: How the deterministic "My Plan" (operating plans) faithful kinds (RE/FA/SB/…) share one engine contract + one frontend view; what must stay in lockstep.
---

# "My Plan" faithful plan kinds

The in-app "My Plan" feature reverse-engineers an income goal into a daily core
action. Two distinct paths live behind a `plan_kind` seam:

- **generic** — ONE Claude call scaffolds an arbitrary-industry funnel, then
  deterministic recompute. Untouched by faithful work; don't disturb it.
- **faithful** — deterministic engines that reproduce an authoritative xlsx
  business-plan template EXACTLY (no AI). Kinds so far: `real_estate`,
  `financial_advisor`, `small_business`.

## The seam: one shared contract, one shared view

Every faithful engine emits an IDENTICAL generic payload shape (built via the
shared primitives/builders in `services/operating_plan_common.py`):
`headline_stat`, `autopilot_label`, `daily_action{label,category,units_per_day,
minutes_per_unit,minutes_per_day,revenue_per_unit,extra_metrics:[{label,value,
format}]}`, `reality_check{supports,verdict,metrics:[{label,value,format}]}`,
`summary_groups:[{title,rows:[{label,value,format,strong}]}]`, `input_groups`,
`commitments{daily,weekly,monthly,quarterly:[{label,value,kind}]}`. `format` is
`"money"|"count"`; commitment `kind` is `"text"|"count"|"money"`.

The frontend renders ALL faithful kinds from ONE data-driven component
(`OperatingPlanTemplate.jsx`) — there is no per-kind view. If a new engine
diverges from this shape (omits a key, uses a new `format`/`kind` value the view
doesn't handle), the shared view silently mis-renders.

**Why:** adding a 3rd/4th hardcoded view per kind doesn't scale and drifts. The
contract is the integration point; keep engines emitting it verbatim.
**How to apply:** when adding a faithful kind, diff its compute() output against an
existing kind's keys; if you introduce a new value format, teach the renderer
about it (e.g. money-format commitments needed `fmtMoney`, not `fmtCount`).

## Lockstep surfaces (no single chokepoint)

- Backend registry: `routes/operating_plans.py` → `FAITHFUL_ENGINES` (kind →
  default/validate/compute/def_industry/def_role) drives generate, recompute,
  `_with_fresh_targets`, `_build_plan_doc`. Add a kind here = full dispatch.
- Auto-detect: `_KIND_KEYWORDS` (backend) + `KIND_KEYWORDS` (frontend) must match.
  Some kinds are intentionally NOT auto-detected (small_business is too generic —
  it would hijack the AI path), so they're selectable ONLY via explicit template.
- Frontend set: `FAITHFUL_KINDS` in `OperatingPlansPage.jsx` gates the intake
  selector, the cadence-hide, regenerate-confirm copy, helper copy, adoptPlan
  mapping, and the render branch. Keep it == backend `FAITHFUL_ENGINES` keys.
- `income_goal` is authoritative on the request body for faithful kinds (it
  overrides any goal inside the posted model); SB treats `income_goal` as a
  revenue goal, not take-home.

## Verifying faithfulness

Engines have hand-verified pytest suites (`tests/test_operating_plan_*.py`) that
pin the exact template numbers. Beyond unit tests, an in-process ASGI smoke
(httpx `ASGITransport(app)`) exercising generate→recompute→current→delete for all
kinds catches route/registry wiring regressions the unit tests can't. Auth for the
smoke: seed a throwaway user with stored `is_admin: True` (bypasses cohort gating
in `_enabled_for`) and mint a JWT with `JWT_SECRET`. See the
verification-build hazard in dev-vs-prod-signal.md before running anything that
re-imports the backend.
