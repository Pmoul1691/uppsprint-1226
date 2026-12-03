"""Fulton Grace Focus installs as an app; other tenants get nothing new."""
import json
import struct
from pathlib import Path

from services.partner_hosts import render_fulton_grace_html

PUBLIC = Path(__file__).resolve().parents[2] / "frontend" / "public"
SHELL = """<html><head><title>UpSprint.io</title><link rel="manifest" href="/manifest.json">
</head><body><div id="root"></div></body></html>"""


def png_size(path):
    data = path.read_bytes()[:24]
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    return struct.unpack(">II", data[16:24])


def test_manifest_meets_install_requirements():
    manifest = json.loads((PUBLIC / "brands" / "fulton-grace-manifest.json").read_text())
    assert manifest["name"] == "Fulton Grace Focus" and manifest["short_name"] == "Fulton Grace Focus"
    assert manifest["display"] == "standalone" and manifest["start_url"] == "/app"
    assert manifest["id"] == "/app" and manifest["scope"] == "/"
    sizes = {}
    for icon in manifest["icons"]:
        path = PUBLIC / icon["src"].lstrip("/")
        w, h = png_size(path)
        assert icon["sizes"] == f"{w}x{h}"
        sizes.setdefault(icon.get("purpose", "any"), set()).add(w)
    assert {192, 512} <= sizes["any"] and 512 in sizes["maskable"]
    assert png_size(PUBLIC / "brands" / "fulton-grace-apple-touch.png") == (180, 180)


def test_partner_head_links_manifest_and_registers_worker():
    head = render_fulton_grace_html(SHELL, "/app").split("</head>")[0]
    assert '<link rel="manifest" href="/brands/fulton-grace-manifest.json">' in head
    assert 'href="/manifest.json"' not in head
    assert "navigator.serviceWorker.register('/fulton-grace-sw.js',{scope:'/'})" in head
    assert '<link rel="apple-touch-icon" href="/brands/fulton-grace-apple-touch.png">' in head
    assert '<script src="/install-app.js?v=' in head and 'data-name="Fulton Grace Focus"' in head


def test_install_button_script_is_complete_and_header_aware():
    script = (PUBLIC / "install-app.js").read_text()
    for needed in ("beforeinstallprompt", "display-mode: standalone", "Install the app",
                   "Add to Home Screen", "Add to Dock", "data-install-slot", "upsprintInstall"):
        assert needed in script
    assert "install-app" not in (PUBLIC / "index.html").read_text()


def test_worker_only_handles_page_loads_and_never_caches_api():
    worker = (PUBLIC / "fulton-grace-sw.js").read_text()
    assert 'req.mode !== "navigate"' in worker
    assert "/api/" not in worker
    assert "cache.put" not in worker
    # Main-site shell never mentions the worker, so other tenants are untouched.
    assert "fulton-grace-sw" not in (PUBLIC / "index.html").read_text()
