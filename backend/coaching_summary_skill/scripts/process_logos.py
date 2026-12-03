"""Logo pre-processing for coaching-summary skill.

Fulton Grace:
  - Input: FultonGrace_Logomark_Black.png (PNG with solid black background)
  - Strip black background -> transparent
  - Emit fg_logo.png, fg_logo_small.png (195x85 max), fg_logo_large.png (299x130 max)

Ultradian Partners:
  - Input: upsprint-logo-red-dots.svg (current UpSprint mark)
  - Convert to PNG at bloom_small.png (85x85), bloom_footer.png (30x30), bloom_large.png (130x130)

Usage:
  python process_logos.py --brand fulton_grace \
      --uploads-dir /path/to/uploads \
      --work-dir /tmp/coaching_logos

  python process_logos.py --brand ultradian \
      --uploads-dir /path/to/uploads \
      --fallback-svg /path/to/coaching-summary/assets/upsprint-logo-red-dots.svg \
      --work-dir /tmp/coaching_logos

Exits 0 on success. Exits non-zero with an error message on failure.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path


def _validate_png(path: Path) -> None:
    """Fail explicitly when a generated logo is missing, unreadable, or empty."""
    from PIL import Image

    if not path.is_file():
        raise ValueError(f"Generated logo is missing: {path}")
    try:
        with Image.open(path) as image:
            image.verify()
        with Image.open(path) as image:
            rgba = image.convert("RGBA")
            if rgba.width < 1 or rgba.height < 1:
                raise ValueError("image has no dimensions")
            if rgba.getchannel("A").getbbox() is None:
                raise ValueError("image has no visible pixels")
    except Exception as exc:
        raise ValueError(f"Generated logo is invalid: {path}") from exc


def process_fulton_grace(uploads_dir: Path, work_dir: Path) -> None:
    """Strip black background from Fulton Grace logo and write 3 sized PNGs."""
    try:
        from PIL import Image
    except ImportError:
        sys.exit("ERROR: Pillow not installed. Run: pip install pillow --break-system-packages")

    src = uploads_dir / "FultonGrace_Logomark_Black.png"
    if not src.exists():
        sys.exit(
            f"ERROR: Fulton Grace logo not found at {src}. "
            "Ask Pete to upload FultonGrace_Logomark_Black.png before proceeding."
        )

    work_dir.mkdir(parents=True, exist_ok=True)

    try:
        img = Image.open(src).convert("RGBA")
        img.load()
    except Exception as exc:
        sys.exit(f"ERROR: Fulton Grace logo is not a valid image: {src}: {exc}")

    # Approved exports may already contain transparency. Only remove a black
    # background from a fully opaque source, so dark logo lettering is retained.
    if img.getextrema()[3] == (255, 255):
        pixels = list(img.getdata())
        img.putdata([
            (255, 255, 255, 0) if red < 30 and green < 30 and blue < 30 else pixel
            for pixel in pixels
            for red, green, blue, _alpha in [pixel]
        ])

    full_path = work_dir / "fg_logo.png"
    img.save(full_path, "PNG")

    small = img.copy()
    small.thumbnail((195, 85), Image.LANCZOS)
    small.save(work_dir / "fg_logo_small.png", "PNG")

    large = img.copy()
    large.thumbnail((299, 130), Image.LANCZOS)
    large.save(work_dir / "fg_logo_large.png", "PNG")

    try:
        for output in (full_path, work_dir / "fg_logo_small.png", work_dir / "fg_logo_large.png"):
            _validate_png(output)
    except ValueError as exc:
        sys.exit(f"ERROR: {exc}")

    print(f"OK: Fulton Grace logos written to {work_dir}")
    print("  fg_logo.png, fg_logo_small.png, fg_logo_large.png")


def process_ultradian(uploads_dir: Path, work_dir: Path, fallback_svg: Path | None) -> None:
    """Convert the current UpSprint SVG to PNG at three sizes."""
    try:
        import cairosvg
    except ImportError:
        sys.exit(
            "ERROR: cairosvg not installed. "
            "Run: pip install cairosvg --break-system-packages"
        )

    src = uploads_dir / "upsprint-logo-red-dots.svg"
    if not src.exists():
        if fallback_svg and fallback_svg.exists():
            print(f"INFO: Current UpSprint logo not in uploads. Using bundled fallback: {fallback_svg}")
            src = fallback_svg
        else:
            sys.exit(
                f"ERROR: upsprint-logo-red-dots.svg not found at {src} and no fallback provided."
            )

    work_dir.mkdir(parents=True, exist_ok=True)

    sizes = [
        ("bloom_small.png", 85),
        ("bloom_footer.png", 30),
        ("bloom_large.png", 130),
    ]
    for name, px in sizes:
        cairosvg.svg2png(
            url=str(src),
            write_to=str(work_dir / name),
            output_width=px,
            output_height=px,
        )

    print(f"OK: Ultradian blooms written to {work_dir}")
    print("  bloom_small.png (85), bloom_footer.png (30), bloom_large.png (130)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare coaching-summary brand logos.")
    parser.add_argument(
        "--brand",
        required=True,
        choices=["fulton_grace", "ultradian"],
        help="Which brand pack to prepare.",
    )
    parser.add_argument(
        "--uploads-dir",
        required=True,
        help="Path to the user's uploads folder (contains FultonGrace_Logomark_Black.png or Gold.svg).",
    )
    parser.add_argument(
        "--work-dir",
        default="/tmp/coaching_logos",
        help="Where to write processed PNGs. Default: /tmp/coaching_logos",
    )
    parser.add_argument(
        "--fallback-svg",
        default=None,
        help="Optional path to a bundled Gold.svg to use if uploads lacks it (Ultradian only).",
    )
    args = parser.parse_args()

    uploads = Path(args.uploads_dir)
    work = Path(args.work_dir)
    fallback = Path(args.fallback_svg) if args.fallback_svg else None

    if not uploads.is_dir():
        sys.exit(f"ERROR: uploads-dir does not exist or is not a directory: {uploads}")

    if args.brand == "fulton_grace":
        process_fulton_grace(uploads, work)
    else:
        process_ultradian(uploads, work, fallback)


if __name__ == "__main__":
    main()
