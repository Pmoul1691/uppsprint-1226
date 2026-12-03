import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { useConnectionState, useLocalParticipant } from "@livekit/components-react";
import { ConnectionState, ParticipantEvent } from "livekit-client";
import { isHandRaised, setLocalHandRaised } from "./roomShared";
import { PersonalRoomClockProvider } from "./PersonalRoomTimer";

/* ------------------------- Shared room control state -------------------------
 * Owns the local participant's live controls, mic / camera / self-break /
 * screen-share / raised-hand, and the side effects that keep them honest:
 *   • phase auto-mute   (mute on focus/warmup/open, unmute on break) ONCE per
 *                        phase transition, so a self-unmute during focus sticks
 *   • camera sync       (reconcile the button with the real published track)
 *   • share force-stop  (kill any screen-share the instant a focus sprint begins)
 *
 * Mounted EXACTLY ONCE inside the LiveKitRoom, ABOVE the presentation branch, so
 * the same state survives the embedded FocusRoomLayer ⇄ fullscreen RoomChrome ⇄
 * minimized-dock swaps. Both the in-app room (SprintRoomContext) and the deep-link
 * /join page wrap their tree with this provider; the presentation components read
 * it through useRoomControls(). Keeping it here (not inside RoomChrome) is what
 * fixes the old minimize→restore remount re-applying the phase mic policy. */

const RoomControlsContext = createContext(null);

export const useRoomControls = () => useContext(RoomControlsContext);

export const RoomControlsProvider = ({ phase, media, roomId, ritualToken, children }) => {
  const { localParticipant } = useLocalParticipant();
  // LiveKit applies the join-time camera/mic defaults at SignalConnected.
  // An earlier manual toggle can be overwritten by that initialization.
  const mediaReady = useConnectionState() === ConnectionState.Connected;
  const [micOn, setMicOn] = useState(false);
  const [camOn, setCamOn] = useState(media === "video");
  const [onBreak, setOnBreak] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const prevPhaseRef = useRef(null);

  // Reflect the real hand-raised attribute into local button state. Covers the
  // async connect and any remount of a consumer (the attribute persists on the
  // still-connected participant).
  useEffect(() => {
    if (localParticipant) setHandRaised(isHandRaised(localParticipant));
  }, [localParticipant]);

  // Default-mute on entering a focus/warmup/open window; auto-unmute when the
  // break begins. Runs only on a phase TRANSITION (or first mount), so a user
  // who self-unmutes during focus stays unmuted, full autonomy, no relock.
  useEffect(() => {
    if (!localParticipant) return;
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = phase;
    if (phase === prev) return;
    if (phase === "break") {
      localParticipant.setMicrophoneEnabled(true).catch(() => {});
      setMicOn(true);
    } else if (phase === "focus" || phase === "pre" || phase === "open") {
      localParticipant.setMicrophoneEnabled(false).catch(() => {});
      setMicOn(false);
    }
  }, [phase, localParticipant]);

  const toggleMic = async () => {
    if (!localParticipant || !mediaReady) return;
    const next = !micOn;
    try {
      await localParticipant.setMicrophoneEnabled(next);
      setMicOn(next);
    } catch {
      setMicOn(!!localParticipant.isMicrophoneEnabled);
    }
  };

  // Media is the initial join preference, not a restriction on camera use.
  // Joining with the camera off must still allow an explicit camera-on action.
  const toggleCamera = async () => {
    if (!localParticipant || !mediaReady) return;
    const next = !camOn;
    try {
      await localParticipant.setCameraEnabled(next);
      setCamOn(!!localParticipant.isCameraEnabled);
    } catch {
      setCamOn(!!localParticipant.isCameraEnabled);
    }
  };

  // Keep the camera button in sync with the real published track state. The
  // optimistic toggle handles the click itself; this reconciles the async
  // initial connect and any consumer remount (the LiveKitRoom stays connected,
  // so the local default would otherwise be stale).
  useEffect(() => {
    if (!localParticipant) return undefined;
    const sync = () => setCamOn(!!localParticipant.isCameraEnabled);
    sync();
    const events = [
      ParticipantEvent.LocalTrackPublished,
      ParticipantEvent.LocalTrackUnpublished,
      ParticipantEvent.TrackMuted,
      ParticipantEvent.TrackUnmuted,
    ];
    events.forEach((e) => localParticipant.on(e, sync));
    return () => events.forEach((e) => localParticipant.off(e, sync));
  }, [localParticipant, media]);

  // Self-flagged break status, sets a participant attribute everyone can see
  // on the tile. Independent of the room phase; it's a "stepping away" signal.
  const toggleBreak = async () => {
    if (!localParticipant) return;
    const next = !onBreak;
    try {
      await localParticipant.setAttributes({ status: next ? "break" : "" });
    } catch { /* permission/transport, keep local state in sync anyway */ }
    setOnBreak(next);
  };

  // Screen-share is allowed during the community BREAK and in always-on OPEN
  // rooms. The instant the room leaves a share-allowed phase, any active share
  // is force-stopped so a screen can never bleed into a focus sprint.
  const canShare = phase === "break" || phase === "open";
  useEffect(() => {
    if (!localParticipant) return;
    if (!canShare && sharing) {
      localParticipant.setScreenShareEnabled(false).catch(() => {});
      setSharing(false);
    }
  }, [canShare, localParticipant, sharing]);

  const toggleScreenShare = async () => {
    if (!localParticipant || !canShare) return;
    const next = !sharing;
    try {
      await localParticipant.setScreenShareEnabled(next);
      setSharing(next);
    } catch {
      // User dismissed the browser picker, or share ended, resync from source.
      setSharing(!!localParticipant.isScreenShareEnabled);
    }
  };

  const toggleHand = async () => {
    if (!localParticipant) return;
    const next = !handRaised;
    setHandRaised(next); // optimistic
    await setLocalHandRaised(localParticipant, next);
  };

  const value = {
    mediaReady,
    micOn,
    camOn,
    onBreak,
    sharing,
    handRaised,
    canShare,
    toggleMic,
    toggleCamera,
    toggleBreak,
    toggleScreenShare,
    toggleHand,
  };

  return (
    <RoomControlsContext.Provider value={value}>
      <PersonalRoomClockProvider roomId={roomId} ritualToken={ritualToken}>
        {children}
      </PersonalRoomClockProvider>
    </RoomControlsContext.Provider>
  );
};

export default RoomControlsProvider;
