import React from "react";
import PersonalRoomTimer from "./PersonalRoomTimer";
import { useParticipants, useTracks, useLocalParticipant } from "@livekit/components-react";
import { Track } from "livekit-client";
import {
  Mic,
  MicOff,
  Maximize2,
  LogOut,
  PictureInPicture2,
  GripVertical,
  CheckCircle2,
  Circle,
} from "lucide-react";
import { ParticipantTile } from "./ParticipantTile";
import { parseMeta, useActiveSpeakerIdentities, useRoomTick, toggleCommitmentDone, persistCommitmentDone } from "./roomShared";
import { phaseVisuals, usePhaseProgress } from "./roomStyles";
import { useRoomPip } from "./roomPipContext";
import { roomThemeProps } from "./roomTheme";

/* ------------------------------- MiniRoomView -------------------------------
 * The compact "still in your room" surface, shared by the in-app draggable dock
 * (mode="dock") and the OS-level Document Picture-in-Picture window
 * (mode="pip"). Renders a live video thumbnail, the room phase + countdown, and
 * YOUR commitments, plus mic / pop-out / return / leave controls.
 *
 * Event note: when this view is portaled into a Document PiP window, React's
 * synthetic events do NOT cross the window boundary (React binds delegation to
 * the main document's root). So every interactive control carries BOTH a normal
 * onClick (used by the dock) AND a `data-pip-action` attribute. RoomPipController
 * attaches a single delegated native click listener on the PiP document that
 * reads `data-pip-action` and runs the matching handler. CSS `hover:` styles are
 * unaffected (pure CSS), so the PiP UI stays fully interactive. */

const ICON_BTN =
  "inline-flex items-center justify-center h-11 w-11 rounded-full border border-[var(--line-strong)] text-[var(--ink)] hover:bg-[var(--paper)] transition-colors";
const ICON_BTN_ON =
  "inline-flex items-center justify-center h-11 w-11 rounded-full bg-[var(--app-action)] text-[var(--app-on-action)] border border-[var(--app-action)] transition-colors";

export const MiniRoomView = ({
  mode = "dock",
  phase,
  sprintSlot,
  roomKind,
  roomTitle,
  focusEndsAt,
  breakEndsAt,
  fallbackCommitments = [],
  onReturn,
  onLeave,
  dragHandleProps = null,
}) => {
  useRoomTick();
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const activeSpeakers = useActiveSpeakerIdentities();
  const tracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );
  const pip = useRoomPip();

  const isPip = mode === "pip";
  const vis = phaseVisuals(phase);
  const target = phase === "focus" ? focusEndsAt : phase === "break" ? breakEndsAt : null;
  const { label: countdown } = usePhaseProgress(target);

  const trackFor = (p) => tracks.find((t) => t.participant?.identity === p.identity);
  const hasAnyVideo = tracks.some((t) => t.publication && t.publication.kind === "video");
  const showVideoFor = (p) => {
    const t = trackFor(p);
    return !!(hasAnyVideo && t && t.publication && !t.publication.isMuted);
  };

  // Thumbnail: a remote active speaker, else any active speaker, else the first
  // remote, else yourself, so a solo user still sees their own tile.
  const speaking = participants.filter((p) => activeSpeakers.has(p.identity));
  const featured =
    speaking.find((p) => !p.isLocal) ||
    speaking[0] ||
    participants.find((p) => !p.isLocal) ||
    participants.find((p) => p.isLocal) ||
    participants[0] ||
    null;

  // Your commitments: prefer the LIVE LiveKit metadata (reflects mid-room edits
  // + completion), fall back to the strings captured at join.
  const lpMeta = parseMeta(localParticipant?.metadata);
  let commitments = lpMeta && Array.isArray(lpMeta.commitments) ? lpMeta.commitments.slice(0, 3) : [];
  const completed = lpMeta && Array.isArray(lpMeta.completed) ? lpMeta.completed : [];
  if (!commitments.length) {
    commitments = (fallbackCommitments || [])
      .map((c) => (c || "").trim())
      .filter(Boolean)
      .slice(0, 3);
  }
  const doneCount = commitments.filter((c) => completed.includes(c)).length;

  const micEnabled = !!(localParticipant && localParticipant.isMicrophoneEnabled);
  const toggleMic = () => {
    if (!localParticipant) return;
    localParticipant.setMicrophoneEnabled(!micEnabled).catch(() => {});
  };

  // Dock-mode commitment toggle (PiP mode routes through RoomPipController's
  // delegated click listener instead, see the data-pip-action below). Flip the
  // live metadata first, then mirror a mark-done to the backend best-effort.
  const onToggleCommitment = async (text) => {
    const nowDone = await toggleCommitmentDone(localParticipant, text);
    if (nowDone) persistCommitmentDone(text);
  };

  const canPop = !isPip && pip && pip.supported && !pip.isOpen;

  const heading = roomKind === "live"
    ? (roomTitle || "Live room")
    : (sprintSlot != null ? `Sprint ${sprintSlot}` : "Sprint room");

  return (
    <div
      {...roomThemeProps()}
      className={`sprint-room-theme ${
        isPip
          ? "flex flex-col h-screen w-screen bg-[var(--canvas)] text-[var(--ink)] font-sans overflow-hidden"
          : "flex flex-col bg-[var(--canvas)] text-[var(--ink)] font-sans"
      }`}
      data-testid={`mini-room-view-${mode}`}
    >
      {/* Header (drag handle in dock) */}
      <div
        {...(dragHandleProps || {})}
        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[var(--line)] ${
          dragHandleProps ? "cursor-grab active:cursor-grabbing select-none" : ""
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`h-1.5 w-1.5 rounded-full ${vis.dot}`} />
          <p className="text-[10px] font-bold tracking-[0.18em] uppercase text-[var(--app-action)] truncate">
            {heading}
          </p>
        </div>
        {dragHandleProps && <GripVertical size={14} className="text-[var(--ink-3)] shrink-0" />}
      </div>

      <PersonalRoomTimer />
      {/* Phase + countdown, the at-a-glance status while you're away from the
          room. The countdown is the focal element so the timer is unmissable;
          when a phase has no clock (open / freeform) we show its sub-label so the
          area never looks empty. */}
      <div className="flex items-end justify-between gap-3 px-3.5 pt-3">
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] ${vis.chip}`}
        >
          {vis.label}
        </span>
        {countdown ? (
          <div className="text-right leading-none">
            <div
              className="text-3xl font-light tabular-nums tracking-tight text-[var(--ink)]"
              data-testid="mini-room-countdown"
            >
              {countdown}
            </div>
            <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--ink-3)]">
              {vis.sub || "remaining"}
            </div>
          </div>
        ) : (
          vis.sub && (
            <span className="text-[11px] font-medium text-[var(--ink-2)]" data-testid="mini-room-phase-sub">
              {vis.sub}
            </span>
          )
        )}
      </div>

      {/* Live video thumbnail */}
      <div className={`px-3.5 pt-3 ${isPip ? "flex-1 min-h-0" : ""}`}>
        <div className={`${isPip ? "h-full" : "aspect-video"} w-full`}>
          {featured ? (
            <ParticipantTile
              participant={featured}
              trackRef={trackFor(featured)}
              showVideo={showVideoFor(featured)}
              isActiveSpeaker={activeSpeakers.has(featured.identity)}
              fill
              detail="compact"
            />
          ) : (
            <div className="w-full h-full rounded-xl bg-[var(--paper)] flex items-center justify-center text-[var(--ink-3)] text-xs">
              Connecting…
            </div>
          )}
        </div>
      </div>

      {/* Your commitments, tap a row to check it off (or un-check it). The
          completion writes to your LiveKit metadata, so the checkmark + strike
          show live on your tile and roster for everyone, no rejoin needed. Each
          row carries data-pip-action so the toggle also works through the PiP
          window's delegated click listener (React events don't cross into it). */}
      <div className="px-3.5 pt-3">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-2)]">
            Your focus
          </span>
          {commitments.length > 0 && (
            <span className="text-[11px] tabular-nums text-[var(--ink-2)]" data-testid="mini-room-progress">
              {doneCount}/{commitments.length}
            </span>
          )}
        </div>
        {commitments.length > 0 ? (
          <ul className="mt-1.5 space-y-0.5" data-testid="mini-room-commitments">
            {commitments.map((c, i) => {
              const done = completed.includes(c);
              return (
                <li key={i}>
                  <button
                    type="button"
                    onClick={isPip ? undefined : () => onToggleCommitment(c)}
                    data-pip-action="toggle-commitment"
                    data-pip-commitment={c}
                    aria-pressed={done}
                    title={done ? "Mark as not done" : "Mark done"}
                    className={`group flex w-full items-center gap-2 -mx-1.5 rounded-md px-1.5 py-1 text-left text-[12px] leading-tight transition-colors hover:bg-[var(--paper)] ${
                      done ? "text-[var(--ink-3)]" : "text-[var(--ink)]"
                    }`}
                    data-testid={`mini-room-commitment-${i + 1}`}
                  >
                    {done ? (
                      <CheckCircle2 size={15} className="shrink-0 text-[var(--recovery-text)]" />
                    ) : (
                      <Circle size={15} className="shrink-0 text-[var(--ink-3)] group-hover:text-[var(--app-action)] transition-colors" />
                    )}
                    <span className={`truncate ${done ? "line-through" : ""}`}>{c}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1.5 text-[12px] text-[var(--ink-3)]">No commitments set for this session.</p>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2 px-3.5 py-3 mt-1">
        <button
          type="button"
          onClick={toggleMic}
          data-pip-action="mic"
          title={micEnabled ? "Mute" : "Unmute"}
          aria-label={micEnabled ? "Mute microphone" : "Unmute microphone"}
          className={micEnabled ? ICON_BTN_ON : ICON_BTN}
          data-testid="mini-room-mic"
        >
          {micEnabled ? <Mic size={15} /> : <MicOff size={15} />}
        </button>

        {canPop && (
          <button
            type="button"
            onClick={() => pip.open()}
            title="Pop out to a floating window"
            aria-label="Pop out to a floating window"
            className={ICON_BTN}
            data-testid="mini-room-popout"
          >
            <PictureInPicture2 size={15} />
          </button>
        )}

        <button
          type="button"
          onClick={onReturn}
          data-pip-action="return"
          aria-label={isPip ? "Return to the room" : "Expand the room"}
          className="min-h-11 flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--app-action)] text-[var(--app-on-action)] text-sm font-semibold tracking-wide hover:bg-[var(--app-action-hover)] transition-colors"
          data-testid="mini-room-return"
        >
          <Maximize2 size={14} />
          {isPip ? "Back to room" : "Expand"}
        </button>

        <button
          type="button"
          onClick={onLeave}
          data-pip-action="leave"
          title="Leave the room"
          aria-label="Leave the room"
          className="inline-flex items-center justify-center h-11 w-11 rounded-full text-[var(--ink-2)] hover:text-[var(--error)] hover:bg-[var(--paper)] transition-colors"
          data-testid="mini-room-leave"
        >
          <LogOut size={15} />
        </button>
      </div>
    </div>
  );
};

export default MiniRoomView;
