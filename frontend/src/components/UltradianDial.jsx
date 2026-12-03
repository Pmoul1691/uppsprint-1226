import React from "react";

/* ============================================================
 * UltradianDial, the ONE canonical circular ultradian timer.
 *
 * A single ring split into an accent execution arc (e.g. 75 min) and a
 * recovery arc (e.g. 15 min), with a surface knob marking the live
 * position around the 90-minute cycle and a center readout of the time
 * left in the current phase.
 *
 * Used by both the app (live focus page, ActiveTimerCard) and the
 * marketing site (FocusShowcase, the landing "The Method" card, and
 * MethodPage) so the timer looks identical everywhere and never drifts.
 *
 * Pure presentational and SSG-safe: props in -> SVG out, no Date /
 * Math.random in render, so the prerender and first client paint agree.
 * ============================================================ */

const EXEC = "var(--app-action, #AE4F56)";
const REST = "var(--recovery, #3E9A64)";

// Ring geometry (SVG units).
const R = 52;
const CX = 60;
const CY = 60;
const CIRC = 2 * Math.PI * R;

const mmss = (s) => {
  const v = Math.max(0, Math.floor(Number(s) || 0));
  return `${String(Math.floor(v / 60))}:${String(v % 60).padStart(2, "0")}`;
};

const UltradianDial = ({
  remaining,                 // seconds left in the CURRENT phase
  phase = "execution",       // 'execution' | 'recovery'
  executeMin = 75,
  recoverMin = 15,
  dialClassName = "w-44 h-44 sm:w-52 sm:h-52",
  label,                     // center sublabel; defaults phase-aware
  helper,                    // optional helper line under the legend
  showLegend = true,
  countdownTestId,
  className = "",
  execColor = EXEC,          // optional focus-arc colour; defaults to shared accent
}) => {
  const execMin = Number(executeMin) || 75;
  const recMin = Number(recoverMin) || 15;
  const cycleMin = execMin + recMin;
  const cycleSecs = cycleMin * 60;

  const redLen = (CIRC * execMin) / cycleMin;
  const greenLen = CIRC - redLen;

  const inRecovery = phase === "recovery";
  const rem = Math.max(0, Number(remaining) || 0);

  // Elapsed within the whole cycle (execution then recovery) -> knob position.
  const elapsed = inRecovery
    ? execMin * 60 + (recMin * 60 - rem)
    : execMin * 60 - rem;
  const frac = Math.min(1, Math.max(0, elapsed / cycleSecs));
  const ang = frac * 2 * Math.PI - Math.PI / 2;
  const knobX = CX + R * Math.cos(ang);
  const knobY = CY + R * Math.sin(ang);

  const sublabel = label || (inRecovery ? "left in break" : "left in Sprint");

  return (
    <div className={`flex flex-col items-center justify-center ${className}`}>
      <div className={`relative [container-type:inline-size] ${dialClassName}`}>
        <svg viewBox="0 0 120 120" className="w-full h-full" aria-hidden="true">
          {/* execution arc */}
          <circle
            cx={CX}
            cy={CY}
            r={R}
            fill="none"
            stroke={execColor}
            strokeWidth="10"
            strokeLinecap="butt"
            strokeDasharray={`${redLen} ${CIRC - redLen}`}
            strokeDashoffset="0"
            transform={`rotate(-90 ${CX} ${CY})`}
          />
          {/* recovery arc (green) */}
          <circle
            cx={CX}
            cy={CY}
            r={R}
            fill="none"
            stroke={REST}
            strokeWidth="10"
            strokeLinecap="butt"
            strokeDasharray={`${greenLen} ${CIRC - greenLen}`}
            strokeDashoffset={`${-redLen}`}
            transform={`rotate(-90 ${CX} ${CY})`}
          />
          {/* live position knob */}
          <circle
            cx={knobX}
            cy={knobY}
            r="6.5"
            fill="var(--surface, #FFFFFF)"
            stroke={inRecovery ? REST : execColor}
            strokeWidth="3.5"
          />
        </svg>
        {/* center readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className="font-heading font-medium tabular-nums tracking-tighter leading-none text-[var(--ink)]"
            style={{ fontSize: "clamp(1rem, 26cqi, 4.5rem)", fontVariantNumeric: "tabular-nums" }}
            data-testid={countdownTestId}
          >
            {mmss(rem)}
          </span>
          <span
            className="mt-1.5 w-[60%] max-w-[60%] text-center font-sans text-xs font-medium leading-tight tracking-[0.02em] text-[var(--ink-2)] [overflow-wrap:anywhere]"
            style={{ fontSize: "clamp(0.5rem, 5.5cqi, 0.72rem)" }}
            data-testid="ultradian-dial-label"
          >
            {sublabel}
          </span>
        </div>
      </div>

      {showLegend && (
        <div className="mt-5 flex items-center justify-center gap-5 text-[11px] sm:text-xs">
          <span className="inline-flex items-center gap-1.5 text-[var(--ink-2)]">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: execColor }} />
            Execute · {execMin} min
          </span>
          <span className="inline-flex items-center gap-1.5 text-[var(--ink-2)]">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: REST }} />
            Recover · {recMin} min
          </span>
        </div>
      )}

      {helper && (
        <p className="mt-4 text-center font-sans text-sm text-[var(--ink-2)] max-w-md">
          {helper}
        </p>
      )}
    </div>
  );
};

export default UltradianDial;
