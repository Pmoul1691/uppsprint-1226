---
name: Admin revenue truth
description: Defines how admin reporting separates external revenue, founder payments, beta access, and product access tiers.
---

The admin dashboard must count a user as a paying customer only when there is evidence of a positive Stripe invoice. Pro access, trials, coaching access, complimentary grants, and Stripe IDs alone are not revenue.

Founder-paid Stripe activity is shown separately from external customer revenue. While there are no external paying customers, the business stage is “Pre-revenue,” even if the founder maintains a live paid subscription.

Accounts without verified positive payment evidence are non-paying for reporting. Keep OneDay included access separate from general beta access. Product access tiers remain visible but must not be presented as financial status.

**Why:** Previous tier/status logic overstated paid users and revenue by counting trial and complimentary access as payment.

**How to apply:** Use positive invoice evidence for finance metrics, exclude founder/admin accounts from external MRR and paid conversion, and split non-paying totals into canonical OneDay free membership and general beta without double-counting.

## Signup cohorts

Free-to-Pro reporting uses immutable access recorded at account creation, not the member's current plan. Historical signup access that was never recorded stays unknown. Cohort milestones are independent outcomes, not a required sequence.

**Why:** An upgrade changes the current tier. Inferring signup access from it would remove successful conversions from the Free cohort. Old accounts lack reliable initial-plan evidence, so a speculative backfill would invent conversion history.

**How to apply:** Preserve signup access when billing or membership changes. Count saved completed Sprints and positive invoice evidence, deduplicate members, and keep included access and founder-funded activity separate.

## Invoice delivery and retries

Capture positive invoice evidence independently of account linkage, using provider payment time rather than webhook receipt time. Cached user metrics must be invoice-idempotent and resumable after interrupted writes.

**Why:** Stripe can deliver an invoice before checkout links the customer to a member. Acknowledging that event without recording it loses the payment evidence. Claiming completion before a separate user update also hides failed writes from retries.

**How to apply:** Retain the invoice/customer facts even before user resolution. Apply user counters and their invoice dedupe marker atomically, then mark the ledger application complete only after success.

## Program affiliation

Admin customer-program reporting describes an actual program relationship, not payment or an administrator's virtual access. Inactive canonical OneDay members retain OneDay affiliation with an explicit inactive status.

**Why:** Paying OneDay members must not lose their program identity when access or billing changes. Former members should not silently look like ordinary UpSprint members, and administrative access alone does not make someone a OneDay customer.

**How to apply:** Keep program affiliation, active membership, product access, and financial status separate. Canonical inactive membership overrides stale claims and legacy flags; a virtual administrator is not a customer without an actual affiliation.

## Overview payment metric

“Paid members” in the program Overview means confirmed positive payment history, not a current subscription or recurring revenue. Internal administrator and test accounts are excluded from those member summaries.

**Why:** Someone can have paid before cancelling, while a complimentary member can still have active Pro access. Mixing those facts would make the summaries misleading.

**How to apply:** State the historical payment scope alongside the metric. Keep current subscription and revenue reporting separate, and label administrator exclusions as internal accounts rather than assuming every administrator is a founder.