import React from "react";
import { Users, HandHeart, Check } from "lucide-react";

/**
 * ScheduleDayMockup, static, SSR-safe marketing mirror of the in-app
 * CoworkCalendar day view (Focusmate-style booking grid).
 *
 * Hand-kept illustration, NOT live data (marketing social proof must stay
 * aggregate-only, no real names/faces). Mirrors the real grid's structure:
 * the always-on rooms run a shared 90-minute cycle from 7:30, members book a
 * session, and everyone sees who else will be there. If CoworkCalendar's
 * visual language changes, update this by hand (see cowork-room-mirrors).
 */

const SLOTS = [
  { time: "7:30 AM", attendees: ["JM", "KT"], partners: 0, mine: false },
  { time: "9:00 AM", attendees: ["AS", "DL", "RB", "MC"], partners: 1, mine: true },
  { time: "10:30 AM", attendees: ["TW", "NP", "EF"], partners: 0, mine: false },
  { time: "12:00 PM", attendees: ["GK"], partners: 1, mine: false },
  { time: "1:30 PM", attendees: [], partners: 0, mine: false },
];

const AVATAR_TONES = [
  "bg-[#EADFC8] text-[#6E5B2E]",
  "bg-[#E3D3C2] text-[#6B4F35]",
  "bg-[#DCE3D3] text-[#4E5F3D]",
  "bg-[#E7D6D2] text-[#6D4640]",
];

const ScheduleDayMockup = () => (
  <div
    className="rounded-3xl bg-[var(--surface)] border border-[color:var(--border-light)] shadow-[var(--shadow-md)] overflow-hidden"
    role="img"
    aria-label="Illustrative example of the session booking calendar: a day of 90-minute sessions with booked members and a book button on each"
  >
    {/* Header */}
    <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-[color:var(--border-light)]" aria-hidden="true">
      <div className="text-sm font-semibold text-[color:var(--text-primary)]">Today</div>
      <div className="text-xs text-[color:var(--text-secondary)]">Illustrative · 90-minute sessions, every day</div>
    </div>

    <ul className="divide-y divide-[color:var(--border-light)]" aria-hidden="true">
      {SLOTS.map((slot, i) => (
        <li key={slot.time} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-6 py-4 ${slot.mine ? "bg-[var(--section-tint)]" : ""}`}>
          <div className="w-16 sm:w-20 shrink-0">
            <div className="text-sm font-semibold text-[color:var(--text-primary)]">{slot.time}</div>
            <div className="text-[11px] text-[color:var(--text-secondary)]">90 min</div>
          </div>

          <div className="flex-1 min-w-0 flex flex-wrap items-center gap-2">
            {slot.attendees.length > 0 ? (
              <div className="flex -space-x-2">
                {slot.attendees.map((a, j) => (
                  <span
                    key={a}
                    className={`w-8 h-8 rounded-full border-2 border-[color:var(--surface)] flex items-center justify-center text-[11px] font-semibold ${AVATAR_TONES[(i + j) % AVATAR_TONES.length]}`}
                    aria-hidden="true"
                  >
                    {a}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-xs text-[color:var(--text-secondary)]">Be the first in</span>
            )}
            {slot.partners > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A5B12] bg-[#F3E7CF] rounded-full px-2 py-0.5">
                <HandHeart size={12} aria-hidden="true" /> looking for a partner
              </span>
            )}
          </div>

          {slot.mine ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3E5C2E] bg-[#E4EDDA] rounded-full px-3 py-1.5 shrink-0">
              <Check size={13} aria-hidden="true" /> You're in
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--text-primary)] border border-[color:var(--border-light)] rounded-full px-3 py-1.5 shrink-0">
              <Users size={13} aria-hidden="true" /> Book
            </span>
          )}
        </li>
      ))}
    </ul>
  </div>
);

export default ScheduleDayMockup;
