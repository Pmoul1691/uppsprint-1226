---
name: OneDay cohort access and assignment imports
description: Product and safety boundaries for OneDay membership, private rooms, and AI-assisted assignment importing.
---

# OneDay cohort access

OneDay membership is a durable cohort entitlement, separate from Team/organization membership and billing. Non-paying members receive permanent complimentary Pro. Existing Stripe subscribers keep their paid subscription unchanged while gaining OneDay cohort access.

**Why:** OneDay participation must unlock cohort experiences without changing organization relationships or letting a promo overwrite Stripe-authoritative billing.

**How to apply:** Gate OneDay experiences on the dedicated cohort entitlement. Enforce private-room listing and joining on the server. Do not infer access from a frontend label or URL.

# Open OneDay entry and one member experience

Anyone who signs in through OneDay can receive free OneDay member access. No
signup or access code is required, including for someone with a forwarded link.
Keep normal Google/email sign-in so each person's work stays attached to them.
Hide mentor/admin functions and entry points in the OneDay experience; everyone
uses the member workspace.

**Why:** the user said codes are friction, asked to hide mentor/admin functions
and sign-ins so everyone can work together, and explicitly approved open OneDay
access.

**How to apply:** grant only ordinary member access, not staff privileges. Keep
existing staff permissions protected behind the scenes, preserve paid billing,
and do not reactivate revoked canonical membership. Legacy staff/code mechanics
are not the public signup journey.

# OneDay access labels

OneDay member-facing plan labels must distinguish effective Pro access from personal billing. An active Free-tier account can have complimentary Pro through OneDay. Active status alone is not evidence of a paid subscription.

**Why:** OneDay enrollment preserves the existing billing fields, and Free accounts already have active status. Inferring payment from that status mislabels complimentary members.

**How to apply:** Use effective entitlements for feature access and verified personal subscription evidence for paid labels. An expired trial remains a trial transition, not permanent complimentary access.

# OneDay co-brand ownership

OneDay-facing surfaces must present the product as **UpSprint for OneDay**: the coral UpSprint mark and name lead, followed by “for” and the OneDay logo. Never imply that the experience is an official standalone OneDay property.

**Why:** This is an UpSprint offering created for the OneDay community, not an official OneDay website.

**How to apply:** Keep the co-brand lockup and “UpSprint for OneDay” wording consistent across landing, authentication, invitation, community, header, and footer surfaces.

# OneDay roles and community reporting

OneDay has cohort-specific student, mentor, and administrator capabilities that never confer global UpSprint admin rights. The current role model stores mentors as admin plus mentor staff role, but older canonical and legacy records may store the role directly as mentor. Both shapes must resolve to the same mentor capability, and every privileged route must still distinguish mentor capability from true OneDay administration. Any canonical membership record is authoritative, including inactive status, and a reusable promo code must never reactivate it.

**Why:** Mentors need to support assigned students without gaining cohort, roster, assignment, or invitation control. Students should see shared momentum without being individually exposed or ranked.

**How to apply:** Normalize direct mentor roles to admin plus mentor staff role at the membership boundary and in any database query that validates a mentor. Return aggregate community activity to every active member with no names, emails, or user IDs. Limit mentor reads to cohort-scoped assignments. Keep cohort operations and invitations admin-only, and expose explicit mentor/admin capability flags in auth responses.

# Mentor support and student progress

Help requests are student-controlled: students create and close their own requests, while assigned mentors may respond and change status. Student progress reports are descriptive and tied to assigned support relationships, never participation scores or rankings.

**Why:** The collaboration is meant to help students choose work, complete Sprints, and ask for help without creating hidden monitoring or competitive pressure.

**How to apply:** Scope mentor access through active cohort assignments, show Commitments and completed Sprints as context for a conversation, and never turn those signals into a score. A mentor response must not create a Commitment without student approval.

# Reusable mentor invitations

Reusable mentor links are bounded, revocable, hash-only invitations. Possession shows a public invitation shell; authenticated POST acceptance grants the canonical OneDay admin role with mentor staff role. OneDay entitlement bypasses checkout without rewriting Stripe billing state.

**Why:** The user prefers one link for several mentors, but forwarded links must not be permanent or silently grant access. Partial failures must not restore an invite use after canonical admin access already exists.

**How to apply:** Set expiration and use limits, store only the token hash, claim uses atomically, deny inactive canonical members, and treat legacy user flags as a best-effort mirror after canonical membership succeeds.

# OneDay authentication return path

Use the shared Today and entry presentation for OneDay. Preserve its existing
membership, free Room access, invitations, codes and first-login actions.

**Why:** the user's November 29, 2026 uniform four-site migration supersedes
the earlier choice to keep a separate OneDay workflow, but explicitly forbids
changing access rules or removing working features.

**How to apply:** render authorized capabilities through shared screens.
Keep OneDay business rules and destinations intact rather than using branding
as a permission check.

OneDay Founders is the default shared Room for OneDay members and remains free.
Open its entry on sign-in without turning on a camera or microphone, replacing
an existing Room, or repeatedly reopening it after navigation. Keep it inside the
OneDay membership boundary.

**Why:** the user requested an automatically opened OneDay Founders Room for
founders joining at different times, and explicitly said it must remain free.

**How to apply:** keep the member's work intention and explicit media/join consent,
preserve existing paid billing, and let members dismiss and reopen the Room.

Authentication started from the OneDay host must return to the stored relative OneDay destination. The auth callback owns navigation after it applies the authenticated user; a global login handler must not navigate to the general app first.

**Why:** Competing navigation after Google OAuth can unmount the callback before it restores `/oneday` or a mentor invitation, sending members back to the wrong surface.

**How to apply:** Preserve a same-origin relative destination through OAuth and magic links. Keep auth-state updates separate from callback navigation, and cover the callback-to-OneDay route in a browser test.

OneDay invitation codes may first arrive on the landing page, before the auth route mounts. The auth page must initialize from the saved promo code when its own URL has no code, then include it in the magic-link final destination.

**Why:** Clearing the landing-page code during the auth transition creates the account and returns to `/oneday`, but leaves the member unauthorized, making the public OneDay page look like a failed redirect.

**How to apply:** Test the full landing invitation → auth page → email-link request contract and assert the final destination contains both `/oneday` and the OneDay activation code.

The configured master account has virtual OneDay administrator access. Do not
require a duplicate OneDay membership row for this account. Its dashboard switcher
may remain on the main UpSprint experience, but must be hidden in OneDay along
with other staff entry points.

**Why:** Platform administration and OneDay membership are separate authorization systems; relying on either alone can strand the owner in one dashboard or hide another.

**How to apply:** Preserve backend ownership without exposing staff choices in
OneDay. Where dashboard switching remains available, update displayed content,
not just the URL, and preserve an active Sprint timer.

# Assignment import safety

OneDay assignment importing accepts bounded TXT, DOCX, and text-based PDF files. Uploaded originals and extracted source text are not retained or logged. AI output remains a review draft until the member edits, selects, and applies rows.

**Why:** The source documents can contain private academic or program material, and AI extraction must never create Commitments without member approval.

**How to apply:** Keep drafts owner-scoped and expiring; preserve row authorization, exact file allowlists, content-safe error logging, semantic duplicate checks, deterministic Commitment IDs, and one idempotency key reused across apply retries.