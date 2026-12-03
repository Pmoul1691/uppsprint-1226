"""Fixed partner origins, host metadata and non-buffering host routing."""
import os
import re
from html import escape
from urllib.parse import parse_qs, urlsplit

from starlette.responses import PlainTextResponse, RedirectResponse

FULTON_GRACE_HOST = "fultongrace.upsprint.io"
FULTON_GRACE_ORIGIN = f"https://{FULTON_GRACE_HOST}"


def is_fulton_grace_destination(value):
    """Recognize the tenant's existing entry paths as well as its exact host."""
    from urllib.parse import urlsplit, parse_qs
    parsed = urlsplit(str(value or ""))
    return (
        parsed.hostname == FULTON_GRACE_HOST
        or parsed.path.rstrip("/") in {"/fulton-grace", "/program/fulton-grace"}
        or (parsed.path == "/join" and parse_qs(parsed.query).get("program") == ["fulton-grace"])
    )
# Shared with the existing OneDay/Sober Founders production entry and OAuth
# allowlists. Never trust a suffix, wildcard or user-supplied origin.
TRUSTED_PARTNER_HOSTS = frozenset({
    "oneday.upsprint.io",
    "soberfounders.upsprint.io",
    FULTON_GRACE_HOST,
})
# OneDay deliberately keeps its existing email completion flow.
FRAGMENT_SESSION_HOSTS = TRUSTED_PARTNER_HOSTS - {"oneday.upsprint.io"}


def partner_signin_attribution_html(destination="", host=""):
    """Attribution for the brief server-rendered partner sign-in bridge."""
    parsed = urlsplit(destination)
    partner_path = (
        parsed.path in {"/oneday", "/sober-founders", "/fulton-grace"}
        or parsed.path.startswith("/program/")
        or (parsed.path == "/join" and bool(parse_qs(parsed.query).get("program")))
    )
    if (
        parsed.hostname not in TRUSTED_PARTNER_HOSTS
        and str(host).lower().removesuffix(":443") not in TRUSTED_PARTNER_HOSTS
        and not partner_path
    ):
        return ""
    return (
        '<footer style="position:fixed;bottom:calc(env(safe-area-inset-bottom) + 1rem);'
        'left:0;right:0;text-align:center;color:#52525b;font:12px/1.5 Arial,sans-serif;">'
        'Powered by <a href="https://upsprint.io" target="_blank" rel="noopener noreferrer" '
        'style="color:inherit;text-underline-offset:2px;">UpSprint.io</a></footer>'
    )


def is_fulton_grace_request(request):
    return _is_fulton_host(request.headers)


def _is_fulton_host(headers):
    # Only a fixed, approved origin is selected. Never construct a public URL
    # from arbitrary forwarded-host input.
    host = headers.get("x-forwarded-host") or headers.get("host", "")
    return host.lower() in {FULTON_GRACE_HOST, FULTON_GRACE_HOST + ":443"}


def render_fulton_grace_html(html, path="/"):
    """Replace head metadata only; the normal CRA app still owns the body."""
    from services.installable_apps import APPS, install_script_tag
    head, separator, tail = html.partition("</head>")
    if not separator:
        return html
    head = re.sub(r"<title\b[^>]*>.*?</title>", "", head, flags=re.I | re.S)
    head = re.sub(
        r'<script\b[^>]*type=["\']application/ld\+json["\'][^>]*>.*?</script>',
        "", head, flags=re.I | re.S,
    )

    def keep_meta(match):
        tag = match.group()
        identity = re.search(r'\b(?:name|property)\s*=\s*["\']([^"\']+)', tag, re.I)
        key = identity.group(1).lower() if identity else ""
        return "" if key in {"description", "robots", "application-name", "apple-mobile-web-app-title", "theme-color"} or key.startswith(("og:", "twitter:")) else tag

    def keep_link(match):
        tag = match.group()
        rel = re.search(r'\brel\s*=\s*["\']([^"\']+)', tag, re.I)
        return "" if rel and rel.group(1).lower() in {"canonical", "icon", "shortcut icon", "apple-touch-icon", "manifest"} else tag

    head = re.sub(r"<meta\b[^>]*>", keep_meta, head, flags=re.I)
    head = re.sub(r"<link\b[^>]*>", keep_link, head, flags=re.I)
    title = "Fulton Grace Focus"
    description = "Fulton Grace Focus: Fulton Grace agents choose a clear Commitment, focus in a Sprint, and work alongside other Fulton Grace agents in a live Room."
    canonical = FULTON_GRACE_ORIGIN + (urlsplit(path).path or "/")
    image = FULTON_GRACE_ORIGIN + "/brands/fulton-grace-social.png"
    metadata = [
        f"<title>{title}</title>",
        '<meta name="robots" content="noindex, nofollow">',
        '<meta name="application-name" content="Fulton Grace Focus">',
        '<meta name="apple-mobile-web-app-title" content="Fulton Grace Focus">',
        '<meta name="theme-color" content="#043B87">',
        f'<meta name="description" content="{description}">',
        f'<link rel="canonical" href="{escape(canonical, quote=True)}">',
        '<link rel="icon" type="image/png" href="/brands/fulton-grace-icon.png">',
        '<link rel="apple-touch-icon" href="/brands/fulton-grace-apple-touch.png">',
        '<link rel="manifest" href="/brands/fulton-grace-manifest.json">',
        '<meta name="mobile-web-app-capable" content="yes">',
        '<meta name="apple-mobile-web-app-capable" content="yes">',
        '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
        # Installable app: only this host registers the worker (page loads only).
        "<script>if('serviceWorker' in navigator){window.addEventListener('load',function(){"
        "navigator.serviceWorker.register('/fulton-grace-sw.js',{scope:'/'}).catch(function(){});});}</script>",
        install_script_tag(APPS[FULTON_GRACE_HOST]),
    ]
    for key, value in {"title": title, "description": description, "url": canonical, "image": image}.items():
        metadata.append(f'<meta property="og:{key}" content="{escape(value, quote=True)}">')
        metadata.append(f'<meta name="twitter:{key}" content="{escape(value, quote=True)}">')
    metadata += ['<meta property="og:site_name" content="Fulton Grace Focus">',
                 '<meta property="og:type" content="website">',
                 '<meta name="twitter:card" content="summary_large_image">']
    return head + "\n" + "\n".join(metadata) + separator + tail


class FultonGraceHostMiddleware:
    """Pure ASGI: never buffer or re-stream static files."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {key.decode("latin-1").lower(): value.decode("latin-1") for key, value in scope.get("headers", [])}
        is_fg = _is_fulton_host(headers)
        path = scope.get("path", "/")
        if is_fg and path == "/robots.txt":
            return await PlainTextResponse("User-agent: *\nDisallow: /\n",
                headers={"X-Robots-Tag": "noindex, nofollow"})(scope, receive, send)
        if is_fg and path in {"/favicon.ico", "/logo192.png", "/logo512.png"}:
            return await RedirectResponse("/brands/fulton-grace-icon.png",
                headers={"X-Robots-Tag": "noindex, nofollow"})(scope, receive, send)
        if (not is_fg and path in {"/fulton-grace", "/program/fulton-grace"}
                and scope.get("method") in {"GET", "HEAD"}
                and os.environ.get("FULTON_GRACE_SUBDOMAIN_LIVE", "").lower() == "true"):
            return await RedirectResponse(FULTON_GRACE_ORIGIN + "/", status_code=302,
                headers={"Cache-Control": "no-store"})(scope, receive, send)

        async def host_send(message):
            if is_fg and message["type"] == "http.response.start":
                message = dict(message)
                message["headers"] = [
                    (key, value) for key, value in message.get("headers", [])
                    if key.lower() != b"x-robots-tag"
                ] + [(b"x-robots-tag", b"noindex, nofollow")]
            await send(message)

        await self.app(scope, receive, host_send)
