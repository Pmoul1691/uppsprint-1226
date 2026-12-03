"""Installable app (PWA) head tags for each UpSprint site.

Fulton Grace Focus gets its full head from services.partner_hosts; every other
site gets its own manifest, home-screen icon, service worker and the shared
"Install the app" script from here. Only fixed hosts are recognised.
"""
import re
from html import escape

# Bump when install-app.js changes so browsers fetch the new copy at once
# (static files are otherwise cached for an hour).
INSTALL_SCRIPT_VERSION = "3"

APPS = {
    "main": {"name": "UpSprint", "key": "upsprint", "color": "#AE4F56", "worker": "/app-sw.js"},
    "oneday.upsprint.io": {"name": "OneDay", "key": "oneday", "color": "#AE4F56", "worker": "/app-sw.js"},
    "soberfounders.upsprint.io": {"name": "Sober Founders", "key": "sober-founders", "color": "#0F8A5F", "worker": "/app-sw.js"},
    "fultongrace.upsprint.io": {"name": "Fulton Grace Focus", "key": "fulton-grace", "color": "#043B87",
                                "worker": "/fulton-grace-sw.js", "icon": "/brands/fulton-grace-focus-192.png"},
}


def app_for_host(host):
    host = str(host or "").split(":", 1)[0].strip().lower()
    return APPS.get(host, APPS["main"])


def install_script_tag(app):
    icon = app.get("icon") or f"/brands/{app['key']}-app-192.png"
    return (
        f'<script src="/install-app.js?v={INSTALL_SCRIPT_VERSION}" '
        f'data-name="{escape(app["name"], quote=True)}" data-icon="{escape(icon, quote=True)}" '
        f'data-color="{escape(app["color"], quote=True)}"></script>'
    )


def worker_script_tag(worker):
    return (
        "<script>if('serviceWorker' in navigator){window.addEventListener('load',function(){"
        f"navigator.serviceWorker.register('{worker}',{{scope:'/'}}).catch(function(){{}});}});}}</script>"
    )


def render_install_head(html, host):
    """Add the site's manifest, icons, worker and install script to <head>."""
    head, separator, tail = html.partition("</head>")
    if not separator:
        return html
    app = app_for_host(host)
    key = app["key"]
    head = re.sub(r'<link\b[^>]*\brel\s*=\s*["\'](?:manifest|apple-touch-icon)["\'][^>]*>', "", head, flags=re.I)
    head = re.sub(r'<meta\b[^>]*\bname\s*=\s*["\'](?:mobile-web-app-capable|apple-mobile-web-app-capable)["\'][^>]*>',
                  "", head, flags=re.I)
    tags = [
        f'<link rel="manifest" href="/brands/{key}-manifest.json">',
        f'<link rel="apple-touch-icon" href="/brands/{key}-app-apple-touch.png">',
        '<meta name="mobile-web-app-capable" content="yes">',
        '<meta name="apple-mobile-web-app-capable" content="yes">',
        worker_script_tag(app["worker"]),
        install_script_tag(app),
    ]
    return head + "\n" + "\n".join(tags) + separator + tail
