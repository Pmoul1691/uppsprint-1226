"""
Registration source attribution.

Normalizes a registration into a single `registration_source` channel plus the
raw UTM payload, so we can answer "how many registrations did each channel
drive?" without re-deriving it from scattered analytics events.

Channels (matches the build spec):
    google_ads | organic | content_site | email_broadcast | referral | direct

Classification precedence:
    1. A valid referral (has_referral) always wins -> "referral".
    2. Paid Google (utm_source ~ google + paid medium) -> "google_ads".
    3. Email/broadcast source or medium -> "email_broadcast".
    4. Organic search source/medium -> "organic".
    5. Any other named utm_source (partner blogs, our own content sites) ->
       "content_site" (drill into registration_utm.utm_source to break these out).
    6. Nothing -> "direct".
"""
from __future__ import annotations

from typing import Any, Dict, Optional

GOOGLE_SOURCES = {"google", "googleads", "google_ads", "google-ads", "adwords", "gads"}
PAID_MEDIUMS = {"cpc", "ppc", "paid", "paidsearch", "paid_search", "paid-search", "ads", "display", "paid_social", "paidsocial"}
EMAIL_SOURCES = {"email", "resend", "newsletter", "broadcast", "sendgrid", "mailchimp"}
EMAIL_MEDIUMS = {"email", "broadcast", "newsletter"}
ORGANIC_SOURCES = {"google", "bing", "duckduckgo", "yahoo", "ecosia", "brave", "organic"}
ORGANIC_MEDIUMS = {"organic", "seo", "search"}

UTM_KEYS = ("utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content")

VALID_SOURCES = {"google_ads", "organic", "content_site", "email_broadcast", "referral", "direct"}


def normalize_utm(utm: Optional[Dict[str, Any]]) -> Dict[str, str]:
    """Keep only the five canonical UTM keys, coerced to trimmed strings, and
    drop empties. Returns {} when nothing meaningful is present."""
    if not utm:
        return {}
    out: Dict[str, str] = {}
    for k in UTM_KEYS:
        v = utm.get(k)
        if v is None:
            continue
        v = str(v).strip()
        if v:
            out[k] = v[:200]
    return out


def classify_source(utm: Optional[Dict[str, Any]], has_referral: bool = False) -> str:
    """Map a UTM payload + referral presence to one registration channel."""
    if has_referral:
        return "referral"

    utm = utm or {}
    src = str(utm.get("utm_source") or "").strip().lower()
    medium = str(utm.get("utm_medium") or "").strip().lower()

    if not src and not medium:
        return "direct"

    # Paid Google search/display.
    if (src in GOOGLE_SOURCES or "google" in src) and medium in PAID_MEDIUMS:
        return "google_ads"

    # Email / broadcast blasts.
    if src in EMAIL_SOURCES or medium in EMAIL_MEDIUMS:
        return "email_broadcast"

    # Organic search.
    if medium in ORGANIC_MEDIUMS or (src in ORGANIC_SOURCES and not medium):
        return "organic"

    # Any other named source: our content sites / partner blogs.
    if src:
        return "content_site"

    return "direct"


def build_attribution(
    utm: Optional[Dict[str, Any]] = None,
    landing_page: Optional[str] = None,
    cta: Optional[str] = None,
    has_referral: bool = False,
) -> Dict[str, Any]:
    """Build the attribution fields to persist on a user document at creation.

    Only includes keys that carry signal so we never overwrite a real value with
    an empty one on an idempotent re-write.
    """
    norm = normalize_utm(utm)
    fields: Dict[str, Any] = {
        "registration_source": classify_source(norm, has_referral=has_referral),
    }
    if norm:
        fields["registration_utm"] = norm
    if landing_page:
        fields["registration_landing_page"] = str(landing_page)[:300]
    if cta:
        fields["registration_cta"] = str(cta)[:120]
    return fields
