---
name: Fulton Grace access requirements
description: User-confirmed domain, access levels and Leadership visibility for the Fulton Grace white-label environment.
---

The Replit workspace is **UpSprint 1026-Reposit** and serves the Fulton Grace deployment.

**Why:** The user explicitly confirmed this workspace identity before the November 30 leadership-demo remediation.

**How to apply:** Use this project for the approved Fulton Grace work; do not confuse the workspace title with the customer-facing product name.

The product/site name is **Fulton Grace Focus**, with that exact capitalization.

**Why:** The user explicitly requested this name throughout the Fulton Grace tenant, including authentication, outbound messages and installable-app metadata.

**How to apply:** Keep the subdomain, logo, colors, feature names and Powered by UpSprint.io attribution. Brokerage references such as "Fulton Grace agents" still identify the brokerage, not the product. Do not rename other tenants or the core site.

Fulton Grace uses the existing Partner Programs system, not a parallel demo or tenant model. Its address must be `https://fultongrace.upsprint.io`. The older `/fulton-grace` and `/program/fulton-grace` paths are fallbacks that redirect only once the subdomain is live.

**Why:** The user explicitly requested a complete working white-label platform on the existing organization feature, then specified its own subdomain.

**How to apply:** Keep public, sign-in, loading and member screens Fulton Grace branded, with only a small Powered by UpSprint.io attribution. Authentication must return to the same origin. The host alone never grants membership. Do not change OneDay, Sober Founders or other partner behavior.

Fulton Grace should follow the OneDay white-label member experience, using the official Fulton Grace logo and the working UpSprint journey rather than a separately invented workflow.

**Why:** The user asked for an experience similar to OneDay and the closest possible demonstration of the working product.

**How to apply:** Reuse the existing Commitment, Sprint, Room, and shared-progress screens. Keep fictional demonstration activity clearly separate from real agents and live organizational access.

Role labels are Agent (member), Team Lead (mentor), Leadership (admin), and Team (cohort). Leadership may see the brokerage's agents; Team Leads retain assigned-agent scope.

**Why:** The latest detailed build request explicitly requires Leadership and Team Leads to see agents' daily Commitments, completion and weekly summaries.

**How to apply:** Keep assigned-agent restrictions for Team Leads, organization membership restrictions for Leadership, and no access to unrelated organizations.

Fulton Grace is code-free. Only verified exact `@fultongrace.com` addresses join automatically, case-insensitively, as Agent. Google must report a verified email or the member must click an email magic link.

**Why:** The user explicitly said, "I dont want to use codes. I want the Fulton Grace site to only verify using the @fultongrace.com emails."

**How to apply:** No public role picker or code field. Leadership or platform admins assign staff roles. Removed memberships cannot automatically rejoin; Leadership must restore them. The designated owner stays Leadership. Other domains see a branded refusal, not a personal trial or pricing.

Do not grandfather code-era Agent memberships or old sessions as verified email proof. A fresh Google or email-link sign-in may be needed.

**Why:** A legacy session proves an account login, not necessarily the provider-verified work email required by the new policy.

**How to apply:** Keep the verification boundary strict when migrating existing members; do not backfill proof from editable profile fields.

Fulton Grace leadership is considering a 50-agent pilot at $5 per agent per month, with a December decision. Who pays, the company or each agent, is not decided. Do not build billing or payment flows until the owner decides. Preserve the current organization's complimentary Pro entitlement.

**Why:** The user's November 30, 2026 leadership-demo brief superseded the earlier invoice-funded assumption and said not to build either payment model yet.

**How to apply:** Keep seat counting and assignment independent of payment, without sending members through new checkout or rewriting personal Stripe subscriptions. Preserve existing membership-based entitlements and independent paid/admin grants. Do not reinterpret current seat limits or change access while the payer decision is pending. Publishing requires owner review and approval.

Fulton Grace must reuse Sober Founders' existing exact-host, email session
handoff, per-subdomain Google callback and production app-shell mechanisms,
not a second partner authentication or homepage-serving system.

**Why:** The user explicitly required the published Sober Founders mechanism
to be reused and OneDay and Sober Founders behavior to remain unchanged.

**How to apply:** Extend the shared trusted-host policy. Keep organization
branding separate from authentication, and rerun the existing partner
subdomain checks when changing the common mechanism.

Fulton Grace members need one always-open private Room, scheduled Office Hours
created by Leadership, and private Rooms created by members with member-only
invite lists. Leadership has no automatic access to an Agent's private Room.

**Why:** The user explicitly requested these three Room choices and no public
or other organizations' Room suggestions on the Fulton Grace site.

**How to apply:** Preserve the existing personal 75/15 clock, camera/microphone
defaults and overflow handling. Check current membership and private invite
access on every Room read/join path, including indirect Circle disclosures.
The dedicated host is always Fulton Grace-only; multi-space members keep
their other access on the main UpSprint site. Do not delete other Rooms or
change OneDay, Sober Founders or RG privacy.
