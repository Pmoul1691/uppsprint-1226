---
name: RG mentor scheduling
description: Calendly provider choice and privacy boundary for the RG Group pilot.
---

Use Calendly for RG Group mentor bookings. The user explicitly selected it after the connected account was checked. The existing research-conversation event is not a mentor event and must not be silently reused.

**Why:** The user chose the existing provider, but the connected event served a different purpose.

**How to apply:** Mentors supply dedicated event links and manage one-on-one availability in Calendly. Do not create or change their live event types without approval.

Calendly remains authoritative for confirmation, cancellation, and rescheduling. Opening a booking link is a request, not a confirmed meeting. An office-hour join click is not verified attendance. Brokerage reporting stays aggregate and never includes private meeting content.

**Why:** External meeting participation cannot be inferred from navigation. A requested link remains distinct from provider-confirmed booking state.

**How to apply:** Preserve those distinctions in labels and reports. Check active assignment and membership at each link-release request and each booking-state read or publication.

Booking verification must be a mentor opt-in for a dedicated event they own. Read-only event checks are appropriate with the current connection; do not create webhook subscriptions or alter Calendly events without separate permission.

**Why:** The connected grant is read-only, and a workspace-wide Calendly connection does not authorize unrelated mentors' calendars. A matching authenticated mentor identity and provider ownership are required before sharing even minimal appointment metadata.

**How to apply:** Keep consent revocable and fail closed for account or ownership mismatches. Any future push integration must preserve the same authorization and aggregate-only reporting boundary.
