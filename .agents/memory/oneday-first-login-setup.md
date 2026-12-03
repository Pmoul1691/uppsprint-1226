---
name: OneDay first-login setup
description: Approved direction for helping new OneDay members reach their first focused work session quickly.
---

# OneDay first-login setup

Use a short, conversational setup after OneDay access is activated. Ask what the member wants to move forward now, then how they want to work: join the OneDay Room, start their own room, or work privately. Use the first answer to create or prefill the first Commitment and the second to route directly into the right Sprint flow.

Keep work type or similar profile enrichment optional. Do not ask for information already known or detectable, such as name, email, role, or timezone. Gather additional profile information progressively after the member has completed useful work.

**Why:** The approved experience should get a new member into focused work in under one minute without requiring mentor or admin participation. A conventional profile interview adds friction before value.

**How to apply:** Treat the setup as an activation flow, not a survey. Keep it dismissible, concise, and directly connected to a visible first Commitment and next action.

Setup eligibility belongs on the canonical OneDay membership and is created only with a new student activation. Existing memberships without the marker are returning members and must not be interrupted. Keep any user-level field as a compatibility mirror, not the eligibility source.

**Why:** Membership creation and user-mirror updates are separate writes. A failed mirror write must not silently skip setup, and retries must not reclassify existing students as new.

**How to apply:** Atomically insert the eligibility marker with canonical membership creation. Completion uses a short tokenized lease with stale takeover; direct room creation must persist and reuse its join URL before finalizing so an interrupted retry cannot create another room.

Keep the OneDay and regular UpSprint first-run experiences aligned where their capabilities overlap: name the first Commitment, explain what happens next, choose how to work, and carry that Commitment into the destination. Preserve OneDay-only choices and entitlement rules.

**Why:** Members should not learn two different activation patterns depending on which login page they used.

**How to apply:** When changing first-run language or sequence in either login path, review the other path and keep shared steps and terms consistent without pretending their room options are identical.