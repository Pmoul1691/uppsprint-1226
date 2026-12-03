import React, { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Timer, Mic, MicOff, Phone } from "lucide-react";

/**
 * RoomMidSprint, the landing page's single product visual: a static mockup of
 * a coworking room mid-sprint. A dark card holding a 2x2 grid of participant
 * seats (avatar zone on top, task list below), a countdown timer pill, and an
 * end-call button. Purely presentational; the only live behavior is the
 * countdown, which starts from a static value so the SSG prerender is stable.
 *
 * Visual rules (deliberate):
 * - The gold border + glow + audio-bars mean "currently speaking" and may only
 *   ever sit on an UNMUTED seat.
 * - Completed tasks must read as clearly finished at a glance: bright green
 *   checks (#41CB7B), mid-gray strikethrough text. Open tasks stay near-white.
 */

const GOLD = "#C67C1E";

const SEATS = [
  {
    initials: "JM",
    avatarBg: "#2E9B8F",
    active: true, // speaking: gold border + glow + audio bars (always unmuted)
    muted: false,
    label: "WORKING ON",
    you: false,
    count: "1/3",
    progress: 33,
    tasks: [
      { text: "Outline the Q3 sales deck", done: false },
      { text: "Draft the cover email", done: false },
      { text: "Book the review call", done: true },
    ],
  },
  {
    initials: "RA",
    avatarBg: "#9B4DE0",
    active: false,
    muted: true,
    label: "WORKING ON",
    you: false,
    count: "0/2",
    progress: 4,
    tasks: [
      { text: "Clear the inbox to zero", done: false },
      { text: "Reply to 3 priority threads", done: false },
    ],
  },
  {
    initials: "SP",
    avatarBg: "#E6A81E",
    active: false,
    muted: false,
    label: "WORKING ON",
    you: false,
    count: "1/2",
    progress: 50,
    tasks: [
      { text: "Edit chapter three", done: false },
      { text: "Fix the timeline notes", done: true },
    ],
  },
  {
    initials: "YOU",
    avatarBg: "#22A05B",
    active: false,
    muted: false,
    label: "WORKING ON",
    you: true,
    count: "2/3",
    progress: 66,
    tasks: [
      { text: "Send the signed proposal", done: false },
      { text: "Update the CRM", done: true },
      { text: "Block tomorrow's focus", done: true },
    ],
  },
];

/* Small gold "speaking" audio-bars icon. Literal SVG children on purpose,
   never build svg children with {array.map} (dev-only visual-edits plugin
   wraps mapped children in a span, which blanks them inside <svg>). */
const AudioBars = () => (
  <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true">
    <rect x="0" y="4" width="2.5" height="4" rx="1.25" fill={GOLD} />
    <rect x="4" y="1" width="2.5" height="10" rx="1.25" fill={GOLD} />
    <rect x="8" y="3" width="2.5" height="6" rx="1.25" fill={GOLD} />
    <rect x="11.5" y="5" width="2.5" height="2.5" rx="1.25" fill={GOLD} />
  </svg>
);

const CheckIcon = () => (
  <svg width="13" height="13" viewBox="0 0 13 13" aria-hidden="true" className="shrink-0 mt-[3px]">
    <circle cx="6.5" cy="6.5" r="6" fill="#41CB7B" />
    <path d="M3.6 6.7l1.9 1.9 3.9-4" stroke="#14261B" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const OpenDot = () => (
  <span
    aria-hidden="true"
    className="shrink-0 mt-[4px] w-[11px] h-[11px] rounded-full border-[1.5px] border-[#6B655D]"
  />
);

const Seat = ({ seat }) => (
  <div
    className={
      "rounded-xl overflow-hidden bg-[#1D1A17] " +
      (seat.active
        ? "border-2 border-[#C67C1E] shadow-[0_0_22px_rgba(198,124,30,0.35)]"
        : "border border-[#332E29]")
    }
    data-testid={`room-seat-${seat.initials.toLowerCase()}`}
  >
    {/* Lighter top zone: avatar + mic state */}
    <div className="relative flex items-center justify-center bg-[#2A2621] py-5">
      {seat.active && (
        <span className="absolute top-2 left-2" aria-label="Speaking">
          <AudioBars />
        </span>
      )}
      {seat.muted ? (
        <span
          className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#C93B3B] flex items-center justify-center"
          aria-label="Muted"
        >
          <MicOff size={11} className="text-white" strokeWidth={2.4} />
        </span>
      ) : (
        !seat.active && (
          <span className="absolute top-2 right-2" aria-label="Unmuted">
            <Mic size={13} className="text-[#8F8A82]" strokeWidth={2.2} />
          </span>
        )
      )}
      <span
        className="w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center text-white font-bold text-[13px] sm:text-sm tracking-wide"
        style={{ backgroundColor: seat.avatarBg }}
      >
        {seat.initials}
      </span>
    </div>

    {/* Near-black lower zone: label, progress, tasks */}
    <div className="bg-[#171412] px-3 py-3">
      <p className="text-[9px] sm:text-[10px] font-semibold tracking-[0.14em] text-[#8F8A82] mb-1.5">
        {seat.you && <span className="text-[#C67C1E]">YOU &middot; </span>}
        {seat.label} <span className="text-[#ECE7E0]">{seat.count}</span>
      </p>
      <div className="h-1 rounded-full bg-white/10 mb-2.5" aria-hidden="true">
        <div
          className="h-1 rounded-full bg-[#C67C1E]"
          style={{ width: `${seat.progress}%` }}
        />
      </div>
      <ul className="space-y-1.5">
        {seat.tasks.map((t) => (
          <li key={t.text} className="flex items-start gap-1.5 text-[11px] sm:text-xs leading-snug">
            {t.done ? <CheckIcon /> : <OpenDot />}
            <span className={t.done ? "text-[#8F8A82] line-through" : "text-[#ECE7E0]"}>
              {t.text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  </div>
);

const START_SECONDS = 16 * 60 + 58; // "16:58", also the SSR/prerender value

const RoomMidSprint = () => {
  const [secondsLeft, setSecondsLeft] = useState(START_SECONDS);
  const reducedMotion = useReducedMotion();

  // Client-only countdown tick; the prerendered HTML ships the static 16:58.
  // Stays frozen under prefers-reduced-motion (same convention as FocusShowcase).
  useEffect(() => {
    if (reducedMotion) return undefined;
    const id = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : START_SECONDS));
    }, 1000);
    return () => clearInterval(id);
  }, [reducedMotion]);

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  return (
    <div
      className="rounded-3xl bg-[#211E1B] p-3 sm:p-5 shadow-[var(--shadow-lg)]"
      data-testid="room-mid-sprint"
    >
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        {SEATS.map((seat) => (
          <Seat key={seat.initials} seat={seat} />
        ))}
      </div>

      <div className="flex items-center justify-between mt-3 sm:mt-4">
        {/* Countdown pill, tied to the 90-minute sprint */}
        <div
          className="flex items-center gap-2 rounded-full bg-[#171412] px-3.5 py-2 sm:px-4"
          data-testid="room-timer"
        >
          <Timer size={15} className="text-[#C67C1E]" strokeWidth={2.4} aria-hidden="true" />
          <span className="font-mono font-bold text-sm sm:text-base text-[#ECE7E0] tabular-nums">
            {mm}:{ss}
          </span>
          <span className="text-[10px] sm:text-[11px] font-semibold text-[#C67C1E]">
            left of 90
          </span>
        </div>

        {/* End-call button (decorative in this mockup) */}
        <div
          aria-hidden="true"
          className="flex items-center justify-center rounded-xl bg-[#C93B3B] px-4 py-2 sm:px-5"
        >
          <Phone size={16} className="text-white rotate-[135deg]" strokeWidth={2.2} />
        </div>
      </div>
    </div>
  );
};

export default RoomMidSprint;
