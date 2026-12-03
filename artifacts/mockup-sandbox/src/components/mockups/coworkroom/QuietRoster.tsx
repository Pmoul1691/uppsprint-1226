import React from "react";
import { MicOff, ChevronRight } from "lucide-react";

/**
 * Variant B · Quiet Roster
 * Calm, list-based direction. Reads like a focus app's "who's in the room"
 * panel rather than a video call — a vertical roster of participants with live
 * status, soft Material rows, and the countdown folded into a quiet footer.
 */

const MATES = [
  { id: "p1", name: "Alice Tran",   initials: "AT", status: "In deep work", dot: "bg-[#1e8e3e]", bg: "bg-[#1a73e8]/10", ring: "ring-[#1a73e8]/30", text: "text-[#1a73e8]" },
  { id: "p2", name: "Marcus Lee",   initials: "ML", status: "In deep work", dot: "bg-[#1e8e3e]", bg: "bg-[#1e8e3e]/10", ring: "ring-[#1e8e3e]/30", text: "text-[#1e8e3e]" },
  { id: "p3", name: "Devon Carter", initials: "DC", status: "Just joined",  dot: "bg-[#f9ab00]", bg: "bg-[#f9ab00]/15", ring: "ring-[#f9ab00]/40", text: "text-[#b06000]" },
  { id: "p4", name: "You",          initials: "Y",  status: "In deep work", dot: "bg-[#1e8e3e]", isYou: true, bg: "bg-[#1a73e8]/15", ring: "ring-[#1a73e8]/40", text: "text-[#1a73e8]" },
];

export default function QuietRoster() {
  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10 bg-[#f1f3f4]"
      style={{ fontFamily: "'Roboto', system-ui, sans-serif" }}
    >
      <style dangerouslySetInnerHTML={{ __html: `@import url('https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap');` }} />
      <div className="w-full max-w-[400px]">
        <div className="rounded-2xl overflow-hidden bg-white border border-[#dadce0] shadow-[0_24px_64px_-24px_rgba(60,64,67,0.30)]">
          {/* Header */}
          <div className="px-4 pt-4 pb-3 bg-white border-b border-[#f1f3f4]">
            <div className="flex items-center justify-between">
              <span className="text-[10px] tracking-[0.2em] font-semibold text-[#1a73e8]">SPRINT 2</span>
              <span className="text-[9px] px-2 py-0.5 rounded-full font-semibold bg-[#ea4335]/10 text-[#ea4335] border border-[#ea4335]/30 tracking-wide">
                MICS MUTED
              </span>
            </div>
            <h3 className="mt-2 text-[15px] font-semibold text-[#202124] tracking-tight">In the room</h3>
            <p className="text-[12px] text-[#5f6368]">4 people focusing together</p>
          </div>

          {/* Roster list */}
          <div className="divide-y divide-[#f1f3f4] bg-white">
            {MATES.map((p) => (
              <div
                key={p.id}
                className={`flex items-center gap-3 px-4 py-3 ${p.isYou ? "bg-[#1a73e8]/5 border-l-[3px] border-[#1a73e8]" : "border-l-[3px] border-transparent"}`}
              >
                <div className="relative shrink-0">
                  <div className={`h-9 w-9 rounded-full ${p.bg} ring-1 ${p.ring} flex items-center justify-center ${p.text} text-[13px] font-semibold`}>
                    {p.initials}
                  </div>
                  <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ${p.dot} ring-2 ring-white`} />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-medium text-[#202124] truncate">{p.name}</span>
                    {p.isYou && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#1a73e8] text-[8px] font-semibold tracking-wider text-white">YOU</span>
                    )}
                  </div>
                  <span className="text-[11px] text-[#5f6368]">{p.status}</span>
                </div>

                <span className="flex items-center justify-center h-6 w-6 rounded-full bg-[#ea4335]/10 text-[#ea4335]">
                  <MicOff size={12} strokeWidth={2.2} />
                </span>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-4 py-3 bg-[#f8f9fa] border-t border-[#f1f3f4]">
            <div className="flex flex-col">
              <span className="text-[11px] text-[#5f6368]">Break in</span>
              <span className="text-[15px] font-semibold tabular-nums text-[#202124] leading-tight">57:42</span>
            </div>
            <span className="flex items-center gap-1 h-9 px-4 rounded-full border-2 border-[#ea4335] text-[#ea4335] text-[11px] font-semibold tracking-wide">
              Leave room
              <ChevronRight size={14} strokeWidth={2.5} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
