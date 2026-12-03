---
name: Sprint Plans AI generation wiring
description: How the Sprint Plans module reaches Claude in dev vs prod, plus two non-obvious traps that cost multiple attempts.
---

# Sprint Plans — AI generation path

The Sprint Plans generator calls Claude through the existing `emergentintegrations/llm/chat.py` shim. There are TWO live credential paths and the shim auto-selects:

- **Dev (this repl):** the Replit-managed Anthropic integration (blueprint `python_anthropic_ai_integrations`). It injects `AI_INTEGRATIONS_ANTHROPIC_BASE_URL` + `AI_INTEGRATIONS_ANTHROPIC_API_KEY` (dummy key, billed to Replit credits). The shim's `_send_anthropic` prefers the base_url path when that env var is present.
- **Prod:** `EMERGENT_LLM_KEY` (a real Anthropic key) — the original path, used when the integration base URL is absent.

The generator's "AI configured?" guard accepts EITHER `EMERGENT_LLM_KEY` OR `AI_INTEGRATIONS_ANTHROPIC_BASE_URL`; don't tighten it back to key-only or dev generation breaks.

**Why:** `EMERGENT_LLM_KEY` is NOT set in this dev repl (the hosted Emergent gateway is unreachable here). Without the managed integration, every generate returns 502 "AI is not configured."

## Trap 1 — managed gateway needs UNDATED model ids
The managed Anthropic endpoint rejects snapshot-dated model ids like `claude-sonnet-4-5-20250929`; it only accepts `claude-sonnet-4-5`. The shim strips a trailing `-YYYYMMDD` (`re.sub(r"-\d{8}$","",model)`) **only on the integration path**, so the same dated default still works against the real Anthropic API in prod. Keep the default model dated; let the shim strip it for dev.

## Trap 2 — the system prompt embeds a literal JSON schema
The generator system prompt contains a literal `{ ... }` JSON example. Build it with `.replace("{duration}", ...)` etc., NEVER `str.format()` — `.format()` parses the JSON braces as fields and dies with `KeyError: '\n  "goal"'`.

## Re-provisioning after phone verification
Managed-AI provisioning requires account phone verification. If the env vars go missing, re-add the blueprint (`addIntegration` → it returns `requiresConfirmation` → `proposeIntegration`), then the platform re-runs setup. A workflow restart is required afterward for the backend process to see the injected vars (the bash tool's env does NOT show them; only workflow processes do — test via the live HTTP endpoint, not `printenv`).

## Stale "generating" recovery (2026-08-05)
The generate endpoint is synchronous; if the run dies mid-way the plan sits in
status "generating" forever and the frontend shows an infinite spinner (no
polling, no escape) — this stranded the founder's plan for 3 weeks. Fix:
`_recover_stale_generating` in routes/sprint_plans.py — reads (GET /current and
GET /{plan_id}) CAS-flip generating→draft after 15 min stale, then REFETCH
regardless of CAS outcome (a lost CAS means generation just finished; returning
the stale snapshot would re-create the spinner). Sibling features (operating
plans, coaching summaries) share the same trap — see project tasks.

