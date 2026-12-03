---
name: Reusable partner-program organizations
description: Durable tenancy, branding, access-code, and OneDay compatibility rules for reusable partner programs.
---

# Organization boundary

Every partner program is an isolated organization with its own memberships, cohorts, rosters, assignments, help requests, branding, labels, and access-code limits. Organization identity must be present in every authorization check and database query.

**Why:** The OneDay experience must be safely reusable for unrelated businesses, schools, and organizations without exposing people or data across partners.

**How to apply:** Treat organization membership as the authorization source. Never infer access from a route slug, frontend state, another organization, or a general UpSprint role.

# Branding modes

Each organization independently chooses co-branding or white-label presentation. Co-branded experiences use “UpSprint for [Organization].” White-label experiences lead with the partner brand and retain a discreet UpSprint attribution.

**Why:** Partners need different levels of brand ownership without requiring separate implementations.

**How to apply:** Keep branding, role labels, timezone, and safe color configuration data-driven and organization-scoped. Never inject partner-provided CSS.

All partner-branded screens use the exact attribution “Powered by UpSprint.io”,
with “UpSprint.io” linking to https://upsprint.io in a new tab. This includes
authentication, loading, errors, not-found screens and full-screen takeovers.
Use the header when present, otherwise a small centered footer that stays clear
of mobile navigation. Do not add this attribution to ordinary UpSprint app screens.

**Why:** The user explicitly requested it on every partner-branded window,
including login screens.

**How to apply:** Preserve the wording, link, readable light/dark contrast and
partner-only scope when adding new screens or overlays.

# Monthly role codes

Member, mentor, and administrator codes rotate at the start of each month in the organization’s timezone. Codes are HMAC-derived from organization, role, month, and a revocable generation, so readable codes are never stored.

**Why:** Partners need easy recurring onboarding, while role separation, usage caps, early revocation, and administrator-code sensitivity remain enforceable.

**How to apply:** Preserve paid Stripe billing, fail closed for inactive memberships, make redemption idempotent, never downgrade a role, rate-limit failures, and keep administrator limits low by default.

# Role identification and first-use explanation

People identify themselves as a member or student, mentor, or administrator during the partner sign-in flow. That choice is a presentation hint only. The organization code and confirmed server membership remain authoritative. After confirmation, show one role-specific UpSprint explanation per user, organization, and confirmed role.

**Why:** The sign-in flow should orient each person without turning a self-selected label into an authorization path.

**How to apply:** Carry the selection through authentication locally, but render the workspace and one-time explanation from the confirmed membership role. If the selection and code differ, trust the code.

# OneDay compatibility

OneDay remains on its canonical collections and routes. Generic OneDay code redemption deliberately dual-writes canonical OneDay membership so new monthly student, mentor, and administrator codes unlock the existing workspace without a bulk migration.

**Why:** Reusability must not break OneDay or create two conflicting authorization truths during the transition.

**How to apply:** Check canonical OneDay inactive status before reserving a redemption. Map generic member to student, mentor to admin plus mentor staff role, and administrator to a non-mentor admin staff role. Legacy user flags remain best-effort mirrors.

# Deferred personal-workspace toggle

Keep OneDay and general UpSprint visibly separate during the initial OneDay invitation and testing period. Do not add a personal-versus-OneDay workspace toggle yet. Preserve the future option to let one account switch between a private personal workspace and partner workspaces.

**Why:** The first OneDay test should evaluate the dedicated program experience without the regular product creating confusion or changing participant behavior.

**How to apply:** Keep current OneDay entry and navigation isolated. If the toggle is later approved, personal work must stay private by default, partner roles and billing must remain separate, and leaving OneDay must preserve the personal account and its data.

# Group accountability spaces

The RG Group and Sober Founders need separate spaces for
weekly, member-selected Commitments and completion. Reuse existing RG organization
membership rather than creating a competing group. Peer sharing is separate from
coach access and leader reporting. Sober Founders is the explicit free-Pro
exception; other spaces do not automatically grant free Pro.

**Why:** The user wants members to see each other's weekly follow-through without
maintaining a second work list or automatically exposing private account work.
Group membership is not approval to change anyone's paid subscription.

**How to apply:** Keep sharing opt-in per space and week. Preserve existing coaching
permissions and billing arrangements when reusing a partner organization.

Sober Founders allows anyone with its group link to sign in and
choose to join without a member code. This exception does not apply to The RG
Group or other organizations. Existing members do not need to join again.

**Why:** The user explicitly chose "Anyone with the group link" after being told
that those members could see the group's shared Commitments.

**How to apply:** Preserve authentication, explicit joining, optional sharing,
existing roles, removal restrictions, and billing. The link does not grant
anonymous access or administrator privileges. Sober Founders does include
complimentary Pro under the specific policy below.

## Sober Founders name and indefinite Pro access

Rename the Sober Productivity Group to **Sober Founders**. Sober Founders
automatically receive Pro accounts indefinitely, with no expiration or member
code required, including members who join by link.

**Why:** The user explicitly said, "It is automatically free for Sober Founders
to have a pro account indefinetly. Lets rename it Sober Founders." When an
imported rewrite required a code for Pro, the user explicitly chose
"Restore free Pro without codes."

**How to apply:** Preserve existing organization identifiers, joining links,
membership roles, removals, and optional weekly sharing. Use the organization's
complimentary entitlement for existing and future members, not a new trial.
Do not silently cancel or rewrite an existing Stripe subscription.

Use `soberfounders.upsprint.io` as the Sober Founders entry address, opening the
existing workspace and retaining that destination through signup/sign-in.

**Why:** The user approved preparing this subdomain for Sober Founders.

**How to apply:** Keep the existing workspace identifier and old joining links.
Trust this exact origin, not arbitrary subdomains. Domain/DNS and Google OAuth
registration are operator setup; never infer that they are complete from code.

After signing in through the Sober Founders address, members should go directly
to a Sober Founders sprint Room. Use the supplied Sober Founders logo on this
experience.

The first public page must also be a dedicated Sober Founders welcome, not the
generic UpSprint homepage or a direct jump to authentication. Lead with their
logo, free Pro access without a card/code, and one clear Room-join action.

Show the Sprint Room product visual on the right, not abstract decorative art.
Use the exact line “Built as a gift for the members of Sober Founders.”

**Why:** The user rejected the abstract illustration and explicitly requested
the Room image and gift wording.

**How to apply:** Preserve real product imagery in future Sober Founders landing
revisions. Label illustrative Room previews honestly, not as live attendance.

**Why:** The user specifically found the lack of branding upon landing confusing
and approved a dedicated branded landing page.

**How to apply:** Keep the partner's first impression separate from the main
UpSprint marketing pitch. Viewing the page alone must not enroll anyone.
Authentication follows the join action and retains the Room/workspace handoff.

**Why:** The user requested the logo and direct Room entry after login, rather
than another workspace-navigation step.

**How to apply:** The dedicated sign-in explains that it joins Sober Founders,
then enrolls ordinary members and opens the private Room entry. Preserve the
one-line intention and explicit Room-join action; do not enable camera or
microphone automatically. Keep shared-Commitment privacy and membership removal
checks. Do not replace an active Room or repeatedly reopen a dismissed entry.

Camera-off is a join preference, not an audio-only Room restriction. Keep the
camera button and video device settings available after joining, including in
Sober Founders and OneDay.

**Why:** The camera-off partner entry hid the camera control, preventing members
from choosing video once inside.

**How to apply:** Never enable camera capture automatically to fix this. Members
must explicitly turn it on, and camera controls must follow actual track state.

Team dashboards belong inside the existing shared space, not on another page.
Summarize shared Commitments, completion, and members who have shared work;
do not introduce rankings or treat time spent online as business progress.

**Why:** The user accepted a minimal, transparent team dashboard focused on agreed
work and support, rather than surveillance or another destination to learn.

**How to apply:** Keep the member-level shared work directly below the summary,
and exclude private account work from all peer-facing totals.

# Standard model for future white-label spaces

The initial five RG pilot client accounts receive permanent complimentary access,
not seven-day trials.

**Why:** The user explicitly said these accounts are permanently free because
they are also coaching clients.

**How to apply:** Preserve their permanent grants when configuring the pilot.
This is a scoped client arrangement, not a change to general UpSprint pricing
or automatic complimentary access for every future organization member.

Use the RG Group and Sober Founders accountability-space model as the
baseline for future white-label offerings for teams, groups, and companies.

**Why:** The user explicitly chose this model for the white-label spaces they will create.

**How to apply:** Reuse the shared weekly Commitment and completion experience,
private-by-default sharing, and isolated memberships. Apply the organization's
branding through the existing branding configuration rather than building a
different product for each client. This direction does not authorize creating
additional clients, changing subscriptions, or broadening coach or leader access.

Keep the group's shared workspace as the entry point for progress, classroom,
and mentor access rather than expecting members to discover separate coaching
entry points.

**Why:** The user approved simplifying navigation after the readiness review
found that the classroom and mentors were hidden behind coaching-proposal wording.

**How to apply:** Show program destinations only for the same authorized
organization, retain a return path to the space, and preserve all existing
classroom, assignment, and coaching privacy checks.

Group workspace landings should follow the signed-in UpSprint Today experience:
getting to work comes before reporting and sharing controls.

**Why:** The user found the RG landing unclear and explicitly asked it to mimic
the logged-in UpSprint.io landing page, correcting an initial Ultradia reference.

**How to apply:** Reuse the existing Sprint, Room, and personal Commitment flows.
Keep the organization visible and shared weekly progress secondary. A member's
personal work is not automatically group-shared, and a workspace context does
not make general community or invitation-link Rooms organization-private.