---
name: Admin access switches
description: Safety invariants for changing Admin, Coaching Client, and complimentary permanent Pro access.
---

Admin access controls must send the desired enabled state rather than a blind toggle,
and must use a per-user compare-and-set revision.

**Why:** Browser retries and double-clicks can otherwise reverse a privilege or send
duplicate activation emails. Concurrent changes to different privileges must report
a conflict instead of silently losing one update.

**How to apply:** Disable a switch while its request is pending. Activation emails use
one persisted event ID as the provider idempotency key; retry the same enabled request
with that event when delivery fails.

Coaching Client and complimentary permanent Pro are access overlays, not substitutes
for paid billing.

**Why:** Coaching has multiple legacy active markers, and permanent access has both
current and legacy markers. Overwriting billing can downgrade paid members or leave
revoked complimentary access active.

**How to apply:** Evaluate every legacy active marker. Snapshot and restore non-Stripe
subscription state for complimentary access, clear all coaching-active predicates on
revocation, preserve independently paid access, and reject complimentary Pro grants
for Stripe-linked accounts until their billing is resolved.