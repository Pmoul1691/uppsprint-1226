---
name: Do Not Disturb gating fan-out
description: Which notification surfaces are gated by the user DND flag, which are intentionally exempt, and the toast-import rule new code must follow.
---

# Do Not Disturb gating fan-out

The Header DND toggle persists as `users.do_not_disturb` (bool, via PUT /api/profile/me partial $set; GET profile returns it). There is NO single notification chokepoint — DND is enforced at each surface, so new notification features must add their own gate.

**Backend gate** = `"do_not_disturb": {"$ne": True}` on the user-eligibility query. Gated: SMS morning/check-in/nudge loops, weekly Results email, digest_scheduler (6AM briefing, 5PM digest, burnout check, admin send_all_digests_now), favorite-room notification loop.

**Intentionally NOT gated** (do not "fix"): anchor-room booked-session reminders (transactional — user booked it), SMS STOP/START/HELP + coach replies (user-initiated), transactional emails, post-sprint popup (core flow), Six-Touch health report + Team Scoreboard (business reports).

**Frontend**: module-level flag in `frontend/src/lib/dnd.js` (setDndActive/isDndActive), mirrored from AppShell state. Suppression points: the toast wrapper and `new Notification()` call sites (gate on `!isDndActive()` at fire time).

Automatic dialogs must wait for the server profile request to resolve the persisted DND value. A fresh SWR profile snapshot is not enough: it can render the app before the current server preference arrives, so treating profile presence as DND hydration can briefly open a suppressed dialog.

**Toast import rule**: all app code must import toast from `@/lib/toast` (DND-aware sonner wrapper — informational toasts suppressed returning -1; error/warning/loading/promise/dismiss pass through). Only lib/toast.js and ui/sonner.jsx (Toaster) may import from 'sonner' directly. A new file importing 'sonner' silently bypasses DND — grep for it when adding toasts.

**Why:** DND was retrofitted; loops and UI surfaces were built independently with no shared notification service.

**How to apply:** any NEW reminder loop, email digest, browser notification, toast, or automatic dialog must decide gated-vs-exempt explicitly and add its own gate; default is gated unless transactional or user-initiated. Automatic UI should fail closed until persisted DND resolution; explicit user-triggered access may remain available.
