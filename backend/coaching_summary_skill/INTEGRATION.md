# Server-side integration guide

This folder is a straight export of the `coaching-summary` Claude Skill that Peter Moulton (peter@1691inc.com) uses to turn a coaching meeting transcript into a branded DOCX. Nothing here contains credentials. No API key is included, and none is needed to read or run these files.

## What the skill actually does

It is a two-stage process. Separating the stages is what makes it reliable server-side.

**Stage 1 (model):** Claude reads the raw transcript and returns structured content. Nothing about fonts, colors, or layout. Just the extracted material.

**Stage 2 (deterministic code):** A Python script takes that structured content and renders the DOCX. All branding lives here, not in the prompt. The model never produces formatting.

Do not ask Claude to produce the DOCX or to write python-docx code at runtime. It will drift. Stage 2 is fixed code.

## Files

| File | Role |
|---|---|
| `SKILL.md` | The full original skill. Source of truth for rules, voice, structure, and brand specs. |
| `PROMPT.md` | Stage 1. A ready-to-send system prompt built from SKILL.md. |
| `schema.json` | Stage 1 output contract. Use as a JSON Schema or as a tool/structured-output definition. |
| `scripts/generate_doc.py` | Stage 2 renderer. `build_document(data, brand, logo_dir, output_path)`. |
| `scripts/process_logos.py` | Preps logo images before rendering. Run once per brand, cache the output. |
| `assets/upsprint-logo-red-dots.svg` | Bundled current UpSprint mark. |

Fulton Grace requires `FultonGrace_Logomark_Black.png`. That file is not in this export because it is a brand asset, not part of the skill. Add it to your assets directory before rendering Fulton Grace documents.

## Stage 1: the API call

```python
import json, anthropic

client = anthropic.Anthropic()  # key comes from your existing env config

with open("PROMPT.md") as f:
    system_prompt = f.read()

msg = client.messages.create(
    model="claude-sonnet-4-5",  # or whatever UpSprint standardizes on
    max_tokens=8000,
    system=system_prompt,
    messages=[{
        "role": "user",
        "content": (
            f"Brand: {brand}\n"               # "fulton_grace" or "ultradian"
            f"Client name: {client_name}\n"
            f"Session date: {session_date}\n"
            f"Next session date: {next_session_date}\n\n"
            f"Transcript:\n{transcript}"
        ),
    }],
)

data = json.loads(msg.content[0].text)
```

Ask for JSON only. Prefill the assistant turn with `{` if you want to remove the chance of a preamble.

## Stage 2: render

```bash
pip install python-docx pillow cairosvg
```

```python
import sys
sys.path.insert(0, "scripts")
from generate_doc import build_document, validate_no_em_dash

build_document(
    data=data,
    brand=brand,                 # "fulton_grace" | "ultradian"
    logo_dir="/var/upsprint/coaching-logos",
    output_path=f"/tmp/{last}_{first}_Session_{month}_{day}_{year}.docx",
)
validate_no_em_dash(output_path)
```

Logo prep runs once, not per request:

```bash
python scripts/process_logos.py --brand ultradian \
  --uploads-dir ./assets --fallback-svg ./assets/upsprint-logo-red-dots.svg \
  --work-dir /var/upsprint/coaching-logos

python scripts/process_logos.py --brand fulton_grace \
  --uploads-dir ./assets --work-dir /var/upsprint/coaching-logos
```

## Validation before anything is saved

Run all four. Fail the request rather than saving a bad document.

1. **JSON parses and matches `schema.json`.** Reject and retry once on failure.
2. **No em dashes.** `validate_no_em_dash(path)` covers paragraphs and table cells. Also check the JSON payload before rendering so a retry costs one call, not two.
3. **Agenda bookends.** Item 1 title is exactly `Accountability Review`. The last item title is exactly `Commitments for the Week`. Its final bullet starts with `Next session:`.
4. **No fabrication.** Every name, number, and date in `key_wins`, `action_items`, and `pipeline` must appear in the source transcript. A string-containment check on numbers and proper nouns catches most of it. Flag mismatches for human review instead of auto-saving.

Add a fifth check if UpSprint renders a preview: convert to PDF with `soffice --headless --convert-to pdf` and confirm page count and that the closing quote, large logo, and CTA land on the same page.

## Privacy notes

Transcripts contain client names, deal addresses, and dollar figures. Two things to hold to:

- Send the transcript to the model and nothing else. No customer database context, no prior clients' sessions in the same call.
- The rendered DOCX belongs to one client. Scope storage and access to that client record, not to the coach's whole account.

## Known constraints carried over from the skill

- Output is always one combined DOCX. Summary, page break, agenda. Never two files.
- Georgia serif throughout, both brands.
- The two brand systems never mix. Pick one per document.
- Brand terms are verbatim: "Ultradian Method," "ultradia.io," "Ultradian Partners," "Ultradian Circles," "Sprint Focus Mode," "What's Next engine," "Basic Rest-Activity Cycle," "BRAC," "Growth. Delivered. Daily."
- File name pattern: `[First]_[Last]_Session_[Month]_[Day]_[Year].docx`.
- The interactive skill asks Pete a clarifying question when a date or action item is ambiguous. Server-side there is nobody to ask. Set the field to `null`, list it in `needs_review`, and surface that to the coach before saving.
