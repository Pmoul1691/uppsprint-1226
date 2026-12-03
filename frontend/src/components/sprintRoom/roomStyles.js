import { useEffect, useRef, useState } from "react";

/* ------------------------ Live-room presentational kit ------------------------
 * Pure styling tokens + small timing helpers for shared live-room chrome.
 * Kept separate from roomShared.jsx (which holds LiveKit/data helpers). Every
 * class here is a STATIC string literal so Tailwind's content scan keeps it,
 * never build these class names dynamically. */

// Round icon control button (record / reactions / hand / view / people / chat /
// settings) used in the bottom control bar.
export const CONTROL_BTN =
  "inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] transition-colors hover:bg-[var(--section-tint)]";
export const CONTROL_BTN_ACTIVE =
  "inline-flex h-11 w-11 items-center justify-center rounded-full border border-app-action bg-app-action text-[var(--app-on-action)] transition-colors";

// Labeled pill (mic / camera / break / commitments / share). ON = filled accent.
export const CONTROL_PILL_BASE =
  "inline-flex items-center gap-2 rounded-full px-4 h-11 font-sans text-xs font-semibold tracking-wide transition-colors";
export const CONTROL_PILL_ON = "bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover";
export const CONTROL_PILL_OFF =
  "border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--section-tint)]";

/* Per-phase visual language. Focus is a CALM blue (deep work, not an alarm),
 * Break is green (talk freely / social), Open/Warmup are blue, Closed is muted.
 * `bar` colors the phase progress bar and `hasTimer` gates the countdown. */
export const phaseVisuals = (phase) => {
  switch (phase) {
    case "focus":
      return {
        key: "focus",
        label: "Focus",
        sub: "Heads down",
        chip: "bg-[var(--accent-wash)] text-[var(--app-action)] ring-1 ring-[var(--app-action)]/20",
        dot: "bg-app-action",
        bar: "bg-app-action",
        glow: "transparent",
        breathe: false,
        hasTimer: true,
      };
    case "break":
      return {
        key: "break",
        label: "Break",
        sub: "Talk freely",
        chip: "bg-[var(--recovery-wash)] text-[var(--recovery-text)] ring-1 ring-[var(--recovery)]/20",
        dot: "bg-[var(--recovery)]",
        bar: "bg-[var(--recovery)]",
        glow: "transparent",
        breathe: false,
        hasTimer: true,
      };
    case "open":
      return {
        key: "open",
        label: "Open room",
        sub: "Focus freely",
        chip: "bg-[var(--accent-wash)] text-[var(--app-action)] ring-1 ring-[var(--app-action)]/20",
        dot: "bg-app-action",
        bar: "bg-app-action",
        glow: "transparent",
        breathe: false,
        hasTimer: false,
      };
    case "pre":
      return {
        key: "pre",
        label: "Warmup",
        sub: "Starting soon",
        chip: "bg-[var(--section-tint)] text-[var(--ink-2)] ring-1 ring-[var(--border-light)]",
        dot: "bg-[var(--ink-3)]",
        bar: "bg-[var(--ink-3)]",
        glow: "transparent",
        breathe: false,
        hasTimer: false,
      };
    default:
      return {
        key: "closed",
        label: "Closed",
        sub: "",
        chip: "bg-[var(--section-tint)] text-[var(--ink-3)] ring-1 ring-[var(--border-light)]",
        dot: "bg-[var(--ink-3)]",
        bar: "bg-[var(--border-light)]",
        glow: "transparent",
        breathe: false,
        hasTimer: false,
      };
  }
};

const fmt = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
};

/* Countdown + drain progress for the current phase. Captures the remaining time
 * the FIRST time it sees a given end timestamp as the "total", so the bar drains
 * full→empty over the phase for anyone present at its start (and from whatever's
 * left for a late joiner). Returns { label: "M:SS" | null, pct: 0-100, remaining }. */
export const usePhaseProgress = (endIso) => {
  const [now, setNow] = useState(() => Date.now());
  const keyRef = useRef(null);
  const totalRef = useRef(1);
  useEffect(() => {
    if (!endIso) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endIso]);
  if (!endIso) return { label: null, pct: 0, remaining: 0 };
  const end = new Date(endIso).getTime();
  if (Number.isNaN(end)) return { label: null, pct: 0, remaining: 0 };
  const remaining = Math.max(0, end - now);
  // Reset the captured total whenever the phase end changes (new phase).
  if (keyRef.current !== endIso) {
    keyRef.current = endIso;
    totalRef.current = Math.max(1000, remaining);
  }
  const pct = Math.min(100, Math.max(0, (remaining / totalRef.current) * 100));
  return { label: fmt(remaining), pct, remaining };
};
