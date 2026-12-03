---
name: Profile completion prompt and retroactive campaign
description: Product and delivery-safety rules for asking existing and new members to complete basic account information.
---

Profile completion is a universal, non-blocking post-login prompt for members missing first name, last name, time zone, or role/profession. It must remain dismissible and fail open if the profile service is unavailable.

**Why:** UpSprint should gather the minimum context needed to personalize schedules and account language without interrupting a member who came to focus.

**How to apply:** New and existing members use the same completion contract. Email links require normal secure sign-in and then force the prompt; they never authorize profile edits directly.

The initial retroactive email is a one-time campaign, not a reusable bulk-send action. Preview freezes the maximum audience, send rechecks current eligibility, and a stable campaign-plus-email ledger prevents a second draft from contacting the same address again.

**Why:** Draft-level idempotency does not prevent an admin from creating another preview, and a member can complete their profile or become suppressed after preview.

**How to apply:** Exclude unactivated invitation placeholders, explicit user suppression flags, and verified bounce/complaint events. Reserve each eligible recipient before the provider call and never replay a partial batch.