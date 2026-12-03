import React from "react";
import { MicOff, Video, Hand, MoreHorizontal } from "lucide-react";

/**
 * Current · Material presence grid
 * Baseline — exact port of the live CoworkRoomMockup shipped in the app.
 * 2x2 grid of Material presence tiles (initials on a soft Google-palette wash).
 */

const MATES = [
  { id: "p1", name: "Alice Tran",   initials: "AT", tileTo: "to-[#1a73e8]/10", avatarBg: "bg-[#1a73e8]/10", ring: "ring-[#1a73e8]/30", text: "text-[#1a73e8]" },
  { id: "p2", name: "Marcus Lee",   initials: "ML", tileTo: "to-[#1e8e3e]/10", avatarBg: "bg-[#1e8e3e]/10", ring: "ring-[#1e8e3e]/30", text: "text-[#1e8e3e]" },
  { id: "p3", name: "Devon Carter", initials: "DC", tileTo: "to-[#f9ab00]/15", avatarBg: "bg-[#f9ab00]/15", ring: "ring-[#f9ab00]/40", text: "text-[#b06000]" },
  { id: "p4", name: "You",          initials: "Y",  isYou: true, tileTo: "to-[#1a73e8]/10", avatarBg: "bg-[#1a73e8]/15", ring: "ring-[#1a73e8]/40", text: "text-[#1a73e8]" },
];

const Tile = ({ p }: { p: typeof MATES[number] }) => (
  <div
    className={`relative rounded-xl overflow-hidden aspect-video bg-gradient-to-br from-white ${p.tileTo} border ${
      p.isYou ? "border-[#1a73e8]/40 ring-2 ring-[#1a73e8]/15" : "border-[#dadce0]"
    }`}
  >
    <div className="absolute inset-0 flex items-center justify-center">
      <div className={`h-14 w-14 rounded-full ${p.avatarBg} ring-1 ${p.ring} flex items-center justify-center ${p.text} text-lg font-semibold tracking-wide`}>
        {p.initials}
      </div>
    </div>

    {p.isYou && (
      <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-full bg-[#1a73e8] text-[8px] font-semibold tracking-wider text-white">
        YOU
      </span>
    )}

    <div className="absolute bottom-1.5 left-1.5 flex items-center gap-1.5 px-1.5 py-1 rounded-md bg-white/90 border border-[#dadce0] backdrop-blur-sm">
      <span className="flex items-center justify-center h-3.5 w-3.5 rounded-full bg-[#ea4335]">
        <MicOff size={8} strokeWidth={2.5} className="text-white" />
      </span>
      <span className="text-[#202124] text-[11px] font-medium leading-none">{p.name}</span>
    </div>
  </div>
);

const CtrlBtn = ({ children }: { children: React.ReactNode }) => (
  <span className="flex items-center justify-center h-9 w-9 rounded-full bg-white border border-[#dadce0] text-[#1a73e8]">
    {children}
  </span>
);

export default function Current() {
  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10 bg-[#f1f3f4]"
      style={{ fontFamily: "'Roboto', system-ui, sans-serif" }}
    >
      <style dangerouslySetInnerHTML={{ __html: `@import url('https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap');` }} />
      <div className="w-full max-w-[400px]">
        <div className="rounded-2xl overflow-hidden bg-white border border-[#dadce0] shadow-[0_24px_64px_-24px_rgba(60,64,67,0.30)]">
          <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-[#f1f3f4]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] tracking-[0.2em] font-semibold text-[#1a73e8]">SPRINT 2</span>
              <span className="text-[9px] px-2 py-0.5 rounded-full font-semibold bg-[#ea4335]/10 text-[#ea4335] border border-[#ea4335]/30 tracking-wide">
                FOCUS · MIC MUTED
              </span>
            </div>
            <span className="text-[11px] tabular-nums text-[#202124]/45">57:42</span>
          </div>

          <div className="p-3 bg-white">
            <div className="grid grid-cols-2 gap-2.5">
              {MATES.map((p) => (
                <Tile key={p.id} p={p} />
              ))}
            </div>
          </div>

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
