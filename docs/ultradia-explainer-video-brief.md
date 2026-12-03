# Ultradia — Animated Product-Tour Video Brief

A complete, build-ready brief for a ~2-minute animated explainer/product-tour video.
This Ultradia project can't host the video tool, so build it in a **new Replit project**
(the animated-video tool runs there). Everything below is the source material.

---

## 0. How to build it (in the new project)

1. Create a **new Replit project** and ask the Agent for an **animated video** (it
   will use the "video-js" motion-graphics tool: React + Framer Motion, auto-playing,
   looping, **silent** motion graphics, 16:9).
2. Paste the **Kickoff prompt** below as your first message.
3. Attach the brand assets listed in §8 (grab them from this repo's
   `frontend/public/`: `upsprint-logo-red-dots.svg`, `upsprint-logo-red-dots.png`, `og-image.png`).
4. Let the Agent's design specialist own the final creative direction (palette
   nuance, type, motion). The brand notes in §7 are the *reference* to match — point
   it at the live site **ultradia.io** as the brand source of truth.

### Kickoff prompt (paste this)

> Build a ~2-minute animated product-tour video for **Ultradia** — an intentional-
> productivity / virtual-coworking app built on 90-minute ultradian work cycles.
> It's for our **landing-page hero**, so it should feel premium, calm, and
> confident — not hypey. Silent motion graphics that read perfectly on mute,
> auto-playing and looping, 16:9.
>
> Match our brand: Google-Material aesthetic, clean white surfaces, a single
> confident blue (#1A73E8), soft elevation shadows, fully-rounded pill controls,
> Roboto type, and our "bloom" logo (radial blue burst — attached). Positioning
> line: **"Stop Working In Isolation."** Reference the live site ultradia.io.
>
> Walk through these core features as a flowing tour (full beat-by-beat treatment,
> on-screen copy, and visuals are in the attached brief):
> 1) The 90-minute focus sprint (Execute → Recover rhythm)
> 2) Intentional daily commitments (+ import straight from Google Tasks)
> 3) Live coworking Sprint Rooms — focus on camera with peers (the hero moment)
> 4) A community focusing right now (aggregate live momentum)
> 5) Sessions recorded → auto-transcribed → AI summary → recap email
> 6) Team sprints & shared accountability
> End on the bloom logo + "Stop Working In Isolation" + "Ultradia.io · Free to start."

### Follow-up prompt — use real landing-page screenshots only (paste second)

Send this *after* the kickoff prompt to switch all imagery to real screenshots of
the live landing page instead of generated/stock images.

> **Visual sourcing change — use real landing-page screenshots only.**
>
> For the Ultradia product-tour video, **use only real screenshots captured from our
> live landing page at https://ultradia.io.** Do **not** generate AI images and do
> **not** use stock photos for any scene — real product screenshots are the visual
> material for every beat. (Your screenshot tool can capture a public URL like
> ultradia.io.)
>
> Capture high-resolution screenshots of the landing page — full page plus individual
> sections — at 2x/retina scale so crops stay crisp at full-screen. Then crop to the
> specific UI each scene needs: the hero, the focus/sprint timer card, the live
> coworking room grid, the commitments/planning UI, the community/social-proof
> section, and any recordings or team sections shown on the page.
>
> Treat the screenshots as **motion-graphics material, not static slides.** Place them
> in clean browser/device frames or floating Material cards and animate them:
> masked/clip-path reveals, slow parallax push-ins, scale-and-settle, scrolling within
> a framed viewport, highlighting one element at a time. Never just fade a whole
> full-page screenshot in and out.
>
> Keep everything else from the brief unchanged — structure, on-screen copy, 16:9,
> silent, seamless loop, and the blue Material brand. The bloom logo SVG/PNG I attached
> is still fine to use as the vector mark. The **only** change is that all imagery now
> comes from real ultradia.io landing-page screenshots.
>
> If a feature in the brief isn't shown anywhere on the landing page, do **not**
> generate or source an outside image — instead reuse the most relevant element you
> already captured (e.g. the timer card or the room grid), or show that beat's
> on-screen copy on a clean brand-colored card.

---

## 1. The product, in one line

**Ultradia** is intentional productivity + virtual coworking built on **90-minute
ultradian work cycles** — you focus in structured sprints, alongside other people,
instead of grinding alone on willpower.

- **Positioning line:** *"Stop Working In Isolation."*
- **Voice:** calm, direct, encouraging. Plain language, no hype, no jargon.
- **Domain / wordmark:** Ultradia.io

---

## 2. Goal, placement & format

| | |
|---|---|
| **Goal** | Show, in one watch, what Ultradia is and why it's different — drive landing-page conversion |
| **Placement** | **Landing-page hero** (autoplay, muted, looping background/feature reel) |
| **Length** | ~2:00 (target; 2:10 ceiling) |
| **Aspect** | 16:9, designed widescreen |
| **Audio** | **None** — silent motion graphics. Must pass the "mute test": fully understandable with no sound |
| **Interactivity** | None. No buttons, CTAs, cursors, or nav — it's a video, not a UI |
| **Loop** | Must loop seamlessly back to the hook (outro flows into scene 1) |

---

## 3. Tone & creative guardrails

- **Premium, calm, confident** — editorial pacing, lots of clean white space,
  Material softness. The *opposite* of a loud SaaS ad.
- Motion should feel **crafted, not assembled**: layered scenes (background +
  midground + foreground), elements that transform across scenes, varied timing.
- **Single accent discipline:** blue (#1A73E8) is the one decorative/action color.
  Red/yellow/green only carry meaning (error/warning/success-recovery) — don't use
  them decoratively. (Recovery/break moments can lean on the success green.)
- Headlines are **light, not heavy** (Roboto 400 with slight negative tracking) —
  this is core to the brand's airy Material look.

---

## 4. The narrative arc (beat-by-beat)

~9 beats. Durations are a starting point — vary the rhythm (punchy beats + slower
dramatic moments). Keep all on-screen copy SHORT (viewers can't pause).

### Scene 1 — Hook: the problem  (~10s)
- **Idea:** Modern focus is broken — endless to-do lists, notifications, grinding
  alone on willpower.
- **On-screen:** "Focus shouldn't run on willpower." (or: "Working alone is hard.")
- **Visual:** Scattered, restless motion — drifting task chips / notification
  fragments / a flat-lining energy line. Slightly cool, unsettled. Resolves toward
  calm as we transition out.

### Scene 2 — The insight: your natural rhythm  (~14s)
- **Idea:** Your brain works in ~90-minute waves — peak focus, then recovery. Work
  *with* it, not against it.
- **On-screen:** "Your brain works in 90-minute waves." → "Focus. Then recover."
- **Visual:** A smooth sine-wave energy curve draws across (animated SVG stroke).
  Label the crest **"Execute"** and the trough **"Recover."** This is the core
  concept — give it a confident, scientific-but-warm feel.

### Scene 3 — The 90-minute focus sprint  (~16s)
- **Feature:** 90-minute focus timer & sprints.
- **Idea:** A sprint = one focused Execute block, then a real Recover break.
- **On-screen:** "One sprint at a time." / "90 minutes of deep work."
- **Visual:** A large, beautiful **countdown timer** mockup (Material card, pill
  controls, blue ring). Show the ring sweeping; an "Execute" phase flips to a
  green-tinted "Recover" phase. Keep it as a *visual* mockup — no real buttons.

### Scene 4 — Intentional commitments (+ Google Tasks import)  (~16s)
- **Features:** Daily commitments / planning **+** Google Tasks import.
- **Idea:** Before each sprint you commit to *one* intentional outcome — and you can
  pull your existing tasks straight from Google Tasks instead of retyping.
- **On-screen:** "Commit to what matters." → "Bring your Google Tasks with you."
- **Visual:** A commitment card being set; then a small stack of Google Tasks items
  animating in and snapping into the day's plan. Show the Google Tasks logo subtly
  (real integration). Intentional + tidy, not an infinite list.

### Scene 5 — Live coworking Sprint Rooms  (~20s) ★ HERO BEAT
- **Feature:** Live coworking Sprint Rooms (the flagship — give it the most weight).
- **Idea:** Create or join a live video room and focus *on camera* alongside others.
  Same timer, shared momentum — body-doubling accountability.
- **On-screen:** "You're not alone in here." / "Focus together, live."
- **Visual:** A grid of webcam tiles (use diverse stock/AI faces — calm, focused
  people at desks, transparent-bg or in tidy tiles), a shared sprint timer running
  above them. Tiles settle into a clean Material grid; the synced timer ticks. This
  is the emotional peak — make it feel alive and warm.

### Scene 6 — A community focusing right now  (~14s)
- **Feature:** Community & live presence.
- **Idea:** You're joining momentum — lots of people are in deep work this very
  moment.
- **On-screen:** "Hundreds in deep work — right now."
- **Visual:** Pull the camera back from the room to an **aggregate** view: a map /
  cluster of glowing blue dots, a live counter ticking. **Privacy rule:** keep it
  AGGREGATE only — no real names or identifiable faces as a "live counter." Anonymous
  dots / numbers, not a roster.

### Scene 7 — Recordings → AI summaries  (~16s)
- **Feature:** Meeting recordings → AI summaries.
- **Idea:** Record a session and Ultradia transcribes it, writes an AI summary, and
  emails a recap to attendees — automatically.
- **On-screen:** "Record it once." → "Get the recap automatically." 
- **Visual:** A waveform → transcript lines streaming → a clean summary card
  assembling itself → an email recap sliding into an inbox. Show the pipeline as a
  smooth left-to-right flow (record → transcribe → summarize → deliver).

### Scene 8 — Team sprints & accountability  (~12s)
- **Feature:** Team sprints & accountability.
- **Idea:** Bring your whole team — synchronized sprints and shared accountability.
- **On-screen:** "Bring your team." / "Sprint in sync."
- **Visual:** Several room/avatar groups lock onto the *same* timer; a subtle "in
  sync" alignment moment. Convey collective momentum, not a settings panel.

### Scene 9 — Outro / lockup  (~8s)
- **Idea:** Land the brand and the promise; loop cleanly back to Scene 1.
- **On-screen:** **Bloom logo** → **"Stop Working In Isolation."** →
  "Ultradia.io · Free to start, no card."
- **Visual:** The bloom mark resolves center (it can be the energy wave from Scene 2
  blooming into the logo — a nice full-circle motif). Hold briefly, then drift back
  into the Scene 1 hook so the loop is invisible.

> **Total ≈ 2:06.** If you need to trim to 2:00, shorten scenes 6 and 8 first; never
> rush the hero (Scene 5) or the concept (Scene 2).

---

## 5. Copy bank (real, on-brand lines)

Use these or close variants. Keep them short and calm.

- "Stop Working In Isolation." (primary positioning)
- "Your brain works in 90-minute waves."
- "Focus. Then recover."
- "One sprint at a time."
- "Commit to what matters."
- "Bring your Google Tasks with you."
- "Focus together, live."
- "You're not alone in here."
- "Hundreds in deep work — right now."
- "Get the recap automatically."
- "Bring your team. Sprint in sync."
- "Ultradia.io · Free to start, no card."

Avoid: hype words ("revolutionary," "10x," "supercharge"), the noun "member,"
exclamation marks, and emojis.

---

## 6. Recurring visual motifs (for continuity)

Pick 2–3 and reuse them so it reads as one designed piece, not nine slides:

- **The energy wave** — the ultradian sine curve from Scene 2 can persist as a thin
  blue line that travels across scenes and finally "blooms" into the logo at the end.
- **The bloom** — the radial-burst mark as a recurring accent (a single petal-ring as
  a divider, the full bloom for the outro).
- **The sprint ring** — the circular timer progress ring as a shape that morphs
  between scenes (ring → avatar tile outline → community dot cluster).

---

## 7. Brand reference (match this; verify on ultradia.io)

Pulled from Ultradia's brand standards. Treat as the palette/identity to match; the
new project's design specialist can refine and should confirm against the live site.

**Aesthetic:** Google Material. Clean white surfaces, a single confident blue, soft
elevation shadows, fully-rounded "pill" controls. Calm, modern, trustworthy.

**Logo:** the **"bloom"** — a radial blue burst/flower in primary blue. Never
recolor, stretch, rotate, or shadow it. (Files in §8.)

**Color**
| Role | Hex |
|---|---|
| Primary blue | `#1A73E8` |
| Primary hover | `#1B66C9` |
| Primary light | `#4285F4` |
| Soft blue tile | `#E8F0FE` |
| Ink / heading | `#202124` |
| Body / secondary | `#5F6368` |
| Border | `#DADCE0` |
| Alt background | `#F8F9FA` |
| Green (recover/success) | `#0F9D58` (tile `#E6F4EA`) |
| Red (error only) | `#EA4335` |
| Yellow (warning only) | `#F9AB00` |
| Dark section | `#202124` / dark card `#292A2D` |

**Type:** **Roboto** (300–700) is the primary family; Roboto Mono for code/numerals.
Headings are weight **400** with slight negative tracking (light, airy — not bold);
Medium (500) for labels, stats, nav. *Note:* the marketing/landing surface may pair a
serif display face (Fraunces) for big headlines — confirm on ultradia.io and match
whichever the live hero uses. (The video tool wants max 2 fonts: one display + Roboto.)

**Shape & elevation:** buttons/badges = full pill; cards = 16px radius; inputs = 8px.
Soft Material shadows (`rgba(60,64,67,…)`), never harsh black.

**Motion:** 0.2s ease standard; subtle, breathing, never frantic.

---

## 8. Assets to attach / generate

**Attach from this repo's `frontend/public/`:**
- `upsprint-logo-red-dots.svg` — primary logo (vector; use everywhere)
- `upsprint-logo-red-dots.png` — raster fallback
- `og-image.png` — social card (style reference for the hero look)

**Generate / source in the new project:**
- Calm, focused people at desks for the coworking grid (Scene 5) — stock photos or
  AI images, **transparent background**, diverse, warm-but-quiet mood. Prompt should
  include "no text, no words, no letters."
- A soft animated background texture or gradient field in the blue palette (subtle,
  low-contrast) for depth behind scenes.
- Google Tasks logo (Scene 4) — use the real Google product mark, small/subtle.
- Optional: a short atmospheric AI video clip (clouds/light/particles in blue) as a
  cinematic background for the hook or outro.

---

## 9. Do's & don'ts

**Do**
- Keep it silent and mute-readable (landing autoplay is muted).
- Make Scene 5 (live coworking) the emotional peak.
- Loop seamlessly — outro must flow back into the hook.
- Keep social proof **aggregate and anonymous** (counts/dots, never named live faces).
- Keep positioning **broad** (focus + coworking for anyone) — Ultradia is not a
  niche/vertical tool.

**Don't**
- No CTAs, buttons, cursors, or nav (it's a video).
- No fake/animated "live" user counters implying specific real people.
- No neon, purple/cyan gradients, or generic dark-mode glow — stay on the Material
  blue palette.
- No more than 2 fonts; don't set headings bold/heavy.
- Don't invent features that aren't listed here.

---

## 10. Technical reminders (video-js stack, in the new project)

- 16:9, root container `w-full h-screen`, `overflow-hidden`; size with vw/vh/%.
- Auto-plays on mount, **loops forever**, zero interactivity.
- Use the provided `useVideoPlayer({ durations })` hook for scene timing/recording —
  don't modify the recording hook.
- Each scene needs **enter + exit** animations and a unique key; avoid `mode="wait"`.
- Reference `public/` assets via `import.meta.env.BASE_URL`, not bare `/paths`.
- Run the stack's recording-validation script before finishing.

---

*Feature behavior in this brief reflects Ultradia as currently shipped (focus
sprints, commitments, Google Tasks import, live Sprint Rooms, community presence,
recordings→AI summaries, team sprints). Parked/hidden features (e.g. AI planning,
coaching) are intentionally excluded.*
