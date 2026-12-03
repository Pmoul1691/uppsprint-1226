import React, { useEffect, useRef, useState } from "react";
import { useParticipants, useTracks, VideoTrack } from "@livekit/components-react";
import { Track } from "livekit-client";
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MessageSquare,
  ArrowUpRight,
  Users,
  Hand,
  Coffee,
  LayoutGrid,
  ClipboardList,
  MonitorUp,
  PictureInPicture2,
  Maximize2,
  LogOut,
} from "lucide-react";
import { parseMeta, useBackgroundBlur, useRoomTick } from "./roomShared";
import { avatarColor } from "./ParticipantTile";
import { useRoomTaskSelection } from "@/context/RoomTaskSelectionContext";
import { usePhaseProgress } from "./roomStyles";
import { useRoomControls } from "./RoomControlsProvider";
import { useRoomRealtime } from "./RoomRealtimeProvider";
import { ReactionControls } from "./ReactionControls";
import { RoomInviteButton } from "./RoomInviteButton";
import { DeviceSettingsPopover } from "./DeviceSettingsPopover";
import { RecordingControls } from "./RecordingControls";
import { RoomToolbarSurface } from "./RoomToolbarSurface";
import { useRoomPip } from "./roomPipContext";
import PersonalRoomTimer from "./PersonalRoomTimer";
import { Stage1RoomRitual } from "../focus/Stage1Today";
import { readPendingDailyEntry } from "../focus/dailyEntryFlow";
import { roomThemeProps } from "./roomTheme";
import { MEET_ROOM_LAYOUT, usePreviewFeatureFlag } from "../../lib/featureFlags";

/* ------------------------------ FocusRoomLayer ------------------------------
 * Direction B, "Room as a mode of Focus". When the user joins/creates a
 * coworking room, this layer wraps the EXISTING white Focus timer (FocusPage)
 * with a light SOCIAL presence layer instead of switching to a dark fullscreen
 * world. Three widgets float AROUND the untouched timer:
 *
 *   • a white presence bar pinned just under the app <header>
 *   • a right rail (lg+) with a small DARK glimpse of the live room, an
 *     "Open full room" button, and a light who's-here roster
 *   • a floating white control bar (mic · camera · chat · react · leave)
 *
 * Dark is reserved for the video mini-tiles and the expanded "Open full room"
 * stage (RoomChrome) only, never the whole screen. The shell is
 * pointer-events-none so the timer underneath stays fully interactive; each
 * widget re-enables pointer events for itself.
 *
 * Mounted by SprintRoomContext inside the persistent LiveKitRoom (so it shares
 * the same RoomControlsProvider + realtime layer as the fullscreen stage). */

/* Semantic phase chips for the floating presence bar, distinct from the stage
 * phase visuals in RoomChrome. Focus uses the error role; break uses recovery;
 * open and warmup use the site action accent. */
const lightPhase = (phase) => {
  switch (phase) {
    case "focus":
      return { label: "Focus phase", chip: "bg-[var(--accent-wash)] text-[var(--app-action)]", dot: "bg-[var(--app-action)]", hasTimer: true };
    case "break":
      // Break uses the semantic recovery role.
      return { label: "Break", chip: "bg-[var(--recovery-wash)] text-[var(--recovery-text)]", dot: "bg-[var(--recovery)]", hasTimer: true };
    case "open":
      return { label: "Open room", chip: "bg-[var(--accent-wash)] text-[var(--app-action)]", dot: "bg-[var(--app-action)]", hasTimer: false };
    case "pre":
      return { label: "Warming up", chip: "bg-[var(--accent-wash)] text-[var(--app-action)]", dot: "bg-[var(--app-action)]", hasTimer: false };
    default:
      return { label: "Closed", chip: "bg-[var(--paper)] text-[var(--ink-3)]", dot: "bg-[var(--ink-3)]", hasTimer: false };
  }
};

/* Track the live bottom edge of the sticky app <header> so the presence bar
 * sits flush beneath it. The header is `sticky top-0 h-16` with a TrialBanner
 * that scrolls away above it, so the bottom moves on scroll/resize, measured
 * via rAF-throttled listeners. Falls back to 64px (h-16) before first paint. */
const useHeaderBottom = () => {
  const [bottom, setBottom] = useState(64);
  useEffect(() => {
    let raf = 0;
    const measure = () => {
      const el = typeof document !== "undefined" ? document.querySelector("header") : null;
      const b = el ? el.getBoundingClientRect().bottom : 64;
      setBottom(b > 0 ? b : 0);
    };
    const onChange = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; measure(); });
    };
    measure();
    window.addEventListener("scroll", onChange, { passive: true });
    window.addEventListener("resize", onChange);
    return () => {
      window.removeEventListener("scroll", onChange);
      window.removeEventListener("resize", onChange);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return bottom;
};

// Derive the display fields a roster row / mini-tile needs from LiveKit metadata.
const describe = (p) => {
  const meta = parseMeta(p.metadata) || {};
  const name = meta.name || p.identity || "Someone";
  const commitments = Array.isArray(meta.commitments) ? meta.commitments : [];
  const completed = Array.isArray(meta.completed) ? meta.completed : [];
  const nextTask = commitments.find((c) => !completed.includes(c)) || commitments[0] || "";
  return { name, nextTask, muted: !p.isMicrophoneEnabled, isYou: !!p.isLocal };
};

const MiniTile = ({ participant: p, trackRef, showVideo }) => {
  const { name, isYou } = describe(p);
  const label = isYou ? "You" : name;
  return (
    <div className="relative aspect-video rounded-lg overflow-hidden bg-[var(--room-tile)] flex items-center justify-center">
      {showVideo && trackRef ? (
        <VideoTrack trackRef={trackRef} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <span
          className="w-7 h-7 rounded-full bg-[var(--room-avatar)] text-white flex items-center justify-center text-[11px] font-semibold"
          style={{ backgroundColor: avatarColor(p.identity) }}
        >
          {isYou ? "You" : (name || "?").charAt(0).toUpperCase()}
        </span>
      )}
          <span className="absolute bottom-1 left-1 max-w-[80%] truncate text-[9px] text-white bg-black/80 rounded px-1">
        {label}
      </span>
    </div>
  );
};

export const FocusRoomLayer = ({
  phase,
  media,
  roomKind,
  roomTitle,
  roomId,
  userId,
  sprintSlot,
  focusEndsAt,
  breakEndsAt,
  inviteUrl,
  onOpenStage,
  onLeave,
}) => {
  useRoomTick(); // re-render on mute/unmute + attribute/metadata changes
  const roomPreview = useRoomTaskSelection();
  const participants = useParticipants();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const {
    micOn, camOn, onBreak, sharing, handRaised, canShare,
    toggleMic, toggleCamera, toggleBreak, toggleScreenShare, toggleHand,
  } = useRoomControls() || {};
  const realtime = useRoomRealtime();
  const unread = realtime ? realtime.unread : 0;
  const headerBottom = useHeaderBottom();
  const blur = useBackgroundBlur(media);
  const pip = useRoomPip();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const leaveTimerRef = useRef(null);
  useEffect(() => () => {
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
  }, []);

  const lp = lightPhase(phase);
  const endIso = lp.hasTimer ? (phase === "focus" ? focusEndsAt : phase === "break" ? breakEndsAt : null) : null;
  const progress = usePhaseProgress(endIso);

  const title = roomTitle || (roomKind === "live" ? "Live room" : sprintSlot != null ? `Sprint ${sprintSlot}` : "Sprint room");
  const others = Math.max(0, participants.length - 1);
  const subtitle = others === 0 ? "You're the first one here" : `You're working alongside ${others} ${others === 1 ? "other" : "others"}`;

  const hasAnyVideo = tracks.some((t) => t.publication && t.publication.kind === "video");
  const tileFor = (p) => tracks.find((t) => t.participant?.identity === p.identity);
  const showVideoFor = (p) => {
    const t = tileFor(p);
    return hasAnyVideo && t && t.publication && !t.publication.isMuted;
  };

  // Mini-stage: up to 4 cells. With >4 people show the first 3 + a "+N" overflow.
  const overflow = participants.length > 4;
  const shown = overflow ? participants.slice(0, 3) : participants.slice(0, 4);
  const moreCount = participants.length - shown.length;

  const ctrlBase = "min-h-11 inline-flex items-center gap-1.5 rounded-full px-2.5 py-2 text-sm font-medium transition-colors sm:px-3";
  const ctrlNeutral = "text-[var(--ink-2)] hover:bg-[var(--paper)]";
  const ctrlDanger = "bg-[var(--error-wash)] text-[var(--error)] hover:opacity-90";

  return (
    <div {...roomThemeProps()} className="sprint-room-theme fixed inset-0 z-[40] pointer-events-none" data-testid="focus-room-layer" data-room-id={roomId || undefined}>
      {/* Top: white presence bar + (lg) right rail, sharing the same centered
          6xl container as FocusPage so they align with the timer card. */}
      <div className="absolute inset-x-0" style={{ top: headerBottom }}>
        <div className="px-4 sm:px-6 pt-3">
          <div className="max-w-6xl mx-auto">
          {/* Presence bar */}
          <div className="pointer-events-auto overflow-hidden rounded-t-xl"><PersonalRoomTimer /></div>
          {readPendingDailyEntry({ userId, roomId }) && (
            <div className="pointer-events-auto">
              <Stage1RoomRitual roomId={roomId} userId={userId} inline />
            </div>
          )}
          <div
            className="pointer-events-auto rounded-2xl bg-[var(--surface)] ring-1 ring-[var(--line)] shadow-[0_1px_2px_rgba(60,64,67,0.08)] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-4"
            data-testid="focus-room-presence-bar"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--app-action)] opacity-60" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[var(--app-action)]" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium truncate text-[var(--ink)]">{title}</p>
                <p className="text-xs text-[var(--ink-2)] truncate">{subtitle}</p>
              </div>
            </div>

            <div className={`hidden sm:flex items-center gap-2 rounded-full px-3 py-1.5 ${lp.chip}`} data-testid="focus-room-phase-chip">
              <span className={`h-2 w-2 rounded-full ${lp.dot}`} />
              <span className="text-xs font-bold tracking-wide uppercase">{lp.label}</span>
              {progress.label && <span className="text-sm font-semibold tabular-nums">{progress.label}</span>}
            </div>

            <div className="flex items-center gap-2 shrink-0" />
          </div>

          {/* Right rail (lg+), sits below the presence bar, aligned to the 6xl
              right edge so FocusPage's lg:pr-[312px] leaves room for it. */}
          <div className="hidden lg:flex justify-end mt-4">
            <div
              className="pointer-events-auto w-72 max-h-[calc(100vh-12rem)] flex flex-col rounded-3xl bg-[var(--surface)] ring-1 ring-[var(--line)] shadow-[0_1px_2px_rgba(60,64,67,0.08)] p-4"
              data-testid="focus-room-rail"
            >
              {/* Dark mini-stage, a glimpse of the live room */}
              <div className="rounded-2xl bg-[var(--canvas)] p-2 mb-3 shrink-0">
                <div className="flex items-center justify-between px-1 pb-1.5">
                  <span className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider uppercase text-[var(--ink)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--recovery)]" /> Room · live
                  </span>
                  <span className="text-[10px] text-[var(--ink-3)] tabular-nums">{participants.length} here</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {shown.map((p) => (
                    <MiniTile key={p.identity} participant={p} trackRef={tileFor(p)} showVideo={showVideoFor(p)} />
                  ))}
                  {overflow && (
                    <div className="relative aspect-video rounded-lg bg-[var(--paper)] flex items-center justify-center">
                      <span className="text-sm font-semibold text-[var(--ink-2)] tabular-nums">+{moreCount}</span>
                    </div>
                  )}
                </div>
                <button
                  onClick={onOpenStage}
                  data-testid="focus-room-open-stage"
                  className="mt-2 min-h-11 w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--app-action)] text-[var(--app-on-action)] py-2 text-base font-medium hover:bg-[var(--app-action-hover)] transition-colors"
                >
                  Open full room
                  <ArrowUpRight size={14} />
                </button>
              </div>

              {/* Light who's-here roster */}
              <p className="text-xs uppercase tracking-wider text-[var(--ink-3)] mb-2 shrink-0">In this room · {participants.length}</p>
              <div className="space-y-1.5 overflow-y-auto -mr-1 pr-1">
                {participants.map((p) => {
                  const d = describe(p);
                  return (
                    <div key={p.identity} className="flex items-center gap-2.5">
                      <span
                        className="w-8 h-8 rounded-full bg-[var(--room-avatar)] text-white flex items-center justify-center text-xs font-semibold shrink-0"
                        style={{ backgroundColor: avatarColor(p.identity) }}
                      >
                        {d.isYou ? "You" : (d.name || "?").charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate text-[var(--ink)]">{d.isYou ? "You" : d.name}</p>
                        <p className="text-xs text-[var(--ink-3)] truncate">{d.nextTask || "Settling in"}</p>
                      </div>
                      {d.muted ? (
                        <MicOff size={16} className="text-[var(--error)] shrink-0" />
                      ) : (
                        <Mic size={16} className="text-[var(--ink-3)] shrink-0" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* Shared room actions stay in the bottom lane in both presentations.
          The raised mobile position clears the app navigation and timer lanes. */}
      <div className="absolute inset-x-0 bottom-[calc(6rem+env(safe-area-inset-bottom))] lg:bottom-[calc(2rem+env(safe-area-inset-bottom))] flex justify-center px-3">
        <div className="pointer-events-auto max-w-full">
        <RoomToolbarSurface tone="light" testId="focus-room-control-bar">
          <button
            onClick={toggleMic}
            data-testid="focus-room-mic"
            aria-pressed={micOn}
            aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
            className={`min-h-11 inline-flex items-center gap-1.5 rounded-full px-2.5 text-sm font-medium transition-colors sm:px-3 lg:px-4 ${micOn ? ctrlNeutral : ctrlDanger}`}
            title={micOn ? "Mute your mic" : "Unmute your mic"}
          >
            {micOn ? <Mic size={16} /> : <MicOff size={16} />}
            <span className="hidden lg:inline">{micOn ? "Mic on" : "Mic off"}</span>
          </button>

            <button
              onClick={toggleCamera}
              data-testid="focus-room-camera"
              aria-pressed={camOn}
              aria-label={camOn ? "Turn camera off" : "Turn camera on"}
            className={`min-h-11 inline-flex items-center gap-1.5 rounded-full px-2.5 text-sm font-medium transition-colors sm:px-3 lg:px-4 ${camOn ? "bg-[var(--accent-wash)] text-[var(--app-action)]" : ctrlNeutral}`}
              title={camOn ? "Turn camera off" : "Turn camera on"}
            >
              {camOn ? <Video size={16} /> : <VideoOff size={16} />}
              <span className="hidden lg:inline">Camera</span>
            </button>

          <button
            onClick={toggleScreenShare}
            disabled={!canShare}
            data-testid="focus-room-screenshare"
            className={`min-h-11 inline-flex items-center gap-1.5 rounded-full px-2.5 text-sm font-medium transition-colors sm:px-3 lg:px-4 ${canShare ? (sharing ? "bg-[var(--error-wash)] text-[var(--error)]" : ctrlNeutral) : "cursor-not-allowed text-[var(--ink-3)]"}`}
            title={canShare ? (sharing ? "Stop sharing your screen" : "Share your screen") : "Screen sharing is unavailable during focus and warm-up."}
            aria-label={canShare ? (sharing ? "Stop screen sharing" : "Share screen") : "Screen sharing unavailable during focus"}
          >
            <MonitorUp size={16} />
            <span className="hidden lg:inline">{sharing ? "Stop share" : "Share screen"}</span>
          </button>

          <button
            onClick={() => onOpenStage("chat")}
            data-testid="focus-room-chat"
            className={`relative min-h-11 inline-flex items-center gap-1.5 rounded-full px-3 sm:px-4 text-sm font-medium transition-colors ${ctrlNeutral}`}
            title="Open chat in the full room"
            aria-label="Chat"
          >
            <MessageSquare size={16} />
            <span className="hidden lg:inline">Chat</span>
            {unread > 0 && (
              <span
                className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--error)] text-[var(--app-on-action)] text-[10px] font-bold flex items-center justify-center"
                data-testid="focus-room-chat-unread"
              >
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>

          <ReactionControls buttonClass={`${ctrlBase} ${ctrlNeutral}`} />

          <span className="w-px h-6 bg-[var(--line)] mx-1" />

          <button
            type="button"
            onClick={() => onOpenStage("people")}
            data-testid="focus-room-people"
            aria-label="Participants"
            title="Open participants in the full room"
            className={`${ctrlBase} ${ctrlNeutral}`}
          >
            <Users size={16} />
            <span className="hidden lg:inline">People</span>
          </button>
          <RecordingControls buttonClass={`${ctrlBase} ${ctrlNeutral}`} />
          <DeviceSettingsPopover media={media} blur={blur} buttonClass={`${ctrlBase} ${ctrlNeutral}`} />
          <button
            type="button"
            onClick={toggleHand}
            data-testid="focus-room-hand"
            aria-pressed={handRaised}
            aria-label={handRaised ? "Lower your hand" : "Raise your hand"}
            title={handRaised ? "Lower your hand" : "Raise your hand"}
            className={`${ctrlBase} ${handRaised ? "bg-[var(--accent-wash)] text-[var(--app-action)]" : ctrlNeutral}`}
          >
            <Hand size={16} />
            <span className="hidden lg:inline">Hand</span>
          </button>
          <button
            type="button"
            onClick={toggleBreak}
            data-testid="focus-room-break"
            aria-pressed={onBreak}
            title={onBreak ? "Clear your break status" : "Let the room know you’re stepping away"}
            aria-label={onBreak ? "Clear break status" : "Mark yourself on a break"}
            className={`${ctrlBase} ${onBreak ? "bg-[var(--recovery-wash)] text-[var(--recovery-text)]" : ctrlNeutral}`}
          >
            <Coffee size={16} />
            <span className="hidden lg:inline">{onBreak ? "On break" : "Break"}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenStage("commitments")}
            data-testid="focus-room-commitments"
            aria-label="Edit commitments"
            title="Edit commitments in the full room"
            className={`${ctrlBase} ${ctrlNeutral}`}
          >
            <ClipboardList size={16} />
            <span className="hidden lg:inline">Commitments</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenStage("layout")}
            data-testid="focus-room-layout"
            aria-label="Change room layout"
            title="Change layout in the full room"
            className={`${ctrlBase} ${ctrlNeutral}`}
          >
            <LayoutGrid size={16} />
            <span className="hidden lg:inline">Layout</span>
          </button>
          {pip && pip.supported && (
            <button
              type="button"
              onClick={() => pip.open()}
              data-testid="focus-room-popout"
              aria-label="Pop out room"
              title="Keep the room floating when you switch tabs"
              className={`${ctrlBase} ${ctrlNeutral}`}
            >
              <PictureInPicture2 size={16} />
              <span className="hidden lg:inline">Pop out</span>
            </button>
          )}
          <RoomInviteButton inviteUrl={inviteUrl} roomTitle={title} variant="light"
            preview={roomPreview?.enabled} requiresSignIn={roomId === "fulton-grace"} />

          <button
            onClick={() => {
              if (confirmLeave) { onLeave(); return; }
              setConfirmLeave(true);
              if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
              leaveTimerRef.current = setTimeout(() => setConfirmLeave(false), 3000);
            }}
            data-testid="focus-room-leave"
            aria-label={confirmLeave ? "Confirm leave room" : "Leave room"}
            className={`${ctrlBase} ${confirmLeave ? "bg-[var(--error)] text-[var(--app-on-action)]" : "bg-[var(--ink)] text-[var(--app-on-action)] hover:opacity-90"}`}
          >
            {confirmLeave ? "Leave now?" : "Leave"}
          </button>
        </RoomToolbarSurface>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------- TodayRoomDock -------------------------------
 * The one-screen Today presentation of a joined Room. It reuses this file's
 * tiles, phase language and the shared RoomControlsProvider, so mic, camera and
 * screen share behave exactly as they do in the embedded layer. Desktop: a strip
 * at the top of Today with tiles and controls. Phone: a compact bar that sits
 * just above the bottom navigation. Leave is one click; the provider shows the
 * "Left the room" message with Undo. Expand opens the existing full room. */
export const TodayRoomDock = ({
  inviteUrl,
  memberOnlyRoom = false,
  phase,
  roomKind,
  roomTitle,
  sprintSlot,
  focusEndsAt,
  breakEndsAt,
  onExpand,
  onLeave,
  userId,
}) => {
  useRoomTick();
  const participants = useParticipants();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const { micOn, camOn, sharing, canShare, toggleMic, toggleCamera, toggleScreenShare } = useRoomControls() || {};
  const meetRoomEnabled = usePreviewFeatureFlag(MEET_ROOM_LAYOUT, userId);
  const lp = lightPhase(phase);
  const endIso = lp.hasTimer ? (phase === "focus" ? focusEndsAt : phase === "break" ? breakEndsAt : null) : null;
  const progress = usePhaseProgress(endIso);
  const title = roomTitle || (roomKind === "live" ? "Live room" : sprintSlot != null ? `Sprint ${sprintSlot}` : "Sprint room");
  const count = participants.length;
  const hasAnyVideo = tracks.some((t) => t.publication && t.publication.kind === "video");
  const tileFor = (p) => tracks.find((t) => t.participant?.identity === p.identity);
  const showVideoFor = (p) => {
    const t = tileFor(p);
    return hasAnyVideo && t && t.publication && !t.publication.isMuted;
  };
  const shown = meetRoomEnabled ? participants : participants.slice(0, 4);
  const btn = "inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action";
  const neutral = "border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--section-tint)]";

  const controls = (
    <div className="flex shrink-0 items-center gap-1.5">
      <button type="button" onClick={toggleMic} aria-pressed={!!micOn} aria-label={micOn ? "Mute microphone" : "Unmute microphone"} data-testid="today-room-mic"
        className={`${btn} ${micOn ? neutral : "bg-[var(--error-wash)] text-[var(--error)]"}`}>
        {micOn ? <Mic size={16} aria-hidden="true" /> : <MicOff size={16} aria-hidden="true" />}
        <span className="hidden xl:inline">{micOn ? "Mic on" : "Mic off"}</span>
      </button>
      <button type="button" onClick={toggleCamera} aria-pressed={!!camOn} aria-label={camOn ? "Turn camera off" : "Turn camera on"} data-testid="today-room-camera"
        className={`${btn} ${camOn ? "bg-[var(--app-action-dim)] text-[var(--ink)]" : neutral}`}>
        {camOn ? <Video size={16} aria-hidden="true" /> : <VideoOff size={16} aria-hidden="true" />}
        <span className="hidden xl:inline">Camera</span>
      </button>
      <button type="button" onClick={toggleScreenShare} disabled={!canShare} data-testid="today-room-share"
        aria-label={canShare ? (sharing ? "Stop screen sharing" : "Share screen") : "Screen sharing unavailable during focus"}
        title={canShare ? (sharing ? "Stop sharing your screen" : "Share your screen") : "Screen sharing is unavailable during focus and warm-up."}
        className={`${btn} hidden sm:inline-flex ${canShare ? neutral : "cursor-not-allowed border border-[var(--border-light)] text-[var(--text-light)]"}`}>
        <MonitorUp size={16} aria-hidden="true" />
      </button>
      <button type="button" onClick={onExpand} aria-label="Expand the room" data-testid="today-room-expand" className={`${btn} ${neutral}`}>
        <Maximize2 size={16} aria-hidden="true" />
        <span className="hidden xl:inline">Expand</span>
      </button>
      {meetRoomEnabled && <RoomInviteButton preview inviteUrl={inviteUrl} roomTitle={title}
        requiresSignIn={memberOnlyRoom} variant="compact" />}
      <button type="button" onClick={onLeave} aria-label="Leave the room" data-testid="today-room-leave"
        className={`${btn} bg-[var(--ink)] text-[var(--surface)] hover:opacity-90`}>
        <LogOut size={16} aria-hidden="true" />
        <span className="hidden sm:inline">Leave</span>
      </button>
    </div>
  );

  return (
      <div {...roomThemeProps()} className="sprint-room-theme" data-testid="today-room-dock" aria-label={`${title}, joined`} role="region">
      {/* Both sizes stay in the normal page flow after the timer and tasks. */}
      <div className="hidden items-center gap-4 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 shadow-sm lg:flex" data-testid="today-room-strip">
        <div className={meetRoomEnabled ? "w-36 min-w-0 shrink-0" : "min-w-0 flex-1"}>
          <p className="truncate text-sm font-semibold text-[var(--ink)]">{title}</p>
          <p className="mt-0.5 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span className={`h-2 w-2 rounded-full ${lp.dot}`} aria-hidden="true" />
            {lp.label}{progress.label ? ` · ${progress.label}` : ""} · {count} here
          </p>
        </div>
        <div className={meetRoomEnabled ? "flex min-w-0 flex-1 gap-2 overflow-x-auto" : "flex shrink-0 gap-1.5"} aria-label="People in the room">
          {shown.map((p) => (
            <div key={p.identity} className={meetRoomEnabled ? "w-[200px] shrink-0" : "w-24"}><MiniTile participant={p} trackRef={tileFor(p)} showVideo={showVideoFor(p)} /></div>
          ))}
        </div>
        {controls}
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 lg:hidden" data-testid="today-room-bar">
        <div className="flex -space-x-2" aria-hidden="true">
          {shown.slice(0, 3).map((p) => {
            const d = describe(p);
            return <span key={p.identity} className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--room-avatar)] text-white text-[10px] font-semibold" style={{ backgroundColor: avatarColor(p.identity) }}>{d.isYou ? "You" : (d.name || "?").charAt(0).toUpperCase()}</span>;
          })}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-[var(--ink)]">{title}</p>
          <p className="truncate text-xs text-[var(--text-secondary)]">{count} here{progress.label ? ` · ${progress.label}` : ""}</p>
        </div>
        {controls}
      </div>
    </div>
  );
};

export default FocusRoomLayer;
