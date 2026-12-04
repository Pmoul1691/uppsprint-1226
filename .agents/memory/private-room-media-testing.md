---
name: Private Room media testing
description: Local SFU compatibility and safe media-check boundaries
---

Use a disposable local SFU, synthetic accounts, fake browser devices, and an
isolated test API for automated two-member media checks. Keep the SFU version
compatible with the installed client, rather than changing product signaling to
accommodate an old test binary.

**Why:** An older local SFU accepted room-management requests but rejected the
client's newer `/rtc/v1` WebSocket route. Token issuance and Room provisioning
alone therefore did not establish media compatibility.

**How to apply:** Require increasing native remote decode/packet counters as
well as visible participant tiles. Keep hosted credentials out of the run,
terminate browser process groups on timeout, and label fake-media loopback
results separately from real hardware and hosted-network verification.

Room visibility is not the same as SDK connection readiness.

**Why:** Join initialization can reapply camera defaults after an early manual
enable. The UI can say the camera is on while its capture track has ended.

**How to apply:** Gate capture controls on a completed SDK connection, then
verify growing native receive counters. Do not repair this race with longer
sleeps or an optimistic camera indicator.

Camera-toggle sequences must also wait for the actual local video to become
playable before the next toggle, and for the video element to disappear after
turning capture off.

**Why:** A connected peer transport does not prove an asynchronous camera
publication has settled; rapidly toggling from an optimistic button state can
end capture before the remote browser receives frames.

**How to apply:** Observe real local track/video readiness in the test harness,
then require increasing remote decode counters. Do not change product media
behavior merely to make a screenshot test pass.

An empty, camera-off Room may establish signaling without creating a connected
native peer transport until a track is published.

**Why:** A join-only browser check waited for an RTC connection that the idle
Room did not yet need. Publishing a synthetic camera exercised the transport.

**How to apply:** Separate signaling-only join checks from media checks. When
asserting native peer readiness, supply synthetic-device permissions and publish
a track through the real controls rather than changing product join defaults.

## Contrast samples and notification animation

Room contrast audits measure settled, painted UI, not hidden notification-stack
contents or entry/exit animation frames. Retain independent palette checks and
the full contrast thresholds.

**Why:** Automatically expiring notifications can start fading immediately after
a readiness wait. Sampling those frames produced false contrast failures despite
valid resting colors; older collapsed notifications also retain hidden text in
the DOM.

**How to apply:** Use the notification's current visibility and animation state
at the moment of measurement. Do not keep extending fixed delays or change
product notification behavior to satisfy a screenshot test.

## Phone dock readiness

A fixed-position phone bar can be visible and connected while its normal-flow
wrapper has zero height.

**Why:** A wrapper-visibility assertion incorrectly reported a failed Undo even
though the actual compact bar and native peer connection had recovered.

**How to apply:** Check the visible phone control and native connection state
before diagnosing a media or disconnect race. Do not change room lifecycle code
to satisfy an assertion against the wrong layout element.
