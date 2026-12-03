---
name: Room-preview PNG pipeline
description: How static PNG email assets are generated and served; Starlette @ path gotcha.
---

## SVG → transparent PNG: use ImageMagick `magick`

`cairosvg` installs via pip but FAILS at runtime — libcairo.so.2 is not on
the system. Use ImageMagick instead (available as `magick` on this NixOS host):

```bash
magick -background none frontend/public/bloom-logo.svg -resize 240x240 PNG32:backend/static/bloom-logo.png
cp backend/static/bloom-logo.png frontend/public/bloom-logo.png
```

`PNG32:` prefix forces a 32-bit (RGBA) output, preserving transparency. The
result is a fully transparent-background RGBA PNG — verified with Pillow
`img.mode == "RGBA"`.

**Why:** `cairosvg` requires `libcairo.so.2` at ctypes load time; NixOS
sandbox doesn't provide it. ImageMagick is already installed in the runtime.

**How to apply:** Any time you need an SVG → transparent PNG, use `magick -background none <svg> PNG32:<out.png>`.

---

## Pattern: screenshot → Pillow crop → PNG

When Playwright/headless Chrome is unavailable (libstdc++ missing on Nix):
1. Create a self-contained HTML capture page in `backend/static/` (inline CSS, no
   React, Tailwind CDN + Google Fonts, frozen state).
2. Serve it at a FastAPI endpoint e.g. `GET /room-preview-capture` → HTMLResponse.
3. Use the screenshot tool (`save_to: "attached_assets/screenshots/room-source.jpg"`)
   to capture at port 8000 (Backend API, always running — more reliable than port 5000
   CRA dev server which may be loading).
4. Python Pillow: `ImageChops.difference(img, white_bg).getbbox()` auto-detects
   non-white region → crop + padding → resize to target width → save as PNG.
5. Store PNGs in `backend/static/` (FastAPI FileResponse route) AND
   `frontend/public/` (CRA dev + build inclusion).

## Starlette `@` in route paths

`@app.get("/room-preview@600.png")` silently fails to match (HEAD/GET both 404).
`@` is technically valid in URL paths but Starlette's route compiler rejects it.
Use `-` instead: `/room-preview-600.png`.

**Why:** Starlette compiles route patterns to regex; `@` interferes with the pattern
compilation step.

**How to apply:** Never use `@` in FastAPI/Starlette route path strings (e.g.
`@2x`, `@600`, `@dark`). Use `-2x`, `-600`, `-dark` or a query param instead.

## Files

- Source HTML: `backend/static/room-preview-capture.html`
- Regen script: `backend/static/generate_preview.py` (instructions in docstring)
- PNGs: `backend/static/room-preview.png` (1200×656) and `-600.png` (600×328)

## Second asset: sprint-day.png (the "90-Minute Sprint Day" schedule)

Same pipeline, but the capture HTML is **machine-generated from a live React
component** (`frontend/src/components/SprintScheduleDay.jsx`, shown on the landing
page) rather than hand-written:

- `backend/static/build_sprint_day_capture.js` (Node, no deps) ports the
  component's `buildSchedule()` wave math verbatim and bakes the computed SVG into
  a frozen `backend/static/sprint-day-capture.html`. **LOCKSTEP**: a reciprocal
  comment sits atop `SprintScheduleDay.jsx` — if the component's data/copy/wave
  math changes, re-run the generator and regenerate the PNG, or the email drifts.
- Capture HTML uses `body { zoom: 0.66 }` (capture-only) so the near-square card
  fits the screenshot tool's fixed 1280×720 viewport in a single shot.
- `generate_preview.py` is **data-driven**: it processes both assets. Per-asset
  `full_w` controls the wide PNG width (`1200` for room-preview, `None` = keep
  native ~832px for sprint-day, which is near-square). Missing source screenshot →
  loud WARNING + skip (does NOT regenerate), so re-screenshot the capture first.
- Routes in `server.py` (additive, before the SPA catch-all):
  `/sprint-day-capture` (HTML), `/sprint-day.png` (832×720), `/sprint-day-600.png`.
- Embedded in `backend/emails/templates/welcome.html` as an absolute
  `https://ultradia.io/sprint-day.png` linked to `app_url`; plain-text body links
  the same URL. PNGs live in `backend/static/` AND `frontend/public/`.

Regen recipe: `node backend/static/build_sprint_day_capture.js` → screenshot
`/sprint-day-capture` to `attached_assets/screenshots/sprint-day-source.jpg` →
`python3 backend/static/generate_preview.py`.
