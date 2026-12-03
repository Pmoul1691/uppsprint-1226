---
name: Marketing Mist + Coral system
description: Durable public-site visual and conversion rules, including the light-first Mist + Coral palette, app isolation, room mechanics, and pricing decisions.
---

# Marketing visual and conversion rules

## Keep the public site isolated from the app

The public marketing identity must remain independent from the authenticated product theme. A public visual change must not alter the logged-in app, and an app retheme must not leak onto marketing pages.

**Why:** The two surfaces intentionally serve different contexts, and prior broad theme edits caused visual drift.

**How to apply:** Scope visual changes to the surface being edited and verify at least one public route and one authenticated route after any shared-style change.

## Preserve the Mist + Coral identity

Marketing uses a calm, editorial Mist + Coral system: misty blue-gray surfaces, deep slate ink, softened sea-glass recovery cues, and a restrained coral-red signature for action and momentum. Fraunces display type, Geist body text, and Geist Mono labels are the public pairing. Do not let this palette leak into the authenticated app. Natural photography, people, and semantic status colors may keep truthful color.

**Why:** The selected direction keeps the public site cool and approachable while reintroducing red as a memorable human signal instead of defaulting to a generic blue or an overly urgent warm palette.

**How to apply:** Use coral-red for primary actions, signature marks, and momentum; use sea-glass for recovery and sustained progress; use slate ink for focus and proof. Primary coral actions must use a light label color with AA contrast.

## Use the selected Method mockup as the homepage visual source of truth

The homepage must visibly use the same design language as the selected Mist + Coral Method mockup—not merely borrow its colors. Preserve the homepage's own content and interactions, but match the reference's mist-first surfaces, flat section transitions, left-aligned editorial composition, Fraunces scale, coral micro-labels, compact evidence rows, and simple six-petal coral bloom with a Geist wordmark. The final CTA remains the single strong dark section.

**Why:** A white-first, centered-gradient homepage was judged not to match the selected reference even though it shared the palette. The reference's composition and exact public logo treatment are part of the approved identity.

**How to apply:** Compare homepage changes directly against the Method reference at desktop and mobile widths. Do not reintroduce a centered decorative-gradient hero, an isolated whiter homepage palette, the older detailed bloom asset, broad warm-cream bands, or competing action colors.

## Lead cold visitors with room mechanics

The first public explanation should say that Ultradia is live 90-minute focus rooms where people work quietly on their own tasks beside others on a shared timer. Early reassurance should cover community versus team rooms, muted focus time, optional cameras, and the difference from meeting software.

Recording language must stay accurate: enabled hosts can start recap recordings, and participants receive an in-room notice. Never promise that sessions cannot be recorded.

Keep the homepage short enough to scan. Detailed planning systems and long feature loops belong on supporting pages.

**Why:** Qualitative testing showed that comprehension and trust, not a lack of features, were the main conversion barriers.

**How to apply:** Prefer concrete room behavior over abstract productivity claims, and verify privacy wording against the current product before publishing it.

## Make supporting explanations visual without adding clutter

Method, How it works, and Why it works should use explanatory graphics and clearly labeled product examples rather than long uninterrupted text or decorative icon grids. Preserve the research narrative, caveats, and sources. Do not invent scientific curves or product-performance charts.

**Why:** The user found these text-heavy pages visually boring and approved adding graphics while retaining the minimalist look.

**How to apply:** Keep one main visual per page with at most two smaller supporting visuals. Replace redundant explanation where the visual does the work, retain useful whitespace, and label sample Room activity as illustrative rather than live.

## Use real product proof in the right place

Use authentic Ultradia screens instead of invented dashboard cards, but do not turn the homepage hero into an internal app tour. The public homepage should lead with the member's focus-to-progress journey; product UI belongs as truthful proof of the destination, such as the in-app Results view.

**Why:** The marketing page must explain why someone needs Ultradia and what changes when they use it. The dashboard is where members see progress after they execute, not the premise of the homepage.

**How to apply:** Before designing a marketing page, map the narrative from focus problem → virtual coworking → collaborative accountability → transparent execution → visible progress. Feature authentic UI only at the moment it supports that story, and label it as inside the app.

## Treat small qualitative samples as message evidence, not pricing evidence

Do not change pricing solely because a handful of usability participants express hesitation. First improve value framing, measure the clearer experience, and use broader conversion data before revisiting price.

**Why:** Small interviews reveal confusion and objections well, but they do not establish price elasticity.

**How to apply:** Turn qualitative objections into clearer explanations and testable hypotheses; reserve pricing changes for stronger evidence.

## Check outline buttons when reusing public components

A class-substring theme override can match a hover-only background class even while the button is not hovered. Do not assume an existing pricing button keeps its readable label when embedded inside the homepage's theme scope.

**Why:** moving the pricing component into the homepage made the Free button's label near-white on a transparent background despite its explicit coral text class. The broader scoped selector overrode the resting text color.

**How to apply:** check computed foreground and background colors at rest and on hover when moving components across theme scopes. Keep solid coral buttons' light labels, but give transparent outline buttons a readable resting color.

## Check visible controls, not only DOM text

A button can have correct text in the DOM yet be unreadable or clipped. Audit pricing dialogs and selection states as well as the initial page. Icon-only controls are intentional when their icon is visible and they have an accessible name.

**Why:** the public-button audit found both disappearing outline labels and a desktop dialog close control above the viewport. Immediate contrast checks during a billing-toggle animation also produced false failures while foreground and background colors were still changing.

**How to apply:** check settled foreground/background colors and actual control visibility at desktop and phone sizes. Wait for finite style transitions before measuring contrast; include opened dialogs, mobile menus, hover, focus, and selected states.
