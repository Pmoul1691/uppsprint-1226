# Today: timer and Commitments first

December 1, 2026. Restore point: `today-timer-first-before`.

## What changed

- The shared Today starts with the timer and Commitments on every host.
  Desktop keeps the existing two columns. Phone keeps one column.
- Only the logo and account menu remain in the top bar. Share, Help, workspace
  switching, trial information, notification controls and other existing
  utilities render below the work, using their original handlers.
- Moved trial/DND notices, onboarding prompts, Team today, Circle, invitations,
  Your people, Progress, Google connection/sync information, outreach and Notes
  below both primary sections.
- Moved the active Room dock below the work. On phone it stays in normal page
  flow, with wrapping controls and 44px targets, rather than covering the timer.
- Help opens in flow below work on Today, avoiding a clipped footer popover.
  The moved notification toggle remains visible on phone.
- Updated DESIGN.md and the two-click audit. No new screen, tab or menu level.
  The broader held Today redesign and mentor-booking work were not resumed.

## Interpretation of the placement rule

Timer controls, including duration, Start/Pause/Finish, What's next, saved-Sprint
actions and immediate action errors, remain part of the timer. Commitment
quick-add, filters, row actions and note counts remain part of Commitments.
They are not separate functionality inserted above the work.

All independent cards, links and notices were put below both primary sections,
not between the timer and list on phone. User-opened sheets, the expanded Room,
auth/billing guards and the existing Leave/Undo behavior were preserved.

Moved actions retain their direct one- or two-click paths. The audit explicitly
retains the older unrelated multi-click limitations rather than claiming this
layout change fixed them.

## Final checks

| Check | Result |
| --- | --- |
| Full frontend suite | PASS: 164 suites, 857 tests, one snapshot |
| Isolated backend suite | PASS: 2,763 tests, 165 skipped, 50 warnings |
| App production build | PASS |
| Marketing production build | PASS |
| Combined release, recovery, public-page, accessibility and new layout browser checks | PASS: 58 |
| Cross-tab timer browser checks | PASS: 8 |
| Marketing browser suite | PASS: 96 |
| Real-data outreach/Notes browser journeys | PASS: 4 |
| Four-account Room/media browser journeys | PASS: 2 |

The 58-case batch includes 16 new layout cases: UpSprint and Fulton Grace,
1280px and 390px, with all four combinations of `meet_room_layout` and
`outreach_notes`. They check primary-first DOM/visual order, the two-control
header, phone/desktop columns, overflow, notification controls, Help, Notes and
three What's next taps with wrap.

The real-data journeys repeat the placement checks for valid local accounts
with both previews ON and valid control accounts with both OFF, preserving
outreach saves, call blocks, notes/history and account-menu access.

The Room journeys use four accounts plus an idle invite recipient, real local
audio/video transport and synthetic devices. They cover invitations, sharing,
remote Commitment updates, panels, native dock/expanded transitions, Leave/Undo,
desktop and phone. Added checks require the active dock below both primary
sections and the phone dock not fixed over content.

Initial verification caught an obsolete Progress-placement assertion and a
Header template typo, both corrected. An early media launch had no compiled
static server. The completed media run used its required isolated server.
The interrupted marketing batch was repeated in full after source edits stopped.
Only final successful runs are counted above.

## Evidence and limitations

- Logs: `generated-artifacts/timer-first-*.log`.
- Eight full-page Today screenshots:
  `generated-artifacts/timer-first/{host}-{1280|390}-{on|off}.png`.
  Here `on` and `off` mean both previews together; mixed combinations were
  tested but do not duplicate the screenshot set.
- Native Room screenshots:
  `generated-artifacts/meet-room-audits/{upsprint|fultongrace}/today-dock-*.png`.
- Built-browser app/API fixtures and real-data journeys are local and isolated.
  They do not certify physical phones, mobile Safari, real owner Google login,
  production network media or live production flag activation.
- App runtime, route, access, auth, billing, timer and data logic were not changed.
  No production account data was written.
- No publish was initiated by the agent. A `Published your App` checkpoint was
  recorded at 4:58pm Central during this work. This report does not infer the
  serving production revision from that checkpoint message.
- The separately approved one-account production Outreach configuration was
  prepared after that checkpoint. Its values, opt-out check, reversal and owner
  publish requirement are recorded in replit.md.
- GitHub push remains held for the previously documented credential-history
  review.
