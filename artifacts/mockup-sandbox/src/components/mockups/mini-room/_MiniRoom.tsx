// @ts-nocheck
/* ----------------------------------------------------------------------------
 * Isolated, faithful render of the app's coworking-room "minimized" view layer.
 *
 * The component bodies below — MiniRoomView, ParticipantTile, phaseVisuals,
 * usePhaseProgress, parseMeta — are copied VERBATIM from the real app
 * (frontend/src/components/sprintRoom/{MiniRoomView,ParticipantTile}.jsx,
 * roomStyles.js, roomShared.jsx). The ONLY change is that the live LiveKit data
 * hooks (useParticipants / useLocalParticipant / useTracks / active speakers /
 * pip context) are replaced with static mock data so the exact same markup can
 * render outside a live LiveKit room. Layout, classes, spacing, colors and logic
 * are unchanged — this is the real view, fed mock data.
 * ------------------------------------------------------------------------- */
import React from "react";
import {
  Mic,
  MicOff,
  Maximize2,
  LogOut,
  PictureInPicture2,
  GripVertical,
  CheckCircle2,
  Hand,
} from "lucide-react";

/* === parseMeta (verbatim from roomShared.jsx) ============================= */
const parseMeta = (raw) => {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};
const isHandRaised = (p) => !!(p && p.attributes && p.attributes.handRaised === "1");

/* === phaseVisuals + usePhaseProgress (verbatim from roomStyles.js) ======== */
const phaseVisuals = (phase) => {
  switch (phase) {
    case "focus":
      return {
        key: "focus",
        label: "Focus",
        sub: "Heads down",
        chip: "bg-[#8ab4f8]/15 text-[#aecbfa] ring-1 ring-[#8ab4f8]/30",
        dot: "bg-[#8ab4f8]",
        bar: "bg-gradient-to-r from-[#669df6] to-[#8ab4f8]",
        glow: "rgba(138,180,248,0.16)",
        breathe: true,
        hasTimer: true,
      };
    case "break":
      return {
        key: "break",
        label: "Break",
        sub: "Talk freely",
        chip: "bg-[#81c995]/15 text-[#a8e0b5] ring-1 ring-[#81c995]/30",
        dot: "bg-[#81c995]",
        bar: "bg-gradient-to-r from-[#1e8e3e] to-[#81c995]",
        glow: "rgba(129,201,149,0.20)",
        breathe: false,
        hasTimer: true,
      };
    case "open":
      return {
        key: "open",
        label: "Open room",
        sub: "Focus freely",
        chip: "bg-[#8ab4f8]/15 text-[#aecbfa] ring-1 ring-[#8ab4f8]/30",
        dot: "bg-[#8ab4f8]",
        bar: "bg-[#8ab4f8]",
        glow: "rgba(138,180,248,0.18)",
        breathe: false,
        hasTimer: false,
      };
    case "pre":
      return {
        key: "pre",
        label: "Warmup",
        sub: "Starting soon",
        chip: "bg-[#3c4043] text-[#8ab4f8] ring-1 ring-[#5f6368]",
        dot: "bg-[#8ab4f8]",
        bar: "bg-[#8ab4f8]",
        glow: "rgba(138,180,248,0.12)",
        breathe: false,
        hasTimer: false,
      };
    default:
      return {
        key: "closed",
        label: "Closed",
        sub: "",
        chip: "bg-[#3c4043] text-white/60 ring-1 ring-[#5f6368]",
        dot: "bg-white/40",
        bar: "bg-white/20",
        glow: "rgba(255,255,255,0.05)",
        breathe: false,
        hasTimer: false,
      };
  }
};

const fmt = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
};

const usePhaseProgress = (endIso) => {
  const [now, setNow] = React.useState(() => Date.now());
  const keyRef = React.useRef(null);
  const totalRef = React.useRef(1);
  React.useEffect(() => {
    if (!endIso) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endIso]);
  if (!endIso) return { label: null, pct: 0, remaining: 0 };
  const end = new Date(endIso).getTime();
  if (Number.isNaN(end)) return { label: null, pct: 0, remaining: 0 };
  const remaining = Math.max(0, end - now);
  if (keyRef.current !== endIso) {
    keyRef.current = endIso;
    totalRef.current = Math.max(1000, remaining);
  }
  const pct = Math.min(100, Math.max(0, (remaining / totalRef.current) * 100));
  return { label: fmt(remaining), pct, remaining };
};

/* === ParticipantTile (verbatim from ParticipantTile.jsx) ================== *
 * The only inert change: VideoTrack is a no-op here because the mock has no
 * live camera tracks (showVideo is always false → avatar branch renders). */
const VideoTrack = () => null;

const AVATAR_COLORS = ["#1A73E8", "#EA4335", "#F9AB00", "#0F9D58", "#8B5CF6"];
const avatarColor = (id) => {
  const s = String(id || "?");
  let sum = 0;
  for (let i = 0; i < s.length; i += 1) sum += s.charCodeAt(i);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
};

const SpeakingBars = () => (
  <span
    className="inline-flex items-end gap-0.5 rounded-full bg-[#202124]/70 px-1.5 py-1 backdrop-blur-sm"
    data-testid="sprint-room-speaking"
    title="Speaking"
  >
    <span className="w-0.5 h-2 rounded-full bg-[#8AB4F8] animate-pulse [animation-duration:0.9s] motion-reduce:animate-none" />
    <span className="w-0.5 h-3.5 rounded-full bg-[#8AB4F8] animate-pulse [animation-duration:0.9s] [animation-delay:0.15s] motion-reduce:animate-none" />
    <span className="w-0.5 h-2.5 rounded-full bg-[#8AB4F8] animate-pulse [animation-duration:0.9s] [animation-delay:0.3s] motion-reduce:animate-none" />
  </span>
);

const ParticipantTile = ({
  participant: p,
  trackRef,
  showVideo,
  isActiveSpeaker = false,
  fill = false,
  detail = "condensed",
}) => {
  const meta = parseMeta(p.metadata);
  const isMuted = !p.isMicrophoneEnabled;
  const isOnBreak = (p.attributes && p.attributes.status) === "break";
  const handUp = isHandRaised(p);
  const isYou = !!p.isLocal;
  const name = meta?.name || p.identity;
  const commitments = meta && Array.isArray(meta.commitments) ? meta.commitments.slice(0, 3) : [];
  const completed = meta && Array.isArray(meta.completed) ? meta.completed : [];
  const doneCount = commitments.filter((c) => completed.includes(c)).length;
  const allDone = commitments.length > 0 && doneCount === commitments.length;
  const eyebrow = allDone ? "Done" : isYou ? "You · working on" : "Working on";

  const isCompact = detail === "compact";
  const isFull = detail === "full";
  const nextTask = commitments.find((c) => !completed.includes(c));
  const currentLabel = allDone ? "All commitments done" : nextTask || commitments[0];

  const avatarSize = isCompact
    ? "h-10 w-10 text-base"
    : isFull
    ? "h-20 w-20 text-2xl"
    : "h-14 w-14 text-lg";

  const stateRing = isActiveSpeaker
    ? "ring-2 ring-[#8AB4F8] shadow-[0_0_0_4px_rgba(138,180,248,0.18),0_14px_44px_-10px_rgba(138,180,248,0.45)]"
    : isYou
    ? "ring-1 ring-white/25 shadow-lg shadow-black/30"
    : "ring-1 ring-white/5 shadow-lg shadow-black/30";

  const renderList = () => (
    <ul className="mt-1 space-y-0.5" data-testid={`sprint-room-tile-commitments-${p.identity}`}>
      {commitments.map((c, i) => {
        const done = completed.includes(c);
        return (
          <li
            key={i}
            className={`text-[11px] leading-tight flex items-center gap-1 ${done ? "text-white/45 line-through" : "text-white/85"}`}
            data-testid={done ? `sprint-room-tile-commitment-done-${p.identity}-${i}` : undefined}
          >
            {done ? (
              <CheckCircle2 size={11} className="shrink-0 text-[#81C995]" />
            ) : (
              <span className="shrink-0 text-white/40">·</span>
            )}
            <span className="truncate">{c}</span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div
      className={`group relative ${fill ? "w-full h-full" : "aspect-video"} rounded-xl overflow-hidden bg-[#3C4043] transition-shadow ${stateRing}`}
      data-testid={`sprint-room-tile-${p.identity}`}
    >
      {showVideo && trackRef ? (
        <VideoTrack trackRef={trackRef} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className={`${avatarSize} rounded-full flex items-center justify-center text-white font-medium`}
            style={{ backgroundColor: avatarColor(p.identity) }}
          >
            {(name || "?").charAt(0).toUpperCase()}
          </span>
        </div>
      )}

      {(handUp || isActiveSpeaker) && (
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          {handUp && (
            <div
              className="flex items-center justify-center h-[22px] w-[22px] rounded-full bg-[#F9AB00] shadow"
              data-testid={`sprint-room-tile-hand-${p.identity}`}
              title={`${name} raised their hand`}
            >
              <Hand size={12} className="text-[#202124]" />
            </div>
          )}
          {isActiveSpeaker && <SpeakingBars />}
        </div>
      )}

      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
        {isOnBreak && (
          <span
            className="px-2 py-0.5 rounded-full bg-[#8AB4F8] text-[#202124] text-[10px] font-semibold tracking-wider"
            data-testid={`sprint-room-tile-break-${p.identity}`}
          >
            ON BREAK
          </span>
        )}
        {isMuted ? (
          <span className="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#EA4335]">
            <MicOff size={11} className="text-white" />
          </span>
        ) : (
          <Mic size={14} className="text-white/70" />
        )}
      </div>

      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-3 pt-6 pb-2.5 text-left">
        <p className="text-sm font-semibold text-white truncate">{name}</p>
        {meta?.occupation && (
          <p
            className="text-[11px] font-medium leading-tight text-[#8AB4F8] truncate"
            data-testid={`sprint-room-tile-occupation-${p.identity}`}
          >
            {meta.occupation}
          </p>
        )}
        {!isCompact && commitments.length > 0 && (
          <div className="mt-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">
                {allDone && <CheckCircle2 size={11} className="text-[#81C995] shrink-0" />}
                {eyebrow}
              </span>
              <span className={`shrink-0 text-[11px] tabular-nums font-medium ${allDone ? "text-[#81C995]" : "text-white/55"}`}>
                {doneCount}/{commitments.length}
              </span>
            </div>
            <div className="mt-1 h-1 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${allDone ? "bg-[#81C995]" : "bg-[#8AB4F8]"}`}
                style={{ width: `${(doneCount / commitments.length) * 100}%` }}
              />
            </div>
            {isFull ? (
              renderList()
            ) : (
              <>
                <p
                  className="mt-1.5 text-[11px] leading-tight text-white/85 truncate group-hover:hidden"
                  data-testid={`sprint-room-tile-current-${p.identity}`}
                >
                  {currentLabel}
                </p>
                <div className="hidden group-hover:block">{renderList()}</div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* === Mock LiveKit data (the ONLY substitution vs. the real app) =========== */
const REMOTE = {
  identity: "jordan",
  isLocal: false,
  isMicrophoneEnabled: true,
  attributes: {},
  metadata: JSON.stringify({
    name: "Jordan Avery",
    occupation: "Product designer",
    commitments: ["Wireframe the settings flow", "Sync research notes"],
    completed: ["Sync research notes"],
  }),
};
const LOCAL = {
  identity: "you",
  isLocal: true,
  isMicrophoneEnabled: true,
  attributes: {},
  metadata: JSON.stringify({
    name: "You",
    commitments: [
      "Outline the Q3 sales deck",
      "Draft the launch announcement",
      "Book the design review call",
    ],
    completed: ["Book the design review call"],
  }),
};

const useRoomTick = () => {};
const useParticipants = () => [REMOTE, LOCAL];
const useLocalParticipant = () => ({ localParticipant: LOCAL });
const useActiveSpeakerIdentities = () => new Set(["jordan"]);
const useTracks = () => [];
const useRoomPip = () => ({ supported: true, isOpen: false, open: () => {} });
const Track = { Source: { Camera: "camera" } };

/* === MiniRoomView (verbatim from MiniRoomView.jsx) ======================== */
const ICON_BTN =
  "inline-flex items-center justify-center h-9 w-9 rounded-full border border-[#5f6368]/70 text-white/85 hover:bg-[#3c4043] transition-colors";
const ICON_BTN_ON =
  "inline-flex items-center justify-center h-9 w-9 rounded-full bg-[#8ab4f8] text-[#202124] border border-[#8ab4f8] transition-colors";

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

  const speaking = participants.filter((p) => activeSpeakers.has(p.identity));
  const featured =
    speaking.find((p) => !p.isLocal) ||
    speaking[0] ||
    participants.find((p) => !p.isLocal) ||
    participants.find((p) => p.isLocal) ||
    participants[0] ||
    null;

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

  const canPop = !isPip && pip && pip.supported && !pip.isOpen;

  const heading = roomKind === "live"
    ? (roomTitle || "Live room")
    : (sprintSlot != null ? `Sprint ${sprintSlot}` : "Sprint room");

  return (
    <div
      className={
        isPip
          ? "flex flex-col h-screen w-screen bg-[#202124] text-white font-sans overflow-hidden"
          : "flex flex-col bg-[#202124] text-white font-sans"
      }
      data-testid={`mini-room-view-${mode}`}
    >
      <div
        {...(dragHandleProps || {})}
        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#3c4043] ${
          dragHandleProps ? "cursor-grab active:cursor-grabbing select-none" : ""
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`h-1.5 w-1.5 rounded-full ${vis.dot} ${vis.breathe ? "animate-pulse" : ""}`} />
          <p className="text-[10px] font-bold tracking-[0.18em] uppercase text-[#8ab4f8] truncate">
            {heading}
          </p>
        </div>
        {dragHandleProps && <GripVertical size={14} className="text-white/30 shrink-0" />}
      </div>

      <div className="flex items-center justify-between gap-3 px-3.5 pt-3">
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] ${vis.chip}`}
        >
          {vis.label}
        </span>
        {countdown && (
          <span className="text-2xl font-light tabular-nums tracking-tight text-white" data-testid="mini-room-countdown">
            {countdown}
          </span>
        )}
      </div>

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
            <div className="w-full h-full rounded-xl bg-[#3c4043] flex items-center justify-center text-white/40 text-xs">
              Connecting…
            </div>
          )}
        </div>
      </div>

      <div className="px-3.5 pt-3">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55">
            Your focus
          </span>
          {commitments.length > 0 && (
            <span className="text-[11px] tabular-nums text-white/55">
              {doneCount}/{commitments.length}
            </span>
          )}
        </div>
        {commitments.length > 0 ? (
          <ul className="mt-1.5 space-y-1" data-testid="mini-room-commitments">
            {commitments.map((c, i) => {
              const done = completed.includes(c);
              return (
                <li
                  key={i}
                  className={`flex items-center gap-1.5 text-[12px] leading-tight ${
                    done ? "text-white/40 line-through" : "text-white/85"
                  }`}
                >
                  {done ? (
                    <CheckCircle2 size={12} className="shrink-0 text-[#81c995]" />
                  ) : (
                    <span className="shrink-0 text-white/35">·</span>
                  )}
                  <span className="truncate">{c}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-1.5 text-[12px] text-white/40">No commitments set for this session.</p>
        )}
      </div>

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
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#8ab4f8] text-[#202124] h-9 text-xs font-semibold tracking-wide hover:bg-[#9bc0fa] transition-colors"
          data-testid="mini-room-return"
        >
          <Maximize2 size={14} />
          {isPip ? "Back to room" : "Open"}
        </button>

        <button
          type="button"
          onClick={onLeave}
          data-pip-action="leave"
          title="Leave the room"
          aria-label="Leave the room"
          className="inline-flex items-center justify-center h-9 w-9 rounded-full text-white/60 hover:text-[#f28b82] hover:bg-[#3c4043] transition-colors"
          data-testid="mini-room-leave"
        >
          <LogOut size={15} />
        </button>
      </div>
    </div>
  );
};

export default MiniRoomView;
