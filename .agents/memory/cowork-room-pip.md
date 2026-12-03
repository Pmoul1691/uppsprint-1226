---
name: Coworking room PiP / minimize constraints
description: Browser limits that shape the room's "travel with me" minimize/Picture-in-Picture feature; why auto-PiP can't always fire and how to harden it.
---

# Coworking room PiP / minimize

The room can minimize into (a) an in-app draggable dock (all browsers) and (b) a
real OS-level Document Picture-in-Picture window (Chrome/Edge only). Components:
`RoomPipController.jsx`, `MiniRoomView.jsx`, `roomPipContext.js`, dock + wiring in
`SprintRoomContext.jsx`, pop-out button + hint toast in `RoomChrome.jsx`.

## Hard browser constraints (not bugs)

- `documentPictureInPicture.requestWindow()` requires **transient user
  activation**. It CANNOT be called from a `visibilitychange` / tab-hide handler —
  there's no gesture, so it throws. So you can't truly auto-launch an OS window the
  moment the user leaves the tab.
- The only browser-driven auto-PiP path is Chrome/Edge's Media Session
  `enterpictureinpicture` action handler. The browser fires it on tab-switch
  **only while the user's mic or camera is actively capturing** (the
  video-conferencing carve-out).
- Ultradia gates capture by design: `audio={phase === "break"}` and
  `video={media === "video"}` in `SprintRoomContext.jsx`. During a silent focus
  sprint there is **no** capture → auto-PiP genuinely cannot fire. Explain this
  honestly; don't try to "fix" it with muted/silent audio keepalives (Chrome
  ignores muted audio for this).

## How to apply

- **Reliable cross-browser path = one user click.** The manual "Pop out" button,
  and a toast action button, both count as the transient activation — tapping the
  toast action opens PiP directly. Once open, the window persists across all
  tabs/apps for the session.
- **Hardening for when capture IS on:** register the `enterpictureinpicture`
  handler for the whole live session + set a well-formed `MediaMetadata` +
  `playbackState="playing"` (Chrome skips the action for "empty" sessions).
- **Do NOT register no-op `play`/`pause` Media Session handlers** — they advertise
  dead OS transport controls and hijack the user's media keys for no benefit.
  **Why:** the conferencing auto-PiP path keys off capture + the enter-PiP handler,
  not transport handlers, so play/pause add side effects with zero upside.
- Safari/Firefox lack Document PiP → `pip.supported` is false → fall back to the
  in-app draggable dock; hide the pop-out button there.
- RoomChrome **unmounts** while PiP is open (controller hides children to avoid
  duplicate video/mic). Effects that schedule UI (e.g. the one-time hint toast)
  must dismiss/cleanup on unmount or a late action click fires a stale closure.
