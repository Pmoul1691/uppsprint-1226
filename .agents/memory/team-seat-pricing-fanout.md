---
name: Team/org seat pricing fan-out
description: Where the volume-tier per-seat price lives, and the hidden duplicate that silently drifts on a price change.
---

# Team/org seat pricing fan-out

When adding a volume discount, replace the immutable Stripe Price and transfer its checkout lookup key. Do not bulk-migrate existing subscriptions without separate approval. Monthly-only requests leave annual rates unchanged.

**Why:** A new advertised price must not silently rewrite existing billing agreements or invent an unapproved annual discount.

**How to apply:** Update live checkout pricing and application quotes together; leave historical Stripe Prices available to subscriptions that already reference them.

## Fifty-member offer

The user confirmed the offer as a minimum of 50 paid seats at $10 per month,
totaling $500 monthly, or $6,000 paid annually for those 50 seats. Additional
seats use the same $10 monthly or $120 annual per-seat rate.

**Why:** The user emphasized the organization's minimum purchase, not just a
per-person advertised price.

**How to apply:** Explain the 50-seat threshold and total organization charge
together. Annual payment at this tier changes payment timing, not total yearly
cost. Preserve lower-seat pricing and do not migrate existing subscriptions
without separate approval.

Changing the team/organization volume-tier per-seat price is NOT a single-file
edit. The charged amount has a real source of truth, but several display copies
duplicate the tier table by hand and drift.

**Source of truth (charged):** `backend/routes/teams.py` —
`per_seat_monthly_cents()` + `per_seat_annual_cents()` (+ `_volume_label()`).
Both initial checkout and the seat-expansion/proration path go through these, so
fixing them fixes what Stripe actually charges. Backend pricing boundaries are
covered by `backend/tests/test_teams.py` — update its asserts in lockstep.

**Display copies that must be hand-synced (none read the backend):**
- `frontend/src/components/ultradia/PricingPage.jsx` — teams + organizations
  cards and the bottom summary line.
- `frontend/src/components/ultradia/TeamsCheckoutModal.jsx` — "add N more seats
  to unlock $X" upsell hints.
- `frontend/src/components/ultradia/TeamDashboardPage.jsx` — `ExpandSeatsModal`
  hardcodes its OWN tier table + threshold for the "per seat after expansion"
  estimate (the dashboard header itself is fine — it shows the dynamic
  `team.per_seat_cents`).

**Why this bites:** the `ExpandSeatsModal` table had already drifted to values
that matched NO contract (and used a wrong tier-2 boundary), so grepping for the
*current/old* price strings does NOT surface it. You must know it exists.

**How to apply:** on any seat-price change, grep `per_seat`, "per seat", and the
literal tier dollar amounts, but ALSO open `ExpandSeatsModal` directly. Keep its
threshold at `>= 10` for tier 2 / `>= 26` for tier 3 and make estimates
billing-period aware (monthly vs annual), mirroring the backend functions.
