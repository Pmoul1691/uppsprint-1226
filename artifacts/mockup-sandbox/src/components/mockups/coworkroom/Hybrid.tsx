import React from "react";
import { Mic, MicOff, Video, Hand, MoreHorizontal, CheckCircle2, Circle } from "lucide-react";

/**
 * Hybrid · Focus Roster (v2)
 * Video grid with commitments contained in each tile.
 *  - 2x2 grid of live video tiles (camera on, audio available) so people can
 *    see and hear each other.
 *  - Each tile carries that person's current commitment with a completion
 *    checkmark visible to the whole room (turns green when done).
 *  - Compact sprint countdown + progress bar in the header (from Focus Stage).
 */

const MATES = [
  {
    id: "p1", name: "Alice Tran", initials: "AT", micOn: false,
    tileTo: "to-[#1a73e8]/10", avatarBg: "bg-[#1a73e8]/15", ring: "ring-[#1a73e8]/30", text: "text-[#1a73e8]",
    commitment: "Finish Q3 report", done: true, progress: "2 / 2",
  },
  {
    id: "p2", name: "Marcus Lee", initials: "ML", micOn: true,
    tileTo: "to-[#1e8e3e]/10", avatarBg: "bg-[#1e8e3e]/15", ring: "ring-[#1e8e3e]/30", text: "text-[#1e8e3e]",
    commitment: "Write 500 words", done: false, progress: "1 / 2",
  },
  {
    id: "p3", name: "Devon Carter", initials: "DC", micOn: true,
    tileTo: "to-[#f9ab00]/15", avatarBg: "bg-[#f9ab00]/20", ring: "ring-[#f9ab00]/40", text: "text-[#b06000]",
    commitment: "Review 3 PRs", done: false, progress: "0 / 1",
  },
  {
    id: "p4", name: "You", initials: "Y", micOn: true, isYou: true,
    tileTo: "to-[#1a73e8]/10", avatarBg: "bg-[#1a73e8]/20", ring: "ring-[#1a73e8]/40", text: "text-[#1a73e8]",
    commitment: "Ship room redesign", done: false, progress: "1 / 3",
  },
];

type Mate = typeof MATES[number];

const Tile = ({ p }: { p: Mate }) => (
  <div className={`rounded-xl overflow-hidden bg-white border ${p.isYou ? "border-[#1a73e8]/50 ring-2 ring-[#1a73e8]/15" : "border-[#dadce0]"}`}>
    {/* Video feed */}
    <div className={`relative aspect-video bg-gradient-to-br from-white ${p.tileTo}`}>
      <div className="absolute inset-0 flex items-center justify-center">
        <div className={`h-12 w-12 rounded-full ${p.avatarBg} ring-1 ${p.ring} flex items-center justify-center ${p.text} text-base font-semibold tracking-wide`}>
          {p.initials}
        </div>
      </div>

      {/* camera-on indicator */}
      <span className="absolute top-1.5 left-1.5 flex items-center justify-center h-5 w-5 rounded-md bg-white/90 border border-[#dadce0] text-[#1a73e8] backdrop-blur-sm">
        <Video size={11} strokeWidth={2.2} />
      </span>

      {/* mic state */}
      <span className={`absolute top-1.5 right-1.5 flex items-center justify-center h-5 w-5 rounded-full ${p.micOn ? "bg-[#1e8e3e]" : "bg-[#ea4335]"}`}>
        {p.micOn ? <Mic size={10} strokeWidth={2.4} className="text-white" /> : <MicOff size={10} strokeWidth={2.4} className="text-white" />}
      </span>

      {/* name pill */}
      <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/90 border border-[#dadce0] backdrop-blur-sm">
        {p.isYou && <span className="px-1 rounded-full bg-[#1a73e8] text-[7px] font-semibold tracking-wider text-white leading-[1.4]">YOU</span>}
        <span className="text-[#202124] text-[10px] font-medium leading-none">{p.name}</span>
      </span>
    </div>

    {/* Commitment, contained in the tile */}
    <div className="flex items-center gap-1.5 px-2 py-1.5 border-t border-[#f1f3f4] bg-[#f8f9fa]">
      {p.done ? (
        <CheckCircle2 size={13} strokeWidth={2.2} className="shrink-0 text-[#1e8e3e]" />
      ) : (
        <Circle size={13} strokeWidth={2.2} className="shrink-0 text-[#9aa0a6]" />
      )}
      <span className={`flex-1 truncate text-[10.5px] leading-tight ${p.done ? "text-[#5f6368] line-through" : "text-[#202124] font-medium"}`}>
        {p.commitment}
      </span>
      <span className="shrink-0 text-[9px] tabular-nums text-[#5f6368]">{p.progress}</span>
    </div>
  </div>
);

const CtrlBtn = ({ children }: { children: React.ReactNode }) => (
  <span className="flex items-center justify-center h-9 w-9 rounded-full bg-white border border-[#dadce0] text-[#1a73e8]">
    {children}
  </span>
);

export default function Hybrid() {
  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10 bg-[#f1f3f4]"
      style={{ fontFamily: "'Roboto', system-ui, sans-serif" }}
    >
      <div className="w-full max-w-[440px]">
        <div className="rounded-2xl overflow-hidden bg-white border border-[#dadce0] shadow-[0_24px_64px_-24px_rgba(60,64,67,0.30)]">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-white">
            <div className="flex items-center gap-2">
              <span className="text-[10px] tracking-[0.2em] font-semibold text-[#1a73e8]">SPRINT 2</span>
              <span className="flex items-center gap-1 text-[9px] px-2 py-0.5 rounded-full font-semibold bg-[#1e8e3e]/10 text-[#1e8e3e] border border-[#1e8e3e]/30 tracking-wide">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1e8e3e]" />
                LIVE
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[14px] font-semibold tabular-nums text-[#202124] leading-none">57:42</span>
              <span className="text-[9px] tracking-[0.12em] font-semibold text-[#5f6368]">DEEP WORK</span>
            </div>
          </div>

          {/* Sprint progress bar */}
          <div className="h-1 w-full bg-[#e8eaed]">
            <div className="h-full bg-[#1a73e8]" style={{ width: "35.9%" }} />
          </div>

          {/* Video grid with commitments */}
          <div className="p-3 bg-white">
            <div className="grid grid-cols-2 gap-2.5">
              {MATES.map((p) => (
                <Tile key={p.id} p={p} />
              ))}
            </div>
          </div>

          {/* Control bar */}
          <div className="flex items-center justify-center gap-2.5 px-4 py-3 bg-[#f8f9fa] border-t border-[#f1f3f4]">
            <span className="flex items-center justify-center h-9 w-9 rounded-full bg-[#1e8e3e] text-white">
              <Mic size={16} strokeWidth={2} />
            </span>
            <CtrlBtn><Video size={16} strokeWidth={2} /></CtrlBtn>
            <CtrlBtn><Hand size={16} strokeWidth={2} /></CtrlBtn>
            <CtrlBtn><MoreHorizontal size={16} strokeWidth={2} /></CtrlBtn>
            <span className="flex items-center justify-center h-9 px-4 rounded-full border-2 border-[#ea4335] text-[#ea4335] text-[11px] font-semibold tracking-wide">
              Leave
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
