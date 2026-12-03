"""Build a self-contained review from the authorized four-host evidence."""
import base64
from html import escape
import io
import json
from pathlib import Path
import re

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "generated-artifacts/stage5-marketing"
SITES = [
    ("upsprint", "UpSprint", "upsprint.io", "#AE4F56", "5.182"),
    ("oneday", "OneDay", "oneday.upsprint.io", "#B45D5A", "4.512"),
    ("soberfounders", "Sober Founders", "soberfounders.upsprint.io", "#0F875D", "4.522"),
    ("fultongrace", "Fulton Grace Focus", "fultongrace.upsprint.io", "#043B87", "10.603"),
]
VIEWS = [("entry", "Entry"), ("today", "Today"), ("timer", "Running Sprint"),
         ("results", "Results"), ("room", "Private Room with two members")]


def image_uri(file):
    raw = file.read_bytes()
    with Image.open(file) as original:
        original.load()
        image = original.convert("RGB")
        buf = io.BytesIO()
        image.save(buf, "JPEG", quality=84, optimize=True)
        encoded = buf.getvalue()
        mime = "image/jpeg"
        if len(raw) <= len(encoded):
            encoded, mime = raw, "image/png"
        return f"data:{mime};base64," + base64.b64encode(encoded).decode("ascii")


def build():
    sections = []
    evidence = {}
    count = 0
    for slug, name, host, accent, contrast in SITES:
        folder = OUT / "sites" / slug
        raw = (folder / "evidence.json").read_text()
        assert not re.search(r"\beyJ[\w-]+\.[\w-]+\.[\w-]+\b", raw), "Session data must not enter review"
        evidence[slug] = json.loads(raw)
        cards = []
        for view, label in VIEWS:
            pair = []
            for width in [1280, 390]:
                file = folder / f"{view}-{width}.png"
                assert file.is_file(), f"Missing required capture: {file.name}"
                caption = f"{name}: {label}, {width}px"
                pair.append(
                    f'<figure><button class="picture" type="button" aria-label="Open {escape(caption)}">'
                    f'<img loading="lazy" class="{"phone" if width == 390 else "desktop"}" '
                    f'src="{image_uri(file)}" alt="{escape(caption)}"></button>'
                    f'<figcaption>{width}px {"phone" if width == 390 else "desktop"} · '
                    f'Click to inspect full capture</figcaption></figure>'
                )
                count += 1
            cards.append(f'<h3>{label}</h3><div class="pair">{"".join(pair)}</div>')
        sections.append(
            f'<section id="{slug}"><h2>{escape(name)}</h2><p>{host} · '
            f'<span class="swatch" style="background:{accent}"></span> {accent} · '
            f'{contrast}:1 with white button text</p>{"".join(cards)}</section>'
        )
    assert count == 40
    report = escape((ROOT / "docs/shared-design-final-review.md").read_text())
    evidence_text = escape(json.dumps(evidence, indent=2))
    html = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Four-site shared design review</title><style>
*{box-sizing:border-box}body{margin:0;background:#F7F6F3;color:#0B0B12;
font:16px/1.5 Inter,system-ui,sans-serif}main{max-width:1440px;margin:auto;padding:24px}
h1{font-size:40px;line-height:1.1}h2{font-size:28px}h3{font-size:20px;margin-top:32px}
header,section,details{background:white;border:1px solid #E7E5E0;border-radius:16px;
padding:24px;margin-bottom:24px}nav{display:flex;gap:12px;flex-wrap:wrap}
a{color:#4A4A5A;padding:10px 16px;border:1px solid #D6D3CC;border-radius:999px;text-decoration:none}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}figure{margin:0;min-width:0}
.picture{display:block;overflow:hidden;width:100%;height:660px;border:1px solid #E7E5E0;
border-radius:10px;background:#F7F6F3;padding:0;cursor:zoom-in;text-align:center}
.picture img{display:block;object-fit:cover;object-position:top;width:100%;height:100%}
.picture img.phone{max-width:390px;margin:auto}
figcaption{font-size:14px;color:#4A4A5A;margin:8px 0 16px}.swatch{display:inline-block;
width:16px;height:16px;border-radius:50%;vertical-align:middle}
summary{cursor:pointer;font-weight:600;min-height:44px}pre{white-space:pre-wrap;
overflow-wrap:anywhere;font:14px/1.6 ui-monospace,monospace}dialog{border:0;padding:16px;
width:96vw;max-width:1500px;height:94vh;border-radius:16px;overflow:auto;background:#F7F6F3}
dialog::backdrop{background:#0B0B12CC}dialog img{display:block;max-width:none;margin:auto}
dialog button{position:sticky;top:0;min-height:44px;padding:8px 24px;border:1px solid #D6D3CC;
border-radius:999px;background:white;color:#0B0B12;cursor:pointer}
@media(max-width:700px){main{padding:12px}header,section,details{padding:16px}
h1{font-size:28px}.pair{grid-template-columns:1fr}.picture{height:650px}}
</style><main><header><h1>Four-site shared design review</h1>
<p><strong>Workspace only. Nothing was published.</strong></p>
<p>40 light-mode captures: entry, Today, running Sprint, Results and a private Room,
at 1280px and 390px for all four sites.</p>
<p>Exact hostnames were routed to workspace code and isolated test services.
Signed-in captures use authorized synthetic accounts. Room images use two real
local video connections with synthetic cameras, not physical devices or a hosted SFU.</p>
<nav>"""
    html += "".join(f'<a href="#{slug}">{escape(name)}</a>' for slug, name, *_ in SITES)
    html += '</nav></header><details><summary>Results, commands, rollback references and limits</summary>'
    html += f"<pre>{report}</pre></details>" + "".join(sections)
    html += f'<details><summary>Browser evidence records</summary><pre>{evidence_text}</pre></details>'
    html += """</main><dialog><button type="button">Close full capture</button><img alt=""></dialog>
<script>const d=document.querySelector('dialog');document.querySelectorAll('.picture').forEach(b=>{
b.addEventListener('click',()=>{const i=b.querySelector('img'),v=d.querySelector('img');
v.src=i.src;v.alt=i.alt;d.showModal();d.scrollTop=0;d.scrollLeft=0;});});
d.querySelector('button').addEventListener('click',()=>d.close());</script></html>"""
    destination = OUT / "four-site-review.html"
    destination.write_text(html)
    print(f"Built {count} labeled captures: {destination.relative_to(ROOT)} ({destination.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build()
