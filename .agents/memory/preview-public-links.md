---
name: Public development preview links
description: Use the proxied development hostname without a local server port in links shared with the user.
---

Share development links as `https://<REPLIT_DEV_DOMAIN>/<route>` without appending `:5000`.

**Why:** The same Fulton Grace route returned HTTP 200 without the explicit port and HTTP 502 with `:5000`. A working internal server address is not the external preview address.

**How to apply:** Use the current development hostname and verify the exact external URL before sharing it. Keep local server ports for internal checks, not user-facing links.
