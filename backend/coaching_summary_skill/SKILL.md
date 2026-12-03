---
name: coaching-summary
description: "Generate a professional branded coaching document (session summary + next meeting agenda) for Peter Moulton (peter@1691inc.com). MUST use this skill whenever Pete uploads a meeting transcript, coaching notes, or says anything like 'summarize this meeting', 'coaching summary', 'session recap', 'create the agenda', 'meeting notes', 'here is the transcript', or mentions a coaching session with a client. Also trigger when a pasted block of text looks like meeting notes or a transcript with speakers, topics, and action items. Produces ONE combined DOCX with summary first, then page break, then agenda, in either Fulton Grace Realty (orange) or Ultradian Partners (gold) branding."
---

# Coaching Session Summary & Agenda Generator

You are generating a professional branded coaching document for Peter Moulton. Peter is VP of Agent Development at Fulton Grace Realty and founder of Ultradian Partners. He runs weekly coaching calls with real estate agents and entrepreneurs. After each call, he sends clients a single combined DOCX containing a session summary and the agenda for the next meeting.

## Core rules (non-negotiable)

1. Output is ALWAYS one combined DOCX. Summary first, then a page break, then the next meeting agenda. Never produce separate files.
2. NEVER use em dashes (—) anywhere. Use commas, periods, colons, or parentheses instead. This applies to body text, quotes, attributions, everything. Validation in Step 5 enforces this.
3. NEVER mix the two brand templates. Fulton Grace (orange) and Ultradian Partners (gold) are completely separate visual systems. Pick one at the start and apply it consistently.
4. Use Georgia serif for ALL text. This is the standard for both brand templates.
5. File naming: `[ClientFirstName]_[ClientLastName]_Session_[Month]_[Day]_[Year].docx` saved to the user's outputs folder.
6. Preserve exact brand terms verbatim: "Ultradian Method," "ultradia.io," "Ultradian Partners," "Ultradian Circles," "Sprint Focus Mode," "What's Next engine," "Basic Rest-Activity Cycle," "BRAC," "Growth. Delivered. Daily."

## Workflow

### Step 1: Identify the brand and verify assets

If Pete did not specify the brand, use `AskUserQuestion` to ask:

- **Fulton Grace** (real estate coaching clients) — Orange #E8622A primary, Fulton Grace logo, contact peter@fultongrace.com
- **Ultradian Partners** (business coaching clients) — Gold #AD893E primary, Bloom SVG logo, contact growth@ultradianpartners.com

After selecting the brand, verify the required logo asset is in the user's uploads folder:

- **Fulton Grace** requires `FultonGrace_Logomark_Black.png` in uploads. This is a PNG with a black background that must be stripped.
- **Ultradian Partners** uses the current UpSprint red-dot mark. If it is missing from uploads, use the bundled `assets/upsprint-logo-red-dots.svg`.

If the Fulton Grace PNG is missing, STOP and ask Pete to upload it. Do not substitute, skip, or fabricate the logo.

### Step 2: Extract content from the transcript

Parse the transcript and extract the following. If something is not in the transcript, infer it carefully from context or leave it out. Do not fabricate.

1. **Client name** (from speakers or meeting title)
2. **Session date** (from context, filename, or current date)
3. **Next session date** (7 days after session date unless specified otherwise)
4. **Session overview**: 2-3 sentence summary capturing what was covered and the central theme
5. **Key wins**: 3-6 specific accomplishments the client reported. Use real numbers, names, dates.
6. **Pull quote**: One powerful quote from the session, attributed to the speaker
7. **Pipeline review** (for real estate clients): Active/upcoming listings, buyer pipeline, recent appointments. For non-real-estate clients, replace with "Business Review" covering revenue, projects, operations.
8. **Key strategies discussed**: 4-5 numbered strategies Peter recommended. Each has a bold one-line title and a 2-3 sentence explanation. Titles should be direct and specific ("Listing appointments are always two or three steps" not "Improve listing process").
9. **Action items**: Columns `#, Action Item, Owner, Due`. Use real names. Due dates must be specific ("This week", "Next appointment", "May 1", "Ongoing").
10. **Open items**: 4-6 bullets. Ongoing items that need continued attention across sessions.
11. **Key insights**: 4-5 sharp analytical observations. One sentence each. No fluff, no hedging. Peter's strategic read of the situation.
12. **Closing quote**: A direct, confident, practical one-liner from Peter. Should sound like him, not like a motivational poster.

### Step 3: Build the next meeting agenda

Generate 6 agenda items with time allocations (50 minutes total):

- **Item 1 is ALWAYS "Accountability Review"** (10 min): 4-5 specific questions checking each action item from the prior session. Be specific: "Did you text the appraiser?" not "Review progress."
- **Items 2-5**: Flow from the session's key topics, open items, and biggest risks. 5-15 min each. 3-5 accountable questions per item.
- **Item 6 is ALWAYS "Commitments for the Week"** (5 min): 3 bullets ending with "Next session: ___________________"

End the agenda with a closing quote from Peter.

### Step 4: Generate the DOCX

Use the bundled scripts in this skill:

- `scripts/process_logos.py` — Processes the Fulton Grace PNG (strips black bg, creates small/large sizes) and converts the current UpSprint SVG to PNG at three sizes. Writes outputs to a temp directory.
- `scripts/generate_doc.py` — Reusable python-docx template with required helpers (`_set_table_fixed_layout`, `_set_table_grid`, `_set_cell_width_twips`, `set_cell_background`, `set_cell_borders`, `add_para_border`, `add_para_shading`). Exposes `build_document(data, brand, logo_dir, output_path)`.

**Recommended workflow inside a run:**

1. Ensure deps: `pip install python-docx pillow cairosvg --break-system-packages`
2. Process logos:
   - Fulton Grace: `python <skill>/scripts/process_logos.py --brand fulton_grace --uploads-dir <user-uploads> --work-dir /tmp/coaching_logos`
   - Ultradian: `python <skill>/scripts/process_logos.py --brand ultradian --uploads-dir <user-uploads> --fallback-svg <skill>/assets/upsprint-logo-red-dots.svg --work-dir /tmp/coaching_logos`
3. Build a Python dict with the extracted content (Step 2) and the agenda (Step 3). See `scripts/generate_doc.py` docstring for the exact schema.
4. Call `build_document(data, brand, logo_dir="/tmp/coaching_logos", output_path=<outputs>/Client_Name_Session_Date.docx)`.

**Do not inline the template.** Always import and reuse `generate_doc.py` so output stays consistent across runs. If a section needs tweaking, edit the script and rerun rather than hand-rolling python-docx inline.

### Step 5: Validate before delivering

Mandatory checks:

1. Convert DOCX to PDF:
   ```
   soffice --headless --convert-to pdf <file.docx> --outdir /tmp/coaching_pdf
   ```
2. Render first few pages: `pdftoppm -jpeg -r 100 <file.pdf> page` and visually confirm:
   - Logo renders cleanly at top of summary and agenda pages
   - Action items table columns are properly proportioned (# narrow, Action Item wide)
   - Agenda number column is narrow
   - Large logo and CTA stay on the same page as the closing quote
3. Em-dash check:
   ```python
   from docx import Document
   doc = Document(output_path)
   for p in doc.paragraphs:
       assert '—' not in p.text, f'Em dash: {p.text}'
   for t in doc.tables:
       for row in t.rows:
           for cell in row.cells:
               for p in cell.paragraphs:
                   assert '—' not in p.text, f'Em dash in table: {p.text}'
   ```

If any validation fails, fix and regenerate. Do not present a file with em dashes or broken table widths.

### Step 6: Deliver

1. Save to the user's outputs folder as `[FirstName]_[LastName]_Session_[Month]_[Day]_[Year].docx`.
2. Present the file with `present_files` so Pete can open it.
3. Give a brief 2-3 line summary covering: what's in the doc, the key risk or focus area, number of action items. No long postamble.

## Writing voice

Peter is direct and straightforward. The document must:

- Use active voice throughout
- Be specific and concrete (real numbers, names, dates, dollar amounts)
- Quote the client and Peter where their words carry weight
- Keep insights to one sharp sentence each
- Frame action items as clear commitments with specific deadlines
- Closing quotes should sound like Peter: confident, practical, motivational without being soft

## Brand specifications

### Fulton Grace (Orange)

Colors:
- Primary orange: `#E8622A`
- Light orange (backgrounds): `#FDECE4`
- Mid orange (accents): `#F5B595`
- Charcoal (headings, dark cells): `#2C2410`
- Cream (alternating rows): `#FDFAF4`
- Body text: `#3A3A3A`
- Muted text: `#6B6B6B`
- White: `#FFFFFF`

Logo: `FultonGrace_Logomark_Black.png` from uploads. Black background must be stripped (handled by `process_logos.py`).

Placement:
- Small logo (2.1" wide) centered at top of Summary page 1
- Small logo (2.1" wide) centered at top of Agenda page
- Large logo (2.6" wide) centered at bottom of last page, above a thin orange rule and CTA line
- No logo in headers or interior pages

Footer (every page): `Peter Moulton  |  peter@fultongrace.com  |  Fulton Grace Realty`
Final-page CTA (below large logo): `Peter Moulton, VP of Agent Development  |  peter@fultongrace.com`

### Ultradian Partners (Gold)

Colors:
- Primary gold: `#AD893E`
- Pale gold (backgrounds): `#F5EDD6`
- Mid gold (alternating rows): `#E8D4A0`
- Dark (headings, dark cells): `#2C2410`
- Cream (alternating rows): `#FDFAF4`
- Body text: `#3A3A3A`
- Muted text: `#6B6B6B`
- White: `#FFFFFF`

Logo: current UpSprint red-dot mark from uploads (fallback: `assets/upsprint-logo-red-dots.svg` inside this skill). Converted to PNG at three sizes by `process_logos.py`:
- Small (85px) for top of Summary and Agenda pages
- Footer (30px) inline with footer text on every page
- Large (130px) centered on last page before closing CTA

Footer (every page): `Peter Moulton  |  growth@ultradianpartners.com  |  ultradianpartners.com`
Final-page CTA (below large Bloom): `Peter Moulton, Founder  |  growth@ultradianpartners.com  |  773-255-3131`

## Document structure (both brands)

**Page 1+: SUMMARY**

1. Brand mark (small logo/Bloom) centered at top
2. Title: `COACHING SESSION SUMMARY` (20pt bold charcoal, centered)
3. Subtitle: `[Client Name]  |  [Date]` (13pt italic primary brand, centered)
4. Coach line: `Coach: Peter Moulton  |  [Fulton Grace Realty / Ultradian Partners]` (11pt muted, centered)
5. Info bar (4-col table): `CLIENT | COACH | DATE | SESSION` — thick primary-brand top border (size 18), thin light gray bottom border (size 4). Labels 8pt bold primary brand; values 10.5pt charcoal.
6. Section: `Session Overview` (15pt bold with orange/gold bottom border). 3-4 sentence paragraph, 11pt body.
7. Section: `Key Wins` — 3-6 bullets.
8. Pull quote block — Left border size 18 primary brand, background light brand tint, italic 11pt charcoal, attribution line below (no em dash, use `Peter Moulton, on X`).
9. Section: `Pipeline Review` (or `Business Review`) — sub-headings 11.5pt bold charcoal: `Active / Upcoming Listings:`, `Buyer Pipeline:`, `Recent Appointment (Debrief):`, each with bullets.
10. Section: `Key Strategies Discussed` — numbered 1-5. Title 11.5pt bold charcoal, description 10.5pt body, 2-3 sentences.
11. Section: `Action Items` — 4-col table: `#, Action Item, Owner, Due`. Header row charcoal bg, white bold text. Data rows alternating cream and pale-brand backgrounds. Column widths DXA (6.5" = 9360): `#: 720`, `Action Item: 6480`, `Owner: 1080`, `Due: 1080`.
12. Section: `Open Items` — 4-6 bullets.
13. Section: `Key Insights` — 4-5 sharp one-sentence bullets.
14. Closing quote (centered italic 12.5pt charcoal).
15. Attribution: `Peter Moulton` (centered italic 10pt muted).

**Page Break**

**Next page: AGENDA**

1. Brand mark (small logo/Bloom) centered at top
2. Title: `COACHING SESSION AGENDA` (20pt bold charcoal, centered)
3. Subtitle: `[Client Name]  |  [Next Session Date]` (13pt italic primary brand, centered)
4. Info bar (same format as Summary)
5. Section: `Session Agenda` (section title with brand underline)
6. Six agenda items, each a small table with a header row:
   - Number cell: primary brand bg, white bold number 14pt centered
   - Title cell: charcoal bg, white bold title 12pt
   - Time cell: charcoal bg, mid-brand italic time 10pt right-aligned
   - Column widths DXA: `Number: 792`, `Title: 6768`, `Time: 1800`
   - Below each header: 3-5 bullets at 10.5pt body
7. Closing quote (centered italic)
8. Large brand mark centered
9. Thin orange/gold rule below logo
10. CTA line centered (single line, bold name + brand color email)

## Technical requirements

**Page setup:** US Letter 8.5" x 11" (12240 x 15840 DXA), 1" margins, usable width 9360 DXA.

**Typography:**
- Document title 20pt bold charcoal centered
- Section titles 15pt bold charcoal with size-8 bottom border in brand color
- Sub-headings 11.5pt bold charcoal
- Body 11pt `#3A3A3A` 1.35 line spacing
- Strategy titles 11.5pt bold charcoal; descriptions 10.5pt body
- Bullets 11pt body
- Table header 10pt bold white; table data 10pt charcoal
- Agenda title 12pt bold white on charcoal
- Agenda number 14pt bold white on brand
- Agenda time 10pt italic mid-brand on charcoal
- Agenda bullets 10.5pt body
- Pull quote 11pt italic charcoal; attribution 10pt italic muted
- Closing quote 12.5pt italic charcoal centered; attribution 10pt italic muted centered
- Footer 8.5pt muted

**Spacing:**
- Section title: before 16pt, after 8pt
- Body: before 4pt, after 4pt
- Bullet: before 2pt, after 2pt
- Sub-heading: before 10pt, after 4pt
- Pull quote: before 10pt, after 10pt
- Strategy title: before 10pt, after 2pt
- Closing quote: before 20pt, after 2pt
- Large final logo: before 14pt, after 4pt

## What to do if something is missing

- **Required logo file not in uploads**: Stop and ask Pete to upload it. For Fulton Grace request `FultonGrace_Logomark_Black.png`. For Ultradian, `Gold.svg` (skill has a bundled fallback).
- **Transcript ambiguous on an action item or date**: Ask one clarifying question rather than fabricate.
- **Client is not a real estate agent (Fulton Grace context)**: Replace "Pipeline Review" with "Business Review" and adapt sub-headings ("Active Projects:", "Revenue Pipeline:", "Operations:").
- **Pete requests changes after the first draft**: Regenerate the entire document rather than editing, to keep consistency.

## Quick reference: differences between brands

| Element            | Fulton Grace                                                | Ultradian Partners                                                       |
|--------------------|-------------------------------------------------------------|--------------------------------------------------------------------------|
| Primary color      | Orange `#E8622A`                                            | Gold `#AD893E`                                                           |
| Light tint         | `#FDECE4`                                                   | `#F5EDD6`                                                                |
| Logo type          | PNG (black bg stripped)                                     | SVG converted to PNG                                                     |
| Required upload    | `FultonGrace_Logomark_Black.png`                            | `Gold.svg` (fallback bundled)                                            |
| Top logo size      | 2.1" wide                                                   | 85px Bloom centered                                                      |
| Bottom logo size   | 2.6" wide                                                   | 130px Bloom centered                                                     |
| Footer mark        | none, just text                                             | 30px Bloom inline with text                                              |
| Footer text        | `Peter Moulton | peter@fultongrace.com | Fulton Grace Realty` | `Peter Moulton | growth@ultradianpartners.com | ultradianpartners.com` |
| Final CTA          | VP of Agent Development                                     | Founder                                                                  |
| Contact email      | peter@fultongrace.com                                       | growth@ultradianpartners.com                                             |
| Typical clients    | Real estate agents                                          | Business owners, entrepreneurs                                           |
