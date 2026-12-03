import React, { useState, useEffect } from "react";
import { useReducedMotion } from "framer-motion";
import UltradianDial from "../UltradianDial";

/* ============================================================
 * FocusShowcase, a faithful, static-but-living preview of the
 * SOLO Focus experience for the marketing landing page. It mirrors
 * the real Focus page (frontend/src/components/focus/*):
 *   - SprintRhythmBar  → the day planned as N 90-minute sprints
 *   - ActiveTimerCard  → the distraction-killing timer takeover
 *     with this-sprint commitments
 *
 * The timer is the shared <UltradianDial>: one ring split into a RED
 * execution arc (75 min) and a GREEN recovery arc (15 min), the exact
 * same component the live Focus page renders, so the marketing preview
 * and the real product never drift apart.
 *
 * Light "Digital Vellum" aesthetic (intentional contrast with the
 * dark room card in RoomMidSprint). Purely presentational and
 * SSG-safe: deterministic initial state (no Date/Math.random in
 * render) so the prerender and first client paint agree; the only
 * motion is a countdown that ticks in an effect after hydration.
 * ============================================================ */

// The day's plan, names/times mirror SPRINT_SCHEDULE (utils/constants).
// The active sprint is a 75-minute generative block so the 75/15 dial below
// stays honest against the canonical rhythm.
const SPRINTS = [
  { id: 1, name: "Revenue Generation", time: "08:00", count: "3/3", state: "done", nn: true },
  { id: 2, name: "Creative & Strategic", time: "09:30", count: "1/3", state: "active", nn: true },
  { id: 3, name: "Revenue Rhythm", time: "11:00", count: "0/3", state: "future", nn: true },
  { id: 4, name: "Administrative", time: "12:30", count: "0/2", state: "future", nn: false },
];

// This sprint's commitments, the "ritual of three" the user named before starting.
const COMMITMENTS = [
  "Call the 3 warm leads from yesterday",
  "Send the signed proposal to Acme",
  "Confirm Thursday's listing walkthrough",
];

// One ultradian cycle: 75 min of execution + 15 min of recovery = 90 min.
const EXECUTE_MIN = 75;
const RECOVER_MIN = 15;

const T_START = 47 * 60 + 12; // 47:12 left in the sprint, deterministic seed
const T_FLOOR = 44 * 60 + 30;
const TICK_MS = 1000;

const FocusShowcase = () => {
  const reduce = useReducedMotion();
  const [remaining, setRemaining] = useState(T_START);

  useEffect(() => {
    if (reduce) return undefined;
    const t = setInterval(() => {
      setRemaining((r) => (r <= T_FLOOR ? T_START : r - 1));
    }, TICK_MS);
    return () => clearInterval(t);
  }, [reduce]);

  return (
    <div className="max-w-3xl mx-auto">
      {/* The product window, light, to contrast the dark room demo */}
      <div className="rounded-3xl bg-[#f8f9fa] p-3 sm:p-4 ring-1 ring-[#dadce0] shadow-[0_40px_80px_-32px_rgba(32,33,36,0.25)]">

        {/* ---- Sprint rhythm bar ---- */}
        <div className="rounded-2xl bg-white border border-[#dadce0] p-4">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
            <div>
              <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[#1a73e8]">
                Your day · 4 sprints
              </p>
              <p className="font-sans text-[11px] text-[#202124]/55">
                Operator pace, half a day of deep work
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-full bg-white border border-[#dadce0] p-1" aria-hidden="true">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <span
                  key={n}
                  className={`h-7 w-7 flex items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
                    n === 2 ? "bg-[#1a73e8] text-white" : "text-[#202124]/60"
                  }`}
                >
                  {n}
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {SPRINTS.map((s) => {
              const isActive = s.state === "active";
              const isDone = s.state === "done";
              const isPast = isDone;
              const eyebrowCls = isActive
                ? "text-[#ea4335]"
                : isDone
                ? "text-[#1a73e8]"
                : "text-[#1a73e8]";
              const titleCls = isActive
                ? "text-[#ea4335]"
                : isPast
                ? "text-[#202124]/40"
                : "text-[#202124]";
              return (
                <div key={s.id} className="text-left">
                  <p className={`font-sans text-[10px] font-bold tracking-[0.22em] uppercase ${eyebrowCls}`}>
                    Sprint {s.id}{s.nn ? " ·" : ""}
                  </p>
                  <p className={`mt-1.5 font-sans text-sm font-semibold truncate ${titleCls}`}>{s.name}</p>
                  <p className="mt-0.5 font-sans text-[11px] text-[#202124]/55 tabular-nums">
                    {s.time} · {s.count}
                  </p>
                  {isActive && <span className="mt-2 inline-block h-0.5 w-8 bg-[#1a73e8]" />}
                </div>
              );
            })}
          </div>
        </div>

        {/* ---- Active timer takeover ---- */}
        <div className="relative overflow-hidden rounded-2xl bg-white border-2 border-[#ea4335] mt-3 py-8 sm:py-10 px-5 sm:px-8">
          <div className="relative">
            <div className="flex items-center justify-between mb-6">
              <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[#ea4335]">
                Focus · Mic muted
              </p>
              <span className="font-sans text-xs text-[#202124]/40" aria-hidden="true">End sprint early</span>
            </div>

            <h3
              className="text-center text-[#202124] leading-tight mb-7"
              style={{ fontFamily: "Roboto, sans-serif", fontSize: "clamp(1.25rem, 2.4vw, 1.75rem)" }}
            >
              {COMMITMENTS[0]}
            </h3>

            {/* The shared circular ultradian dial, same component the live Focus page uses */}
            <UltradianDial
              remaining={remaining}
              phase="execution"
              executeMin={EXECUTE_MIN}
              recoverMin={RECOVER_MIN}
              dialClassName="w-44 h-44 sm:w-52 sm:h-52"
              countdownTestId="focus-showcase-countdown"
              helper="Mics muted. Notifications off. Heads down, then the green: 15 minutes fully unplugged."
            />
          </div>

          {/* This sprint, the three commitments, #1 in progress */}
          <div className="relative mt-7 pt-5 border-t border-[#dadce0]">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#202124]/45 mb-3">This sprint</p>
            <ul className="space-y-2.5">
              {COMMITMENTS.map((c, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span
                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ${
                      i === 0 ? "bg-[#1a73e8] text-white" : "bg-[#e8eaed] text-[#202124]/50"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className={`text-sm leading-snug ${i === 0 ? "text-[#202124]" : "text-[#202124]/55"}`}>
                    {c}
                  </span>
                  {i === 0 && (
                    <span className="ml-auto shrink-0 text-[10px] font-bold uppercase tracking-wider text-[#ea4335]">
                      Now
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FocusShowcase;
