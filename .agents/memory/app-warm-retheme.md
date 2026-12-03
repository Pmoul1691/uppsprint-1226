---
name: Authenticated Mist + Coral theme
description: Durable scoping rules for the shared light member theme, dark-mode preservation, account-entry surfaces, and the fixed-dark room boundary.
---

# Authenticated Mist + Coral theme

The complete light member experience uses the same Mist + Coral language as the public site. The legacy `.theme-app-warm` name remains as a compatibility boundary; it no longer means cream and amber.

**Why:** Renaming the established boundary would create unnecessary churn across portals, toasts, floaters, and many tokenized components. Repointing the shared scope keeps one design system while preserving existing behavior.

**How to apply:** Put every light AppShell destination and standalone account-entry surface inside the member scope. Prefer semantic tokens over new hardcoded color literals, and use DM Sans for member-facing typography.

Dark mode has an explicit compatibility scope that retains its established blue action palette.

**Why:** Moving the unscoped root palette to Mist + Coral also changes dark components that consume shared tokens, even when they do not mount the light member scope.

**How to apply:** Any authenticated surface rendered in dark mode must inherit the dark compatibility scope, including root-level floaters and toasts. Add regression coverage whenever shared theme tokens change.

The full-screen LiveKit room stays fixed dark and must not inherit the light member scope.

**Why:** Its controls and contrast system are intentionally optimized as a fixed-dark media environment.

**How to apply:** Retheme room invitation, loading, chooser, and error states, but stop at the LiveKit stage boundary. Browser coverage should assert that the rendered stage keeps its fixed-dark root contract.

Account-entry and billing surfaces are part of the member visual system, not the public marketing theme.

**Why:** Login, OAuth/magic-link handoff, invitations, plan selection, verification, subscription outcomes, and room entry were the main places where the retired cream/amber treatment remained visible.

**How to apply:** New entry or billing screens should reuse the member scope, Mist/Coral tokens, DM Sans, and the coral six-dot logo rather than creating a separate palette.

Semantic color variables must not be fed into hex-only alpha/tint helpers or concatenated with hex alpha suffixes.

**Why:** CSS values such as `var(--status-success)15` are invalid, and hex-only tint helpers can collapse semantic foreground/background pairs into the same opaque color, making status labels unreadable.

**How to apply:** When a semantic CSS variable needs a wash or border tint, use a valid `color-mix(...)`, an RGB companion token, or a dedicated theme wash token; verify foreground and background remain distinct.

Tailwind opacity modifiers must use configured RGB-channel theme colors, not arbitrary hex-valued CSS variables.

**Why:** Tailwind 3.4 silently omits selectors such as `bg-[var(--status-error)]/10` from production CSS even though the build succeeds.

**How to apply:** Configure a Tailwind color as `rgb(var(--token-rgb) / <alpha-value>)` and use `bg-status-error/10`, or reference a dedicated dim token without `/opacity`; inspect emitted CSS for representative selectors.