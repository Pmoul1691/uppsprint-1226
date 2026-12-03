# Ultradia.io Design System Guide

The visual language for **public marketing pages** on ultradia.io: a warm,
almost-monochrome system built on ink, paper, and a single restrained amber
accent. Calm, editorial, and honest, the way the product is.

> **Scope.** Everything here applies to the **public marketing surface only**
> (homepage, SEO landing pages, pricing, method, blog, etc.). It is activated by
> the `.theme-warm` class on the document and must never change the look of the
> logged-in app, which keeps its own theme under `:root`.

---

## 1. CORE IDEA

- **Almost-monochrome.** The page is ink on warm paper. Color is the exception,
  not the rule.
- **One accent.** A single amber (`#C8862C`) is reserved for the things that
  actually matter: primary calls to action, the active state, and key numbers.
  If amber is everywhere, it means nothing.
- **Warm neutrals.** Backgrounds are warm off-white and oatmeal, never cool gray
  or pure white at the page level.
- **Decorative color becomes ink.** Anything that used to be blue purely for
  decoration is now ink. Blue is gone from the marketing surface.

---

## 2. COLOR PALETTE

### Neutrals (the whole page lives here)
```css
--bg:           #FAF7F2;  /* page background, warm off-white */
--surface:      #FFFFFF;  /* cards, raised content */
--section-tint: #F4EEE3;  /* alternating section bands, oatmeal */
--ink:          #1A1714;  /* headings + primary text, near-black warm */
--muted:        #7B756E;  /* secondary / supporting text */
--border:       #E7E0D8;  /* hairlines, card borders, dividers */
```

### Accent (use sparingly)
```css
--accent:       #C8862C;  /* primary CTAs, active state, key numbers */
--accent-hover: #B57522;  /* hover/pressed state for the accent */
```

### Status (semantic surfaces only)
```css
--success: #5E7A5B;  /* confirmations, "completed" */
--error:   #B4503C;  /* errors, destructive emphasis */
```

### Rules
- **Amber is earned.** Primary buttons, the current/active item, and standout
  metrics. Nothing else.
- **Secondary actions are ink.** Outline buttons use an ink border + ink text, no
  amber.
- **Status colors are functional.** Use success/error only where they carry
  meaning, never as decoration.
- **No decorative blue.** It has been removed from all marketing components.

---

## 3. TYPOGRAPHY

```css
--font-display: "Geist", "Inter", -apple-system, BlinkMacSystemFont, sans-serif; /* headings */
--font-body:    "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; /* body */
--font-mono:    "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace; /* numbers, labels */
```

- **Headings:** Geist, set tight with negative tracking. Weights 400 to 600 do
  the work, avoid heavy bold.
- **Body:** Inter, relaxed line height for readability.
- **Mono:** Geist Mono for metrics, timers, and the occasional overline label.

### Scale (fluid, mobile-first)
```
Hero H1   text-4xl -> md:text-6xl   font-display, tracking-tight
Section   text-3xl -> md:text-4xl   font-display
Card title text-xl -> text-2xl      font-display (repeated list/card titles stay body weight)
Lead      text-lg                   font-body, --muted
Body      text-base                 font-body
Caption   text-sm / text-xs         font-body or mono, --muted
```

---

## 4. SPACING, RADII, SHADOWS

```css
/* Radius */
--radius-sm: 8px;    /* chips, badges, inputs */
--radius-md: 12px;   /* buttons */
--radius-lg: 16px;   /* cards */
--radius-pill: 9999px;

/* Section rhythm */
.section { padding: 4rem 1.5rem; }        /* py-16 px-6 */
@media (min-width: 768px) {
  .section { padding: 6rem 3rem; }        /* md:py-24 md:px-12 */
}

/* Warm, low shadows (never harsh black) */
--shadow-sm: 0 1px 2px rgba(26, 23, 20, 0.04);
--shadow-md: 0 6px 16px rgba(26, 23, 20, 0.06);
--shadow-lg: 0 16px 40px rgba(26, 23, 20, 0.08);
```

Generous whitespace is part of the brand. Let sections breathe.

---

## 5. COMPONENTS

### Primary button (the only amber surface)
```html
<button class="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white
               rounded-full px-6 py-3 font-medium transition-colors">
  Start for free
</button>
```

### Secondary button (ink, no amber)
```html
<button class="border border-[var(--ink)] text-[color:var(--ink)]
               hover:bg-[var(--section-tint)] rounded-full px-6 py-3 font-medium">
  See the method
</button>
```

### Card
```html
<div class="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6">
```

### Section bands
Alternate `--bg` and `--section-tint` to separate sections without rules or
heavy borders.

> **Tailwind note.** For text/border/icon colors via arbitrary values, force the
> color type so the token is treated as a color, e.g.
> `text-[color:var(--ink)]`. Background/fill/gradient utilities can use
> `bg-[var(--accent)]` directly.

---

## 6. COPY RULES

These are part of the design. Tone is plain, honest, and direct.

- **Tagline:** "Focus and execution matter."
- **Primary CTA label:** "Start for free."
- **No em dashes.** Use a comma or restructure the sentence.
- **No filler jargon** in the brand's positioning voice.
- **Sentence case** for headings and buttons, not Title Case.

Lines that are part of the brand voice and must be preserved verbatim where
they appear:

- "Execution can be lonely." (hero H1)
- "The recovery is the point, not the part you skip."
- "Honest proof you did the money work, not just felt busy."

---

## 7. DESIGN PRINCIPLES

1. **Restraint.** Ink on warm paper, one accent. When in doubt, remove color.
2. **Honesty.** The interface and copy say exactly what is true. No hype, no
   fake urgency, no invented metrics.
3. **Hierarchy through type and space**, not through color or boxes.
4. **Consistency.** Same radii, same rhythm, same accent discipline on every
   public page.
5. **Accessibility.** Maintain at least 4.5:1 contrast for body text; every
   interactive element has a visible focus state.

---

## 8. WHAT NOT TO DO

- Do not introduce blue, or any decorative color beyond the amber accent.
- Do not use amber for body text, borders, or large fills, it is for CTAs,
  active state, and key numbers only.
- Do not use pure black (`#000`) or page-level pure white, use `--ink` and
  `--bg`.
- Do not apply `.theme-warm` styles to the logged-in app.
- Do not add em dashes or Title-Case headings.

---

This guide is the source of truth for the look and voice of the public
ultradia.io marketing pages.
