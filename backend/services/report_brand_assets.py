"""Trusted, public-by-design image assets for branded progress reports.

Brand logos are intentionally readable by email clients, so they are served from
an opaque public URL. Upload and branding changes remain protected by the report
branding authorization checks in the route layer. Image bytes live in Replit App
Storage; Mongo only retains the asset metadata needed to retrieve them.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import re
import uuid
import warnings
from typing import Optional, Tuple

from PIL import Image, UnidentifiedImageError
from replit.object_storage import Client


ALLOWED_CONTENT_TYPES = {"image/png", "image/jpeg", "image/webp"}
MAX_UPLOAD_BYTES = 3 * 1024 * 1024
MAX_IMAGE_PIXELS = 12_000_000
MAX_IMAGE_DIMENSION = 4096
ASSET_ID_PATTERN = re.compile(r"^[a-f0-9]{32}$")


class ReportBrandAssetError(ValueError):
    """The uploaded logo cannot be accepted safely."""


class ReportBrandAssetStorageError(RuntimeError):
    """App Storage could not complete an asset operation."""


_storage_client: Optional[Client] = None


def _client() -> Client:
    global _storage_client
    if _storage_client is None:
        _storage_client = Client()
    return _storage_client


def valid_asset_id(value: str) -> bool:
    return bool(ASSET_ID_PATTERN.fullmatch(str(value or "")))


def object_name_for_asset(team_id: str, asset_id: str) -> str:
    """Keep tenant identifiers out of public object names."""
    if not valid_asset_id(asset_id):
        raise ValueError("Invalid logo asset")
    team_hash = hashlib.sha256(str(team_id or "").encode()).hexdigest()[:20]
    return f"meeting-report-brand-logos/{team_hash}/{asset_id}.webp"


def normalize_uploaded_logo(
    raw: bytes,
    claimed_content_type: Optional[str] = None,
) -> Tuple[bytes, str]:
    """Validate a static raster image and strip unsafe/irrelevant metadata.

    Re-encoding to WebP prevents SVG/HTML payloads, animated images, and embedded
    source metadata from being served in a report email or private archive.
    """
    if not raw:
        raise ReportBrandAssetError("Choose a logo image to upload")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise ReportBrandAssetError("Logo images must be 3 MB or smaller")
    if claimed_content_type and claimed_content_type.lower() not in ALLOWED_CONTENT_TYPES:
        raise ReportBrandAssetError("Use a PNG, JPG, or WEBP image")

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as image:
                if image.format not in {"PNG", "JPEG", "WEBP"}:
                    raise ReportBrandAssetError("Use a PNG, JPG, or WEBP image")
                if getattr(image, "is_animated", False) or getattr(image, "n_frames", 1) != 1:
                    raise ReportBrandAssetError("Animated images cannot be used as logos")
                width, height = image.size
                if (
                    width < 1
                    or height < 1
                    or width > MAX_IMAGE_DIMENSION
                    or height > MAX_IMAGE_DIMENSION
                    or width * height > MAX_IMAGE_PIXELS
                ):
                    raise ReportBrandAssetError(
                        "Logo images must be no larger than 4096 pixels on either side"
                    )
                image.load()
                converted = image.convert(
                    "RGBA" if "A" in image.getbands() else "RGB"
                )
                output = io.BytesIO()
                converted.save(output, format="WEBP", quality=88, method=6)
    except ReportBrandAssetError:
        raise
    except (
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
        OSError,
        UnidentifiedImageError,
        ValueError,
    ) as exc:
        raise ReportBrandAssetError("We could not read that image as a safe logo") from exc

    normalized = output.getvalue()
    if not normalized or len(normalized) > MAX_UPLOAD_BYTES:
        raise ReportBrandAssetError("That logo is too large after processing")
    return normalized, "image/webp"


async def store_brand_logo(
    *,
    team_id: str,
    image_bytes: bytes,
) -> Tuple[str, str]:
    """Store normalized bytes and return `(asset_id, object_name)`."""
    asset_id = uuid.uuid4().hex
    object_name = object_name_for_asset(team_id, asset_id)
    try:
        await asyncio.to_thread(_client().upload_from_bytes, object_name, image_bytes)
    except Exception as exc:
        raise ReportBrandAssetStorageError("Logo upload is unavailable right now") from exc
    return asset_id, object_name


async def delete_brand_logo(object_name: str) -> None:
    """Best-effort cleanup for an upload whose metadata could not be saved."""
    try:
        await asyncio.to_thread(_client().delete, object_name, True)
    except Exception:
        pass


async def load_brand_logo(object_name: str) -> bytes:
    """Load image bytes for the public logo route without logging asset contents."""
    try:
        return await asyncio.to_thread(_client().download_as_bytes, object_name)
    except Exception as exc:
        raise ReportBrandAssetStorageError("Logo asset is unavailable") from exc