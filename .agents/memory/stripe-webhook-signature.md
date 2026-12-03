---
name: Stripe live webhook signature failures
description: Diagnosing/fixing "Invalid Stripe webhook signature" in prod (secret mismatch, not code).
---

# Stripe live webhook signature failures

Symptom: Stripe emails "trouble sending requests in live mode to https://ultradia.io/api/webhook/stripe"; prod deployment logs show repeated `Invalid Stripe webhook signature` (handler returns 400).

**Rule:** That log line means the deployed `STRIPE_WEBHOOK_SECRET` doesn't match the signing secret of the **live-mode** webhook endpoint in the Stripe Dashboard. It is a config fix, not a code fix.

**Why:** Signing secrets are per-endpoint AND per-mode (test vs live). The usual traps: a test-mode `whsec_` left in place after going live, or a stale secret after the endpoint was recreated. Body corruption was ruled out — server.py uses raw ASGI middleware only (no BaseHTTPMiddleware/GZip request buffering), and `_RetiredEndpointGate` never reads bodies.

**How to apply:**
1. Confirm via `fetch_deployment_logs` filtered on `stripe webhook` — signature errors = secret mismatch; 404s would be a path problem (endpoint is `@api_router.post("/webhook/stripe")` in server_legacy_routes.py, `/api` prefix).
2. User copies the signing secret from Stripe Dashboard → **Live mode** → Developers → Webhooks → the exact endpoint → Reveal signing secret (`whsec_…`, NOT `sk_…`).
3. Update via `requestEnvVar` (secrets are global — one value for dev+prod; dev Stripe-CLI testing then fails signature, acceptable).
4. **Republish** — the running deployment reads env at process start; a secret change alone does not reach prod.
5. Verify: Stripe Dashboard → the endpoint → resend a failed event, expect 200.

**Root cause can be a WRONG CREDENTIAL TYPE, not just a stale `whsec_`.** Seen in the wild: `STRIPE_WEBHOOK_SECRET` held an `sk_test_…` **API key** (len ~107) that had been pasted into the wrong field. A real signing secret ALWAYS starts with `whsec_`. First diagnostic step: check the stored value's prefix and length WITHOUT printing the value.

**Root cause can also be a CONCATENATED secret from re-entry append.** Seen 2026-07-05: the stored value was the old `sk_test_` key (107) with the new `whsec_` (38) stuck onto it → len 145; a later re-entry prepended the `whsec_` again → len 183. Cause: the Replit **secret edit / `requestEnvVar` box PRE-FILLS the existing value**, so a paste APPENDS instead of replacing (select-all-then-paste didn't reliably clear it either). Tell: length is neither ~107 (`sk_`) nor 38 (`whsec_`), and endswith/startswith the target while containing the old value. **Remedy that works: DELETE the secret entirely first (confirm the row is gone), THEN add it fresh into the now-empty box.** Editing in place will keep re-concatenating. See also `dev-secret-refresh-staleness.md` for how to fingerprint the value.

**The synthetic signed-event test is CONCLUSIVE only if you sign with an INDEPENDENTLY-KNOWN-CORRECT secret — NOT with the stored value.** Two distinct cases:
- **Circular (worthless):** signing with `os.environ["STRIPE_WEBHOOK_SECRET"]` (the stored string) uses the same value to sign AND verify → returns 200 even when the stored value is completely wrong (seen: 200 while real live deliveries 400'd). Never trust this.
- **Conclusive (used 2026-07-05 to confirm the fix):** get the real `whsec_` out-of-band (user pasted the Dashboard's live signing secret into chat), HARDCODE that known value in the test script, sign, POST to prod. A **200 proves the stored value equals the known-correct secret**; pair it with a control signed by a deliberately-wrong secret (expect 400) to prove the endpoint discriminates. This is ground truth because dev cannot reveal the stored value (see `dev-secret-refresh-staleness.md`).

Alternatively resend a REAL event from the Stripe Dashboard (expect 200). Stripe auto-retries failed live deliveries for up to 3 days, so recent failures re-deliver on their own once fixed.

**Leftover endpoints:** the live Stripe account still has legacy `*.preview.emergentagent.com/api/payments/webhook/stripe` endpoints (one enabled) from the original Emergent build — dead domain, delivery noise; safe to disable in the dashboard, only `https://ultradia.io/api/webhook/stripe` matters.

**Diagnostic tell for duplicate endpoints:** prod logs showing a webhook **200 and a 400 within the same second** (seen 2026-07-06 01:42 UTC) means TWO live endpoints both point at the same URL — Stripe delivers each event to every endpoint, each signed with its own secret; the one matching `STRIPE_WEBHOOK_SECRET` passes, the other 400s. Harmless to processing (the 200 delivery did the work) but noisy; fix is dashboard-side: delete/disable the stale endpoint.
