# Retention measurement: automated message inventory

This is a source-code inventory, not a count of production sends. Nothing was
published. No production data was queried. Recipients, consent checks, schedules,
message text, provider arguments, retry decisions, reservations, and delivery
deduplication were not changed.

## How recording works

Existing complete per-person success logs are reused by the report. Where a
usable history was missing, the shared email sender now queues a metadata-only
record after Resend accepts the message. It uses the existing database client's
pool. A failed import, unavailable database, full queue, or stopped worker cannot
change the sender's return value or trigger another send.

New records contain account ID when known, recipient email, channel, message type,
provider ID, and UTC acceptance time. Invites to people without accounts retain
their email without creating an account; analytics can match it after signup.
Provider ID and recipient deduplicate the measurement, not delivery. No message
body, subject, private result, or phone number is copied into this collection.
The new records are included in existing account-deletion cleanup.

“Sent” means provider acceptance, including queued SMS. It does not mean inbox
delivery, reading, or that the message caused a return. Threaded recording is
best-effort: a crash after acceptance or a measurement outage can leave a gap.
If an idempotent retry returns an old provider ID after the first measurement
was lost, the first recorded acceptance can be later than the original send.

## Already logged and reused

| Channel | Message type | Existing source |
| --- | --- | --- |
| SMS | Morning reminder (`morning_reminder`) | `sms_reminder_log`, successful status, SID and `sent_at` |
| SMS | Evening check-in (`evening_checkin`) | `sms_reminder_log`, successful status, SID and `sent_at` |
| SMS | Live Room nudge (`live_room_nudge`) | `sms_reminder_log`, successful status, SID and `sent_at` |
| SMS | Booked-session reminder (`session_reminder_sms`) | `cowork_reminder_log`, successful status and `sent_at` |
| Email | Room nudge (`room-nudge`, including its existing detail variants) | `email_nudge_log`, `user_id`, successful status and `sent_at` |
| Email | Booked-session reminder (`cowork-reminder`) | `cowork_reminder_log`, `user_id`, successful status and `sent_at` |
| Email | Circle daily recap (`circle-recap`) | `circle_email_deliveries`, `user_id`, successful status and `sent_at` |
| Email | Meeting progress report (`meeting_report`) | `meeting_report_deliveries`, `recipient_user_id`, successful status and `sent_at` |
| Email | Meeting progress report digest (`meeting_report_digest`) | `meeting_report_digest_log`, `user_id`, successful status and `sent_at` |

The report also reuses retained successful `cowork_match_notified` rows for
historical partner-match alerts. Those operational rows can be changed or
removed during cancellation, so new match/cancellation sends need an independent
measurement history as listed below.

## Newly recorded after successful acceptance

All entries in this table are email. The exact type is derived from the sender's
existing tags, omitting the generic `ultradia` tag, or explicit measurement-only
metadata for previously untagged send paths. Tags sent to Resend are unchanged.

| Message type | Existing logging limitation |
| --- | --- |
| `daily-digest` | Scheduling/reservation state is not a confirmed per-send history. |
| `daily-briefing`, `daily-briefing:morning` | Scheduling records can be reserved before a send. |
| `daily-recap` | No complete per-person acceptance history. |
| `coach-weekly` | No complete per-person acceptance history. |
| `weekly-wins-digest` | Existing dedupe/state is not a complete acceptance history. |
| `weekly-results-email` | Weekly reservation precedes the provider call. |
| `six-touch-health-report` | No complete per-person acceptance history. |
| `team-scoreboard:weekly-progress` | Existing delivery claim has an opaque key and status, not recipient plus actual send time. |
| `welcome` | User fields are reserved before delivery and are not an immutable send history. |
| `auth:magic-link` | Existing token is not proof of a successful email send. |
| `auth:coaching-client-invite` | No complete per-person acceptance history. |
| `access-activated:<access kind>` | Existing account/access state is not a complete send history. |
| `trial-ending:billing` | Existing billing/user flags are not a complete send history. |
| `trial-converted:billing` | Existing billing/user flags are not a complete send history. |
| `subscription-change:admin` | No complete per-person acceptance history. |
| `sprint-reminder` | Template helper has no complete per-person acceptance history. |
| `milestone:celebration` | Milestone state is not a per-send acceptance history. |
| `scheduled-room-invite` | Room/invite records alone are not confirmation of each recipient's send. |
| `favorite-room-alert` | Previously untagged Room-favorite alert. |
| `room-reminder` | Previously untagged reminder-signup email. |
| `sprint-sync` | No complete per-person acceptance history. |
| `sprint-calendar` | Calendar-download/email request is not confirmation of sending. |
| `cowork-calendar` | Existing calendar outbox is mutable when an invite is updated/cancelled; now retain each accepted email. |
| `cowork-partner-match` | Existing match records can be changed/deleted on cancellation. |
| `cowork-partner-cancel` | Cancellation currently removes the operational match claim. |
| `cowork-request` | Request state is not a complete per-recipient send history. |
| `cowork-match` | Match state is not a complete per-recipient send history. |
| `team-invite` | Invite creation is not proof of sending. |
| `circle-invite` | Invite creation is not proof of sending. |
| `circle-approved` | Membership status is not a send history. |
| `seed-circle-auto-decline` | No complete per-person acceptance history. |
| `seed-circle-summary` | No complete per-person acceptance history. |
| `burnout-alert:cognitive-health` | Alert state is not a complete per-send history. |
| `book-download` | Lead delivery status does not supply complete per-user/type/send-time history. |
| `lead-magnet:pdf-download` | Lead storage is not a complete per-send history. |

These app-generated internal notifications are also captured by the shared email
sender, but admin accounts are excluded from Retention:

- `admin-signup-alert`
- `admin-login-alert`
- `admin-paid-alert`
- `admin-coaching-request-alert`
- `circle-join-request`
- `circle-join-request:seed-circle-lead`
- `brokerage-inquiry`
- `cancellation:coaching-route`
- `feedback`
- `lead-notification`

Tag variants remain distinct in stored `message_type`; no subject-based guessing
is used. Future untagged senders are recorded as `unclassified-email`, not silently
lost or assigned an invented category.

## Explicitly not counted, or uncertain

| Message/path | Treatment |
| --- | --- |
| Sample digest from “Send test digest” | Same email, recipient and sending behavior; measurement-only recipient metadata excludes this self-requested sample from automated attribution. |
| `admin-broadcast`, `admin-broadcast-test` | Human-initiated campaign/test, not automated reminders; existing campaign logs remain untouched. |
| `profile-completion-campaign`, `profile-completion-campaign-test` | Human-initiated retroactive campaign/test; existing per-recipient campaign logging remains untouched. |
| SMS START reply (`sms-start-reply`) | Newly records an **unconfirmed TwiML handoff**, not an accepted outbound send. |
| SMS HELP reply (`sms-help-reply`) | Same unconfirmed handoff treatment. |
| SMS check-in reply (`sms-checkin-reply`) | Same unconfirmed handoff treatment. |
| SMS coach reply (`sms-coach-reply`) | Same unconfirmed handoff treatment. |
| Carrier STOP confirmation | Sent by the carrier/Twilio, not this app. No verified outbound receipt available here. |
| Owner sign-in SMS alert | Internal owner operation, not a member reminder. Not included in Retention attribution. |
| Attio-triggered prospect SMS | Prospect communications, not member reminder automation. Not included. |
| Manual SMS test | Not an automated member reminder. Not included. |
| Browser/in-app alerts and Circle start notices | Outside the requested email/SMS attribution channels. Sending behavior untouched. |
| Stripe-issued receipts and emails outside this app | No complete send event is available from this application's sender. Not inferred. |
| Raw Resend `email_events` | Existing webhook archive is unchanged. It can mix broadcasts, provider event types, and missing category/account metadata, so it is not treated as a complete automated per-member send log. |

TwiML responses have no confirmed outbound SID/delivery receipt in the existing
flow. Their new metadata records a handoff time and `status: unconfirmed`, and
they are **excluded** from the “after a reminder” count. Adding callbacks or
changing how these replies are sent was deliberately avoided.

Historical logs can also include manually forced reminders without a separate
manual marker. Those old records cannot always be distinguished retrospectively.
Transactional automation such as welcome, sign-in links, invitations, and calendar
updates counts under the requested “any automated message” definition. This is
another reason not to interpret the comparison as a causal reminder experiment.

## Result and timing definitions

- A nonblank private check-in is a written result. Notes, titles and Commitment
  IDs are never added to the admin report or CSV.
- Match a check-in to a completed Sprint by the same user's completion event ID
  first, even when local-day labels differ.
- For legacy records where at least one ID is absent, match within the same user
  and stored calendar day, capped one-to-one. Never match two known different IDs
  or reuse an exact-matched note as another Sprint's result.
- Strict week 4 is a subset of the existing qualifying people: at least one
  matched written result on three distinct Sprint days during days 21–27 after
  activation. The original eligible and qualifying counts remain unchanged.
- Reminder attribution counts **person-days**, not messages or completed Sprints.
  The window includes exactly 24 hours before the first start, and excludes the
  start instant and later messages.
- Start lookup includes unfinished starts and real unified Sprint objects.
  Legacy fallback order is `started_at`, `completed_at`, `created_at`, then
  midnight of the stored day only if no timestamp exists. Some quick-complete
  records incorrectly use completion time as `started_at`; those historical
  records were not rewritten.
- “On their own” means no qualifying **recorded** send in that window. It is not
  evidence that no email/text was sent, delivered or read.
- The selected UTC date and existing exclusion/team rules still apply.
