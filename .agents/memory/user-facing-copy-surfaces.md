---
name: User-facing copy lives in the backend too (not just frontend)
description: Where Ultradia renders user-facing copy beyond React, and which look-like-copy strings are actually contracts or functional features.
---

When changing user-facing copy/positioning/tone, the React frontend is NOT the only surface. Ultradia also renders user-facing copy from the backend:

- **SEO `<head>` per route** — `backend/seo_meta.py` `PUBLIC_PAGES` drives the sitemap + the CRA-shell fallback `<head>`; public marketing routes are now PRERENDERED by the SSG island (see `marketing-ssg-island.md`), so non-JS bots get the real island HTML (head from island `seo.ts`), not a backend mirror.
- **Seeded social proof shown on marketing pages:** `scripts/seed_sample_circles.py` (the public `/circles` directory) and `scripts/seed_testimonials.py` (testimonials rendered in `WinsSection` via `/api/testimonials`). Both seed scripts are insert-only / idempotent — a previously-seeded prod DB keeps the OLD rows; use the `--purge` flag then re-seed to actually replace them.
- **Transactional / scheduled emails:** inline welcome email (in `server_legacy_routes.py`), `weekly_wins_digest.py` + `emails/templates/weekly_wins_digest.html`, `six_touch_health_digest.py` + `emails/templates/six_touch_health_report.html`, and `services/team_scoreboard.py` (team-admin rollup). The founder bio sign-off is duplicated across email templates — keep it consistent with `AboutPage`.
- **Default seeded coworking / sprint rooms:** room name + description string literals live in `server.py`.
- **Onboarding checklist blurbs:** `routes/onboarding.py`.
- **Cancellation reasons:** `routes/subscription_cancel.py` `CANCELLATION_REASONS` (the labels are user-facing; the KEYS are a frontend contract — see below).

**Strings that look like copy but are CONTRACTS — change only the label, never the key/field:** cancellation reason keys (e.g. `stepping_back`), room category keys (`cold_calling`, `listing_prep`), subscription tier names (incl. `brokerage`), and the brokerage-rollout payload fields (`brokerage_name`, `office_count`, `agent_count`). Changing the identifier breaks frontend↔backend.

**Functional features that read like real-estate but are intentional (do NOT strip as stray copy):** the Follow Up Boss / FUB integration, and the "Six-Touch" relationship-nurturing feature.

**Why:** A "remove ALL real-estate/agent language" task was first scoped frontend-only and missed: the backend SEO snippets, seeded directory + testimonials, digest emails, and especially a user-facing seed-circle *auto-decline* email that asked recipients "what GCI you did last year." Tests also assert on rendered email strings (`tests/test_coworking.py`) and on seed-circle names (`tests/test_public_circles_directory.py`), so changing those required updating tests too.

**How to apply:** For any copy/positioning/tone change, grep the backend as well — `routes/`, `services/`, `scripts/`, `emails/`, `seo_meta.py`, `server.py`, `*_digest.py` — not just `frontend/src`. After changing any rendered email string or seed data, grep `backend/tests/` for assertions that pin the old text.

## Target audience: real estate team and brokerage leadership

The user has switched the ICP to team leaders and brokerage leadership who struggle to keep their agents focused on what matters across the real estate industry, including real estate agents and mortgage officers. This supersedes the previous intentionally broad audience direction.

**Why:** The user explicitly changed the target audience. Existing broad marketing copy is not evidence that the previous positioning remains the intended direction.

**How to apply:** Use this audience when mapping journeys and proposing product or positioning changes. The audience change alone does not authorize implementation, removal of existing cohort access, or rewriting protected marketing copy.

### Leadership pain: execution initiatives fade

The user consistently hears that execution initiatives started by team leaders usually die within six weeks because of very weak retention.

Leaders describe initial excitement followed by participation declining slowly, then quickly until the initiative dies. They regard community as a large part of practicing execution. Leadership almost universally reports "chasing" people to show up, which is a problem for both leaders and agents.

**Why:** The user identified this as the main recurring pain point from leadership.

**How to apply:** Map sustained shared practice and return after missed days, not just onboarding and first-Sprint completion. Examine dependence on leadership chasing without assuming more reminders or mandatory attendance solve it. Treat six weeks and the reported decline as customer experience, not measured app retention or proven causation.

### Existing shared-work practice and leadership reporting

The user reports that agents serious about productivity and execution are already organizing their own basic tools on Zoom or Google Meet within their organizations. Leaders also want to see productivity metrics.

**Why:** The user described an existing member-led practice, not only a leadership-driven adoption problem.

**How to apply:** Map the actual shared-work practice before proposing its replacement. Distinguish willing-member needs from leadership reporting needs, and distinguish participation and focus time from completed work and business outcomes.

### Ownership of daily work

Leaders set priorities; members choose the concrete Commitments that support those priorities.

**Why:** The user selected this shared ownership model for the team-leader journey.

**How to apply:** Keep leadership direction distinct from member-selected actions when mapping or proposing the daily experience. Do not assume leaders assign every Commitment.

### Journey coverage

The member journey must cover finding new clients, following up with leads, and moving active deals forward, rather than being scoped to only one of those activities.

**Why:** When asked which activity to map, the user answered, “All of those things.”

**How to apply:** Test the shared daily workflow against all three work types, without assuming every member must do all three each day.

### Reported product-understanding friction

Describe shared work as a practice members can return to, not a proven cure for initiative drop-off. Do not promise that UpSprint eliminates leadership chasing or improves retention without measured evidence.

**Why:** The pivot's retention rationale comes from customer discovery, not a demonstrated UpSprint retention result.

**How to apply:** Team-focused copy can describe the observed problem and existing Sprint, Commitment, and Room behavior. Keep benefits distinct from unverified outcome guarantees.

The user reported that one member did not understand whether the product was a timer, virtual coworking, or an accountability tool.

**Why:** This is direct reported feedback about product understanding, not just a hypothesis from inspecting the interface.

**How to apply:** Include understanding the product's purpose before account setup in the journey map. Treat this as one reported case, not evidence of prevalence or a proven cause of low retention.

**How to apply:** Public marketing pages are now PRERENDERED by the SSG island, so the React component IS the crawler surface — no separate SSR body mirror to sync. When touching marketing copy, update the React components (`LandingPage.jsx`, `CommunityPage.jsx` sample commitments, `FAQPage.jsx` "who is it for"/experience answers, `FeaturesPage.jsx` mockup task strings) and rebuild the island (`npm run build:marketing`). Per-route `<head>` meta lives in the island `seo.ts` (mirror of `seo_meta.py` PUBLIC_PAGES); JSON-LD for island routes lives in the island `root.tsx` (3 blocks), while `frontend/public/index.html` JSON-LD only covers the CRA-shell fallback. Keep intact (functional, not positioning): FUB/Follow Up Boss integration, "Six-Touch" feature, brokerage pricing tier + `BrokerageRolloutModal`, and `PublicCirclesPage` category filters (e.g. the `Students` filter is a matching alias list, not marketing copy — leave it).

## "Ultradian" the NOUN (member) vs the adjective (rhythm/method)

A member/user is branded an **"Ultradian"** — a capitalized noun ("Welcome to a Community of Ultradians", "Real Ultradians", "Join the Ultradians", onboarding "You're an Ultradian now"). This is distinct from the heavily-used lowercase **"ultradian"** ADJECTIVE for the science (ultradian rhythm/sprints, "The Ultradian Method") which appears 100+ times across `seo_meta.py`, `articles.js`, `comparisons.js`, etc.

**Why:** the member-noun was introduced as the "name the hero" beat of a hero's-journey narrative pass; reusing the method's name as the member identity is intentional brand layering, not a typo.

**How to apply:** introduce the noun only in identity-defining moments (testimonials, CTA, onboarding induction) — do NOT blanket-replace the technical word "user" or the lowercase method adjective, and don't `sed` "ultradian"→"Ultradian" globally (you'll corrupt the adjective usages). As of 2026-06 the noun was deliberately rationed OFF the cold hero / first screen (H1 is wound-only, no "Ultradian"); it still appears lower-funnel (CTA/testimonials/onboarding). Not yet propagated to emails / `/about` / `/community` / in-app dashboard greetings — those are the obvious next surfaces if broader adoption is requested.

## Marketing offer consistency + on-page live-peek honesty

Do not advertise freemium independently of its access and billing rollout. The owner subsequently selected a proposed Commitments-and-timer free offering; see [Freemium Commitment cap](freemium-commitment-cap.md) for the chosen limit. That replaces the earlier blanket prohibition on considering freemium, but not the requirement for an honest, coordinated offer. Keep offer copy consistent across public pages, account-entry surfaces, and emails; internal analytics names are not evidence of an actual free entitlement.

The hero "a room that's already running" claim is kept HONEST by an always-visible inline live peek (`HeroLivePeek.jsx`) in addition to the click-to-open `WatchSprintPeek` modal. BOTH consume the sanitized aggregate `/api/live-rooms/peek` (see `marketing-social-proof-privacy.md`): aggregate-only, honest-at-zero. One freeform "open" room is in the set, so the zero-state summary says "N rooms running right now", NOT "…on the rhythm". `HeroLivePeek` must stay SSG-safe — first/pre-hydration render is a deterministic skeleton so the prerendered island matches first client paint.

**Why:** the page used to argue with itself — freemium "free forever" copy beside a trial-with-card Stripe path, and an "always running" claim with no on-page proof. Both were binding product decisions to resolve.

**How to apply:** any offer/pricing copy change must touch BOTH LandingPage and SeoLandingPage; rebuild the island (`npm run build:marketing`) + restart Backend API after. Keep the peek aggregate-only.

- Welcome email copy is DUAL-SOURCE: HTML (emails/templates/welcome.html) + plain-text f-string in emails/service.py send_welcome_email — every copy edit must land in BOTH in lockstep (Open Beta reframe 2026-07-01 did).
