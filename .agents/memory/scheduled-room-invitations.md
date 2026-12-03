---
name: Scheduled Room invitations
description: How recurring guest invitations should behave across calendars, retries, and access checks.
---

Organizers need to invite someone when scheduling a Room or afterward. A calendar invitation must carry the actual UpSprint join link and keep the organizer's chosen local start time across daylight saving changes. Confirmed email delivery means the provider accepted the invitation; it does not guarantee the recipient's calendar has added it, since some calendar apps ask the guest to accept or import it. A private Room's guest list and calendar details are not public.

**Why:** The user's example is a standing Tuesday 9 AM meeting with Steve. A silent send failure, a shifted meeting hour, or a missing join link defeats the invitation even if the Room itself exists.

**How to apply:** Treat the email/calendar event and Room allowlist as one invitation flow. Suppress duplicate successful sends per recipient while allowing failed deliveries to retry. If future work changes or cancels a scheduled Room, make sure invitees' calendar entries are corrected rather than leaving stale meeting links.
