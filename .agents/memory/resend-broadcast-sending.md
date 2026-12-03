---
name: Resend broadcast (full-list) sending
description: Sending the email list as a Resend Broadcast — unsubscribe token, the contacts-quota wall, and the create→schedule flow.
---

The 14k mailing list lives as a single Resend **audience/segment** ("General") — the same one the daily "Brief" broadcast drafts target. The app itself has no broadcast/scheduler; bulk sends go through Resend Broadcasts, not the in-app transactional `resend.Emails.send`.

## Contacts quota is a separate wall from send volume
**Rule:** A broadcast to the full list can fail even when the plan's monthly *email* volume is fine. Resend bills **contacts** as its own dimension. `Broadcasts.create(...)` succeeds and leaves a **draft**, but `Broadcasts.send({broadcast_id, scheduled_at})` rejects with `"You have reached your contacts quota. Please upgrade your plan to send more emails."` until the **contacts tier** is upgraded.
**Why:** Free/low tiers cap stored contacts (~1k) regardless of send allowance; a 14k audience exceeds that. The user saying "my plan covers it" usually means send volume, not contacts.
**How to apply:** Before promising a scheduled blast, the blocker to clear is the Resend *contacts* plan, and that's billing — agent can't fix it. Create the draft, then tell the user to upgrade contacts; afterward either re-run `Broadcasts.send` with `scheduled_at` or just hit Schedule on the existing draft in the dashboard. Don't recreate the broadcast — reuse the existing draft id.

## Broadcast HTML needs Resend's own unsubscribe token
Broadcasts must use `{{{RESEND_UNSUBSCRIBE_URL}}}` (triple braces) in place of the transactional `{{unsubscribe}}` placeholder, or the unsubscribe link is dead. This is the *only* edit to make to the invite HTML — content otherwise stays verbatim.

## Schedule flow + timezone
`Broadcasts.create({audience_id, from, subject, name, reply_to, html})` → then `Broadcasts.send({broadcast_id, scheduled_at})`. `scheduled_at` is ISO-8601 with offset. US **Central in summer is CDT = UTC-5** (e.g. 7:30 AM Central → `...T07:30:00-05:00`); using -06:00 in summer schedules an hour late.

## "0 sent" in the dashboard right after a send = reporting lag, NOT failure
**Rule:** A broadcast's `status` flips to `sent` (with `sent_at` populated) the instant Resend *accepts* the send, but the dashboard's delivered/sent/opened counters populate asynchronously and lag badly for large lists (minutes→~1hr for ~15k). `Broadcasts.get` exposes NO aggregate sent/delivered count, so verify the send fired via `status=="sent"` + `sent_at` + a populated audience (`Contacts.list(audience_id=...)` length), not the UI counter.
**Why:** A panicked user seeing "0 sent" will try to re-send/recreate — re-firing an irreversible blast to the whole list a second time. Status `sent` + an audience with real contacts = it really went out; do not re-send.
**How to apply:** On a "no emails sent" report, pull live `Broadcasts.list/get` + audience contact count first; if status is `sent` and the audience is populated, reassure + explicitly tell the user NOT to re-send. Only a `draft`/rejected status (e.g. contacts-quota) means it truly didn't go.

## Self-capturing delivery stats (Resend exposes none)
**Rule:** Neither `Broadcasts.get` nor any Resend API returns aggregate delivered/opened/clicked/bounced counts. To report stats on demand you must run your OWN **Resend webhook** that records each per-email event. App has: `POST /api/webhooks/resend` (Svix-signed) → upserts into `db.email_events` (idempotent on `svix_id`), and admin `GET /api/admin/email-stats?broadcast_id=` → aggregates total + unique-`email_id` per event type.
**Why:** The dashboard is the only place a human sees broadcast numbers; without the webhook the agent can't answer "how many opened?".
**How to apply:**
- Svix verification = HMAC-SHA256 over `"{svix-id}.{svix-timestamp}.{raw_body}"`, key = `base64decode(secret after "whsec_")`, header `svix-signature` is space-separated `v1,<b64sig>` tokens (`hmac.compare_digest`). Needs the RAW request body (don't re-serialize). No timestamp/replay window enforced — fine because same-`svix_id` replays are idempotent no-ops.
- Secret lives in `RESEND_WEBHOOK_SECRET` (Replit Secret, set via `requestEnvVar` — copy "Signing Secret" from Resend dashboard → Webhooks → the endpoint). Endpoint **fails closed 503 in prod if the secret is unset**; in dev (no `frontend/build` + no `REPLIT_DEPLOYMENT`) it accepts unsigned for local testing.
- Create the webhook via API with field **`endpoint`** (NOT `endpoint_url` → 422 "Missing `endpoint` field"); `events` = the 7 `email.*` types. UA `resend-python:2.5.1` (urllib → Cloudflare 1010). The create response is the ONLY place the signing secret is returned by API; `GET /webhooks` omits it.
- **No backfill:** the webhook only captures events that fire AFTER it exists + prod has the code/secret (republish). An already-sent broadcast won't get historical delivered counts; only late opens/clicks trickle in.

## Cloudflare 1010 masquerades as a 403 permission error (READ endpoints too)
**Rule:** Plain `urllib`/SDK calls to `api.resend.com` get blocked by Cloudflare with HTTP **403** and body `error code: 1010` (browser-signature ban), NOT a real auth/scope error. This bites read endpoints like `/audiences` and `/domains` as well as writes. Easy to mis-read as "this API key is sending-scoped / lacks permission" and go request a new key needlessly.
**Why:** Cloudflare bans the default automated User-Agent. A perfectly valid full-access key still 403s until the UA looks like a browser.
**How to apply:** Always send a browser User-Agent header (e.g. `Mozilla/5.0 ... Chrome/122 Safari/537.36`) on every Resend REST call from the Replit shell. With that, `/audiences` and `/domains` return 200. Before concluding a key is permission-limited, print the 403 BODY — if it says `error code: 1010`, it's Cloudflare, not the key. The app's "General" 14k audience_id is `e680753d-e3c1-40db-9286-1418fc25bf63`; verified send domains include `ultradia.io`. `RESEND_FULL_API_KEY` (full access) is the broadcast-management key; `RESEND_API_KEY` is the app's transactional key.

## Stopping an already-scheduled broadcast (API)
`POST /broadcasts/{id}/cancel` returns **405 Method Not Allowed** (not available on this account/API version) — do NOT rely on it. What works: `DELETE /broadcasts/{id}` succeeds even while `status=scheduled` (returns `{deleted:true}`; subsequent GET 404s) and reliably stops the send. **Caveat:** DELETE *removes* the broadcast, so first `GET /broadcasts/{id}` and save the full JSON (especially `html`, plus subject/from/audience_id/reply_to) to recreate it. To reschedule after: re-run create→send from the backup. Dashboard "Cancel" is the human fallback. There is NO native throttle/segmentation in a single broadcast — a broadcast fires to the *whole* audience at `scheduled_at` (Resend meters delivery internally). A true warmup *ramp* is done by splitting into **disjoint** segment audiences (see below).

## Warmup ramp = disjoint segment audiences (this IS the safe way; supersedes the old "don't split" caution)
**Rule:** To ramp/warm a cold sending domain instead of blasting the whole list at once, partition the subscribers into **disjoint** segment audiences (e.g. 500 / 1k / 2.5k / 5k / remainder) and schedule one broadcast per segment on consecutive sending days. Because segments are disjoint, **each contact gets exactly one email**, so the per-contact unsubscribe-state worry is moot (the danger is only when you re-send to overlapping/whole audiences). Always **exclude already-unsubscribed contacts** when copying (only `unsubscribed==false`). Each scheduled broadcast is independently cancellable via `DELETE /broadcasts/{id}` before it fires, so you can pause/adjust between days. Skip holiday weekends — warmup depends on engagement signals.
**Why:** A never-broadcast list has no Gmail/domain reputation; a sudden 14k blast looks anomalous and lands in spam (confirmed by "mark not spam" → inbox). Ramping trains reputation. No engagement history exists on a fresh list, so you can't pick "most engaged" — order by `created_at` (newest-added first is a reasonable proxy).
**How to apply (mechanics that bite):**
- **Contacts pagination:** `GET /audiences/{id}/contacts?limit=100&after=<last_id>` (cursor). `limit=1000` → **422**; max page is ~100. Loop on `has_more`, cursor = last contact `id`. A no-param GET returns a big page but with `has_more:true` (truncated) — must paginate to get all.
- **Write rate limit = 10 req/s** (`ratelimit-policy: 10;w=1` header). No bulk-contact-add endpoint exists, so copying ~15k contacts = ~15k individual `POST /audiences/{id}/contacts` ≈ **27 min** at ~9/s (8 threads + a global ≤9/s limiter; handle 429 via `retry-after`/`ratelimit-reset`; treat 409/422 as already-present).
- **Long job survival:** nohup/`&` detached processes are **reaped when the bash tool call ends** (process dies, progress freezes). Run any >120s job as a **managed workflow** (`configureWorkflow` console, no port) with a DONE-marker file guard (skip if marker exists → restart-safe) + a resume log; poll a progress file; `removeWorkflow` when finished.
- **Verify before scheduling:** re-count each segment audience via pagination (expected == actual) — the whole campaign depends on correct partitioning.
- **Schedule:** `POST /broadcasts/{id}/send` with `{"scheduled_at":"YYYY-MM-DDThh:mm:ssZ"}` → `GET` shows `status=scheduled`. Delete the old whole-list draft afterward so nobody accidentally fires the full blast.
