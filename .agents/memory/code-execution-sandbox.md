---
name: code_execution sandbox environment
description: Non-obvious runtime quirks of the JS code_execution sandbox (env access, etc.)
---

- `process.env` is **undefined** inside the code_execution sandbox. Reading `process.env.ANYTHING` throws `TypeError: Cannot read properties of undefined`. To use an env value such as `REPLIT_DOMAINS` (needed to build mockup preview URLs like `https://<domain>/__mockup/preview/...`), run `echo "$REPLIT_DOMAINS"` via the bash tool first and paste the value into the sandbox code as a string literal.

**Why:** Building the canvas preview URL with `process.env.REPLIT_DOMAINS` failed; the var (and `process.env` itself) is not exposed to the sandbox.

**How to apply:** Whenever sandbox code needs an env var (domains, config), fetch it with bash and inline it; never rely on `process.env` inside code_execution.
