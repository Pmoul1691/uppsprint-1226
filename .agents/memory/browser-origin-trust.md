---
name: Browser origin trust
description: Why browser credential access must use explicitly approved exact origins.
---

Credentialed browser access must be limited to approved exact origins. Do not
trust an arbitrary request Origin, every Replit domain, or every future partner
subdomain. New partner domains require an explicit deployment configuration choice.

**Why:** A live audit found the previous wildcard configuration reflected an
untrusted origin with credentials enabled. Existing deployments may still carry
the old wildcard setting, so it must never silently reopen browser access.

**How to apply:** Preserve exact-origin checks when changing deployment domains or
adding white-label hosts. Verify both a trusted preflight and an untrusted
preflight against the running backend. CORS is browser isolation, not a
replacement for authentication, tenant authorization, or CSRF protections.

## Google sign-in return origins

Treat Google OAuth return trust as a separate operator decision from adding a
generic CORS origin. Request headers can select an approved origin, never approve
one. Preserve approved partner origins rather than forcing every member onto the
main domain.

**Why:** OAuth returns a new session credential. Permission to make cross-origin
browser requests does not by itself justify receiving that credential, and forcing
partner members onto the main domain breaks their same-origin sign-in handoff.

**How to apply:** When adding a custom domain, approve its OAuth return origin and
provider callback deliberately. Revalidate persisted destinations too, since
older state may predate the current trust policy.
