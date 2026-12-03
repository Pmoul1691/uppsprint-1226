---
name: Coworking room visual mirrors
description: Independent room previews and the media-view lifecycle need separate verification.
---

- The live room can remain a dark surface, but its palette must follow the current shared semantic design and site accent. The older fixed Material gray/Google Blue palette is obsolete. Preserve a readable distinction between the central stage and surrounding chrome.
  **Why:** the uniform four-site design superseded the older room palette; the user also rejected a flat, indistinct stage.
- Shared presentational kit lives in `sprintRoom/roomStyles.js` (separate from data/LiveKit helpers in `roomShared.jsx`): `phaseVisuals(phase)` (label/sub/chip/dot/bar/glow/breathe/hasTimer), `usePhaseProgress(endIso)` (drains: pct = remaining fraction), and CONTROL_BTN/PILL class constants. Reuse it for any room styling; every class string MUST stay a static literal (only `glow` is an inline rgba, progress width is inline style).
  **Why:** the interior was redesigned — header is now a phase-chip + big-countdown HERO, all controls moved to a floating bottom control bar, stage has an ambient radial spotlight, plus a one-time mic-model hint (localStorage `ultradia.room.micHint`).
- Phase colors follow semantic meaning: current focus/action uses the site accent, Recovery uses the shared green, and inactive states use neutrals. Do not restore the historical fixed-blue focus palette or decorative breathing.
- Do not assume that rooms remain permanently dark from historical design notes. Preserve the media lifecycle while using the current shared theme scope.
  **Why:** the uniform design replaced the older fixed-palette assumptions.

- Several SEPARATE components visually mirror this same room and must be updated BY HAND when the live room changes (they are independent JSX, NOT shared with `sprintRoom/*`, so a retheme leaves them stale):
  - `ultradia/CoworkRoomMockup.jsx` — the static preview card in the IN-APP Sprint Rooms hero (`CoworkingPage.jsx`) and `HowItWorksPage.jsx`. This was the one users actually see in-app; now ported 1:1 to the dark design (with commitment captions). Both call sites render it propless.
  - the homepage hero room (marketing landing, in LandingPage)
  - likely-still-LIGHT mirrors to check next: `CoworkRoomDemoModal.jsx`, `SprintRoomDemo.jsx`, `RoomsMarketplacePage.jsx` (all reference the same fake mates Alice Tran / Marcus Lee / Devon Carter).
  **How to apply:** when restyling the live room, grep for the fake-mate names ("Alice Tran") and "Sprint Room" preview/mockup components, sync them all, or explicitly note the drift to the user.

- Focus-page and marketing timers should reuse the same visual renderer rather than independently themed copies. Keep their real state and data sources separate, and verify both the signed-in running state and the public example.
  **Why:** the homepage had TWO different timers (dial vs bar); user wanted the dial everywhere. Extracting one component kills the recurring landing<->ActiveTimerCard drift this file used to track.
  **How to apply:** use the shared semantic phase roles and site brand, then check actual imports and rendered examples. A source file being removed in the past does not prove it is absent today.

- Distinguish live JSX previews from raster product screenshots during a content-preserving retheme. Live previews must consume the new roles; preserved bitmap pixels do not inherit CSS.
  **Why:** a live homepage room preview retained a gold ring after the real room and surrounding page had migrated. Existing browser checks passed because they did not assert the independent preview's palette.
  **How to apply:** inspect the rendered preview as well as the native room; do not treat an interactive mirror as protected raster imagery.

- Fullscreen outer containers need their own appropriate shared surface role; do not assume that the inner room paints the whole viewport.
  **Why:** previous white gutters came from outer containers rather than the room itself.

- INVITE contract: `sprintRoom/RoomInviteButton.jsx` (variant "hero"|"compact") renders the "Invite people into your room" copy-link + social-share control. It returns null unless given an `inviteUrl`. RoomChrome shows it in the header (compact) + empty/waiting state (hero) ONLY when `inviteUrl` is passed. `RoomJoinPage` passes `window.location.href` (the `/join/:id?t=shareToken` bearer link — correct for instant/scheduled-shareable rooms). `SprintRoomContext` ALSO threads a deep-link `inviteUrl` now (every in-app room participant sees the invite, not just the host): live rooms → `/coworking?room=<liveKey>`, sprint rooms → `/coworking?sprint=<slot>` (1-6). `LiveRoomsSection` auto-opens those params one-shot then strips them: `room` waits for the authed `/api/live-rooms` list + opens the matching unlocked room; `sprint` validates 1-6 then `openRoom(slot)` (team-scoped `sprint-<team>-<slot>-<date>`, so it lands teammates in the SAME room and degrades to the instant-room fallback when the slot window is closed). Minimized-dock state still shows no invite (deliberately minimal; restore the room to invite).
- LEAVE/return UX: leaving an instant room (RoomJoinPage JoinedView `onLeave` clears tokenInfo) drops the user back on the join card — which now has a persistent top-left "Back to Focus" (authed → /focus) / "Back to Ultradia" (guest → /) link. Don't remove it; it's the only non-browser-back route off that page.
- Control bar is lifted off the very bottom (safe-area-aware `paddingBottom: max(1.5rem, env(safe-area-inset-bottom))` via inline style, NOT a Tailwind class) and the stage uses `min-h-0` so the shrink-0 bar stays visible on short windows. Don't reintroduce a tall `min-h-[Npx]` on the stage or the bar can fall below the fold again.

- BREAK is intentionally a SOCIAL/REST moment, not a "stop everything" wall: on entering break the room auto-unmutes mics and unlocks screen-share (`canShare = phase==="break"||"open"`). So any "make the break warmer/more human" work must be NON-INTERRUPTING (a phase-scoped banner alongside the existing mic-hint/recording banners), NEVER a blocking overlay/modal that would smother the conversation the break is meant to create. Recovery uses the shared green roles.
  **Why:** the break is where the coworking actually happens; an overlay telling people to "rest" would fight the product's own design (open mics + shared screens).
- Control lifecycle gotcha: MINIMIZING a room unmounts `RoomChrome` but the `LiveKitRoom` stays mounted+connected (it lives at the provider level, RoomChrome is just the fullscreen view). So any control's optimistic local UI state (mic/camera/etc.) is RESET when RoomChrome remounts on restore.
  **Why:** a button initialized to a default (e.g. camera `useState(media === "video")`) shows the wrong state after minimize→restore if the user had toggled it, because the underlying track survived but the component state didn't.
  **How to apply:** resync from the live participant on remount — mic relies on the phase effect re-running; camera subscribes to `ParticipantEvent.LocalTrackPublished/Unpublished/TrackMuted/TrackUnmuted` on `localParticipant` and reads `localParticipant.isCameraEnabled` (also covers the async initial publish). Use the same approach for future device toggles. `media` is `"video" | "audio"`; camera controls only make sense in video mode.
