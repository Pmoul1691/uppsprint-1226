---
name: Remote MCP OAuth boundary
description: Security and development constraints for the user-authorized remote MCP connector.
---

MCP access tokens are opaque, audience-bound credentials accepted only by the dedicated MCP resource endpoint. Browser consent uses the normal UpSprint login token, and connected-app management revokes every grant for the selected OAuth client.

**Why:** Reusing normal app sessions as connector credentials would expose the rest of the API. Replit development also splits frontend and backend origins: `/api/*` is proxied, but root `/.well-known/*` discovery is not, so the public dev domain cannot reproduce the production single-origin OAuth topology.

Refresh rotation uses a fixed, persisted three-second duplicate-request grace: simultaneous reuse rejects the loser but preserves one winner; reuse after the grace revokes the entire active token family. Do not replace this with a permanent generation cutoff, which would let stolen descendants survive later replay detection.

The official Inspector 2.x requires Node 22 even though this app uses Node 20. Run a pinned Inspector package under an ephemeral Node 22 package, use its `http` transport (Streamable HTTP internally), and pass authenticated URLs with `--server-url` because variadic header/tool arguments can consume a positional URL.

**How to apply:** Keep MCP tools explicitly allowlisted and user-scoped, audit tool and OAuth lifecycle events with client/grant identity, and preserve atomic code/refresh consumption. Test simultaneous refresh duplication and delayed replay separately. Before publish, validate full OAuth and MCP behavior with the local single-origin HTTP harness and the fixed local reviewer’s database-backed one-time login flow. After publish approval, verify root discovery and the connector flow on the actual production origin.

Keep reviewer sign-in restricted to direct loopback access. Do not relax that boundary to make a public-preview browser bridge work.

**Why:** A development instance is still publicly reachable, and a seeded reviewer fixture grants a real account session. A deployment flag alone is not caller authorization.

**How to apply:** Exercise reviewer sign-in through the local harness. Public hosts, remote peers, and forwarded requests must not mint reviewer sessions.