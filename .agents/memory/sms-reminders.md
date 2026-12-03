---
name: SMS morning reminders + check-in + live-room nudge (Twilio)
description: Three opt-in SMS features sharing one Twilio/consent/idempotency/loop-leader spine — connector auth, dual prod/10DLC gate, webhook consent model, per-category consent, reply consumption, idempotency.
---

# Opt-in SMS features (Twilio) — shared spine

Three opt-in SMS features share ONE spine (Twilio send, consent, prod/10DLC
gate, reserve-before-send idempotency, background-loop leader):
- **Morning reminder** — `backend/sms_reminders.py`, 7am weekday, rooms+tasks.
- **Evening check-in** — `backend/sms_checkin.py`, 6pm weekday, two-way (reply
  marks commitments complete).
- **Live-room nudge** — `backend/sms_nudges.py`, one-way "a room is live now".
All three: UI in NotificationSettings (Settings page); loops launched under the
single background-loop leader in server.py; reuse `sms_reminders._is_production`
+ `_automated_sending_enabled` + `DEFAULT_TZ`; reserve via `db.sms_reminder_log`.

## Approved customer-facing brand convention
Every outbound SMS should visibly use the canonical **UpSprint.io** brand, with
legacy product-name variants normalized centrally before delivery. The owner
reviewed a real preview message and confirmed this presentation looks right.

**Why:** A shared delivery guard prevents custom, webhook, and scheduled paths
from drifting back to inconsistent product branding.

**How to apply:** Keep new SMS builders focused on message content and route
actual sends through the shared sender; preserve required STOP/START/HELP and
legal sender language.

The morning text: friendly 7:00am weekday text in each user's LOCAL timezone with
their scheduled rooms + top tasks. Lives in `backend/sms/`,
`backend/sms_reminders.py`, `backend/routes/sms.py`.

## Twilio connector auth-field semantics (non-obvious)
The Replit Twilio connection exposes four settings whose field NAMES must match
their intended values, or every auth pairing 401s:
- `account_sid` -> Account SID (AC...)
- `api_key` -> API Key SID (SK...)
- `api_key_secret` -> API Key Secret
- `phone_number` -> sender (E.164)
Authenticate as `Client(api_key_sid, api_key_secret, account_sid)` (API-Key auth).
**Gotcha seen 2026-06-13:** the stored connection was misconfigured — `account_sid`
held an `SK...` and the secret started `re_` (a Resend key). Symptom is a blanket
401 on send regardless of pairing. Fix is in the integration pane, not code.
**Recurred 2026-06-18:** same scramble (account_sid held an `SK...`, api_key not
`SK...`). Rather than re-fixing the connector, added an env auth override.

## Env auth override (Account SID + Auth Token) — takes precedence
`_get_client` now prefers `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` (secrets) ->
`Client(account_sid, auth_token)` (basic auth) when both are present; the connector
is only consulted for the sender number (or as the API-Key fallback). Set
`TWILIO_PHONE_NUMBER` to also bypass the connector for the sender. **Why:** the
connector is API-Key-shaped (`SK...`), but users typically paste the Account SID +
Auth Token from the Twilio dashboard — the env path uses exactly those. Validate
without sending via a read-only `client.api.accounts(sid).fetch()` (status=active).
Auth Token is the account master credential — rotate it if it was shared in chat.

## 'queued' != delivered — 10DLC carrier block (30034) + two-account split
A successful send (status `queued`, real SID) can STILL be carrier-rejected:
re-fetch the message (`client.messages(sid).fetch()`) and check `status` +
`error_code`. US A2P long codes that aren't on an APPROVED 10DLC campaign come
back `undelivered` with **error 30034** ("unregistered number"). 10DLC campaigns
live under a Messaging Service (`messaging.v1.services` → nested
`us_app_to_person`); **zero services ⇒ no campaign ⇒ every US send 30034**.
**Topology gotcha (seen 2026-06-25):** the env-override account
(`TWILIO_ACCOUNT_SID`/`AUTH_TOKEN`) and the connector account are DIFFERENT Twilio
accounts with DIFFERENT sender numbers. Sending from a number the auth account
doesn't own ⇒ **error 21659**. The active env account authenticated fine and owned
its number but had NO 10DLC; the connector account (the other number) still had
scrambled creds (`account_sid` held an `SK...`) ⇒ 401. **Net:** 10DLC must be on
whichever account actually authenticates AND owns the sender — verify both, not
"it's approved somewhere." A passing read-only auth check proves nothing about
delivery; only a fetched message status does.
**State as of 2026-06-26 (LIVE read-only probe, not verbal): brand is now
`status=APPROVED` (STANDARD) on the env/sending account ("Ultradia.io", AC…e566) —
the earlier EIN / legal-name mismatch that kept it FAILED is RESOLVED. The SOLE
remaining 10DLC blocker is the "Ultradia Reminders" Messaging Service campaign.
**Update (LIVE probe + live test send 2026-06-26 later same day):** the
`us_app_to_person` campaign now EXISTS (1, use_case=LOW_VOLUME). It went
IN_PROGRESS → **`campaign_status=FAILED`** within hours (carrier vetting rejected
it); a real test send to a US number still came back `undelivered error_code=30034`
both before and after the FAILED flip. So credentials/code/auth/sender are all fine
(brand APPROVED); the CAMPAIGN failed vetting and must be fixed + RESUBMITTED in the
Twilio Console (Messaging → Regulatory Compliance → A2P 10DLC → "Ultradia Reminders"
campaign shows the rejection reason; API list/_properties does NOT expose it).
Campaign-level FAILED ≠ brand failure — likely campaign description / sample
messages / opt-in (call-to-action) flow not meeting carrier requirements, not the
EIN/legal-name issue (that's brand-level, and brand is APPROVED). Do NOT flip
`SMS_AUTOMATED_ENABLED` (mass 30034 + reputation hit); re-probe campaign_status and
only enable once APPROVED + a test send actually delivers.**
**Trust Hub rejection (2026-06-26, from Twilio email): the Primary Customer Profile
(`BU…54bf6e`, "My first Twilio account") was rejected because its contact email
`peter@1691inc.com` doesn't match the website domain ultradia.io / company name —
Twilio wants a company-domain email (peter@ultradia.io) AND a reply to their
rejection email FROM that address.** Gotcha: the email CANNOT be changed via API —
`customer_profiles().update(email=)` → 400 "restricted via API for Primary Customer
Profiles. Use Twilio Console instead"; the authorized_representative_1 end_user →
400 70002 "bundle is in an immutable state." Editing the Primary Customer Profile /
its bundle end-users is **Console-only**. The domain email must also be a real
mailbox (the manual reply to Twilio is the actual unblocker, not the field value).
Lesson (verbal "it's approved" was wrong 3× before this): always
verify via live probe BOTH (a) `brand_registrations` status==APPROVED and (b) ≥1
APPROVED campaign on the service — brand approval ≠ campaign approval, and a service
merely EXISTING is not enough. If a future brand vetting regresses it's the legal
name not EXACTLY matching the IRS name for the EIN (DBA / "LLC"/"Inc"/punctuation
drift) — fix on Twilio/TCR, resubmit.
**RESOLVED 2026-07-14 (live probe + live delivered send):** campaign on "Ultradia
Reminders" (MG016c…) is `campaign_status=VERIFIED` (use_case=MIXED), brand APPROVED,
sender +17739005130 owned by the auth (env) account and attached to the service; a
real test send came back **status=delivered, error_code=None** within 5s. 10DLC is
fully live. Remaining switch: `SMS_AUTOMATED_ENABLED` (prod) is still OFF — flipping
it is a user decision (starts automated fan-out to all opted-in users).

## Dual gate before automated sending
The owner requires **at most 10 automated texts per member in a rolling seven
days**, across categories including onboarding confirmations. Replies to inbound
messages are outside that cap. An opt-in is not permission to send real texts
from preview or to bypass disabled production automation.

**Why:** The earlier high frequency disclosure and confirmation bypass were
explicitly rejected by the owner. Do not restore either as a convenience.

**How to apply:** New automated SMS paths must share the cross-category budget
and production switches, not just their category-specific schedule and limits.
Preserve optional onboarding and never block STOP/START/HELP or reply handling.

Automated fan-out requires a published deployment AND explicit
`SMS_AUTOMATED_ENABLED` in (1/true/yes/on). A local build alone must never qualify.
**Why:** US A2P SMS is blocked by carriers until Twilio 10DLC registration is
approved (~3-5 days); the default-off flag stops a deploy from texting before
approval. Manual `/api/sms/test` is intentionally NOT gated so Twilio config can
be verified first.
**How to apply:** flip `SMS_AUTOMATED_ENABLED=true` only after 10DLC approval.

## Webhook consent model (TCPA-safe, can't verify Twilio signature)
No X-Twilio-Signature validation is possible — API-Key auth means no Account Auth
Token. Defenses instead:
- Optional `SMS_WEBHOOK_SECRET`: if set, inbound `/api/sms/webhook` requires
  `?key=` or `X-Webhook-Secret`. Configure the Twilio number's webhook URL with
  the matching `?key=...`.
- **START never creates consent** — it only lifts a prior STOP. Real consent is
  captured in-app (checkbox + `sms_consent_at`). STOP sets `sms_opted_out=True`
  but leaves `sms_consent` intact so a later START resumes cleanly.
- Sending requires `sms_consent=True AND sms_opted_out!=True AND phone`.
**Why:** a forged START must not be able to enroll anyone; a forged STOP only
opts out (fails safe). STOP returns empty TwiML so we don't double the
carrier/Twilio mandatory opt-out confirmation.

## Idempotency
Once-per-(user_id, kind, local_date) via a UNIQUE index on `db.sms_reminder_log`
(created in server.py::create_db_indexes — the live index path). The loop
RESERVES the slot by inserting first and catching DuplicateKeyError, then sends,
then updates status — so restarts/races can't double-send. Test-send cooldown is
tracked separately on the user doc (`sms_last_test_at`), NOT in sms_reminder_log,
to avoid colliding with that unique index.

## Per-category consent (back-compat is asymmetric — easy to get wrong)
Members must choose which text types to receive, rather than an opt-in silently
enabling every category.

**Why:** The owner explicitly asked that users choose what they get texts for.

**How to apply:** Keep category selections explicit at opt-in and editable later
in Preferences. A master consent checkbox is not a replacement for those choices.

Master `sms_consent` + `sms_opted_out` still gate everything. Each feature ALSO
needs its own category field, but the default semantics differ ON PURPOSE:
- Morning: `sms_morning_enabled: {$ne: False}` — absent OR True qualifies; only an
  explicit False excludes. **Why:** legacy opt-ins predate the field, so a legacy
  `sms_consent=True` user must keep getting mornings (legacy consent ⇒ morning).
- Check-in: `sms_checkin_enabled: True` (explicit) — default OFF.
- Nudge: `sms_live_nudges_enabled: True` (explicit) — default OFF.
**How to apply:** the three category fields are surfaced in routes/sms.py prefs
GET/PUT (SmsPrefsUpdate) AND NotificationSettings.jsx — keep all three in lockstep
across backend prefs + each loop's user query + the frontend toggles.

## Two-way check-in reply consumption (sms_checkin.apply_checkin_reply)
Inbound replies are handled in routes/sms.py AFTER STOP/START/HELP (opt-out always
wins). Reply grammar deliberately AVOIDS YES (it's a START word): `DONE`=all,
`N`=none, `1`/`1,3`=selected. Map normalized From-phone → latest check-in.
- **Consume only a still-PENDING check-in** (`reply_status: "pending"` in the
  lookup) and claim it atomically with `find_one_and_update(pending → terminal)`.
  **Why:** Twilio-MessageSid idempotency (`db.sms_inbound_events` unique) only
  stops a retry of the SAME message; a second DISTINCT reply (new SID) after a
  prior DONE/N would otherwise re-mark/overwrite. Pending-only + atomic claim
  makes "first actionable reply wins."
- An UNKNOWN reply must NOT consume — return the help text and leave it pending so
  a follow-up reply still works.

## Enriched message copy (2026-07-20) — invariants to preserve
All three builders now weave in real personal data; each data line is
best-effort try/except (a failed aggregate NEVER blocks the send):
- Morning: rotating opener/closer/empty-day pools picked deterministically via
  `crc32(user_id:local_date:salt)` (idempotent same-day, varies daily);
  "Momentum" week stats from `db.sprint_logs` (completed:True, local YYYY-MM-DD
  date strings Mon→today, rolling-7-day fallback early in the week, `$ifNull`
  on duration_minutes); "Peak energy window" from capacity_model `_BAND_WINDOWS`
  ONLY when the user has an EXPLICIT chronotype (honesty guardrail — a guessed
  curve must never render a confident claim).
- Check-in: optional `day_stats` line after the greeting; first line MUST stay
  `Evening check-in, {name}.` and the numbered list + reply-grammar lines are a
  CONTRACT with apply_checkin_reply (position → commitment_ids) — never reorder.
- Nudge: `minutes_left` from `_phase_for_room` (focus_ends_at is an ISO string),
  rendered only when >=5 min remain.
**GSM-7 cost rule:** one non-GSM-7 char (em dash, emoji) flips the WHOLE message
to UCS-2 — 70 chars/segment vs 160, ~2x cost. All outbound copy uses ASCII
hyphens (test-enforced), and user-supplied fragments (names, task titles, room
names) are folded through `sms_reminders._sms_safe` (NFKD → ASCII, emoji
dropped). Any NEW outbound SMS string or interpolation must follow both rules.
Known pre-existing drift: legacy `/sprints/log` writes UTC dates so late-evening
sprints via that path can land on "tomorrow" in stats lines (marginal only).

## Live-room nudge caps (sms_nudges)
Trigger reuses routes/live_rooms helpers (`_all_live_counts`, `LIVE_ROOMS`,
`_phase_for_room`): rhythm rooms only, phase=='focus', occupancy>=2, top room
chosen. Quiet hours 9PM–8AM local. Caps: 1/day = the existing unique
(user_id, kind='live_room_nudge', local_date) reservation; 3/week = a rolling-7-day
`count_documents` backed by a (user_id, kind, reserved_at) index. Per-tick batch
limit + 0.3s spacing so a busy focus phase can't fan out a flood at once.
