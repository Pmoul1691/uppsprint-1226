"""Pre-save validation for server-side coaching document generation.

Run check_payload(data) on the JSON returned by the model BEFORE rendering.
Run check_docx(path) on the rendered file BEFORE saving it anywhere.

Both raise ValidationError with a list of problems. Fail the request rather
than saving a document that goes to a coaching client.

No credentials, no network calls.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

EM_DASH = "—"


class ValidationError(Exception):
    def __init__(self, problems: list[str]):
        self.problems = problems
        super().__init__("; ".join(problems))


def _walk_strings(obj, path="$"):
    if isinstance(obj, str):
        yield path, obj
    elif isinstance(obj, dict):
        for k, v in obj.items():
            yield from _walk_strings(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from _walk_strings(v, f"{path}[{i}]")


def check_payload(data: dict, transcript: str | None = None) -> None:
    """Validate the model's JSON before rendering."""
    problems: list[str] = []

    # 1. No em dashes anywhere in the content.
    for path, s in _walk_strings(data):
        if EM_DASH in s:
            problems.append(f"em dash at {path}: {s[:80]}")

    # 2. Agenda bookends.
    items = data.get("agenda_items") or []
    if len(items) != 6:
        problems.append(f"agenda has {len(items)} items, expected 6")
    if items:
        if items[0].get("title") != "Accountability Review":
            problems.append("agenda item 1 must be 'Accountability Review'")
        last = items[-1]
        if last.get("title") != "Commitments for the Week":
            problems.append("final agenda item must be 'Commitments for the Week'")
        bullets = last.get("bullets") or []
        if not bullets or not bullets[-1].startswith("Next session:"):
            problems.append("final agenda bullet must start with 'Next session:'")

    # 3. Action items need specific due dates.
    vague = {"soon", "asap", "tbd", "later", "eventually", ""}
    for ai in data.get("action_items") or []:
        if str(ai.get("due", "")).strip().lower() in vague:
            problems.append(f"action item {ai.get('n')} has a vague due date: {ai.get('due')!r}")

    # 4. Anti-fabrication: numbers in the content should appear in the transcript.
    if transcript:
        t = transcript.lower()
        checked_fields = ("key_wins", "action_items", "pipeline")
        for field in checked_fields:
            for path, s in _walk_strings(data.get(field), f"$.{field}"):
                for num in re.findall(r"\$?\d[\d,]*(?:\.\d+)?[kKmM]?", s):
                    bare = num.lstrip("$").replace(",", "").lower()
                    if bare and bare not in t.replace(",", ""):
                        problems.append(f"number {num!r} at {path} not found in transcript")

    if problems:
        raise ValidationError(problems)


def check_docx(path: str | Path) -> None:
    """Validate the rendered DOCX before saving or sending."""
    from docx import Document  # imported here so payload checks need no dependency

    problems: list[str] = []
    doc = Document(str(path))

    for p in doc.paragraphs:
        if EM_DASH in p.text:
            problems.append(f"em dash in body: {p.text[:80]}")
    for t in doc.tables:
        for row in t.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    if EM_DASH in p.text:
                        problems.append(f"em dash in table: {p.text[:80]}")

    if problems:
        raise ValidationError(problems)


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Validate coaching payload or rendered DOCX.")
    ap.add_argument("--payload", help="path to the model's JSON output")
    ap.add_argument("--transcript", help="path to the source transcript, enables number checking")
    ap.add_argument("--docx", help="path to the rendered DOCX")
    args = ap.parse_args()

    failures = 0
    if args.payload:
        data = json.loads(Path(args.payload).read_text())
        transcript = Path(args.transcript).read_text() if args.transcript else None
        try:
            check_payload(data, transcript)
            print("payload OK")
        except ValidationError as e:
            failures += 1
            print("payload FAILED")
            for p in e.problems:
                print("  -", p)
    if args.docx:
        try:
            check_docx(args.docx)
            print("docx OK")
        except ValidationError as e:
            failures += 1
            print("docx FAILED")
            for p in e.problems:
                print("  -", p)

    raise SystemExit(1 if failures else 0)
