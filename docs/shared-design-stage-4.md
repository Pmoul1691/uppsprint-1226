# Fulton Grace shared screens

Stage 4 of the five-stage shared-design migration. Workspace only. Nothing was
published or republished. The held pause/resume change and the replaced older
white-label job were not applied.

## Brand and rollback

- Display name: **Fulton Grace Focus**.
- Existing official local logo.
- Accent: **#043B87**, unchanged. White button text has **10.603:1** contrast.
  No adjustment was required. Hover, wash and dark variants come from the same
  shared derivation as the other sites.
- Pre-stage code rollback point: `uniform-design-stage-4-before`.
- Post-stage code rollback point: `uniform-design-stage-4-after`.

## Retained functions

- Verified exact-domain work-email enrollment, removed-member protections,
  membership refresh and the existing role and complimentary-access rules.
- Existing entry aliases, sign-in destinations, email-link consumption, Google
  handlers and authenticated session exchange.
- Start Sprint through the shared Today flow, saved Commitments, running timer,
  Progress and the in-place Rooms and leadership panels.
- Always-open Focus Room, scheduled Office Hours, private and Team Rooms,
  recurrence, Central scheduling, invited-member IDs, editing and cancellation.
- Owner-only Room controls, private invite authorization and no automatic
  Leadership access to private Rooms.
- Member and seat lists, role and access mutations, undo, owner protection,
  membership-change events and actor-change navigation.
- Assigned-agent leadership scoping and authorized daily and weekly details.
- Existing install script, manifest and native or manual install action.

The dedicated-host real API check exposed a shared startup race: a delayed
background snapshot could hide a newly saved Commitment. Local list changes now
advance a revision. Startup hydration re-reads once if that revision changed,
and does not install a response that became stale again. Empty successful
responses remain authoritative, so deleting the last Commitment still works.
The cache receives only accepted snapshots. The browser fixture delays the
actual feed response to exercise this race without inventing response data.

No backend application, provider, billing, SMS consent/delivery or authorization
logic was changed. The optional text-reminder prompt received shared visual
tokens only, removing its remaining hard-coded gold. Test fixtures use
disposable local data, not real accounts.

## Verification

| Check | Result |
| --- | --- |
| Existing access, membership, Rooms, leadership, host, install and startup regressions | 49 passed |
| Existing message-brand and synthetic-demo regressions | 24 passed |
| Actual two-browser private Room media check | 1 passed |
| Final full frontend suite | 150 suites, 763 tests and 1 snapshot passed |
| Final release checks | 20 passed |
| Shared-host, foundation and workspace-navigation browser checks | 14 passed |
| Real API/browser email, Today, Rooms, leadership and install flows | Both modes passed, each at 1280px and 390px |
| Optimized frontend build | Passed |

The final run supersedes the earlier 756-test run. A native-table structure
regression test prevents invalid preview wrappers under rows or table sections.
Six hydration tests cover unchanged lists, create/complete/delete races, another
mutation during catch-up, and failed catch-up reads.

The media check used LiveKit Server 1.13.11, two separate Chromium processes,
synthetic cameras and microphones, and an isolated API and MongoDB database.
The exact Fulton Grace hostname rendered workspace assets without requesting
the published site. At 1280px and 390px, the Room changed from one real local
participant to two, retained blue branding and did not overflow horizontally.

Both browsers rendered the other's video and decoded increasing native WebRTC
frame counters. Audio packet counters increased in both directions. Remote
camera and mute changes propagated. A peer left and rejoined, then the owner
ended the Room and both transports disconnected. The SFU had no remaining
Rooms, recording collections stayed empty and the disposable database was
dropped. Anonymous and uninvited Leadership reads and joins were refused.

### Harness corrections

- The older real-browser check expected the retired multi-tab navigation and
  old Today controls. It now exercises the shared one-screen flow and keeps
  the actual API persistence, enrollment, access and cross-program assertions.
- CRA development HTML does not pass through the production install decorator.
  The test proxy inserts the actual server-generated script tag and executes
  the real install script. It does not replace the application install bridge.
- A global Sprint event while a Sprint is already running must not open another
  Sprint or an external sharing flow. Private Room creation is tested through
  its visible Room action, not by expecting an old active-tab side effect.
- Nonmembers intentionally receive a successful empty Room directory response.
  The browser check verifies no Rooms or members were disclosed and joining
  Fulton Grace Focus was refused. It does not invent a new HTTP contract or
  change the main site's authenticated alias navigation.

## Limits and evidence

Media verification proves real local signaling, publishing, subscription and
decoding with fake devices. It does not prove physical cameras, microphones,
speakers, hosted LiveKit/TURN connectivity or restrictive-network behavior.
Email entry uses real one-use local authentication tokens without sending mail.
Native install handoff uses a synthetic browser prompt event, not a physical
phone installation. No real Google provider exchange is performed.

Screenshots and the self-contained review are retained under the ignored
`generated-artifacts/stage4-fulton-grace/` directory. The Room captures are real
local media, not mocked participants. Final entry, Today, timer, Progress and
leadership captures were refreshed after waiting for the real member list.
Leadership captures isolate the open in-place panel, not a separate page.

The development app compiled with the existing missing MediaPipe source-map
warning. It did not block the build or the checks.
