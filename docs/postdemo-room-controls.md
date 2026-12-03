# Room controls and Your people

## Scope

Restore point: `room-fixes-before`.

All new behavior uses the existing restricted `meet_room_layout` preview. The
development enrollment remains Pete-only. Production enrollment was not changed,
and publishing without separately enabling the preview leaves it OFF.

- The header Invite control and solo invite prompt use host colors. Native Room
  links work for signed-in members and carry the Room through the existing
  branded sign-in flow. Private invitations retain their existing access checks.
- Current Commitments have large Done and Next controls. Next uses Today's
  ordering and wraps; an empty list offers inline entry. Confirmed completions
  and additions update Today, including standalone Google Tasks.
- Recovery choices do not switch the finished timer task or rewrite its saved
  statistics. Execution choices use the existing task-switch transaction.
- Solo camera-off view uses the existing personal Room clock and a large dial.
  Camera-on self-view stays large. A second participant switches to the grid.
- The toolbar keeps labelled media and Leave controls, with secondary actions in
  More. Phone layouts retain the safe-area spacing and avoid page overflow.
- Your people shows up to eight authorized favorites and then recent partners
  with confirmed overlapping Sprint records. It reuses Messages favorites.
  Message targets that person; Sprint with them saves an actual in-app invitation
  and opens the Room. Focus-held delivery stays protected.
- Native docked Room selections on Today also publish to roommates. Metadata
  writes are serialized so a selection cannot erase a concurrent completion.
  Account changes discard old selections, message targets and publishers.

## Fulton Grace live-status fix

The public Room roster intentionally excludes private cohort Rooms. Using only
that roster suppressed the Fulton Grace green dot. A separate membership-checked
presence read now covers authorized cohort instances. No private Room was added
to the public catalogue, and unavailable presence does not invent a green dot.

## Verification

- Frontend: 161 suites, 847 tests and one snapshot passed.
- Isolated backend: 2,744 passed, 161 skipped. The 12 focused Your people tests
  include authorization, blocks, real overlap, bounds, recovery and private
  presence.
- App production build passed. Marketing production build and 96 marketing
  browser checks passed earlier in this delivery; marketing sources did not
  change afterward.
- Two compiled-app media runs passed with UpSprint/Fulton Grace origins at
  1280px, 1440px and 390px. Four accounts used real local SFU transport with
  synthetic cameras, microphones and screen sharing. A fifth idle account
  verified empty state, favorites, Message targeting and an actual invitation.
- Runs covered invite admission/sign-in destination, task cycling/wrap,
  remote metadata, Done persistence, solo/grid, chat/people panels, screen share,
  native dock, Leave/Undo, contrast, touch targets and viewport bounds.
- Recovery uses an explicitly simulated clock-deadline response, not an elapsed
  75-minute session. Actual API persistence and media transport remain real.
- Final flag-OFF release/sign-in checks: 24 passed. Cross-tab timer checks:
  eight passed, including IndexedDB fallback variants.

Logs and screenshots are under `generated-artifacts/room-controls-*` and
`generated-artifacts/meet-room-audits/`.

## Limits

This does not certify physical cameras/microphones, mobile Safari, or the hosted
production network. Browser runs used Chromium and local isolated services.
Older join-only history is not guessed into confirmed coworking relationships.
No existing notes, historical joins or completed Sprints were migrated/deleted.
The separate Today redesign and mentor-booking work remain outside this item.
Nothing was published.
