---
name: Ultradia Material retheme
description: Durable lessons from converting the whole Ultradia frontend to the approved Google Material aesthetic (LandingPage.jsx reference).
---

# Ultradia → Google Material retheme

The whole site was rolled from the gold/cream/serif theme to the approved Google
Material aesthetic in `frontend/src/components/LandingPage.jsx` (the locked
reference). Tokens (blue #1A73E8 / hover #1b66c9, red #EA4335, Roboto, pill
buttons, etc.) live in code/`replit.md` — not repeated here. Below are only the
non-obvious lessons.

## Color-collapsing codemod creates predictable artifacts — always do a second sweep
**Rule:** When a hex codemod maps *two* source colors onto *one* target (here gold
AND gold-dark both → blue), it silently produces three defect classes that compile
fine and are invisible to grep-for-old-hexes:
1. **No-op hovers** — `bg-[#1a73e8] … hover:bg-[#1a73e8]` (button doesn't react on
   hover). Fix: pair-aware `hover:` → darker shade (#1b66c9 blue / #d93025 red).
2. **Contrast collisions** — old dark-ink-on-gold becomes `bg-[#1a73e8]
   text-[#202124]` (near-black on saturated blue). Fix: `text-white` when on solid blue.
3. **Degenerate gradients** — `from-[#1a73e8] to-[#1a73e8]` renders flat.
**Why:** the first codemod looks "done" (zero retired hexes) but leaves these.
**How to apply:** after ANY color-collapsing migration, run a windowed second pass.
Windowed regex must use a class-token char class that EXCLUDES quotes/`${}`/JSX
punctuation so a match can never cross a string/element boundary (avoids false
co-occurrence). See `.local/codemod_material_fix.cjs` for the working pattern.

## "Frozen files" guardrail still harbors the same systemic defects
During a bulk retheme I froze hand-built/reference files (LandingPage, shared
chrome, `components/ui/*`) to protect them from codemods/subagents. But those
frozen files contained the SAME no-op-hover defect (e.g. the marketing nav "Open
app"/CTA, the shared `enhanced-button` "gold" variant). **Lesson:** at the END,
grep the frozen set too and surgically fix genuine defects — freezing is a
process guardrail, not proof of correctness.

## Tailwind JIT needs full literal class strings
Arbitrary-value classes (`bg-[#1a73e8]`) only work if the complete literal string
is present in source; you cannot build them by string concatenation. Legacy class
names (`bg-gold` etc.) were kept and made to resolve to Material via CSS vars /
tailwind config rather than renamed everywhere.

## App.css `* { font-family }` wildcard overrides everything
A global `*{font-family: DM Sans}` wildcard in App.css silently beat per-element
font choices. When changing fonts globally, hunt for wildcard/`body` font rules
first or your token changes appear to do nothing.

## Verifying the logged-in app via screenshot
- Auth is passwordless magic-link. `.local/mint_login.py` mints a one-shot consume
  URL for a dev test user (JWT HS256, secret from `backend/.env` — never print it).
  There is also a dev-only `/api/auth/dev-preview` endpoint (404/disabled in prod)
  whose bootstrap HTML drops a real JWT into localStorage and redirects to `/app`.
- A new solo member with zero completed sprints is shown the inline FirstRunFlow
  after choosing to start a sprint. It is not a modal and has no localStorage
  completion bypass.
- Net: use an account with a completed sprint for an unobstructed screenshot;
  rely on compile + architect review for deep dashboard internals.
  Tabs like "Sprint Rooms" are NOT URL-reachable (state-only `activeTab`; only
  `/focus` and `/profile` deep-link via `initialTab`), so the CoworkingPage hero
  can't be screenshotted directly — verify it via compile + review.

## Backend has no hot reload
The `Backend API` uvicorn workflow runs without `--reload`. Edits to backend
Python (e.g. the magic-link sign-in interstitial HTML in
`backend/routes/magic_link.py`) require restarting that workflow to take effect.

## "One choice per color" — canonical role map (don't re-derive / re-duplicate)
When asked to collapse palette duplicates, fold every near-duplicate onto ONE
token per semantic role (keep the blue brand identity):
- PRIMARY blue `#1A73E8` / hover `#1B66C9` / light `#4285F4` / tint `#E8F0FE`
- SUCCESS green `#0F9D58` / ink `#137333` / tint `#E6F4EA` / tint-border `#CEEAD6`
- WARNING amber `#F9AB00` / ink `#B06000` / tint `#FEF7E0`
- DANGER red `#EA4335` / ink `#C5221F` / tint `#FCE8E6` / dark-mode light `#F28B82`
- ONE purple accent `#8B5CF6` / dark `#6D28D9`; categorical pink `#EC4899` kept.
Folds that look risky but are correct: the blue-gray RECOVERY family folds into
SUCCESS green (recovery = restorative; index.css already treated recovery as green;
progress bars still read focus=blue vs recovery=green); a sage-green family folds
into success green. Contrast rule when collapsing: a `bg-[lighttint] text-[darkink]`
pair maps to `bg-[tint] text-[ink]`; `bg-[solid] text-white` stays solid.
DELIBERATELY NOT folded (functional/decorative, not duplicates): warm/orange
gradient CTAs + data-viz energy ramp (`#D97706/#F97316/#FB923C` — folding to amber
breaks white-on-amber contrast), social brand colors (`#0A66C2`,`#1DA1F2`), light-
blue tints, dark-mode-only backgrounds. Result: ~113 → ~53 governed distinct hexes.
**Why:** "one choice per color" means one token per ROLE, not minimizing total
hex count — neutrals, data-viz, gradients, social brand legitimately need many.

## Two files are PERMANENTLY excluded from any color codemod
`components/sprintRoom/roomStyles.js` (fixed dark coworking-room palette) and
`components/community/MilestoneCelebration.jsx` (intentional multicolor confetti).
After a collapse these are the ONLY source files that should still contain retired
hexes (`#1E8E3E`, `#22C55E`, `#A855F7`, `#10B981`, `#34D399`, `#4ADE80`, etc.).
Audit by greping SOURCE excluding these two — not the built CSS (next note).

## Tailwind scans ALL of frontend/src — built CSS is NOT a palette oracle
Tailwind generates an arbitrary-value class for any `bg-[#hex]`/`text-[#hex]`
literal it finds in ANY scanned file, even components no route renders. So the
marketing prerender's `root-*.css` (and craco CSS) carry retired hexes purely from
the two excluded files as unused utilities. Judge a collapse by SOURCE usage, never
by grepping the built CSS assets. (Note: inline JS `color:"#hex"` values are NOT
Tailwind classes and won't appear in CSS at all.)

## ripgrep `-ioh` silently prints --help (footgun that corrupts hex counts)
In ripgrep `-h` IS `--help`, so a bundled flag like `rg -ioh ...` prints the help
text to STDOUT instead of matching — piping that into `sort -u | wc -l` yields a
bogus "distinct count" (~the number of help lines). Use `rg --no-filename -o` (or
`-I`) to suppress filenames; never put `-h` in the bundle. Also: ripgrep's default
engine has NO lookahead — `(?!...)` needs `-P`. Verify suspicious counts by reading
the actual matched list, not just the number.
