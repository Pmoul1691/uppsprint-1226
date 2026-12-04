# 2-click audit

The rule is described in `replit.md` under "Design rules". Clicks are counted from the screen each person lands on: Today for members, Leadership for Fulton Grace admins and the mentor home for mentors. Typing and third-party sign-in screens (Google, the phone's share sheet contents) do not count.

| Action | Clicks before | Clicks after | Still over 2? |
|---|---|---|---|
| Start, pause or finish a Sprint | 1 | 1 | |
| Add a task | type + 1 | type + 1 (Enter also works) | |
| Add a repeating task | 3 | 2 | |
| Check off a task | 1 | 1 | |
| Connect Google Tasks | ~4 + Google | 1 + Google | |
| Sync Google Tasks | 1 | 1 | |
| Join a Focus room | 4 | 2 | |
| Rejoin your own Room | 4 | 2 | |
| Schedule a repeating Sprint | ~5 | 2 (Rooms, Repeat weekdays) | |
| Join office hours | 2 | 2 | |
| Ask for help (partner members) | ~3 | 2 (Help, type, Send) | |
| Share the app | none | 2 (Share, then pick an app in the share sheet). Desktop without a share sheet: 1, the link is copied | |
| Open Leadership | 1 desktop, 2 mobile | same | |
| View a member's progress | 1 to 2 | same | |
| Change a Fulton Grace member's role | 3+ | 2 | |
| Remove a Fulton Grace member | 3 | 1 + Undo | |
| Rotate a code or archive a cohort | 3 | 2 with Undo | |
| Add a person to a roster | 3 to 4 | 2 | |
| Assign a mentor | 4+ | 2 | |
| Partner first-visit explainer | blocked the page | 0 (card you can hide) | |
| Delete a Commitment, contact, post or plan; leave a Circle; cancel a Room or office hour | 3 | 2 + Undo | |
| Sign out | 2 | 2 | |
| Sign in | 1 (Google) | 1 | |
| Change profile | 4 | 3 (More, Profile, Save) | Yes. Reaching 2 needs the profile on Today or in the top bar |
| Change settings | 4 | 4 | Yes. Settings uses one Save Preferences button |
| Schedule from the full calendar with a different room | 5 | 3+ | Yes. Picking another room is a real choice |
| Mobile Leadership actions | 3 | 3 | Yes. The phone nav bar only fits 4 tabs |

Exempt: account deletion, cancelling billing and anything involving money.

## Today: timer and Commitments first

### Approved personal progress exception, December 3, 2026

The owner requested a compact private progress summary above the current
Commitment and primary action. This is the only new exception to the placement
rule below, together with the later approved active Room exception. No outreach,
people, notice or header controls moved upward.

| Action | Clicks from Today | Still over 2? |
|---|---|---|
| Switch personal progress between This week and Today | 1 | |
| Open personal Results for the selected period | 1 | |
| Retry unavailable personal progress | 1 | |

Results keeps the same period and counting source. The compact Today dial and
spacing keep the current Commitment and primary Sprint action in the initial
1280px and 390px browser viewports. Running Room dials and timer behavior are
unchanged. Existing deeper Results tools remain under More insights and tools.

The same arrangement applies to every host, on desktop and phone, regardless
of the Room and Outreach preview flags. Scrolling does not add a click. Only the
logo and account menu stay in the top bar; no new page, tab or menu level was added.

| Moved action from Today | Clicks | New position / preserved path |
| --- | --- | --- |
| Share the app | 1 desktop, up to 2 with share sheet | Direct Share below the work area |
| Replay the walkthrough / send a mentor question | 2 | Help below work, Replay / Send |
| Change workspace | 2 | Workspace switcher below work, choose workspace |
| Do Not Disturb | 1 | Existing direct toggle below work; notice below work too |
| Read Progress or Team today | 1 | Existing controls below both primary sections |
| Join / invite / view Your people | Same 1–2 | Circle strip below both primary sections |
| Sync or reconnect Google Tasks | 1 plus Google | Existing direct control below the task list |
| Join/ Start a room | 1 to join the available Room; up to 2 through the existing Rooms chooser | Direct timer-card button; no checkbox or Sprint start required |
| Expand a docked Room / toggle its mic or camera | 1 | Joined Room dock above the timer, including phone; normal page flow |
| Open Outreach / start a call block | Same 1–2 | Existing outreach card below the task list |
| Open Notes / open a note source | 1 / 2 | Notes link below work, source in place |
| Open Notes through account menu | 2 | Account menu, Private notes |

Intrinsic timer controls, including duration, Start, What's next, saved-Sprint
actions and immediate save/start errors, stay inside the timer. Quick-add,
filters, row actions and note counts stay with Commitments. These are part of
the two primary sections, not separate prompts above them. Auth/billing guards
and explicitly opened sheets or the expanded Room retain their existing behavior.
The older unrelated multi-click exceptions listed above are not changed by
this layout-only delivery.

## Restricted outreach preview

| Action from Today | Clicks | Path |
| --- | --- | --- |
| Start a plan from a tag or the shown list | 2 | Pick tag / Select shown, Start plan |
| Start the default call block | 1 | Start call block |
| Choose a different block length and start | 2 | Length, Start call block |
| Mark a contact Done with an optional typed note | 2 | Done, Done |
| Add a contact note | 2 | Note, Save note |
| Skip to the next working day | 1 | Skip to tomorrow |
| Read a contact's or Commitment's notes inline | 1 | Note count |
| Open/search all notes | 1 | Notes, then type |
| Open Notes from the account menu | 2 | Account menu, Private notes |
| Open a note's source in place | 2 | Notes, Open here |

Optional individual contact selections and excluded dates each add their native
checkbox interaction. Multi-selection setup is not claimed to fit two clicks;
there is no added page or wizard.
