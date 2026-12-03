---
name: Mockup-sandbox preview verification gotchas
description: How to correctly screenshot/verify canvas mockup previews, and why they appear blank
---

# Verifying mockup-sandbox component previews

Three non-obvious traps when verifying components served by the mockup-sandbox
artifact (path-based preview at `/__mockup/preview/<folder>/<Component>`):

1. **`app_preview` screenshots the MAIN app, not the mockup server.** The
   app-preview screenshot tool hits the primary app port (e.g. the CRA/craco
   frontend on 5000), so a path like `/__mockup/preview/...` resolves against the
   main app's router and returns its 404 — not the mockup. To screenshot a
   mockup, use `type: external_url` with the full proxied domain URL
   (`https://$REPLIT_DOMAINS/__mockup/preview/<folder>/<Component>`).

2. **Firecrawl `external_url` screenshots are cached per exact URL.** After you
   fix a component, re-screenshotting the same URL can return the stale
   pre-fix image (e.g. a blank frame). Bust the cache by appending a throwaway
   query param (`?cb=<something>`). The mockup router ignores query strings, so
   the page is identical but Firecrawl treats it as a new URL.
   **Why:** wasted a cycle thinking a fix hadn't worked when it had.

3. **A blank/white Firecrawl capture of a mockup is usually a render-blocking
   CSS `@import url(...)`, not a JS throw.** A render-blocking `@import` (in an
   inline `<style>` or an imported `.css`) delays *all* Tailwind styles until the
   font downloads, so the snapshot catches an unstyled white frame (a dark page
   captured white is the tell). A real JS throw shows the runtime-error overlay
   instead. **Fix:** remove the `@import` and add the font family to the
   non-blocking `<link>` bundle in `artifacts/mockup-sandbox/index.html` (both the
   stylesheet link and the `<noscript>` fallback). Restart the workflow so the
   index.html change is picked up.

4. **A brand-new component's FIRST `external_url` capture can be blank simply
   because Vite is still compiling/registering the just-added route** (the
   mockupPreviewPlugin discovers the file and rewrites the router on the fly).
   This is a timing artifact, not a bug — a fresh cache-busted re-capture a moment
   later renders correctly. Before debugging a blank capture of a newly created
   component, re-screenshot once with a new `?cb=` value. **Why:** chased a
   non-existent code bug when the only problem was capturing mid-compile.

5. **`presentArtifact` requires `artifactId: "artifacts/mockup-sandbox"`** (the
   dir-path form), NOT the slug `"mockup-sandbox"` and NOT a value from
   `createArtifact` (which refuses — "only one mockup-sandbox artifact allowed" —
   and returns no id). The canonical way to fetch it is the `listArtifacts()`
   code_execution callback → `artifacts[].artifactId`. **Why:** burned several
   attempts guessing the id; `getCanvasState` shapes don't expose it.

## `align` action gotcha
`applyCanvasActions` with `{type:"align", shapeIds:[...], edge:"top"}` throws `Error: 'alignment'` and aborts the WHOLE batch (any earlier action in the same batch may not commit). Don't bundle `align` with a `state:"live"` update. For 1–2 shapes, just place them at explicit x/y on create instead of aligning; re-issue the live update on its own if a batch aborted.
