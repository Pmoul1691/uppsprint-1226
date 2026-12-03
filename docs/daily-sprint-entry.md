# Daily Sprint entry

This change is for all members, including partner workspaces. It does not
publish the app or change organization membership, billing or messaging.

## Member flow

1. At the first Today visit of an unplanned day, a skippable popup offers
   **1, 2, 3 or 4 Sprints** and a field to name or pick the first Commitment.
2. **Continue** opens **Want to join a Room?**. The member can join a Room,
   choose **Sprint solo**, or go back.
3. A Room's existing join and access checks still apply. Inside the Room,
   the member sees a round personal timer using the server's saved deadline.
   The rhythm remains 75 minutes of focus and 15 minutes of recovery.

The top-right close button, Escape and **Not now** dismiss the popup without
saving a plan or starting anything. A dismissed prompt stays dismissed for
that account and day in that browser. A saved plan is server-backed, so it
also suppresses the automatic popup in another browser.

An active Sprint or Room takes precedence over the prompt. Reloading must
restore the existing session, not reset its timer. Existing five- or six-Sprint
plans remain readable; new daily choices offer only one through four.

Choosing a Room carries a short-lived, account-scoped Commitment draft. It
does not count as a Sprint or attendance before the member actually joins.
After the Room's existing join proof is confirmed, that draft is attached
automatically. Members do not need to type or confirm the same Commitment twice.
Fulton Grace, OneDay and Sober Founders retain their existing authorized Rooms.

## Local verification

With the frontend workflow running:

```sh
cd backend
RUN_DAILY_ENTRY_BROWSER=1 python -m pytest tests/test_daily_entry_browser.py -q -s
```

This uses a disposable local API and database for ordinary and Fulton Grace
members, at desktop and 375px. It checks dismissal without writes, the two
steps, saved daily choices, Room routing, solo starts and reload persistence.
It does not establish a real external LiveKit audio/video connection.
