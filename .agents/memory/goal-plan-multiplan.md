---
name: Goal Plan multi-plan invariants
description: Non-obvious concurrency, indexing, and UI-context rules for supporting several active Goal Plans safely.
---

Goal Plans allow up to five non-archived plans per member. Enforce this with deterministic per-member capacity-slot records and Mongo `_id` uniqueness, not a count-then-insert check.

**Why:** Concurrent creates can both pass a count check. Slot records also require the real-plan `plan_id` uniqueness index to be partial, because a normal unique index treats every missing `plan_id` as the same null value.

**How to apply:** Keep capacity records excluded from every plan query, reclaim expired reservations and occupied slots whose plan is no longer active, reserve before inserting a plan, promote after insertion, and release on archive. Any new plan write path must respect this admission contract.

Sprint Plan index migrations are a write-readiness boundary. This includes explicit API mutations, GET-triggered maintenance, and background Calendar top-up work.

**Why:** Objective regeneration stages multiple immutable sets for the same plan and date, so the unique key includes the objective-set identity. Allowing any writer before migration completion can hit the old constraint or create partially migrated state.

**How to apply:** Reads may remain available while migrations are pending, but skip their recovery/cleanup side effects. Every direct or background writer must wait or return without mutation until readiness is true.

The selected Goal Plan is the frontend editing context. Late responses from another plan must never replace it.

**Why:** Members can switch plans or enter “Start another” while create, generate, revise, confirm, hydration, Calendar, or feasibility requests are still in flight.

**How to apply:** Invalidate an operation token on every selection/context change and check it before every response-driven state update, reload, or plan application.