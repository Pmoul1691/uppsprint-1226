---
name: Landing elevation / tactile discipline
description: Which UI surfaces get the subtle 3D "raised" treatment vs stay flat, and the motion-safe requirement for every hover lift.
---

# Subtle 3D elevation discipline (site-wide)

Only **solid/filled buttons** and **object images** (e.g. founder photo, product/object media) get the tactile "raised" treatment:
- a faint top-light→bottom-shadow sheen gradient (`bg-gradient-to-b from-white/[0.12..0.15] to-black/[0.08]`) layered over the solid background color, and
- a tiny hover lift (`-translate-y-px` for buttons, `-translate-y-1` for cards) or framer scale (EnhancedButton 1.02, IconButton 1.1).

Object images use the shared `.media-raised` class in `index.css` (also present in the marketing SSG island CSS, so it survives the prerender build).

**Stay FLAT (no sheen, no lift):** ghost/link/outline/secondary buttons, icon-only utility buttons that aren't filled, and decorative/utility graphics (SVG diagrams, logos-as-marks). The point is tactility on things you "press" or "objects", not on flat affordances.

**Why:** keeps the Material-ish aesthetic restrained — elevation reads as meaningful, not decorative noise everywhere.

**How to apply — every hover lift MUST be reduced-motion gated:**
- Tailwind transforms: use `motion-safe:hover:-translate-y-*` (NOT bare `hover:-translate-y-*`), and ensure the element transitions transform (`transition-all` or default `transition`, never `transition-colors` alone, or the lift won't animate).
- Framer Motion: gate `whileHover`/`whileTap` with `useReducedMotion()` (`disabled || shouldReduceMotion ? {} : {...}`).
- `index.css` also has a `prefers-reduced-motion` block neutralizing `.media-raised`/`.btn-gold` motion.

Surfaces touched when this convention was established: `ui/button.jsx` (default+destructive only), `ui/enhanced-button.jsx` (EnhancedButton + IconButton), `Navigation.jsx` red CTAs, `AboutPage.jsx` founder photo + blue trial CTA, `RoomsMarketplacePage.jsx` cards. shadcn `Button` lift is scoped to default/destructive variants via the CVA variant string (twMerge resolves the `transition-all` override).
