---
name: Sprint Plans Google Calendar sync invariants
description: Two ordering/cleanup rules that keep Sprint Plans calendar sync from orphaning Google events.
---

# Sprint Plans — calendar sync invariants

## Rule 1 — clear events BEFORE any destructive objective replace
Any flow that deletes/replaces a plan's objective docs on an **active, synced**
plan must delete the Google Calendar events FIRST, while the objective docs still
hold their `google_event_id`. The affected flows are regenerate, confirm, revise,
and archive. The objective docs are the only place the event ids live, so deleting
the docs first permanently orphans the events.

**Why:** found in review — regenerate and revise endpoints only reject *archived*
plans, so an active synced plan could regenerate/revise and silently orphan its
Google events. Fix routes all destructive replaces through a single settings-gated
helper that calls the calendar clear before the delete/replace.

**How to apply:** when adding any new path that wipes or re-materializes objectives,
call the same "clear calendar if synced" helper first; never delete objective docs
that may carry event ids without clearing the events.

## Rule 2 — only forget an event id on a CONFIRMED delete
When clearing future events, only null out `google_event_id` when the DELETE
actually succeeded (HTTP <400) or the event is already gone (404/410). On a
transient failure (429/5xx/network) keep the id and count it skipped, so a later
cleanup can retry instead of losing the only handle to a still-live event.

**Exception:** the no-token off-switch branch intentionally forgets future ids even
without deleting — without a token we can't delete anyway, and clearing the ids lets
a later re-enable create fresh events cleanly instead of patching dead ids.
