"""Every UpSprint site installs as its own app; the right one for each host."""
import json
import struct
from pathlib import Path

from services.installable_apps import INSTALL_SCRIPT_VERSION, app_for_host, render_install_head

PUBLIC = Path(__file__).resolve().parents[2] / "frontend" / "public"
SHELL = """<html><head><title>UpSprint.io</title>
<link rel="apple-touch-icon" href="/upsprint-logo-red-dots.svg"/>
</head><body><div id="root"></div></body></html>"""


def png_size(path):
    data = path.read_bytes()[:24]
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    return struct.unpack(">II", data[16:24])


def test_each_site_gets_its_own_app():
    assert app_for_host("upsprint.io")["key"] == "upsprint"
    assert app_for_host("ultradia-reposit.replit.app")["key"] == "upsprint"
    assert app_for_host("oneday.upsprint.io:443")["key"] == "oneday"
    assert app_for_host("SoberFounders.upsprint.io")["key"] == "sober-founders"
    assert app_for_host("evil.example")["key"] == "upsprint"


def test_head_has_manifest_icon_worker_and_install_script():
    for host, key, name in (("upsprint.io", "upsprint", "UpSprint"),
                            ("oneday.upsprint.io", "oneday", "OneDay"),
                            ("soberfounders.upsprint.io", "sober-founders", "Sober Founders")):
        head = render_install_head(SHELL, host).split("</head>")[0]
        assert f'<link rel="manifest" href="/brands/{key}-manifest.json">' in head
        assert f'<link rel="apple-touch-icon" href="/brands/{key}-app-apple-touch.png">' in head
        assert "upsprint-logo-red-dots.svg" not in head  # old touch icon replaced, not doubled
        assert "navigator.serviceWorker.register('/app-sw.js',{scope:'/'})" in head
        assert f'<script src="/install-app.js?v={INSTALL_SCRIPT_VERSION}" data-name="{name}"' in head
        assert head.count('rel="manifest"') == 1


def test_manifests_and_icons_meet_install_requirements():
    for key in ("upsprint", "oneday", "sober-founders"):
        manifest = json.loads((PUBLIC / "brands" / f"{key}-manifest.json").read_text())
        assert manifest["display"] == "standalone" and manifest["scope"] == "/"
        sizes = {}
        for icon in manifest["icons"]:
            w, h = png_size(PUBLIC / icon["src"].lstrip("/"))
            assert icon["sizes"] == f"{w}x{h}"
            sizes.setdefault(icon.get("purpose", "any"), set()).add(w)
        assert {192, 512} <= sizes["any"] and 512 in sizes["maskable"]
        assert png_size(PUBLIC / "brands" / f"{key}-app-apple-touch.png") == (180, 180)


def test_shared_worker_never_caches_or_touches_api():
    worker = (PUBLIC / "app-sw.js").read_text()
    assert 'req.mode !== "navigate"' in worker
    assert "/api/" not in worker and "cache.put" not in worker and "caches.open" not in worker
