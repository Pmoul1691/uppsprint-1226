---
name: Slide-deck delivery in an artifact-restricted repl
description: How to deliver a slide deck when this repl only supports mockup-sandbox artifacts (no slides artifact).
---

# Delivering slide decks here

**Constraint:** this repl only supports the `mockup-sandbox` artifact type (see `.local/skills/artifacts/SKILL.md`). You CANNOT create a slides/web/video/mobile artifact, so the React-based slides skill pipeline (`/allslides`, `validate-slides`, `exportSlides`) is unavailable.

**How to apply:** when the user asks for a slide deck / presentation, tell them the in-workspace slide editor needs a new project, then deliver a real, editable **`.pptx` generated programmatically** with `python-pptx`, and surface it with `present_asset`. Output goes in `exports/`.

**python-pptx install gotchas (Nix-wrapped python):**
- Find the interpreter via the uvicorn shebang: `head -1 "$(command -v uvicorn)"`.
- pip defaults to `--user` here, which conflicts with `--target`. Install isolated (keeps it out of backend deps): `PIP_USER=0 "$PYBIN" -m pip install --target .local/pylibs python-pptx`.
- Run generator scripts with `PYTHONPATH=.local/pylibs "$PYBIN" script.py`.

**No PPTX renderer:** LibreOffice/soffice is NOT installed (only `pdftoppm`/`pdftocairo`, which need a PDF), so you can't rasterize the `.pptx` for visual QA. Rely on conservative layout math (generous margins, keep bottom content clear of the footer band ~6.85in on a 13.333×7.5in slide).
