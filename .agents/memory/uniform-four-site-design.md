---
name: Uniform four-site design
description: Pete's shared-screen and three-value branding requirement for all four UpSprint hosts
---

UpSprint, OneDay, Sober Founders and Fulton Grace must use one shared design and one shared set of screens. A site's branding may change only display name, logo and accent color. Fulton Grace's name stays Fulton Grace Focus. Central host resolution is allowed; presentation must not branch on the host to select different layouts, components or generic wording.

**Why:** Pete explicitly rejected the different custom partner interfaces and requested uniform aesthetics and UX across all four sites on November 29, 2026.

**How to apply:** Pete's supplied DESIGN.md v1 specification supersedes older gold, Google Material, Mist + Coral and fixed-dark styling instructions wherever they conflict. Preserve existing public-entry wording in a common template as explicitly requested. Preserve routes, data, accounts, sign-in, Google login, billing, Stripe, SMS, MCP and authorization. Capability-based differences remain necessary for privacy and are not branding differences. Retire custom presentation only after its working features exist in shared screens.

For this migration, preserve five ordered stages: foundation/shared app, Sober Founders, OneDay, Fulton Grace, then UpSprint marketing. Require a rollback baseline before implementation and an independent rollback point after each stage. Run the full frontend suite and release checks after each stage; stop on unfixable failures. Do not publish. These are the user's migration constraints, not permission to start unrelated queued work.

## Signed-out Fulton Grace homepage exception

Restore and preserve the earlier Fulton Grace homepage content and illustrations:
the four sample agents and real-estate Commitments, 52:10 Focus preview, three
illustrated How it works steps, sample leadership card and earlier page copy.
Keep Fulton Grace blue #043B87, without UpSprint red, and retain the working
sign-in action and non-overlapping Powered by badge. Other shared screens stay
unchanged.

**Why:** The user explicitly requested this narrow exception after the short
shared entry removed the homepage graphics and information.

**How to apply:** Limit the exception to the signed-out Fulton Grace homepage.
Do not extend it to authenticated screens or other hosts, or remove these
previews during future shared-template cleanup.

The signed-out Fulton Grace hero Room preview is dark Fulton Grace navy, with
lighter navy agent tiles and white text. Its sample caption stays grey on the
page background. The How it works visuals and leadership teaser stay unchanged.

**Why:** The user approved a dark live-room appearance for this illustration only.

**How to apply:** Keep this narrow treatment separate from other homepage
illustrations, authenticated Rooms and the other three sites. Retain AA contrast
and the explicit sample-activity caption.

## Real Sprint Rooms

Real signed-in Sprint Rooms use a dark, host-branded treatment on all four
sites, including full-screen, docked/mini views, room panels, popovers and
room-specific leave/undo feedback. Fulton Grace uses deep navy, lighter blue
tiles and avatar circles, white initials and light text, without UpSprint red.
Today and other screens remain light.

**Why:** The user explicitly requested this room-only exception before the
Fulton Grace demo, with no changes to room behavior, timer logic or access.

**How to apply:** Scope the palette to room-owned surfaces, including portals
and separate picture-in-picture documents. Preserve existing layout and
functionality. Verify foregrounds against every room surface, not just the
canvas, and retain 44px targets and visible focus rings.

## Today's red What's next exception

The one-screen Today “What's next” button stays solid red/coral with white text
on every host, including Fulton Grace. Start Sprint keeps its existing styling.

**Why:** The user explicitly requested this exception to Fulton Grace's blue-only
rule and the usual single-primary-button emphasis.

**How to apply:** Keep the exception scoped to this button, with accessible
hover, pressed and keyboard-focus states. Do not remove it during host-brand
cleanup or extend the red treatment to other Fulton Grace controls.
