#!/usr/bin/env python3
"""Peter-voice deterministic copy checker.

Scans production, user-facing source roots and fails on:

  1. Em dash codepoints (U+2014), source escapes, and HTML entities.
  2. Whitespace-delimited double-hyphen sentence breaks (``whitespace -- whitespace``),
     while ignoring CSS custom properties (``--var``) and CLI flags (``--flag``).
  3. The Peter guide's exact banned filler phrases and empty adjectives in copy.

The scan intentionally includes developer comments and docstrings so the source
roots can pass a deterministic zero-em-dash check. It avoids false positives from
CSS custom properties and CLI flags for the double-hyphen rule.

Usage::

    python3 scripts/check_peter_voice.py            # scan default roots
    python3 scripts/check_peter_voice.py path ...   # scan explicit paths

Exit code is 0 when there are zero violations, 1 otherwise.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

# Production, user-facing copy source roots.
DEFAULT_ROOTS = [
    "frontend/src",
    "frontend/marketing",
    "frontend/public",
    "backend/emails",
    "backend/routes",
    "backend/services",
    "backend/cowork_notifications.py",
    "backend/email_nudges.py",
    "backend/seo_meta.py",
    "backend/weekly_wins_digest.py",
    "docs/blog-publishing.md",
]

# Only scan text source we can reason about. Skip binaries, builds, deps.
TEXT_SUFFIXES = {
    ".js", ".jsx", ".ts", ".tsx",
    ".py",
    ".html", ".htm",
    ".css", ".scss",
    ".md", ".mdx",
    ".json", ".txt",
}

SKIP_DIR_PARTS = {
    "node_modules", "__pycache__", ".git", "dist", "build",
    "marketing-build", ".cache", ".pythonlibs",
}

EM_DASH = "\u2014"
MDASH_ENTITY = "&mdash;"
RUNTIME_EM_DASH_RE = re.compile(
    r"\\(?:u2014|U00002014|u\{0*2014\})",
    re.IGNORECASE,
)
NUMERIC_MDASH_ENTITY_RE = re.compile(r"&#(?:0*8212|x0*2014);", re.IGNORECASE)

# Fixed, auditable compatibility locations. These escapes parse or normalize
# incoming data; they do not render copy. Do not add broad path exclusions.
RUNTIME_DASH_ALLOWLIST = {
    "backend/routes/posts.py": (
        'lead.endswith((":", "-", "\\u2013", "\\u2014"))',
        'lead.rstrip(":-\\u2013\\u2014 ")',
    ),
    "backend/routes/people_google.py": (
        '.strip(" \\u2014")',
    ),
    "frontend/src/data/methodExplainer.test.js": (
        "not.toContain('\\u2014')",
    ),
}

# Whitespace -- whitespace sentence break. Excludes --var and --flag because a
# CSS custom property / CLI flag has a non-space character immediately after the
# two hyphens; this pattern requires whitespace on both sides.
DOUBLE_HYPHEN_RE = re.compile(r"\s--\s")

# Exact banned filler phrases from the guide (case-insensitive).
BANNED_PHRASES = [
    "it's important to note that",
    "it is important to note that",
    "it's worth mentioning",
    "it is worth mentioning",
    "in today's fast-paced world",
    "in the ever-evolving landscape of",
    "at the end of the day",
    "when all is said and done",
    "navigate the complexities of",
    "unlock the potential of",
    "delve into",
    "embark on a journey",
    "in the realm of",
    "it goes without saying",
]

# Empty adjectives from the guide. Matched as whole words, case-insensitive.
# These are the guide's named AI-tell words.
BANNED_WORDS = [
    "robust",
    "comprehensive",
    "holistic",
    "cutting-edge",
    "seamless",
    "seamlessly",
    "streamlined",
    "synergy",
    "game-changing",
]

BANNED_WORD_RE = re.compile(
    r"(?<![\w-])(" + "|".join(re.escape(w) for w in BANNED_WORDS) + r")(?![\w-])",
    re.IGNORECASE,
)


def iter_files(roots: list[Path]):
    for root in roots:
        if root.is_file():
            yield root
            continue
        for path in sorted(root.rglob("*")):
            if not path.is_file():
                continue
            if any(part in SKIP_DIR_PARTS for part in path.parts):
                continue
            if path.suffix.lower() not in TEXT_SUFFIXES:
                continue
            yield path


def rel(path: Path) -> str:
    try:
        return str(path.resolve().relative_to(REPO_ROOT))
    except ValueError:
        return str(path)


def scan_file(path: Path) -> list[tuple[int, str, str]]:
    """Return list of (line_no, rule, snippet)."""
    violations: list[tuple[int, str, str]] = []
    try:
        text = path.read_text(encoding="utf-8")
    except (UnicodeDecodeError, OSError):
        return violations

    allowed_snippets = RUNTIME_DASH_ALLOWLIST.get(rel(path), ())
    for i, line in enumerate(text.splitlines(), start=1):
        allow_runtime_dash = any(snippet in line for snippet in allowed_snippets)
        if EM_DASH in line:
            violations.append((i, "em-dash", line.strip()[:160]))
        if MDASH_ENTITY in line:
            violations.append((i, "mdash-entity", line.strip()[:160]))
        if not allow_runtime_dash and RUNTIME_EM_DASH_RE.search(line):
            violations.append((i, "escaped-em-dash", line.strip()[:160]))
        if not allow_runtime_dash and NUMERIC_MDASH_ENTITY_RE.search(line):
            violations.append((i, "numeric-mdash-entity", line.strip()[:160]))
        if DOUBLE_HYPHEN_RE.search(line):
            violations.append((i, "double-hyphen", line.strip()[:160]))
        low = line.lower()
        for phrase in BANNED_PHRASES:
            if phrase in low:
                violations.append((i, f"banned-phrase:{phrase}", line.strip()[:160]))
        for m in BANNED_WORD_RE.finditer(line):
            violations.append((i, f"banned-word:{m.group(1).lower()}", line.strip()[:160]))
    return violations


def main(argv: list[str]) -> int:
    if argv:
        roots = [Path(a) if Path(a).is_absolute() else REPO_ROOT / a for a in argv]
    else:
        roots = [REPO_ROOT / r for r in DEFAULT_ROOTS]

    total = 0
    files_with_violations = 0
    for path in iter_files(roots):
        found = scan_file(path)
        if found:
            files_with_violations += 1
            total += len(found)
            for line_no, rule, snippet in found:
                print(f"{rel(path)}:{line_no}: [{rule}] {snippet}")

    print()
    print(f"Peter-voice check: {total} violation(s) in {files_with_violations} file(s).")
    if total:
        print("FAILED: zero violations required for automated rules.")
        return 1
    print("PASSED: zero em-dash / entity / escape / whitespace double-hyphen / banned-phrase violations.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
