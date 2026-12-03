---
name: Opinly blog bridge
description: Why Opinly content requests use a same-origin SDK bridge instead of calling its API directly from the browser.
---

Opinly content must be loaded through the app’s same-origin server bridge, with the official `@opinly/backend` client used on both sides of that boundary. Keep the `OPINLY` secret server-only.

**Why:** Opinly’s hosted content endpoint rejects browser CORS preflights even though the content is public. A direct browser client therefore fails at runtime, while the server-side SDK succeeds.

**How to apply:** Preserve the bridge for list and post requests, keep the frontend client pointed at the same-origin route, and do not replace either side with hand-written calls to Opinly’s REST API.