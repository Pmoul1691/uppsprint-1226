---
name: Marketing type system (Fraunces + Roboto)
description: The two-tier font strategy now applied SITE-WIDE across all public marketing pages, the display-vs-card-title boundary, and the dual font-loading requirement across the two build systems.
---

# Marketing type system

> SUPERSEDED 2026-06-28 for MARKETING: public marketing now uses Geist (display) + Inter (body), not Fraunces + Roboto — see marketing-warm-retheme.md. The Fraunces/Roboto detail below is the RETIRED marketing look. The dual font-loading requirement (declare the face in BOTH index.html AND marketing/root.tsx) still applies to whatever face marketing uses.

The two-tier type system is **site-wide across ALL public marketing pages**, not just
the landing page (rolled out 2026-06-23 — every page in
`frontend/src/components/*Page.jsx` + `ultradia/*` + `blog/*` + shared `PageLayout.jsx`
now matches `LandingPage.jsx`):
- **Display headlines** (hero h1/h2 + every section h2/large h3) use the Fraunces serif
  via the Tailwind `font-display` utility, with `font-normal tracking-tight`
  (hero may use `font-light`). NEVER `font-heading`/`font-semibold`/`font-bold` on a
  display heading.
- **Everything else stays Roboto** (`font-heading` = Roboto, the site default sans):
  body, eyebrows (uppercase+tracking), buttons/links, brand wordmarks ("ultradia.io"),
  big STAT/metric numbers (they're data, not headings), and **repeated card / list-item
  titles** even at `text-2xl`.

**Display-vs-card boundary (the subtle one):** size alone does NOT decide serif. A
**repeated** card/list title (integration app names, blog article-list items, feature
cards) stays Roboto even at `text-2xl`, matching the landing's feature-card titles —
otherwise pages drift inconsistent. Only a true **section/page** heading goes serif.
A first congruence pass over-applied serif to `IntegrationsPage` integration-name cards
and `BlogIndex` article-list titles (architect caught it); they were reverted to
`font-heading font-semibold`. When in doubt, ask "is this one of many identical cards?"
→ if yes, Roboto.

Known leftover color-discipline nit (not type): `PageLayout.jsx` eyebrow badge still
uses `text-gold`, which violates the blue-only-decorative rule. Left untouched during
the type pass; flag if doing a color sweep.

**Why:** Pete liked the new serif hero and wanted a uniform strategy; an all-serif
page would be heavy, so serif is scoped to display headlines and sans keeps the
functional/body layer legible. Founder later explicitly confirmed he loves the
resulting two-tier structure — treat it as settled; do NOT revert headlines to
sans or collapse to a single family without a new request.

## Dual font-loading (easy to miss)
The webfont must be declared in **both** build systems or it silently falls back to
Georgia/serif on one of them:
- CRA shell: `frontend/public/index.html` (the Google Fonts `<link>`).
- Prerender island: `frontend/marketing/root.tsx` (`FONTS_HREF`).

Both builds share one `frontend/tailwind.config.js` and one `index.css`, so the
`display` fontFamily key (→ `font-display`) only needs to be defined once, but the
**font file load is per-head**. Fallback stack is `Fraunces, Georgia, ui-serif, serif`.

**How to apply:** any future change to landing-page fonts (swap face, add a weight,
add another display font) must update both heads in lockstep, then rebuild the
marketing prerender (`npm run build:marketing`) and grep
`marketing-build/client/index.html` to confirm the font link + utility are present.
