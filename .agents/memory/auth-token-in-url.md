---
name: Browser authentication handoff boundary
description: Keep session JWTs out of URLs without a session-lifetime or storage migration.
---

# Browser authentication handoff boundary

Never deliver a session JWT in a query or fragment, and never log complete authentication redirect URLs. Cross-origin sign-in must complete storage bootstrap on the approved destination origin.

**Why:** Removing explicit token logging did not remove exposure from browser history or default HTTP access logs. Partner workspaces cannot read the public origin's localStorage. Replacing session storage everywhere would be a separate migration, not a prerequisite for fixing URL exposure.

**How to apply:** Use short-lived, atomic one-use exchanges for redirect handoffs; bind exchanges to the approved browser origin and erase fragments before requests or analytics. Enforce expiry in the consume query, not through eventual TTL cleanup. Preserve existing JWT duration and existing stored sessions unless a separate revocation or storage change is approved. Request bodies and authentication response bodies must not be logged.

Cookie-based session recovery is not permission to make every mutation accept JWT cookies.

**Why:** Existing writes rely on explicit bearer credentials. Broadening that authority would add CSRF exposure and could silently select a different account when a bearer and cookie disagree.

**How to apply:** Keep recovery explicit and exact-origin-bound, preserve the original token expiry, and use the recovered bearer for existing callers. Read-only sign-in checks may recognize legacy JWT cookies, but must require recovery before treating the frontend as ready for Bearer-only writes. A failed server request is not evidence that a saved session credential is invalid.
