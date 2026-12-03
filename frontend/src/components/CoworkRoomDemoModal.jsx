import React, { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

/**
 * CoworkRoomDemoModal, popup preview of the in-room experience.
 *
 * Replaces the old standalone `/coworking-demo` page. Now opens from the
 * landing page and the "How it works" section so visitors stay on context
 * and can dismiss back to where they were.
 *
 * Communicates the VIDEO capability through:
 *   - Animated camera-frame placeholders (slow gradient drift + soft glow)
 *   - "LIVE" pulse indicators on each tile (the universal language of video)
 *   - Live participant count + countdown timer
 *   - "Live video coworking" eyebrow above the room
 */

// Demo room participants. The `video` URLs point to short looping clips that
// load over the animated gradient fallback. To swap in your own footage:
//   1. Drop MP4s into /app/frontend/public/videos/ (e.g. alice.mp4)
//   2. Change the `video` field below to "/videos/alice.mp4"
// Same-origin assets always render, no CORS/Referer issues.
const MOCK_PARTICIPANTS = [
  {
    id: "p1", name: "Alice",  commitment: "Finish the Q3 report",
    tone: ["#f8f9fa", "#f8f9fa", "#C8862C"],
    video: "/videos/cowork-1.mp4",
  },
  {
    id: "p2", name: "Marcus", commitment: "Petersen follow-up calls",
    tone: ["#f8f9fa", "#C8862C", "#C8862C"],
    video: "/videos/cowork-2.mp4",
  },
  {
    id: "p3", name: "Devon",  commitment: "Build the slide deck",
    tone: ["#f8f9fa", "#dadce0", "#dadce0"],
    video: "/videos/cowork-3.mp4",
  },
  {
    id: "p4", name: "Jess",   commitment: "Review the design mockups",
    tone: ["#f8f9fa", "#C8862C", "#C8862C"],
    video: "/videos/cowork-4.mp4",
  },
];

const CoworkRoomDemoModal = ({ isOpen, onClose }) => {
  const [phase, setPhase] = useState("focus"); // focus | break
  const [seconds, setSeconds] = useState(53 * 60 + 12);

  useEffect(() => {
    if (!isOpen || phase !== "focus") return undefined;
    const id = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [isOpen, phase]);

  // Lock body scroll while open
  useEffect(() => {
    if (!isOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [isOpen]);

  const mm = Math.floor(seconds / 60);
  const ss = (seconds % 60).toString().padStart(2, "0");

  const phaseChip = useMemo(() => (
    phase === "focus"
      ? { label: "FOCUS · MIC MUTED", className: "bg-[#ea4335]/10 text-[#ea4335] border border-[#ea4335]/30" }
      : { label: "BREAK · TALK FREELY", className: "bg-[#0F9D58]/15 text-[#0F9D58] border border-[#0F9D58]/40" }
  ), [phase]);

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose?.(); }}
      title="You are inside a 90-minute Sprint room"
      description="Preview the focus timer, room controls, and shared Sprint experience."
      overlayClassName="fixed inset-0 z-[140] flex items-center justify-center bg-[#202124]/75 backdrop-blur-sm p-3 sm:p-6"
      className="relative w-full max-w-5xl my-4 rounded-2xl border border-[#dadce0] bg-white shadow-[0_20px_80px_-20px_rgba(0,0,0,0.5)] overflow-hidden max-h-[92vh] flex flex-col"
      overlayTestId="cowork-demo-modal"
    >
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* Modal header */}
        <div className="flex items-center justify-between px-5 sm:px-7 py-4 border-b border-[#f8f9fa] bg-[#ffffff]">
          <div>
            <p className="text-[10px] sm:text-[11px] tracking-[0.22em] font-semibold text-[#C8862C]">SPRINT ROOM · DEMO</p>
            <h2
              className="text-lg sm:text-xl font-semibold text-neutral-900 mt-1"
              style={{ fontFamily: "Roboto, sans-serif" }}
            >
              You are inside a 90-minute sprint room.
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-neutral-500 hover:text-neutral-900 transition-colors p-2 rounded-full hover:bg-neutral-100"
            aria-label="Close"
            data-testid="cowork-demo-modal-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Room chrome (matches live SprintRoomModal) */}
        <div className="flex-1 overflow-y-auto bg-[#ffffff]">
          <div className="flex items-center justify-between px-5 sm:px-7 py-3 border-b border-[#f8f9fa] bg-white flex-wrap gap-2">
            <div className="flex items-baseline gap-3 flex-wrap">
              <p className="text-[10px] tracking-[0.2em] font-semibold text-[#C8862C]">SPRINT 2</p>
              <span className={`text-xs px-2.5 py-1 rounded-full font-semibold ${phaseChip.className}`}>{phaseChip.label}</span>
              {phase === "focus" && <span className="text-xs tabular-nums text-neutral-500">{mm}:{ss} left</span>}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setPhase("focus")}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  phase === "focus" ? "bg-[#ea4335] text-white" : "bg-white border border-[#dadce0] text-neutral-600 hover:border-[#ea4335]"
                }`}
                data-testid="cowork-demo-phase-focus"
              >Focus</button>
              <button
                onClick={() => setPhase("break")}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  phase === "break" ? "bg-[#0F9D58] text-white" : "bg-white border border-[#dadce0] text-neutral-600 hover:border-[#C8862C]"
                }`}
                data-testid="cowork-demo-phase-break"
              >Break</button>
            </div>
          </div>

          <div className="p-4 sm:p-7">
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-2 gap-3 sm:gap-4">
              {MOCK_PARTICIPANTS.map((p, i) => (
                <VideoTile key={p.id} participant={p} phase={phase} animOffset={i} />
              ))}
            </div>
            <p className="text-center text-xs italic text-neutral-500 mt-5">
              Demo uses stock work-at-desk footage. Your real Sprint Rooms run on WebRTC at 1080p with your actual team.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 sm:px-7 py-3 border-t border-[#f8f9fa] bg-white flex-wrap gap-2">
          <p className="text-xs italic text-neutral-500">Any recap recording is announced in the room.</p>
          <p className="text-xs text-neutral-500">4 in the room</p>
        </div>
      </div>
    </AccessibleDialog>
  );
};

/* --------------------------- Animated video tile --------------------------- */
const VideoTile = ({ participant, phase, animOffset = 0 }) => {
  const [c0, c1, c2] = participant.tone;
  const [videoFailed, setVideoFailed] = useState(false);
  return (
    <div className="rounded-xl overflow-hidden border border-[#dadce0] aspect-video relative shadow-sm bg-black">
      {/* Animated gradient placeholder (always present, sits behind the video as a fallback) */}
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(120% 80% at 30% 30%, ${c0} 0%, ${c1} 45%, ${c2} 100%)`,
          animation: `cowork-drift 9s ease-in-out ${animOffset * 0.6}s infinite alternate`,
        }}
      />
      {/* Real stock video, fades in over the gradient when loaded */}
      {participant.video && !videoFailed && (
        <video
          className="absolute inset-0 w-full h-full object-cover"
          src={participant.video}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          onError={() => setVideoFailed(true)}
          data-testid={`cowork-demo-video-${participant.id}`}
        />
      )}
      {/* LIVE indicator */}
      <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-sm">
        <span className="h-1.5 w-1.5 rounded-full bg-[#ea4335] animate-pulse" />
        <span className="text-[9px] sm:text-[10px] font-bold tracking-wider text-white">LIVE</span>
      </div>
      {/* MIC MUTED chip (only in focus phase) */}
      {phase === "focus" && (
        <div className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-white/90 text-[9px] sm:text-[10px] font-semibold text-[#ea4335] tracking-wider border border-[#ea4335]/20">
          MIC MUTED
        </div>
      )}
      {/* Name + commitment */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-2.5 sm:p-3">
        <p className="text-xs sm:text-sm font-semibold text-white">{participant.name}</p>
        <p className="text-[10px] sm:text-[11px] text-white/85 truncate">{participant.commitment}</p>
      </div>
      <style>{`
        @keyframes cowork-drift {
          0%   { transform: scale(1) translate(0,0); filter: hue-rotate(0deg) saturate(1); }
          100% { transform: scale(1.08) translate(2%, -1%); filter: hue-rotate(8deg) saturate(1.1); }
        }
      `}</style>
    </div>
  );
};

export default CoworkRoomDemoModal;
