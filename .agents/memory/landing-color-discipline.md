---
name: Landing color discipline
description: Color + content rules for the Ultradia public marketing homepage (LandingPage.jsx and its visual mirrors).
---

> SUPERSEDED 2026-06-28 for MARKETING: public marketing is now a warm almost-monochrome system (amber accent, blue retired) — see marketing-warm-retheme.md. The blue-only rules below describe the RETIRED Material marketing look; the app/:root surface is still Material. The representational/semantic notes (red=Execute, green=Recover, multicolor avatars, amber stars) still hold.

Rule: On the public landing page (LandingPage.jsx + its visual mirrors), blue #1A73E8 is the ONLY decorative/brand color. Red #EA4335 and green #0F9D58 are SEMANTIC only — use them solely where they carry meaning: Execute/Deep Work (red), Recover/Recovery (green). Concretely that's the live-room status dots, the focus timer, and the execute/recover legend. Everything else decorative (feature/audience/focus tiles, links, icons) is blue.

Intentionally NOT recolored (representational, not decorative — keep them): amber testimonial stars; multicolor people avatars (ProductDemoLoop / CoworkRoomMockup); hero H1 "lonely" word in muted #80868B.

**Hero "The Problem" / "The Solution" tags (founder iterations, 2026-06-23):** these two eyebrow labels (above h1 and h2) are blue-outline chips — `border border-[#1A73E8]`, blue uppercase text `text-[#1A73E8]`, `rounded-md`, `tracking-[0.2em]`, NO fill/shadow, NO tilt, and CENTERED (wrapper just `mb-5`, inheriting the hero `text-center`). Two reversals happened the SAME DAY, both founder-driven: (1) tilted cream/gold "paper" sticky-notes (`#FBF8F1`/`#EBE3D3`/`#B08D57`, `-rotate-3`/`rotate-2`) → reverted to on-brand blue; (2) a left-justified pass (`text-left`) → reverted to centered because hard-left tags over the otherwise center-aligned hero (h1/h2/buttons) "looked stupid." Lesson: keep eyebrow chips' alignment CONSISTENT with the rest of the hero (centered), don't left-justify one element in a centered layout.

**Why:** Founder approved a "calm / modern / trustworthy Material" direction where a single accent reads as trustworthy; scattered red/green decoration reads as alarming/noisy. Red/green keep their semantic punch precisely because they are rare.

**How to apply:** When adding or editing landing sections, default any new decorative color to blue. Only reach for red/green if the element literally represents execute vs recover. Don't reintroduce per-card "random" colors. This is a polish/consistency surface — KEEP existing content (testimonials/founder/CTA); changes are positioning/consistency, not content removal. The one deliberate trim was the AUDIENCES grid shown as 4 personas (intro copy stays broad via "anyone whose results depend on follow-through").

**Section order:** The Virtual Coworking / Live Rooms block (#rooms — "Never work alone again" + `<ProductDemoLoop />`, contains #demo; the fake room-card grid was removed) leads IMMEDIATELY after the hero, before the Solo Method block (#focus/#method). Founder treats virtual coworking as the foundation of the product, so the coworking visual must be the first thing on scroll. Don't move it back below Solo Method (an earlier pass had done that; the founder reversed it).
