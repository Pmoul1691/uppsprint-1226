import React, { useEffect, useMemo, useState } from "react";
import { Check, Pause, Users } from "lucide-react";

import "./_group.css";

const FOCUS_SECONDS = 75 * 60;
const RECOVERY_SECONDS = 15 * 60;
const INITIAL_FOCUS_REMAINING = 43 * 60 + 27;
const CYCLE_SECONDS = FOCUS_SECONDS + RECOVERY_SECONDS;
const EXECUTION_DEGREES = (FOCUS_SECONDS / CYCLE_SECONDS) * 360;

const formatTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
};

function TimerPreview() {
  const [timer, setTimer] = useState({
    phase: "focus",
    secondsLeft: INITIAL_FOCUS_REMAINING,
  });
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;

    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotionPreference = () => setReduceMotion(mediaQuery.matches);
    updateMotionPreference();
    mediaQuery.addEventListener?.("change", updateMotionPreference);

    return () => mediaQuery.removeEventListener?.("change", updateMotionPreference);
  }, []);

  useEffect(() => {
    if (reduceMotion) return undefined;

    const interval = window.setInterval(() => {
      setTimer((current) => {
        if (current.secondsLeft > 0) {
          return { ...current, secondsLeft: current.secondsLeft - 1 };
        }

        return current.phase === "focus"
          ? { phase: "recovery", secondsLeft: RECOVERY_SECONDS }
          : { phase: "focus", secondsLeft: FOCUS_SECONDS };
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [reduceMotion]);

  const { phase, secondsLeft } = timer;
  const phaseLabel = phase === "focus" ? "FOCUS · MIC MUTED" : "RECOVERY · RESET";
  const elapsedSeconds =
    phase === "focus"
      ? FOCUS_SECONDS - secondsLeft
      : FOCUS_SECONDS + (RECOVERY_SECONDS - secondsLeft);
  const markerAngle = Math.min(360, Math.max(0, (elapsedSeconds / CYCLE_SECONDS) * 360));
  const statusText = useMemo(
    () => (phase === "focus" ? "Left in sprint" : "Recovery remaining"),
    [phase],
  );

  return (
    <div
      className="um-timer relative overflow-hidden rounded-[1.75rem] bg-[var(--marketing-card)] px-5 py-6 sm:px-8 sm:py-8"
      role="timer"
      aria-label={`${formatTime(secondsLeft)} ${phase === "focus" ? "focus" : "recovery"} remaining`}
    >
      <div className="flex items-center justify-between gap-4">
        <p className="text-[10px] font-bold tracking-[0.2em] text-[color:var(--marketing-crimson)]">{phaseLabel}</p>
        <span className="text-xs text-[color:var(--text-secondary)]">End sprint early</span>
      </div>

      <p className="mt-6 text-center text-xl font-semibold tracking-[-0.02em] text-[color:var(--text-primary)] sm:text-2xl">
        Prepare the pricing report
      </p>

      <div className="mx-auto mt-7 flex w-full max-w-[250px] justify-center">
        <div
          className="relative aspect-square w-full rounded-full p-[9px] shadow-[0_0_0_5px_rgba(111,150,152,0.1)]"
          style={{
            background: `conic-gradient(var(--marketing-crimson) 0deg ${EXECUTION_DEGREES}deg, var(--warm-complete) ${EXECUTION_DEGREES}deg 360deg)`,
          }}
        >
          <div
            className={`pointer-events-none absolute inset-0 ${
              reduceMotion ? "" : "transition-transform duration-700 ease-linear"
            }`}
            style={{ transform: `rotate(${markerAngle}deg)` }}
            aria-hidden="true"
          >
            <span className="absolute left-1/2 top-[-5px] flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full border-2 border-[var(--marketing-card)] bg-[var(--marketing-crimson)] shadow-[0_2px_6px_rgba(36,50,58,0.25)]">
              <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
            </span>
          </div>
          <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-[var(--marketing-card)]">
            <span className="um-mono text-5xl font-medium tracking-[-0.06em] text-[color:var(--text-primary)] sm:text-6xl">
              {formatTime(secondsLeft)}
            </span>
            <span className="mt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[color:var(--text-secondary)]">{statusText}</span>
          </div>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-center gap-5 text-xs text-[color:var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[color:var(--marketing-crimson)]" />
          Execute · 75 min
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--section-tint)] px-2 py-1 font-semibold text-[color:var(--text-primary)]">
          <span className="h-2.5 w-2.5 rounded-full bg-[color:var(--warm-complete)]" />
          Recover · 15 min
        </span>
      </div>

      <p className="mt-5 text-center text-sm text-[color:var(--text-secondary)]">Mics muted. Notifications off. Heads down.</p>

      <div className="mt-6 flex items-center justify-center gap-3">
        <span className="inline-flex items-center gap-2 rounded-full border border-[color:var(--border-light)] px-4 py-2 text-sm text-[color:var(--text-secondary)]">
          <Pause size={14} aria-hidden="true" /> Pause
        </span>
        <span className="inline-flex items-center gap-2 rounded-full bg-[color:var(--accent)] px-5 py-2 text-sm font-semibold text-[color:var(--action-text)]">
          <Check size={14} aria-hidden="true" /> Done. What&apos;s next
        </span>
      </div>

      <div className="mt-6 flex items-center justify-center gap-2 text-xs font-semibold text-[color:var(--accent)]">
        <Users size={14} aria-hidden="true" />
        Add a room to this sprint
      </div>
    </div>
  );
}

export function MergedMethodTimer() {
  return (
    <main className="um-merged-root min-h-screen px-6 py-12 sm:px-10 sm:py-16">
      <section className="mx-auto grid max-w-6xl items-center gap-12 border-b border-[#c4d6d9] pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.72fr)] lg:gap-20">
        <div className="max-w-3xl">
          <p className="mb-5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#ae4f56]">The Ultradian Method©</p>
          <h1 className="um-display max-w-3xl text-5xl leading-[0.94] text-[#24323a] sm:text-7xl">
            Focus in cycles. Recover before you return.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-[1.65] text-[#53666d] sm:text-xl">
            Give one Commitment 30 to 90 minutes of focus, then recover for 10 to 30 minutes. The timer protects the work. The break protects what comes next.
          </p>
          <p className="mt-4 max-w-2xl text-base leading-[1.7] text-[#53666d]">
            Built on the brain&apos;s roughly 90-minute Basic Rest-Activity Cycle.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-7 gap-y-3">
            <span className="font-semibold text-[#ae4f56]">Read the science →</span>
            <span className="text-sm text-[#53666d]">One Commitment. One clear start.</span>
          </div>
          <div className="mt-10 grid max-w-xl grid-cols-3 gap-3 border-t border-[#c4d6d9] pt-5">
            {[
              { value: "30 to 90", label: "minutes of focus" },
              { value: "10 to 30", label: "minutes of recovery" },
              { value: "Up to 6", label: "sprints daily" },
            ].map((stat) => (
              <div key={stat.label}>
                <p className="text-xl font-semibold tracking-[-0.03em] text-[#24323a] sm:text-2xl">{stat.value}</p>
                <p className="mt-1 text-xs font-medium uppercase tracking-[0.12em] text-[#53666d]">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>

        <figure className="mx-auto w-full max-w-[390px]">
          <div className="mb-3 flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#53666d]">
            <span className="inline-flex items-center gap-2 text-[#ae4f56]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#ae4f56]" />
              Live Sprint
            </span>
            <span>Focus → recover</span>
          </div>
          <div className="overflow-hidden rounded-[1.75rem] border border-[#c4d6d9] bg-[#f8fbfb] shadow-[0_18px_36px_-22px_rgba(36,50,58,0.35)]">
            <TimerPreview />
          </div>
          <figcaption className="mt-4 text-center text-sm text-[#53666d]">A clear start. A real stop.</figcaption>
        </figure>
      </section>
    </main>
  );
}

export default MergedMethodTimer;