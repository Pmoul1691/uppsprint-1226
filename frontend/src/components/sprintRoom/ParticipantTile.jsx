import React from "react";
import { VideoTrack } from "@livekit/components-react";
import { Mic, MicOff, CheckCircle2, Hand } from "lucide-react";
import { parseMeta, isHandRaised } from "./roomShared";
import { roomThemeStyle } from "./roomTheme";

/* Room-local lighter blue fallback, deterministic across both stage and docks. */
const AVATAR_COLORS = ["var(--room-avatar)"];
export const avatarColor = (id) => {
  const s = String(id || "?");
  let sum = 0;
  for (let i = 0; i < s.length; i += 1) sum += s.charCodeAt(i);
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
};

/* Static speaking indicator. The room state communicates activity without
 * decorative motion. */
const SpeakingBars = () => (
  <span
    className="inline-flex items-end gap-0.5 rounded-full bg-[var(--surface)] px-1.5 py-1"
    data-testid="sprint-room-speaking"
    title="Speaking"
  >
    <span className="h-2 w-0.5 rounded-full bg-app-action" />
    <span className="h-3.5 w-0.5 rounded-full bg-app-action" />
    <span className="h-2.5 w-0.5 rounded-full bg-app-action" />
  </span>
);

/* A single participant tile, shared by ParticipantGrid (grid view) and
 * SpeakerView (one big tile + a filmstrip). Renders the live camera or a solid
 * avatar, a neutral mic glyph when muted, break + raised-hand badges, an
 * active-speaker treatment, and the commitments caption.
 *
 * The active speaker gets a branded accent ring + a "speaking" indicator; "you"
 * gets a quiet hairline ring (the caption eyebrow already says "You"). Green is
 * reserved for completion, so it's no longer used for the speaker ring.
 *
 * Props:
 *  - participant     LiveKit participant
 *  - trackRef        camera track ref (from useTracks) or undefined
 *  - showVideo       whether to render the camera (vs the avatar)
 *  - isActiveSpeaker accent ring + precedence over the "you" ring
 *  - fill            fill the parent box (speaker view) instead of aspect-video
 *  - detail          "condensed" (grid: summary + hover-reveal full list),
 *                    "full" (speaker featured: always full list),
 *                    "compact" (filmstrip: no commitments) */
export const ParticipantTile = ({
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
  // Numerator is commitments that are still present AND completed, never
  // completed.length, which can hold stale entries from edited commitments.
  const doneCount = commitments.filter((c) => completed.includes(c)).length;
  const allDone = commitments.length > 0 && doneCount === commitments.length;
  const eyebrow = allDone ? "Done" : isYou ? "You · working on" : "Working on";

  const isCompact = detail === "compact";
  const isFull = detail === "full";
  const nextTask = commitments.find((c) => !completed.includes(c));
  const currentLabel = allDone ? "All commitments done" : nextTask || commitments[0];

  const hasVideo = Boolean(showVideo && trackRef);
  const avatarSize = isCompact
    ? "max-h-10 text-base"
    : isFull
    ? "max-h-20 text-2xl"
    : "max-h-14 text-lg";

  const stateRing = isActiveSpeaker
    ? "ring-2 ring-[var(--app-action)]"
    : isYou
    ? "ring-1 ring-[var(--line-strong)]"
    : "ring-1 ring-[var(--border-light)]";

  const renderList = () => (
    <ul className="mt-1 space-y-0.5" data-testid={`sprint-room-tile-commitments-${p.identity}`}>
      {commitments.map((c, i) => {
        const done = completed.includes(c);
        return (
          <li
            key={i}
            className="flex items-center gap-1 text-xs leading-tight text-[var(--tile-ink)]"
            data-testid={done ? `sprint-room-tile-commitment-done-${p.identity}-${i}` : undefined}
          >
            {done ? (
              <CheckCircle2 size={11} className="shrink-0 text-[var(--recovery-text)]" />
            ) : (
              <span className="shrink-0 text-[var(--tile-muted)]">·</span>
            )}
            <span className="truncate">{c}</span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div
      className={`group relative min-w-0 w-full ${fill ? "h-full" : "aspect-video"} ${hasVideo ? "" : `flex flex-col ${fill ? "" : isFull ? "min-h-64" : isCompact ? "min-h-40" : "min-h-48"}`} overflow-hidden rounded-2xl bg-[var(--room-tile)] ${stateRing}`}
      style={{ ...roomThemeStyle(), '--tile-ink': 'var(--room-text)', '--tile-muted': 'var(--room-secondary)' }}
      data-testid={`sprint-room-tile-${p.identity}`}
    >
      {hasVideo ? (
        <VideoTrack trackRef={trackRef} className="absolute inset-0 w-full h-full object-cover" />
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
          <span
            className={`${avatarSize} flex aspect-square h-full w-auto items-center justify-center overflow-hidden rounded-full border border-[var(--line-strong)] bg-[var(--paper)] font-medium text-white`}
            style={{ backgroundColor: avatarColor(p.identity) }}
          >
            {(name || "?").charAt(0).toUpperCase()}
          </span>
        </div>
      )}

      {/* raised hand + speaking, top-left */}
      {(handUp || isActiveSpeaker) && (
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          {handUp && (
            <div
              className="flex items-center justify-center h-[22px] w-[22px] rounded-full bg-[var(--app-action)] shadow"
              data-testid={`sprint-room-tile-hand-${p.identity}`}
              title={`${name} raised their hand`}
            >
              <Hand size={12} className="text-[var(--app-on-action)]" />
            </div>
          )}
          {isActiveSpeaker && <SpeakingBars />}
        </div>
      )}

      {/* break + mic state, top-right */}
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
        {isOnBreak && (
          <span
            className="rounded-full bg-[var(--recovery-wash)] px-2 py-1 text-xs font-medium text-[var(--recovery-text)]"
            data-testid={`sprint-room-tile-break-${p.identity}`}
          >
            On break
          </span>
        )}
        {isMuted ? (
          <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full border border-[var(--border-light)] bg-[var(--surface)]">
            <MicOff size={11} className="text-[var(--ink-2)]" />
          </span>
        ) : (
          <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[var(--surface)]">
            <Mic size={14} className="text-[var(--tile-muted)]" />
          </span>
        )}
      </div>

      {/* commitment caption */}
      <div className={`${hasVideo ? "absolute inset-x-0 bottom-0 bg-black/80 pt-3 pb-2" : "shrink-0 border-t border-[var(--border-light)] bg-[var(--surface)] py-2"} px-3 text-left`}>
        <p className="truncate text-sm font-medium text-[var(--tile-ink)]">{name}</p>
        {meta?.occupation && (
          <p
            className="truncate text-xs leading-tight text-[var(--tile-muted)]"
            data-testid={`sprint-room-tile-occupation-${p.identity}`}
          >
            {meta.occupation}
          </p>
        )}
        {!isCompact && commitments.length > 0 && (
          <div className="mt-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-xs font-medium text-[var(--tile-muted)]">
                {allDone && <CheckCircle2 size={11} className="text-[var(--recovery-text)] shrink-0" />}
                {eyebrow}
              </span>
              <span className={`shrink-0 text-xs tabular-nums font-medium ${allDone ? "text-[var(--recovery-text)]" : "text-[var(--tile-muted)]"}`}>
                {doneCount}/{commitments.length}
              </span>
            </div>
            <div className="mt-1 h-1 rounded-full bg-[color-mix(in_srgb,var(--surface)_10%,transparent)] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${allDone ? "bg-[var(--recovery-text)]" : "bg-[var(--app-action)]"}`}
                style={{ width: `${(doneCount / commitments.length) * 100}%` }}
              />
            </div>
            {isFull ? (
              renderList()
            ) : (
              <>
                <p
                  className="mt-1.5 truncate text-xs leading-tight text-[var(--tile-ink)] group-hover:hidden"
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

export default ParticipantTile;
