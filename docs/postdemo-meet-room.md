# Meet-style room preview

## Scope and safety

This is presentation-only work behind `meet_room_layout`. The existing LiveKit
connection, timer deadlines, access checks, room identity, recording permission
and leave/end handlers remain in place. The legacy presentation remains the
default. No publishing or production configuration changes were made.

Restore points:

- `meet-room-before` was retained. It referred to earlier work and was not moved.
- `meet-room-before-dec01` is this delivery's fresh baseline, after the verified
  sign-in delivery.

Development configuration enrolls only the owner-designated Pete account:
`MEET_ROOM_LAYOUT_MODE=allowlist` and `MEET_ROOM_LAYOUT_EMAILS` containing that
one account. Production has no mode configured and therefore remains OFF,
including after publishing this code without a separate configuration change.
`MEET_ROOM_LAYOUT_MODE=off` is the kill switch. Administrator status and a true
per-account override cannot bypass the explicit allowlist.

The browser waits for a fresh server decision. It does not use remembered true
values from the ordinary flag cache. Account changes, failed refreshes and
five-second request timeouts fail OFF. Existing media providers sit above the
presentation switch.

## What changed

- Full-width/full-height participant stage between a compact header and bottom
  controls. One large tile, pairs, 2×2, then 3- or 4-column grids. Phones use up
  to two columns. Overflow opens People rather than creating tiny unreadable
  tiles.
- Camera video crops to fill. Names have a solid readable bottom-left backdrop.
  Screen sharing uses contain mode with a desktop participant side strip or
  horizontal phone strip.
- Chat, People and Working on/Objectives share one side panel. Desktop panels
  reduce the stage width. Phone panels use a contained second row.
- The Sprint intention form stays mounted inside the hidden Work panel so its
  drafts, polling and automatic attachment are preserved. Chat and People do
  not mount while closed.
- The personal timer uses its existing deadline/context in a compact header
  variant. No timer effects or timing rules were added.
- Existing actions remain available through the bottom bar and More. Native
  Today dock thumbnails are 200px wide, with contained scrolling and no
  four-person rendering limit. The phone dock remains a compact bar.
- A final screenshot review found the entry form's existing 20px sibling
  spacing also shifted its fixed room overlay, clipping the footer. A
  preview-only margin reset removes that inherited spacing. Browser checks now
  assert the header begins at the viewport top and the footer stays inside it.
- Fulton Grace retains navy and blue; other hosts inherit their room tokens.
  New controls have visible focus treatment and 44px targets.

The existing info-only dock for a minimized `/join/:id` session remains
info-only. It never owned a persistent video connection. This delivery does not
move or duplicate that connection.

## Verification

- Frontend: 156 suites, 825 tests, one snapshot passed.
- Backend: 2,732 passed, 161 skipped in the default isolated run.
- App and marketing production builds passed.
- Flag-OFF release/sign-in browser checks: 24 passed against the final build.
- Two opt-in media checks passed, one per UpSprint/Fulton Grace origin, with
  four isolated accounts each. They covered solo, two/four participants,
  increasing remote decoded video and audio counters, screen sharing, exclusive
  panels, native Today dock, full-screen/phone transitions, Leave and Undo.
- Both 1280px and 390px passed text contrast, 44px room-control and overflow
  assertions. Screen sources, microphones and cameras were synthetic. Signaling,
  publication and remote decoding used a real disposable local SFU.
- These were local compiled pages routed under the actual hostnames, not
  production sessions or a real-device/network certification.
- Real-browser cross-tab timer checks: four passed, covering shared Finish
  identity, Pause/Resume propagation and two delayed-save races.

Screenshots are under `generated-artifacts/meet-room-audits/`, grouped by host.
No credentials, production records or external invitation sends were used.

Two new test assertions needed correction: the compact timer takes a `variant`
prop, and a phone dock's fixed bar can be visible while its flow wrapper has
zero height. The latter was a test-readiness error, not an Undo failure. Real
connection readiness and the visible phone bar now verify Undo.
