import React from "react";
import {
  Mic, MicOff, Video, MonitorUp, Hand, MoreHorizontal, PhoneOff, Timer, CheckCircle2,
} from "lucide-react";

/**
 * CoworkRoomMockup, preview of the live Upsprint Sprint Room.
 *
 * Matches the fixed-dark semantic stage used by the live in-app room and the
 * homepage hero: dark stage and tile roles, neutral avatars, a mic glyph that
 * turns into a muted badge, and a bottom gradient caption showing each person's
 * commitment with a recovery completion check + a progress chip. Shared between HowItWorksPage and
 * CoworkingPage. Keep this in sync with sprintRoom/ParticipantGrid.jsx.
 */

const DEFAULT_MATES = [
  { id: "p1", initials: "AT", micOn: false, commitment: "Finish the Q3 report", done: true, progress: "2 / 2" },
  { id: "p2", initials: "ML", micOn: true, commitment: "Draft 500 words", done: false, progress: "1 / 2" },
  { id: "p3", initials: "DC", micOn: true, commitment: "Review three proposals", done: false, progress: "0 / 1" },
  { id: "p4", initials: "Y", micOn: true, isYou: true, commitment: "Send the client plan", done: false, progress: "1 / 3" },
];

/* Control-bar glyphs. `optional` ones collapse below lg so the row never
 * crowds in the narrower in-app Sprint Rooms hero column. */
const CONTROLS = [
  { Icon: Mic },
  { Icon: Video },
  { Icon: MonitorUp, optional: true },
  { Icon: Hand, optional: true },
  { Icon: MoreHorizontal },
];

const Tile = ({ p }) => (
  <div
    className={`relative aspect-video rounded-xl bg-[var(--bg-dark-card)] flex items-center justify-center overflow-hidden ${
      p.isYou ? "ring-2 ring-[var(--line-strong)]" : ""
    }`}
  >
    {/* avatar (video feed stand-in) */}
    <span className="w-14 h-14 rounded-full border border-white/20 bg-[color-mix(in_srgb,var(--bg-dark-card)_70%,white)] flex items-center justify-center text-white text-lg font-medium">
      {p.initials}
    </span>

    {/* mic state, top-right */}
    {p.micOn ? (
      <Mic size={14} className="absolute top-2.5 right-2.5 text-white/70" />
    ) : (
      <span className="absolute top-2.5 right-2.5 flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[var(--bg-dark)] ring-1 ring-white/15">
        <MicOff size={11} className="text-white" />
      </span>
    )}

    {/* commitment caption, contained in the tile */}
    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 pt-6 pb-2.5 text-left">
      <div className="flex items-center gap-1">
        {p.done && <CheckCircle2 size={11} className="text-[var(--recovery)] shrink-0" />}
        <p className="text-[10px] font-semibold uppercase tracking-wider text-white/55">
          {p.done ? "Done" : p.isYou ? "You are working on" : "Working on"}
        </p>
      </div>
      <div className="flex items-baseline gap-2">
        <p className={`flex-1 text-xs font-medium leading-snug truncate ${p.done ? "text-white/45 line-through" : "text-white"}`}>
          {p.commitment}
        </p>
        <span className={`shrink-0 text-[10px] tabular-nums ${p.done ? "text-[var(--recovery)]" : "text-white/55"}`}>
          {p.progress}
        </span>
      </div>
    </div>
  </div>
);

const CoworkRoomMockup = ({ mates = DEFAULT_MATES, countdown = "57:42" }) => (
  <div className="rounded-3xl bg-[var(--bg-dark)] p-3 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.45)]">
    <div className="rounded-2xl bg-[var(--bg-dark)] p-2" role="img" aria-label="Example Sprint Room with four people working quietly on their own Commitments">
      {/* video grid with commitments */}
      <div className="grid grid-cols-2 gap-2.5">
        {mates.map((p) => (
          <Tile key={p.id} p={p} />
        ))}
      </div>

      {/* timer + control bar, wraps gracefully so it never clips in the
          narrower in-app Sprint Rooms hero column; secondary controls hide
          below lg to keep the row tidy at medium widths. */}
      <div className="flex flex-wrap items-center justify-between gap-y-2 gap-x-3 mt-3 px-1">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--bg-dark-card)] text-white shrink-0">
          <Timer size={15} className="text-[var(--app-action)]" />
          <span className="text-sm font-medium tabular-nums">{countdown}</span>
          <span className="hidden lg:inline text-xs text-white/60">· Deep work</span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {CONTROLS.map(({ Icon, optional }, idx) => (
            <span
              key={idx}
              className={`w-9 h-9 rounded-full bg-[var(--bg-dark-card)] items-center justify-center text-white/90 ${
                optional ? "hidden lg:flex" : "flex"
              }`}
            >
              <Icon size={16} />
            </span>
          ))}
          <span className="w-9 h-9 rounded-full bg-[var(--error)] flex items-center justify-center text-[var(--app-on-action)]">
            <PhoneOff size={16} />
          </span>
        </div>
      </div>
    </div>
  </div>
);

export default CoworkRoomMockup;
