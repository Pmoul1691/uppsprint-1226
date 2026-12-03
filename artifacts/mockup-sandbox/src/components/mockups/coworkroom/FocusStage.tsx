import React from "react";
import { MicOff, Video, Hand, MoreHorizontal } from "lucide-react";

/**
 * Variant A · Focus Stage
 * Session-first direction. The 90-minute sprint is the hero: a large Material
 * progress ring with the live countdown at center, and participants demoted to
 * a compact avatar roster strip underneath. Emphasizes the work over the faces.
 */

const MATES = [
  { id: "p1", name: "Alice",  initials: "AT", bg: "bg-[#1a73e8]/10", ring: "ring-[#1a73e8]/30", text: "text-[#1a73e8]" },
  { id: "p2", name: "Marcus", initials: "ML", bg: "bg-[#1e8e3e]/10", ring: "ring-[#1e8e3e]/30", text: "text-[#1e8e3e]" },
  { id: "p3", name: "Devon",  initials: "DC", bg: "bg-[#f9ab00]/15", ring: "ring-[#f9ab00]/40", text: "text-[#b06000]" },
  { id: "p4", name: "You",    initials: "Y",  isYou: true, bg: "bg-[#1a73e8]/15", ring: "ring-[#1a73e8]/40", text: "text-[#1a73e8]" },
];

const R = 52;
const C = 2 * Math.PI * R;
const PROGRESS = 0.359; // ~32 of 90 min elapsed

const CtrlBtn = ({ children }: { children: React.ReactNode }) => (
  <span className="flex items-center justify-center h-9 w-9 rounded-full bg-white border border-[#dadce0] text-[#1a73e8]">
    {children}
  </span>
);

export default function FocusStage() {
  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10 bg-[#f1f3f4]"
      style={{ fontFamily: "'Roboto', system-ui, sans-serif" }}
    >
      <style dangerouslySetInnerHTML={{ __html: `@import url('https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap');` }} />
      <div className="w-full max-w-[400px]">
        <div className="rounded-2xl overflow-hidden bg-white border border-[#dadce0] shadow-[0_24px_64px_-24px_rgba(60,64,67,0.30)]">
          {/* Top bar */}
          <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-[#f1f3f4]">
            <span className="text-[10px] tracking-[0.2em] font-semibold text-[#1a73e8]">SPRINT 2</span>
            <span className="text-[9px] px-2 py-0.5 rounded-full font-semibold bg-[#ea4335]/10 text-[#ea4335] border border-[#ea4335]/30 tracking-wide">
              FOCUS · MIC MUTED
            </span>
          </div>

          {/* Hero: progress ring + countdown */}
          <div className="flex flex-col items-center px-4 pt-7 pb-5 bg-white">
            <div className="relative h-[132px] w-[132px]">
              <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
                <circle cx="64" cy="64" r={R} fill="none" stroke="#e8eaed" strokeWidth="8" />
                <circle
                  cx="64" cy="64" r={R} fill="none" stroke="#1a73e8" strokeWidth="8"
                  strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - PROGRESS)}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[28px] leading-none font-semibold tabular-nums text-[#202124] tracking-tight">57:42</span>
                <span className="mt-1 text-[10px] tracking-[0.18em] font-semibold text-[#1a73e8]">DEEP WORK</span>
              </div>
            </div>
            <p className="mt-4 text-[12px] text-[#5f6368]">
              <span className="font-medium text-[#202124]">4 in the room</span> · mics muted until the break
            </p>
          </div>

          {/* Roster strip */}
          <div className="flex items-start justify-center gap-4 px-4 pb-5 bg-white">
            {MATES.map((p) => (
              <div key={p.id} className="flex flex-col items-center gap-1.5 w-12">
                <div className="relative">
                  <div className={`h-11 w-11 rounded-full ${p.bg} flex items-center justify-center ${p.text} text-sm font-semibold ${p.isYou ? "ring-2 ring-[#1a73e8]/60" : `ring-1 ${p.ring}`}`}>
                    {p.initials}
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 flex items-center justify-center h-4 w-4 rounded-full bg-[#ea4335] ring-2 ring-white">
                    <MicOff size={8} strokeWidth={2.5} className="text-white" />
                  </span>
                </div>
                <span className={`text-[10px] leading-none ${p.isYou ? "text-[#1a73e8] font-semibold" : "text-[#5f6368]"}`}>{p.name}</span>
              </div>
            ))}
          </div>

          {/* Control bar */}
          <div className="flex items-center justify-center gap-2.5 px-4 py-3 bg-[#f8f9fa] border-t border-[#f1f3f4]">
            <span className="flex items-center justify-center h-9 w-9 rounded-full bg-[#ea4335] text-white">
              <MicOff size={16} strokeWidth={2} />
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
