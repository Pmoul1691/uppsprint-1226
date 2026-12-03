import React, { useEffect, useMemo, useState } from "react";
import { Check, Pause, Users } from "lucide-react";

const FOCUS_SECONDS = 75 * 60;
const RECOVERY_SECONDS = 15 * 60;
const INITIAL_FOCUS_REMAINING = 43 * 60 + 27;
const CYCLE_SECONDS = FOCUS_SECONDS + RECOVERY_SECONDS;
const EXECUTION_DEGREES = (FOCUS_SECONDS / CYCLE_SECONDS) * 360;

const formatTime = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
};

/**
 * A live, deterministic marketing preview of the focus timer.
 * The initial render is fixed for SSG/hydration; the clock starts after mount.
 */
const LiveTimerMockup = () => {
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
    () => (phase === "focus" ? "Left in Sprint" : "Recovery remaining"),
    [phase],
  );

  return (
    <div
      className="relative overflow-hidden rounded-[1.75rem] border border-[color:var(--border-light)] bg-[var(--surface)] px-5 py-6 shadow-[var(--shadow-md)] sm:px-8 sm:py-8"
      data-testid="live-timer-mockup"
      role="timer"
      aria-label={`${formatTime(secondsLeft)} ${phase === "focus" ? "focus" : "recovery"} remaining`}
    >
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs font-bold tracking-[0.12em] text-[color:var(--app-action)]">
          {phaseLabel}
        </p>
        <span className="text-[13px] text-[color:var(--text-secondary)]">End early</span>
      </div>

      <p className="mt-6 text-center font-heading text-xl font-semibold tracking-[-0.02em] text-[color:var(--text-primary)] sm:text-2xl">
        Call back 5 expired listings
      </p>

      <div className="mx-auto mt-7 flex w-full max-w-[250px] justify-center">
        <div
          className="relative aspect-square w-full rounded-full p-[9px] shadow-[var(--shadow-sm)] transition-[background,box-shadow] duration-700"
          style={{
            background: `conic-gradient(var(--app-action) 0deg ${EXECUTION_DEGREES}deg, var(--recovery) ${EXECUTION_DEGREES}deg 360deg)`,
          }}
        >
          <div
            className={`pointer-events-none absolute inset-0 ${
              reduceMotion ? "" : "transition-transform duration-700 ease-linear"
            }`}
            style={{ transform: `rotate(${markerAngle}deg)` }}
            aria-hidden="true"
          >
            <span
              className="absolute left-1/2 top-[-5px] flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--app-action)] shadow-[var(--shadow-sm)]"
              data-testid="live-timer-marker"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
            </span>
          </div>
          <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-[var(--surface)]">
            <span
              className="font-heading tabular-nums text-5xl font-medium tracking-[-0.03em] text-[color:var(--text-primary)] sm:text-6xl"
              data-testid="live-timer-value"
            >
              {formatTime(secondsLeft)}
            </span>
            <span className="mt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[color:var(--text-secondary)]">
              {statusText}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-center gap-5 text-xs text-[color:var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[color:var(--app-action)]" />
          Execute · 75 min
        </span>
        <span
          className="inline-flex items-center gap-1.5 rounded-full bg-[color:var(--section-tint)] px-2 py-1 font-semibold text-[color:var(--text-primary)] ring-1 ring-[color:var(--recovery)]/35"
          data-testid="live-timer-recovery-legend"
        >
          <span className="h-2.5 w-2.5 rounded-full bg-[color:var(--recovery)]" />
          Recover · 15 min
        </span>
      </div>

      <p className="mt-5 text-center text-sm text-[color:var(--text-secondary)]">
        Mics muted. Notifications off. Heads down.
      </p>

      <div className="mt-6 flex items-center justify-center gap-3">
        <span className="inline-flex items-center gap-2 rounded-full border border-[color:var(--border-light)] px-4 py-2 text-sm font-semibold text-[color:var(--text-primary)]">
          <Pause size={14} aria-hidden="true" /> Pause
        </span>
        <span className="inline-flex items-center gap-2 rounded-full bg-[color:var(--app-action)] px-5 py-2 text-sm font-semibold text-[var(--app-on-action)]">
          <Check size={14} aria-hidden="true" /> Done. What&apos;s next
        </span>
      </div>

      <div className="mt-6 flex items-center justify-center gap-2 text-xs font-semibold text-[color:var(--app-action)]">
        <Users size={14} aria-hidden="true" />
        Add a room to this sprint
      </div>
    </div>
  );
};

export default LiveTimerMockup;