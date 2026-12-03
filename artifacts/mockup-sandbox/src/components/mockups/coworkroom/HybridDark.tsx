import React from "react";
import {
  Mic, MicOff, Video, MonitorUp, Hand, MoreHorizontal, PhoneOff, Timer, CheckCircle2,
} from "lucide-react";

/**
 * Hybrid · Dark Stage — matched to the live homepage hero room.
 * Same visual language as LandingPage.jsx's "Google Meet–style product mock"
 * (#202124 device frame, #3C4043 video tiles, solid-color avatars, bottom
 * gradient caption with "Working on …", timer pill + control bar) — plus the
 * thing the hero lacks: per-commitment completion checkmarks visible to the room.
 */

const SOLID: Record<string, string> = {
  blue: "bg-[#1A73E8]",
  red: "bg-[#EA4335]",
  amber: "bg-[#F9AB00]",
  green: "bg-[#1E8E3E]",
  purple: "bg-[#A142F4]",
};

const PARTICIPANTS = [
  { initials: "AT", color: "purple", micOn: false, commitment: "Finish Q3 report", done: true, progress: "2 / 2" },
  { initials: "ML", color: "blue", micOn: true, commitment: "Write 500 words", done: false, progress: "1 / 2" },
  { initials: "DC", color: "amber", micOn: true, commitment: "Review 3 PRs", done: false, progress: "0 / 1" },
  { initials: "Y", color: "green", micOn: true, isYou: true, commitment: "Ship room redesign", done: false, progress: "1 / 3" },
];

type P = typeof PARTICIPANTS[number];

const Tile = ({ p, i }: { p: P; i: number }) => (
  <div
    className={`relative aspect-video rounded-xl bg-[#3C4043] flex items-center justify-center overflow-hidden ${
      p.isYou ? "ring-2 ring-[#8AB4F8]" : ""
    }`}
  >
    {/* avatar (video feed stand-in) */}
    <span className={`w-14 h-14 rounded-full ${SOLID[p.color]} flex items-center justify-center text-white text-lg font-medium`}>
      {p.initials}
    </span>

    {/* mic state, top-right */}
    {p.micOn ? (
      <Mic size={14} className="absolute top-2.5 right-2.5 text-white/70" />
    ) : (
      <span className="absolute top-2.5 right-2.5 flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[#EA4335]">
        <MicOff size={11} className="text-white" />
      </span>
    )}

    {/* commitment caption, contained in the tile */}
    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 pt-6 pb-2.5 text-left">
      <div className="flex items-center gap-1">
        {p.done && <CheckCircle2 size={11} className="text-[#81C995] shrink-0" />}
        <p className="text-[10px] font-semibold uppercase tracking-wider text-white/55">
          {p.done ? "Done" : p.isYou ? "You · working on" : "Working on"}
        </p>
      </div>
      <div className="flex items-baseline gap-2">
        <p className={`flex-1 text-xs font-medium leading-snug truncate ${p.done ? "text-white/45 line-through" : "text-white"}`}>
          {p.commitment}
        </p>
        <span className={`shrink-0 text-[10px] tabular-nums ${p.done ? "text-[#81C995]" : "text-white/55"}`}>
          {p.progress}
        </span>
      </div>
    </div>
  </div>
);

export default function HybridDark() {
  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10 bg-[#F8F9FA]"
      style={{ fontFamily: "'Roboto', system-ui, sans-serif" }}
    >
      <div className="w-full max-w-[460px]">
        {/* device frame — matches homepage hero */}
        <div className="rounded-3xl bg-[#202124] p-3 shadow-[0_24px_64px_-24px_rgba(0,0,0,0.45)]">
          <div className="rounded-2xl bg-[#202124] p-2">
            {/* video grid with commitments */}
            <div className="grid grid-cols-2 gap-2.5">
              {PARTICIPANTS.map((p, i) => (
                <Tile key={p.initials} p={p} i={i} />
              ))}
            </div>

            {/* timer + control bar */}
            <div className="flex items-center justify-between mt-3 px-1">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#3C4043] text-white">
                <Timer size={15} className="text-[#8AB4F8]" />
                <span className="text-sm font-medium tabular-nums">57:42</span>
                <span className="text-xs text-white/60">· Deep Work</span>
              </div>
              <div className="flex items-center gap-2">
                {[Mic, Video, MonitorUp, Hand, MoreHorizontal].map((Icon, idx) => (
                  <span key={idx} className="w-9 h-9 rounded-full bg-[#3C4043] flex items-center justify-center text-white/90">
                    <Icon size={16} />
                  </span>
                ))}
                <span className="w-9 h-9 rounded-full bg-[#EA4335] flex items-center justify-center text-white">
                  <PhoneOff size={16} />
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
