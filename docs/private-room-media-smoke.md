# Private two-browser Room media smoke check

This opt-in check uses the current Room join UI and the real routes registered
by `backend/server.py`. It creates a Room through the same instant-create route
used in `AppShell.jsx`, then restricts that disposable local fixture to a private
Room with one synthetic peer on its allowlist. It does not dispatch invitations.
It does not add product controls or change application behavior.

## Prerequisites and run

Start the existing **MongoDB** and **Start application** workflows. The main
Backend API workflow is not needed. Keep other browser/build jobs stopped.
Use the project's installed Python dependencies and Nix `chromium` wrapper.

The local media binary is LiveKit Server **1.13.11**, Linux amd64. It is a test
tool, not a production dependency. Download it into the ignored output folder:

```sh
mkdir -p generated-artifacts/room-media-tools
curl -fsSL https://github.com/livekit/livekit/releases/download/v1.13.11/livekit_1.13.11_linux_amd64.tar.gz \
  -o generated-artifacts/room-media-tools/livekit.tar.gz
tar -xzf generated-artifacts/room-media-tools/livekit.tar.gz \
  -C generated-artifacts/room-media-tools
generated-artifacts/room-media-tools/livekit-server --version
PRIVATE_ROOM_MEDIA_SMOKE=1 python -m pytest backend/tests/test_private_room_media.py -q -s
```

Alternatively set `LOCAL_LIVEKIT_BINARY` to an existing local executable.
Without `PRIVATE_ROOM_MEDIA_SMOKE=1`, collection skips this expensive check.
No hosted LiveKit credentials are needed. Do not add them to this test.

## What it verifies

- Two separate Chromium processes and synthetic local accounts join a private
  Room through the actual authenticated join and media chooser buttons.
- Both see the other's tile and playing video, with increasing native WebRTC
  decoded-frame counters. Presence or a minted token alone cannot pass.
- Both microphones unmute and remute, with the other browser receiving audio
  packets and showing the corresponding microphone state.
- Both cameras turn off and back on, with the other browser losing and regaining
  decoded video.
- The peer leaves through the existing confirmation UI while the owner remains.
- The peer rejoins, then owner end-for-everyone disconnects both transports,
  ends the database Room, and deletes the media-server Room.

## Isolation and cleanup

The API subprocess uses the shared harness's disposable loopback database and
throwaway signing key. Provider credentials are stripped. Only the local media
server's documented development keys are injected. No account, Room, request,
or media connection uses production data or a public production Room.

The browser forwards API calls to that isolated real API, not canned responses.
Non-local network requests are blocked. Invite, mail, and recording mutations
are explicitly blocked and fail the run. No traces, HAR, video recordings, or
session credentials are written by the browser runner.

All browsers close in `finally`. The fixture stops the API and local media server,
cleans test members, drops its entire disposable database and checks the drop,
including on assertion failures. A timed-out browser run terminates its entire
process group, not just the Node parent. Temporary server logs live in pytest's temporary
directory. A hard process kill can bypass Python cleanup; after such an interruption,
stop the test-owned processes and remove only the disposable `ultradia_test_*`
database identified by that run. Never delete the main development database.

## Limits

Chromium generates synthetic camera frames and microphone input. The test proves
real local WebRTC publishing, subscription, decoding and UI state propagation.
It does **not** verify physical cameras, microphones, speakers, human audibility,
echo cancellation, device switching, hosted SFU/TURN connectivity, or restrictive
networks. Those require a separately approved hardware/network check. A local
pass must never be described as a real-hardware or production-network pass.

## Recorded result

On November 24, 2026, the opt-in check passed using LiveKit Server 1.13.11,
Chromium 138, two separate browser processes, fake media, and a loopback SFU.
All media and lifecycle assertions above passed. The fixture confirmed that the
SFU had no remaining Rooms and dropped the disposable MongoDB database.

Keep the local SFU version compatible with the installed client. The current
client uses `/rtc/v1` signaling; LiveKit Server 1.9.9 returned a handshake 404.
That was a test-tool version mismatch, not a product join failure.

## Host-branded dark-room audit

Run the room-only theme check against all four hostnames:

```sh
RUN_DARK_ROOM_MEDIA=1 python -m pytest backend/tests/test_dark_live_room_media.py -q -s
```

This uses the same disposable API/database/SFU fixture. Hostname requests serve
workspace assets and local API responses, never the published sites. It captures
solo and two-participant rooms at 1280px and 390px under
`generated-artifacts/dark-live-rooms/`, checks settled visible text contrast,
44px button/link targets, and host palette inheritance in portaled settings,
chat, roster, invite and leave/end surfaces. Camera toggles wait for actual local
playable video, and remote media still requires increasing native counters.

Fulton Grace private Rooms use the real invited-member allowlist and
authenticated join destination. Their existing public-invite suppression is
preserved. The check does not dispatch invitation email or verify inbox
delivery. Synthetic media and hosted-network limitations above still apply.
