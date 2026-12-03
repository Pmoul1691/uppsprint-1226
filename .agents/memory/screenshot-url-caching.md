---
name: Screenshot URL caching
description: The external_url screenshot tool caches by URL; re-verifying an edited page at the same URL returns a stale image.
---

The `screenshot` tool with `type: external_url` caches results keyed by the exact URL. Taking a second screenshot of the *same* URL after editing the page returns the **stale cached image**, not a fresh render.

**Why:** This caused a long phantom debug — a mockup page appeared "blank white" across multiple screenshots even after fixes and after a trivial dark-page probe. The page was actually rendering fine in the browser the whole time; every screenshot was the cached white image from the first (genuinely-mid-edit) capture. Confirmed by adding `?cb=<random>` which immediately returned the correct render.

**How to apply:** Whenever re-verifying a page via `screenshot type=external_url` after any edit, vary the URL with a unique cache-buster query param (e.g. `?cb=778899`). Treat a repeated identical screenshot of an unchanged URL as suspect. This applies to mockup-sandbox preview URLs (`/__mockup/preview/...`) and any other re-screenshot-after-edit loop.
