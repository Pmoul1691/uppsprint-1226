"""
Regenerate the hosted marketing PNGs from their live capture pages.

Assets produced (each: a full-width PNG + a half-size variant), written to
backend/static/ AND frontend/public/:

    room-preview.png   / room-preview-600.png   <- /room-preview-capture
    sprint-day.png     / sprint-day-600.png     <- /sprint-day-capture

Usage (from repo root):
    python3 backend/static/generate_preview.py

Prerequisites:
    - Backend API running at port 8000   (mongod + uvicorn)
    - Pillow installed                   (pip install Pillow)

How it works:
    1. For each asset, take a screenshot of its capture page and save it to
       attached_assets/screenshots/<src>  (manual step; use the Replit
       screenshot tool, then run this script).
    2. Auto-detects the non-white region, crops it (+padding), and scales.
    3. Saves the PNGs to backend/static/ and frontend/public/.

To re-capture (after layout changes):
    - room-preview:  screenshot http://localhost:8000/room-preview-capture ->
                     attached_assets/screenshots/room-source.jpg
    - sprint-day:    regenerate the capture HTML first
                     (node backend/static/build_sprint_day_capture.js), then
                     screenshot http://localhost:8000/sprint-day-capture ->
                     attached_assets/screenshots/sprint-day-source.jpg
    - then re-run this script.
"""
import os
import shutil
from PIL import Image, ImageChops

HERE = os.path.dirname(__file__)
SHOTS = os.path.normpath(os.path.join(HERE, "..", "..", "attached_assets", "screenshots"))
OUT_DIR = HERE
PUB_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "frontend", "public"))

# Per-asset config. full_w=None keeps the cropped native width (no upscaling);
# half_w always downscales proportionally.
ASSETS = [
    {"src": "room-source.jpg",       "base": "room-preview", "full_w": 1200, "half_w": 600},
    {"src": "sprint-day-source.jpg", "base": "sprint-day",   "full_w": None, "half_w": 600},
]

PAD = 20


def process(cfg):
    src_path = os.path.join(SHOTS, cfg["src"])
    if not os.path.isfile(src_path):
        print(f"  !! WARNING {cfg['base']}: source screenshot not found at {src_path}")
        print(f"  !! -> {cfg['base']}.png was NOT regenerated. Screenshot the capture page first.")
        return

    img = Image.open(src_path).convert("RGB")
    white = Image.new("RGB", img.size, (255, 255, 255))
    bbox = ImageChops.difference(img, white).getbbox()
    left = max(0, bbox[0] - PAD)
    top = max(0, bbox[1] - PAD)
    right = min(img.width, bbox[2] + PAD)
    bottom = min(img.height, bbox[3] + PAD)
    cropped = img.crop((left, top, right, bottom))
    w, h = cropped.size

    full_w = cfg["full_w"] or w
    full = cropped if full_w == w else cropped.resize((full_w, round(h * full_w / w)), Image.LANCZOS)
    half_w = cfg["half_w"]
    half = cropped.resize((half_w, round(h * half_w / w)), Image.LANCZOS)

    for name, out_img in [(f"{cfg['base']}.png", full), (f"{cfg['base']}-600.png", half)]:
        out = os.path.join(OUT_DIR, name)
        out_img.save(out, "PNG", optimize=True)
        shutil.copy(out, os.path.join(PUB_DIR, name))
        print(f"  Saved {name}  {out_img.size}  ({os.path.getsize(out):,} bytes)")


if __name__ == "__main__":
    for cfg in ASSETS:
        print(cfg["base"])
        process(cfg)
    print("Done.")
