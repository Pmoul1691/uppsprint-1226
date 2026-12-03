---
name: Prod Python version lockstep
description: Python deployment crash loops: keep runtime versions aligned and launch Uvicorn through the active Python module, not its generated CLI script.
---

# Production Python version must stay in lockstep

The deployment provisions its Python interpreter from the `[nix] modules` entry in
`.replit` (e.g. `python-3.12`). `.pythonlibs/` is **gitignored**, so it is NOT
shipped in the deployment snapshot — the deployer reinstalls dependencies from the
manifest (`pyproject.toml` + `uv.lock`) for the **module's** Python version during
provisioning.

**Failure mode seen:** `pyproject.toml` `requires-python` was bumped to `>=3.12`
(dev had silently moved to a uv-managed 3.12 interpreter), but `.replit` modules
still pinned `python-3.11`. On republish, the deployer tried to install deps for
3.11, uv refused (requires-python>=3.12 incompatible), so NOTHING installed. The
bare `uvicorn` run command (`cd backend && uvicorn server:app ...`, shebang →
python-wrapped 3.11) then hit `ModuleNotFoundError: No module named 'uvicorn'`,
the backend never bound, and EVERY healthcheck on `/` returned 500 → crash loop.
The browser showed a bare **"Internal Server Error"** (FastAPI/Starlette default
500 body). NOTE: this is a deploy-only failure — dev kept working because dev runs
the uv-managed 3.12 interpreter with `.pythonlibs/lib/python3.12/site-packages`.

**Second failure mode seen:** even with Python 3.12 aligned and dependencies
installed, the generated `.pythonlibs/bin/uvicorn` launcher retained a shebang to
a build-time Nix-store interpreter that was absent from the runtime image. The VM
exited 127 with `cannot execute: required file not found`, then crash-looped while
health checks returned 500. Use the module form to avoid the CLI shebang. This
deployment exposes the interpreter as `python3`, not `python`.

**Third failure mode seen:** deleting the workspace-level `.cache` from the
deployment build removed `.cache/replit`, which contains resolved module, PATH,
runtime-loader, and toolchain state. The frontend builds and Python compilation
had already passed, but the final runtime image had no `python` command and exited
127. Root `.cache` is not wholly disposable build output.

**Rule:** keep the `.replit` modules Python version in lockstep with
`pyproject.toml` `requires-python` (and with whatever interpreter dev actually
runs), preserve `.cache/replit` during builds, and use `python3 -m uvicorn` for
the production run command rather than the generated bare `uvicorn` launcher.

**Why:** the modules line governs the *deployment* interpreter; pyproject governs
what uv will install. A mismatch makes the deploy-time dep install fail silently,
which only surfaces as a runtime crash, never a build error.

**How to apply / fix:** use the package-management callbacks
`installProgrammingLanguage({language:"python-3.12"})` (this rewrites the modules
line) then `uninstallProgrammingLanguage` the old one. Verify before re-publish
with the exact production executable: `python3 --version`, imports, and a real
`python3 -m uvicorn` HTTP probe. Never use broad `rm -rf .cache` cleanup inside
the deployment build; target known generated caches such as
`frontend/node_modules/.cache`. If logs show exit 127, distinguish `command not
found` from a stale CLI shebang before treating it as an application failure.
