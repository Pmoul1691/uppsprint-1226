---
name: RoomChrome render-path provider fan-out
description: The live coworking room (RoomChrome) is rendered from multiple paths; its context providers must wrap it at EACH path. RoomControlsProvider is now MANDATORY (unconditional consumer → hard-crash if missing); PiP/realtime degrade silently if missing.
---

# RoomChrome render-path provider fan-out

`RoomChrome` (the live coworking/sprint room interior) is rendered from **three** LiveKitRoom trees, and the feature-enabling context providers do NOT auto-propagate — each render site must wrap `RoomChrome` itself:

- **`contexts/SprintRoomContext.jsx`** — the in-app path. Wraps with `RoomRealtimeProvider` (chat/reactions/recording) + `RoomPipController` (OS Document-PiP "Pop out") + `RoomControlsProvider`. Full-featured.
- **`components/RoomJoinPage.jsx`** — the public `/join/:roomId?t=...` path, where the **instant-room HOST lands** (backend `create_instant_room` navigates the creator here). Historically rendered `RoomChrome` BARE.
- **`components/SprintRoomModal.jsx`** — labelled "legacy" but NOT dead: still rendered by `FocusPage` (gated by `openSprintRoom` state). Must be wrapped too.

**RoomControlsProvider is the hard-crash one (Direction B).** Unlike PiP/realtime, `RoomChrome` consumes `useRoomControls()` **unconditionally** (no null guard) for mic/cam/break/share/hand. So a render path missing `RoomControlsProvider` does NOT degrade silently — it **hard-crashes** (destructure of null). Provider must live inside `<LiveKitRoom>` (it uses `useLocalParticipant`) and is mounted once per tree, above the embedded↔stage swap so auto-mute/manual-unmute survive the swap.

**Why the PiP/realtime ones bite (silent):** `RoomChrome`'s "Pop out" PiP button renders only when `useRoomPip()` returns non-null with `supported:true`. On a path with no `RoomPipController`, `useRoomPip()` is null → button **silently suppressed even in Chrome** (looks like a browser-support problem but isn't). Same for `useRoomRealtime()` null → chat/reactions/recording degrade silently (RoomChrome null-guards those).

**How to apply:**
- When adding/altering a room-wide capability that lives in a context provider, update **every** live `RoomChrome` render site, not just SprintRoomContext.
- `RoomPipController` only needs to be inside `<LiveKitRoom>` (it uses `useRoomContext`); `MiniRoomView` (portaled into the PiP window) uses only LiveKit hooks + `useRoomPip`, so it does NOT require `RoomRealtimeProvider` — safe to add PiP to a path that lacks realtime.
- For a standalone page (RoomJoinPage) you can omit `onMinimize`/`onReturn` (no minimize-to-dock concept): `RoomPipController` hides children via its own `opening/isOpen` state and restores them when the PiP window closes.

## Embedded "Room as a mode of Focus" layer geometry (Direction B)

In-app joins no longer go fullscreen: `SprintRoomContext` renders tri-state — minimized→Dock | `stageOpen`→fullscreen `RoomChrome` | else→`FocusRoomLayer` (a `fixed inset-0 pointer-events-none` shell with `pointer-events-auto` widgets that floats a white presence bar above + a lg-only right rail beside `FocusPage`'s real white timer). Deep-link `/join/:roomId` intentionally STAYS fullscreen.

**Alignment gotcha (cost a revision):** `FocusRoomLayer` must share `FocusPage`'s EXACT coordinate system — outer `px-4 sm:px-6` + inner `max-w-6xl mx-auto`. The rail-reservation right padding (`lg:pr-[312px]` = rail `w-72`/288px + gap) goes on the **inner `max-w-6xl` box, NOT the outer div**. Putting it on the outer shrinks the centering width so the inner 6xl shifts LEFT, while the rail aligns to a viewport-centered 6xl → the rail overlaps the timer card (~120px at 1440px). With pr on the inner box, both share one centered 6xl and the rail sits flush at its right edge.

**Why:** padding on a centered (`mx-auto`) max-width container changes where that container centers; the two layers only line up if they live in identical wrappers.

## Meeting-control placement

Keep existing meeting functionality accessible from the bottom of both room presentations, including when a member is alone.

**Why:** the user asked for all LiveKit functionality at the bottom of the virtual meeting space, consistent with simplifying the member journey.

**How to apply:** preserve phase restrictions, recording consent, and browser support checks. Compact-view actions that need the full room must open the requested panel or action directly, not just open a generic room screen.

## Floating-control layout

Avoid relying on a toolbar's local coordinates for viewport-wide dismissal backdrops or narrow-screen popovers. A CSS filter creates a containing block for fixed descendants.

**Why:** wrapped controls and filtered containers can make menus extend off-screen and restrict outside-click backdrops to the toolbar.

**How to apply:** keep floating menus viewport-clamped and independently positioned; verify both menu bounds and outside-click dismissal in a real browser, not only a DOM test.
