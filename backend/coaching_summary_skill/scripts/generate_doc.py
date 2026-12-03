"""Generate the branded coaching DOCX (summary + agenda) for Pete Moulton.

Exposes:
  - build_document(data, brand, logo_dir, output_path)  -> writes the DOCX
  - validate_no_em_dash(output_path)                    -> raises AssertionError if em dashes present

Data schema (dict):
{
  "client_name": "Sarah Johnson",
  "session_date": "April 16, 2026",
  "next_session_date": "April 23, 2026",
  "session_number": "Session 12",
  "session_overview": "Three-sentence paragraph.",
  "key_wins": ["Won listing at 1234 Oak St.", "Closed $480K condo deal", ...],
  "pull_quote": {"text": "I'm finally seeing the pipeline fill.",
                 "attribution": "Sarah Johnson, on the March push"},
  "pipeline": {                       # or "business_review" for non-RE
      "is_real_estate": True,
      "active_listings": ["..."],
      "buyer_pipeline": ["..."],
      "recent_appointment": ["..."],
  },
  "strategies": [
      {"title": "Listing appointments are always two or three steps",
       "description": "Two-three sentence explanation."},
      ...
  ],
  "action_items": [
      {"n": 1, "action": "Call the appraiser for 1234 Oak St.",
       "owner": "Sarah", "due": "This week"},
      ...
  ],
  "open_items": ["Continuing the Thursday night outreach cadence.", ...],
  "key_insights": ["Pipeline is healthy but over-indexed on buyers.", ...],
  "closing_quote": "You do not need more leads. You need better follow-up.",
  "agenda_items": [
      # First ALWAYS "Accountability Review" 10 min, last ALWAYS "Commitments for the Week" 5 min
      {"number": 1, "title": "Accountability Review", "time": "10 min",
       "bullets": ["Did you text the appraiser?", "Did you send the CMA?", ...]},
      ...
      {"number": 6, "title": "Commitments for the Week", "time": "5 min",
       "bullets": ["Commit to X", "Commit to Y",
                   "Next session: ___________________"]},
  ],
  "agenda_closing_quote": "Pace beats intensity. Every week.",
}

Usage from CLI:
  python generate_doc.py --validate /path/to/file.docx      # em-dash check only
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

try:
    from docx import Document
    from docx.enum.table import WD_ALIGN_VERTICAL
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Inches, Pt, RGBColor, Emu
except ImportError:
    # Allow --validate to still work by deferring import error
    Document = None  # type: ignore


# ---------------------------------------------------------------------------
# Brand configs
# ---------------------------------------------------------------------------

BRANDS = {
    "fulton_grace": {
        "name": "Fulton Grace Realty",
        "primary": "E8622A",
        "light": "FDECE4",
        "mid": "F5B595",
        "charcoal": "2C2410",
        "cream": "FDFAF4",
        "body": "3A3A3A",
        "muted": "6B6B6B",
        "white": "FFFFFF",
        "footer_text": "Peter Moulton  |  peter@fultongrace.com  |  Fulton Grace Realty",
        "final_cta_bold": "Peter Moulton, VP of Agent Development",
        "final_cta_email": "peter@fultongrace.com",
        "final_cta_extra": None,
        "logo_small": "fg_logo_small.png",
        "logo_large": "fg_logo_large.png",
        "logo_footer": None,  # Fulton Grace has no inline footer mark
        "small_width_in": 2.1,
        "large_width_in": 2.6,
    },
    "ultradian": {
        "name": "Ultradian Partners",
        "primary": "AD893E",
        "light": "F5EDD6",
        "mid": "E8D4A0",
        "charcoal": "2C2410",
        "cream": "FDFAF4",
        "body": "3A3A3A",
        "muted": "6B6B6B",
        "white": "FFFFFF",
        "footer_text": "Peter Moulton  |  growth@ultradianpartners.com  |  ultradianpartners.com",
        "final_cta_bold": "Peter Moulton, Founder",
        "final_cta_email": "growth@ultradianpartners.com",
        "final_cta_extra": "773-255-3131",
        "logo_small": "bloom_small.png",
        "logo_large": "bloom_large.png",
        "logo_footer": "bloom_footer.png",
        "small_width_in": 85 / 96,      # 85px at 96 DPI
        "large_width_in": 130 / 96,     # 130px at 96 DPI
    },
}

FONT = "Georgia"


def validate_brand_assets(brand_key: str, logo_dir: str | Path) -> dict[str, Path]:
    """Return required logo paths, or fail clearly for missing/invalid assets."""
    if brand_key not in BRANDS:
        raise ValueError(f"Unknown brand: {brand_key}. Use 'fulton_grace' or 'ultradian'.")
    try:
        from PIL import Image
    except ImportError as exc:
        raise RuntimeError("Pillow is required to validate coaching report logos") from exc

    brand = BRANDS[brand_key]
    root = Path(logo_dir)
    names = [brand["logo_small"], brand["logo_large"]]
    if brand.get("logo_footer"):
        names.append(brand["logo_footer"])
    paths: dict[str, Path] = {}
    for name in names:
        path = root / name
        if not path.is_file():
            raise FileNotFoundError(f"Required {brand['name']} logo is missing: {path}")
        try:
            with Image.open(path) as image:
                image.verify()
            with Image.open(path) as image:
                rgba = image.convert("RGBA")
                if (
                    rgba.width < 1
                    or rgba.height < 1
                    or rgba.getchannel("A").getbbox() is None
                ):
                    raise ValueError("logo has no visible pixels")
        except Exception as exc:
            raise ValueError(f"Required {brand['name']} logo is invalid: {path}") from exc
        paths[name] = path
    return paths


# ---------------------------------------------------------------------------
# XML helpers (from the spec). python-docx does NOT honor widths without these.
# ---------------------------------------------------------------------------

def _set_table_fixed_layout(table):
    """Force fixed column widths via tblLayout=fixed."""
    tbl = table._tbl
    tbl_pr = tbl.find(qn("w:tblPr"))
    if tbl_pr is None:
        tbl_pr = OxmlElement("w:tblPr")
        tbl.insert(0, tbl_pr)
    layout = tbl_pr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tbl_pr.append(layout)
    layout.set(qn("w:type"), "fixed")


def _set_table_grid(table, widths_dxa):
    """Replace tblGrid with explicit widths in DXA (1 in = 1440 DXA)."""
    tbl = table._tbl
    existing = tbl.find(qn("w:tblGrid"))
    if existing is not None:
        tbl.remove(existing)
    grid = OxmlElement("w:tblGrid")
    for w in widths_dxa:
        gc = OxmlElement("w:gridCol")
        gc.set(qn("w:w"), str(w))
        grid.append(gc)
    tbl_pr = tbl.find(qn("w:tblPr"))
    if tbl_pr is not None:
        tbl_pr.addnext(grid)
    else:
        tbl.insert(0, grid)


def _set_cell_width_twips(cell, twips):
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_w = tc_pr.find(qn("w:tcW"))
    if tc_w is None:
        tc_w = OxmlElement("w:tcW")
        tc_pr.append(tc_w)
    tc_w.set(qn("w:w"), str(twips))
    tc_w.set(qn("w:type"), "dxa")


def set_cell_background(cell, color_hex):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color_hex)
    tc_pr.append(shd)


def set_cell_borders(cell, top=None, bottom=None, left=None, right=None,
                     color="CCCCCC", size="4"):
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_borders = OxmlElement("w:tcBorders")
    for side, value in [("top", top), ("bottom", bottom),
                        ("left", left), ("right", right)]:
        border = OxmlElement(f"w:{side}")
        if value is None or value == "nil":
            border.set(qn("w:val"), "nil")
        else:
            border.set(qn("w:val"), value)
            border.set(qn("w:sz"), size)
            border.set(qn("w:color"), color)
        tc_borders.append(border)
    tc_pr.append(tc_borders)


def add_para_border(paragraph, side, color_hex, size="8", space="4"):
    p_pr = paragraph._p.get_or_add_pPr()
    p_bdr = OxmlElement("w:pBdr")
    border = OxmlElement(f"w:{side}")
    border.set(qn("w:val"), "single")
    border.set(qn("w:sz"), size)
    border.set(qn("w:space"), space)
    border.set(qn("w:color"), color_hex)
    p_bdr.append(border)
    p_pr.append(p_bdr)


def add_para_shading(paragraph, color_hex):
    p_pr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color_hex)
    p_pr.append(shd)


# ---------------------------------------------------------------------------
# Runs / paragraphs
# ---------------------------------------------------------------------------

def _run(paragraph, text, *, bold=False, italic=False, size=11,
         color="3A3A3A", font=FONT):
    r = paragraph.add_run(text)
    r.bold = bold
    r.italic = italic
    r.font.name = font
    r.font.size = Pt(size)
    if color:
        r.font.color.rgb = RGBColor.from_string(color)
    return r


def _center(p):
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    return p


def _spacing(p, before_pt=None, after_pt=None, line=None):
    pf = p.paragraph_format
    if before_pt is not None:
        pf.space_before = Pt(before_pt)
    if after_pt is not None:
        pf.space_after = Pt(after_pt)
    if line is not None:
        pf.line_spacing = line
    return p


# ---------------------------------------------------------------------------
# Section helpers
# ---------------------------------------------------------------------------

def _add_section_title(doc, text, brand):
    p = doc.add_paragraph()
    _spacing(p, before_pt=16, after_pt=8)
    _run(p, text, bold=True, size=15, color=brand["charcoal"])
    add_para_border(p, "bottom", brand["primary"], size="8", space="4")
    return p


def _add_subheading(doc, text, brand):
    p = doc.add_paragraph()
    _spacing(p, before_pt=10, after_pt=4)
    _run(p, text, bold=True, size=11.5, color=brand["charcoal"])
    return p


def _add_body(doc, text, brand):
    p = doc.add_paragraph()
    _spacing(p, before_pt=4, after_pt=4, line=1.35)
    _run(p, text, size=11, color=brand["body"])
    return p


def _add_bullet(doc, text, brand, size=11):
    p = doc.add_paragraph(style="List Bullet")
    _spacing(p, before_pt=2, after_pt=2, line=1.3)
    _run(p, text, size=size, color=brand["body"])
    return p


def _add_logo(doc, logo_path, width_in):
    """Centered logo paragraph."""
    p = doc.add_paragraph()
    _spacing(p, before_pt=0, after_pt=6)
    _center(p)
    run = p.add_run()
    run.add_picture(str(logo_path), width=Inches(width_in))
    return p


def _add_title(doc, text, brand):
    p = doc.add_paragraph()
    _center(p)
    _spacing(p, before_pt=6, after_pt=2)
    _run(p, text, bold=True, size=20, color=brand["charcoal"])


def _add_subtitle(doc, text, brand):
    p = doc.add_paragraph()
    _center(p)
    _spacing(p, before_pt=2, after_pt=2)
    _run(p, text, italic=True, size=13, color=brand["primary"])


def _add_coach_line(doc, brand):
    p = doc.add_paragraph()
    _center(p)
    _spacing(p, before_pt=0, after_pt=8)
    _run(p, f"Coach: Peter Moulton  |  {brand['name']}", size=11, color=brand["muted"])


def _add_info_bar(doc, client_name, session_label, date_str, brand):
    """4-column info bar: CLIENT | COACH | DATE | SESSION with top/bottom rules."""
    table = doc.add_table(rows=2, cols=4)
    _set_table_fixed_layout(table)
    widths = [2340, 2340, 2340, 2340]  # 4 x 1.625" = 6.5"
    _set_table_grid(table, widths)

    labels = ["CLIENT", "COACH", "DATE", "SESSION"]
    values = [client_name, "Peter Moulton", date_str, session_label]

    for i, (lbl, val, w) in enumerate(zip(labels, values, widths)):
        label_cell = table.rows[0].cells[i]
        value_cell = table.rows[1].cells[i]
        _set_cell_width_twips(label_cell, w)
        _set_cell_width_twips(value_cell, w)

        # Top border thick primary, bottom border thin gray, sides nil
        set_cell_borders(label_cell,
                         top="single", bottom="nil", left="nil", right="nil",
                         color=brand["primary"], size="18")
        set_cell_borders(value_cell,
                         top="nil", bottom="single", left="nil", right="nil",
                         color="CCCCCC", size="4")

        lp = label_cell.paragraphs[0]
        _spacing(lp, before_pt=6, after_pt=2)
        _run(lp, lbl, bold=True, size=8, color=brand["primary"])

        vp = value_cell.paragraphs[0]
        _spacing(vp, before_pt=2, after_pt=6)
        _run(vp, val, size=10.5, color=brand["charcoal"])


def _add_pull_quote(doc, text, attribution, brand):
    """Left-border styled quote block."""
    # Quote text
    p = doc.add_paragraph()
    _spacing(p, before_pt=10, after_pt=2)
    add_para_border(p, "left", brand["primary"], size="18", space="8")
    add_para_shading(p, brand["light"])
    p.paragraph_format.left_indent = Inches(0.15)
    _run(p, f"\u201C{text}\u201D", italic=True, size=11, color=brand["charcoal"])

    # Attribution
    a = doc.add_paragraph()
    _spacing(a, before_pt=0, after_pt=10)
    add_para_border(a, "left", brand["primary"], size="18", space="8")
    add_para_shading(a, brand["light"])
    a.paragraph_format.left_indent = Inches(0.15)
    _run(a, attribution, italic=True, size=10, color=brand["muted"])


def _add_strategy(doc, n, title, description, brand):
    title_p = doc.add_paragraph()
    _spacing(title_p, before_pt=10, after_pt=2)
    _run(title_p, f"{n}. {title}", bold=True, size=11.5, color=brand["charcoal"])

    desc_p = doc.add_paragraph()
    _spacing(desc_p, before_pt=0, after_pt=4, line=1.35)
    desc_p.paragraph_format.left_indent = Inches(0.25)
    _run(desc_p, description, size=10.5, color=brand["body"])


def _add_action_items_table(doc, items, brand):
    headers = ["#", "Action Item", "Owner", "Due"]
    widths = [720, 6480, 1080, 1080]  # sum = 9360 (6.5")

    table = doc.add_table(rows=1 + len(items), cols=4)
    _set_table_fixed_layout(table)
    _set_table_grid(table, widths)

    # Header row
    for i, h in enumerate(headers):
        cell = table.rows[0].cells[i]
        _set_cell_width_twips(cell, widths[i])
        set_cell_background(cell, brand["charcoal"])
        set_cell_borders(cell,
                         top="single", bottom="single", left="single", right="single",
                         color=brand["charcoal"], size="4")
        p = cell.paragraphs[0]
        _spacing(p, before_pt=4, after_pt=4)
        if i == 0:
            _center(p)
        _run(p, h, bold=True, size=10, color=brand["white"])

    # Data rows, alternating cream and brand-light
    for row_idx, item in enumerate(items):
        bg = brand["cream"] if row_idx % 2 == 0 else brand["light"]
        row = table.rows[row_idx + 1]
        cells = [
            (str(item.get("n", row_idx + 1)), widths[0], WD_ALIGN_PARAGRAPH.CENTER),
            (item.get("action", ""),           widths[1], WD_ALIGN_PARAGRAPH.LEFT),
            (item.get("owner", ""),            widths[2], WD_ALIGN_PARAGRAPH.LEFT),
            (item.get("due", ""),              widths[3], WD_ALIGN_PARAGRAPH.LEFT),
        ]
        for i, (text, w, align) in enumerate(cells):
            cell = row.cells[i]
            _set_cell_width_twips(cell, w)
            set_cell_background(cell, bg)
            set_cell_borders(cell,
                             top="single", bottom="single",
                             left="single", right="single",
                             color="DEDEDE", size="4")
            p = cell.paragraphs[0]
            p.alignment = align
            _spacing(p, before_pt=4, after_pt=4, line=1.25)
            _run(p, text, size=10, color=brand["charcoal"])


def _add_agenda_item(doc, number, title, time, bullets, brand):
    """Header row: [number | title | time], then 3-5 bullets underneath."""
    widths = [792, 6768, 1800]  # 0.55", 4.7", 1.25"
    table = doc.add_table(rows=1, cols=3)
    _set_table_fixed_layout(table)
    _set_table_grid(table, widths)

    num_cell, title_cell, time_cell = table.rows[0].cells

    # Number cell: primary brand background
    _set_cell_width_twips(num_cell, widths[0])
    set_cell_background(num_cell, brand["primary"])
    set_cell_borders(num_cell, top="single", bottom="single", left="single", right="nil",
                     color=brand["primary"], size="4")
    np_ = num_cell.paragraphs[0]
    _center(np_)
    _spacing(np_, before_pt=4, after_pt=4)
    _run(np_, str(number), bold=True, size=14, color=brand["white"])

    # Title cell: charcoal bg, white title
    _set_cell_width_twips(title_cell, widths[1])
    set_cell_background(title_cell, brand["charcoal"])
    set_cell_borders(title_cell, top="single", bottom="single", left="nil", right="nil",
                     color=brand["charcoal"], size="4")
    tp = title_cell.paragraphs[0]
    _spacing(tp, before_pt=4, after_pt=4)
    _run(tp, title, bold=True, size=12, color=brand["white"])

    # Time cell: charcoal bg, mid-brand italic, right-aligned
    _set_cell_width_twips(time_cell, widths[2])
    set_cell_background(time_cell, brand["charcoal"])
    set_cell_borders(time_cell, top="single", bottom="single", left="nil", right="single",
                     color=brand["charcoal"], size="4")
    timep = time_cell.paragraphs[0]
    timep.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    _spacing(timep, before_pt=4, after_pt=4)
    _run(timep, time, italic=True, size=10, color=brand["mid"])

    # Bullets below
    for b in bullets:
        bp = doc.add_paragraph(style="List Bullet")
        _spacing(bp, before_pt=2, after_pt=2, line=1.3)
        _run(bp, b, size=10.5, color=brand["body"])

    # Small trailing spacer
    spacer = doc.add_paragraph()
    _spacing(spacer, before_pt=0, after_pt=2)


def _add_closing_quote(doc, quote, brand, size=12.5):
    p = doc.add_paragraph()
    _center(p)
    _spacing(p, before_pt=20, after_pt=2)
    _run(p, f"\u201C{quote}\u201D", italic=True, size=size, color=brand["charcoal"])

    a = doc.add_paragraph()
    _center(a)
    _spacing(a, before_pt=0, after_pt=8)
    _run(a, "Peter Moulton", italic=True, size=10, color=brand["muted"])


def _add_final_block(doc, brand, logo_dir):
    """Large logo, thin rule, bold CTA line on last page."""
    large_path = Path(logo_dir) / brand["logo_large"]
    lp = doc.add_paragraph()
    _center(lp)
    _spacing(lp, before_pt=14, after_pt=4)
    run = lp.add_run()
    run.add_picture(str(large_path), width=Inches(brand["large_width_in"]))

    # Thin rule in brand primary
    rule = doc.add_paragraph()
    _center(rule)
    _spacing(rule, before_pt=2, after_pt=8)
    add_para_border(rule, "bottom", brand["primary"], size="6", space="2")

    # CTA line
    cta = doc.add_paragraph()
    _center(cta)
    _spacing(cta, before_pt=0, after_pt=6)
    _run(cta, brand["final_cta_bold"], bold=True, size=11, color=brand["charcoal"])
    _run(cta, "  |  ", size=11, color=brand["muted"])
    _run(cta, brand["final_cta_email"], size=11, color=brand["primary"])
    if brand["final_cta_extra"]:
        _run(cta, "  |  ", size=11, color=brand["muted"])
        _run(cta, brand["final_cta_extra"], size=11, color=brand["charcoal"])


# ---------------------------------------------------------------------------
# Footer
# ---------------------------------------------------------------------------

def _configure_footer(section, brand, logo_dir):
    footer = section.footer
    p = footer.paragraphs[0]
    _center(p)

    if brand.get("logo_footer"):
        footer_png = Path(logo_dir) / brand["logo_footer"]
        run = p.add_run()
        run.add_picture(str(footer_png), width=Inches(30 / 96))
        _run(p, "  ", size=8.5, color=brand["muted"])

    _run(p, brand["footer_text"], size=8.5, color=brand["muted"])


# ---------------------------------------------------------------------------
# Page setup
# ---------------------------------------------------------------------------

def _configure_page(section):
    section.page_height = Inches(11)
    section.page_width = Inches(8.5)
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)


# ---------------------------------------------------------------------------
# Main builder
# ---------------------------------------------------------------------------

def build_document(data: dict, brand_key: str, logo_dir: str, output_path: str) -> str:
    """Build the full DOCX. Returns absolute path to the saved file."""
    if Document is None:
        sys.exit("ERROR: python-docx not installed. pip install python-docx --break-system-packages")
    if brand_key not in BRANDS:
        raise ValueError(f"Unknown brand: {brand_key}. Use 'fulton_grace' or 'ultradian'.")

    brand = BRANDS[brand_key]
    logo_dir = Path(logo_dir)
    validate_brand_assets(brand_key, logo_dir)

    doc = Document()
    # Set default font globally on the Normal style
    style = doc.styles["Normal"]
    style.font.name = FONT
    style.font.size = Pt(11)

    section = doc.sections[0]
    _configure_page(section)
    _configure_footer(section, brand, logo_dir)

    # -------- SUMMARY PAGE --------
    small_logo = logo_dir / brand["logo_small"]
    _add_logo(doc, small_logo, brand["small_width_in"])

    _add_title(doc, "COACHING SESSION SUMMARY", brand)
    _add_subtitle(doc, f"{data['client_name']}  |  {data['session_date']}", brand)
    _add_coach_line(doc, brand)
    _add_info_bar(
        doc,
        client_name=data["client_name"],
        session_label=data.get("session_number", "Session"),
        date_str=data["session_date"],
        brand=brand,
    )

    # Session Overview
    _add_section_title(doc, "Session Overview", brand)
    _add_body(doc, data["session_overview"], brand)

    # Key Wins
    _add_section_title(doc, "Key Wins", brand)
    for w in data["key_wins"]:
        _add_bullet(doc, w, brand)

    # Pull Quote
    pq = data["pull_quote"]
    _add_pull_quote(doc, pq["text"], pq["attribution"], brand)

    # Pipeline or Business Review
    pipeline = data["pipeline"]
    if pipeline.get("is_real_estate", True):
        _add_section_title(doc, "Pipeline Review", brand)
        if pipeline.get("active_listings"):
            _add_subheading(doc, "Active / Upcoming Listings:", brand)
            for b in pipeline["active_listings"]:
                _add_bullet(doc, b, brand)
        if pipeline.get("buyer_pipeline"):
            _add_subheading(doc, "Buyer Pipeline:", brand)
            for b in pipeline["buyer_pipeline"]:
                _add_bullet(doc, b, brand)
        if pipeline.get("recent_appointment"):
            _add_subheading(doc, "Recent Appointment (Debrief):", brand)
            for b in pipeline["recent_appointment"]:
                _add_bullet(doc, b, brand)
    else:
        _add_section_title(doc, "Business Review", brand)
        for subhead_key, subhead_label in [
            ("active_projects", "Active Projects:"),
            ("revenue_pipeline", "Revenue Pipeline:"),
            ("operations", "Operations:"),
        ]:
            items = pipeline.get(subhead_key)
            if items:
                _add_subheading(doc, subhead_label, brand)
                for b in items:
                    _add_bullet(doc, b, brand)

    # Strategies
    _add_section_title(doc, "Key Strategies Discussed", brand)
    for i, s in enumerate(data["strategies"], start=1):
        _add_strategy(doc, i, s["title"], s["description"], brand)

    # Action Items
    _add_section_title(doc, "Action Items", brand)
    _add_action_items_table(doc, data["action_items"], brand)

    # Open Items
    _add_section_title(doc, "Open Items", brand)
    for o in data["open_items"]:
        _add_bullet(doc, o, brand)

    # Key Insights
    _add_section_title(doc, "Key Insights", brand)
    for k in data["key_insights"]:
        _add_bullet(doc, k, brand)

    # Closing Quote
    _add_closing_quote(doc, data["closing_quote"], brand)

    # Page Break to Agenda
    doc.add_page_break()

    # -------- AGENDA PAGE --------
    _add_logo(doc, small_logo, brand["small_width_in"])

    _add_title(doc, "COACHING SESSION AGENDA", brand)
    _add_subtitle(doc, f"{data['client_name']}  |  {data['next_session_date']}", brand)
    _add_coach_line(doc, brand)
    _add_info_bar(
        doc,
        client_name=data["client_name"],
        session_label="Next Session",
        date_str=data["next_session_date"],
        brand=brand,
    )

    _add_section_title(doc, "Session Agenda", brand)
    for item in data["agenda_items"]:
        _add_agenda_item(
            doc,
            number=item["number"],
            title=item["title"],
            time=item["time"],
            bullets=item["bullets"],
            brand=brand,
        )

    _add_closing_quote(doc, data.get("agenda_closing_quote", data["closing_quote"]), brand)

    # Final block (large logo + rule + CTA)
    _add_final_block(doc, brand, logo_dir)

    output_path = str(Path(output_path).absolute())
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    doc.save(output_path)
    return output_path


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

def validate_no_em_dash(path: str) -> None:
    """Raise AssertionError if any em dash is present."""
    from docx import Document as _Doc
    doc = _Doc(path)
    for p in doc.paragraphs:
        assert "\u2014" not in p.text, f"Em dash found: {p.text!r}"
    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    assert "\u2014" not in p.text, f"Em dash in table: {p.text!r}"


def main():
    parser = argparse.ArgumentParser(description="Validate or inspect a coaching DOCX.")
    parser.add_argument("--validate", help="Path to a DOCX to check for em dashes.")
    args = parser.parse_args()
    if args.validate:
        validate_no_em_dash(args.validate)
        print(f"OK: no em dashes in {args.validate}")


if __name__ == "__main__":
    main()
