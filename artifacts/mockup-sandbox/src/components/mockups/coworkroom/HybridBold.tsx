import React from "react";
import {
  Mic, MicOff, Video, MonitorUp, Hand, MoreHorizontal, PhoneOff, Timer, Check,
} from "lucide-react";

/**
 * Hybrid · Bold Chunky — dark room (homepage-matched bones) pushed into a bold,
 * chunky, primary-color treatment: thick colored tile frames, blocky solid
 * avatars, hard-edged pills, heavy type. Each tile still carries the person's
 * commitment with a completion check visible to the room.
 */

const C: Record<string, { solid: string; border: string; chip: string }> = {
  blue: { solid: "bg-[#1A73E8]", border: "border-[#1A73E8]", chip: "bg-[#1A73E8]" },
  red: { solid: "bg-[#EA4335]", border: "border-[#EA4335]", chip: "bg-[#EA4335]" },
  yellow: { solid: "bg-[#FBBC04]", border: "border-[#FBBC04]", chip: "bg-[#FBBC04]" },
  green: { solid: "bg-[#34A853]", border: "border-[#34A853]", chip: "bg-[#34A853]" },
};

const PARTICIPANTS = [
  { initials: "AT", name: "Alice", color: "red", micOn: false, commitment: "Finish Q3 report", done: true, progress: "2/2" },
  { initials: "ML", name: "Marcus", color: "blue", micOn: true, commitment: "Write 500 words", done: false, progress: "1/2" },
  { initials: "DC", name: "Devon", color: "yellow", micOn: true, commitment: "Review 3 PRs", done: false, progress: "0/1" },
  { initials: "Y", name: "You", color: "green", micOn: true, isYou: true, commitment: "Ship room redesign", done: false, progress: "1/3" },
];

type P = typeof PARTICIPANTS[number];

const Tile = ({ p }: { p: P }) => {
  const c = C[p.color];
  const darkText = p.color === "yellow";
  return (
    <div className={`relative aspect-video rounded-2xl bg-[#202124] border-[3px] ${c.border} overflow-hidden flex items-center justify-center`}>
      {/* avatar — blocky solid */}
      <span className={`w-16 h-16 rounded-2xl ${c.solid} flex items-center justify-center ${darkText ? "text-[#202124]" : "text-white"} text-xl font-extrabold tracking-tight shadow-[3px_3px_0_rgba(0,0,0,0.35)]`}>
        {p.initials}
      </span>

      {/* name pill — top-left, chunky solid block */}
      <span className={`absolute top-2 left-2 px-2 py-0.5 rounded-md ${c.solid} ${darkText ? "text-[#202124]" : "text-white"} text-[10px] font-extrabold uppercase tracking-wide`}>
        {p.isYou ? "You" : p.name}
      </span>

      {/* mic — chunky solid badge */}
      <span className={`absolute top-2 right-2 flex items-center justify-center w-6 h-6 rounded-md ${p.micOn ? "bg-[#34A853]" : "bg-[#EA4335]"} text-white shadow-[2px_2px_0_rgba(0,0,0,0.35)]`}>
        {p.micOn ? <Mic size={13} strokeWidth={2.6} /> : <MicOff size={13} strokeWidth={2.6} />}
      </span>

      {/* commitment bar — solid, chunky, color top border */}
      <div className={`absolute bottom-0 left-0 right-0 bg-[#16181a] border-t-[3px] ${c.border} px-2.5 py-2`}>
        <div className="flex items-center gap-1.5">
          {p.done ? (
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#34A853] text-white text-[9px] font-extrabold uppercase tracking-wide shrink-0">
              <Check size={10} strokeWidth={3.5} /> Done
            </span>
          ) : (
            <span className={`px-1.5 py-0.5 rounded ${c.chip} ${darkText ? "text-[#202124]" : "text-white"} text-[10px] font-extrabold tabular-nums shrink-0`}>
              {p.progress}
            </span>
          )}
          <span className={`flex-1 truncate text-[12px] font-bold leading-tight ${p.done ? "text-white/40 line-through" : "text-white"}`}>
            {p.commitment}
          </span>
        </div>
      </div>
    </div>
  );
};

const CtrlBtn = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
  <span className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-[2px_2px_0_rgba(0,0,0,0.4)] ${className}`}>
    {children}
  </span>
);

export default function HybridBold() {
  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10 bg-[#F8F9FA]"
      style={{ fontFamily: "'Roboto', system-ui, sans-serif" }}
    >
      <div className="w-full max-w-[470px]">
        <div className="rounded-[28px] bg-[#202124] p-3.5 border-[3px] border-[#202124] shadow-[8px_8px_0_rgba(26,115,232,0.18)]">
          {/* Header — chunky pills */}
          <div className="flex items-center justify-between px-1 pb-3">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-[#1A73E8] text-white text-[11px] font-extrabold uppercase tracking-wide">Sprint 2</span>
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#EA4335] text-white text-[11px] font-extrabold uppercase tracking-wide">
                <span className="w-2 h-2 rounded-full bg-white" /> Live
              </span>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xl font-extrabold tabular-nums text-white leading-none">57:42</span>
              <span className="text-[10px] font-extrabold uppercase tracking-wide text-[#FBBC04]">Deep Work</span>
            </div>
          </div>

          {/* chunky progress bar */}
          <div className="h-2.5 w-full rounded-full bg-[#3C4043] overflow-hidden mb-3">
            <div className="h-full rounded-full bg-[#1A73E8]" style={{ width: "36%" }} />
          </div>

          {/* video grid with commitments */}
          <div className="grid grid-cols-2 gap-3">
            {PARTICIPANTS.map((p) => (
              <Tile key={p.initials} p={p} />
            ))}
          </div>

          {/* control bar — chunky blocky buttons */}
          <div className="flex items-center justify-between mt-3.5 px-0.5">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#3C4043] text-white">
              <Timer size={16} className="text-[#FBBC04]" strokeWidth={2.4} />
              <span className="text-sm font-extrabold tabular-nums">57:42</span>
            </div>
            <div className="flex items-center gap-2">
              <CtrlBtn className="bg-[#34A853] text-white"><Mic size={17} strokeWidth={2.4} /></CtrlBtn>
              <CtrlBtn className="bg-[#1A73E8] text-white"><Video size={17} strokeWidth={2.4} /></CtrlBtn>
              <CtrlBtn className="bg-[#FBBC04] text-[#202124]"><MonitorUp size={17} strokeWidth={2.4} /></CtrlBtn>
              <CtrlBtn className="bg-[#3C4043] text-white"><Hand size={17} strokeWidth={2.4} /></CtrlBtn>
              <CtrlBtn className="bg-[#3C4043] text-white"><MoreHorizontal size={17} strokeWidth={2.4} /></CtrlBtn>
              <CtrlBtn className="bg-[#EA4335] text-white"><PhoneOff size={17} strokeWidth={2.4} /></CtrlBtn>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
