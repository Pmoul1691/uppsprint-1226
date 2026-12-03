---
name: Ultradia import setup
description: Non-obvious gotchas hit while making the Ultradia (FastAPI+CRA+MongoDB) GitHub import run on Replit.
---

## Replit workflow port detection requires 0.0.0.0
A console workflow with `waitForPort` is marked "failed" (and the process killed) if the server binds to `127.0.0.1`, even though it is actually up. Bind to `0.0.0.0`; the dev proxy still reaches it via localhost.
**Why:** Replit's port checker probes the external interface, not loopback.

## Long installs die when launched from the bash tool
Background installs (`nohup`/`setsid`/`& disown`) started inside the bash tool get killed when a later bash call times out (exit 124) — it kills the process group. Run long, uninterruptible installs as a Replit **workflow** instead (the supervisor is independent of bash-call lifecycle). The npm package-firewall itself was fine (200s, fast).
**How to apply:** for any install that needs >120s, put it in the workflow command (`npm install && npm start`) rather than a bash background job.

## CRA5 "Cannot find module 'ajv/dist/compile/codegen'"
react-scripts 5 hoists `ajv-keywords@5` (needs `ajv@8`) to the top level alongside `ajv@6`, so it resolves the wrong ajv. Fix: add `ajv@^8` and `ajv-keywords@^5` as direct devDependencies so npm hoists ajv@8 at top and nests ajv@6 under eslint. Needs `--legacy-peer-deps` (React 19 vs react-scripts peer react@18).

## visual-edits babel plugin crashes the build
`frontend/plugins/visual-edits/babel-metadata-plugin.js` `lazyEvaluatePropSource` did `importPath.parentPath.parentPath.traverse(...)` — null for top-level imports — crashing compilation. Guard with `findParent(p=>p.isProgram())` + wrap the per-file traverse in try/catch so one bad file can't fail the whole build. Plugin is dev-only (NODE_ENV!==production).

## Emergent editor scripts injected only inside the preview iframe slowed it
`frontend/public/index.html` had a block gated on `window.self !== window.top` that injected 3 external scripts — `cdn.tailwindcss.com`, `assets.emergent.sh/scripts/emergent-main.js`, `debug-monitor.js` — i.e. ONLY in any embedded preview (Replit/Emergent), never on the top-level prod site. Symptoms: "incredibly slow" preview pages + onboarding POST stuck on "Setting up your sprint…". Removed the whole block.
**Why:** Tailwind is already compiled via PostCSS (`tailwind.config.js` content globs cover all src; `@tailwind` in `src/index.css`), so the CDN was redundant runtime JIT on every page. emergent-main.js wraps `window.fetch` and proxies via `postMessage`, which fails for any request with a body ("Request object could not be cloned") — that hung the onboarding POST.
**How to apply:** for Emergent-imported apps, if the preview is slow or POST fetches hang ONLY inside the iframe, look for iframe-gated third-party script injection in `index.html`. Removing it makes the preview match production (these never ran on the real site).
