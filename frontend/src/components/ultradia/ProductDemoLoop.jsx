import React, { useState, useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Mic, MicOff, Timer, CheckCircle2, Users, ThumbsUp, PhoneOff } from "lucide-react";

/**
 * ProductDemoLoop — a silent, auto-looping "see it in action" demo of a live
 * Upsprint Sprint Room, built entirely in code (no video file, no audio, no
 * controls, no interactivity).
 *
 * The demo mirrors the room tile: each person's tile shows their commitments
 * checklist, progress, and completion state. The shared timer ticks down, the
 * active speaker cycles around the grid, and "You" close the last open
 * commitment during the loop.
 *
 * Hydration-safe: every initial value is deterministic, so the prerendered
 * marketing island and client hydration agree. Motion and ticking start only
 * after mount via effects, and prefers-reduced-motion renders a static frame.
 */

const MATES = [
  {
    id: "p1",
    initials: "JM",
    micOn: true,
    commitments: ["Outline the Q3 sales deck", "Draft the cover email", "Book the review call"],
    completed: ["Book the review call"],
  },
  {
    id: "p2",
    initials: "RA",
    micOn: false,
    commitments: ["Clear the inbox to zero", "Reply to 3 priority threads"],
    completed: [],
  },
  {
    id: "p3",
    initials: "SP",
    micOn: true,
    commitments: ["Edit chapter three", "Fix the timeline notes"],
    completed: ["Fix the timeline notes"],
  },
  {
    id: "you",
    initials: "Y",
    micOn: true,
    isYou: true,
    commitments: ["Send the signed proposal", "Update the CRM", "Block tomorrow's focus"],
    completed: ["Update the CRM", "Block tomorrow's focus"],
  },
];

const LOOP = 24;
const TICK_MS = 700;
const TIMER_START = 74 * 60 + 32;
const TIMER_FLOOR = 71 * 60 + 30;
const DONE_AT = 18;

const Bars = ({ reduce }) => (
  <div className="absolute top-2.5 left-2.5 flex items-end gap-[3px] h-4" aria-hidden="true">
    {[0, 1, 2].map((i) => (
      <motion.span
        key={i}
        className="w-[3px] rounded-full"
        style={{ backgroundColor: "var(--app-action)", ...(reduce ? { height: ["55%", "100%", "70%"][i] } : {}) }}
        animate={reduce ? undefined : { height: ["28%", "100%", "45%", "85%", "30%"] }}
        transition={reduce ? undefined : { duration: 0.9, repeat: Infinity, ease: "easeInOut", delay: i * 0.13 }}
      />
    ))}
  </div>
);

const Tile = ({ p, isActive, done, reduce }) => {
  const nextTask = p.commitments.find((c) => !p.completed.includes(c));
  const completed = p.isYou && done && nextTask ? [...p.completed, nextTask] : p.completed;
  const total = p.commitments.length;
  const doneCount = p.commitments.filter((c) => completed.includes(c)).length;
  const allDone = total > 0 && doneCount === total;
  const eyebrow = allDone ? "Done" : p.isYou ? "You · working on" : "Working on";
  const showReaction = p.isYou && done;

  return (
    <motion.div
      className={`relative flex flex-col rounded-xl bg-[color-mix(in_srgb,var(--bg-dark-card)_80%,black)] overflow-hidden ${
        p.isYou ? "ring-1 ring-[var(--line-strong)]" : ""
      }`}
      animate={{
        boxShadow: isActive
          ? "0 0 0 2px var(--app-action), 0 10px 30px -12px color-mix(in srgb, var(--app-action) 50%, transparent)"
          : "0 0 0 0px transparent",
      }}
      transition={{ duration: reduce ? 0 : 0.4, ease: "easeOut" }}
    >
      <div className="relative h-[80px] sm:h-[104px] shrink-0 flex items-center justify-center">
        {isActive && <Bars reduce={reduce} />}

        {p.micOn ? (
          <Mic size={14} className="absolute top-2.5 right-2.5 text-white/70" />
        ) : (
          <span className="absolute top-2.5 right-2.5 flex items-center justify-center w-[18px] h-[18px] rounded-full bg-[var(--bg-dark-card)] ring-1 ring-white/15">
            <MicOff size={11} className="text-white" />
          </span>
        )}

        {showReaction && (
          <motion.span
            key="react"
            className="absolute top-8 right-3 flex items-center justify-center w-7 h-7 rounded-full bg-[var(--recovery)] text-[var(--app-on-action)] shadow-lg"
            initial={{ opacity: 0, y: 8, scale: 0.6 }}
            animate={{ opacity: [0, 1, 1, 0], y: [8, -10, -22, -36], scale: [0.6, 1, 1, 0.9] }}
            transition={{ duration: 1.8, ease: "easeOut", times: [0, 0.2, 0.7, 1] }}
          >
            <ThumbsUp size={14} />
          </motion.span>
        )}

        <motion.span
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full border border-white/20 bg-[color-mix(in_srgb,var(--bg-dark-card)_70%,white)] flex items-center justify-center text-white text-base sm:text-lg font-medium"
          animate={{ scale: isActive && !reduce ? 1.06 : 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 18 }}
        >
          {p.initials}
        </motion.span>
      </div>

      <div className="flex-1 bg-gradient-to-t from-black/95 via-black/85 to-black/60 px-3 pt-2.5 pb-2.5 text-left">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-white/60">
            {allDone && <CheckCircle2 size={11} className="text-[var(--recovery)] shrink-0" />}
            {eyebrow}
          </span>
          <span
            className={`shrink-0 text-[11px] tabular-nums font-medium transition-colors duration-300 ${
              allDone ? "text-[var(--recovery)]" : "text-white/55"
            }`}
          >
            {doneCount}/{total}
          </span>
        </div>

        <div className="mt-1 h-1 rounded-full bg-white/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${allDone ? "bg-[var(--recovery)]" : ""}`}
            style={{ width: `${total ? (doneCount / total) * 100 : 0}%`, ...(allDone ? {} : { backgroundColor: "var(--app-action)" }) }}
          />
        </div>

        <ul className="mt-1.5 space-y-0.5">
          {p.commitments.map((c, i) => {
            const cdone = completed.includes(c);
            return (
              <li
                key={i}
                className={`text-[11px] leading-tight flex items-center gap-1 transition-colors duration-300 ${
                  cdone ? "text-white/45 line-through" : "text-white/85"
                }`}
              >
                {cdone ? (
                  <CheckCircle2 size={11} className="shrink-0 text-[var(--recovery)]" />
                ) : (
                  <span className="shrink-0 text-white/40">·</span>
                )}
                <span className="truncate">{c}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </motion.div>
  );
};

/**
 * Props preserve the Room preview's content and pacing across placements.
 *   mates      tiles to show (each: id, initials, micOn, commitments, completed)
 *   timerText  fixed timer reading (no ticking), e.g. "52:10"
 *   timerLabel text after the timer
 *   header     optional bar above the tiles (e.g. partner logo + room name)
 *   showChips  the three explainer chips under the Room
 */
const ProductDemoLoop = ({
  mates = MATES,
  timerText = null,
  timerLabel = "Deep Work",
  header = null,
  showChips = true,
  className = "max-w-3xl mx-auto",
} = {}) => {
  const [tick, setTick] = useState(0);
  const [secs, setSecs] = useState(TIMER_START);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (reduce) return undefined;
    const id = setInterval(() => setTick((t) => (t + 1) % LOOP), TICK_MS);
    return () => clearInterval(id);
  }, [reduce]);

  useEffect(() => {
    if (reduce || timerText) return undefined;
    const id = setInterval(() => setSecs((s) => (s <= TIMER_FLOOR ? TIMER_START : s - 1)), 1000);
    return () => clearInterval(id);
  }, [reduce, timerText]);

  const activeIdx = Math.floor(tick / 6) % mates.length;
  const youDone = tick >= DONE_AT;
  const mmss = timerText || `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;

  const chips = [
    { icon: Timer, label: "Up to 75 minutes focus, 15 minutes recovery", on: true },
    { icon: Users, label: "Everyone's commitments, in the open", on: !youDone },
    { icon: CheckCircle2, label: "Commitments close in real time", on: youDone },
  ];

  return (
    <div className={className} data-testid="product-demo-loop">
      <div className="rounded-3xl bg-[var(--bg-dark-card)] p-3 sm:p-4 ring-1 ring-white/10 shadow-[0_40px_80px_-32px_rgba(0,0,0,0.7)]">
        <div className="rounded-2xl bg-[var(--bg-dark-card)] p-2">
          {header}
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            {mates.map((p, i) => (
              <Tile
                key={p.id}
                p={p}
                isActive={i === activeIdx}
                done={youDone}
                reduce={reduce}
              />
            ))}
          </div>

          <div className="flex items-center justify-between mt-3 px-1">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[color-mix(in_srgb,var(--bg-dark-card)_80%,black)] text-white">
              <Timer size={15} className="text-[var(--app-action)]" />
              <span className="text-sm font-medium tabular-nums" data-testid="product-demo-timer">{mmss}</span>
              <span className={`text-xs text-white/60 ${timerText ? "inline" : "hidden sm:inline"}`}>· {timerLabel}</span>
            </div>
            <div className="flex items-center gap-2">
              {[Mic, Users].map((Icon, idx) => (
                <span
                  key={idx}
                  className="w-9 h-9 rounded-full bg-[color-mix(in_srgb,var(--bg-dark-card)_80%,black)] hidden sm:flex items-center justify-center text-white/90"
                >
                  <Icon size={16} />
                </span>
              ))}
              <span className="w-9 h-9 rounded-full bg-[var(--error)] flex items-center justify-center text-[var(--app-on-action)]">
                <PhoneOff size={16} />
              </span>
            </div>
          </div>
        </div>
      </div>

      {showChips && <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {chips.map(({ icon: Icon, label, on }, index) => (
          <div
            key={label}
            className={`flex items-center gap-2.5 rounded-2xl px-4 py-3 ring-1 transition-all duration-500 ${index === 0
              ? on ? "bg-[var(--accent-wash)] ring-[var(--app-action)]/40 text-[var(--ink)]" : "bg-[var(--section-tint)] ring-[var(--line)] text-[var(--ink-3)]"
              : index === 2 && on ? "bg-[var(--recovery-wash)] ring-[var(--recovery)]/40 text-[var(--recovery-text)]"
              : on ? "bg-[var(--section-tint)] ring-[var(--line)] text-[var(--ink-2)]" : "bg-[var(--section-tint)] ring-[var(--line)] text-[var(--ink-3)]"
            }`}
          >
            <Icon size={18} className={index === 0 && on ? "text-[var(--app-action)]" : index === 2 && on ? "text-[var(--recovery-text)]" : on ? "text-[var(--ink-2)]" : "text-[var(--ink-3)]"} />
            <span className="text-sm font-medium leading-snug">{label}</span>
          </div>
        ))}
      </div>}
    </div>
  );
};

export default ProductDemoLoop;