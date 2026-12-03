import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useSprintRoomChimes } from "../../lib/useSprintRoomChimes";
import UltradianDial from "../UltradianDial";
import { RefreshCw } from "lucide-react";
const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const PersonalClockContext = createContext(null);
export const usePersonalRoomClock = () => useContext(PersonalClockContext);

export function personalRoomTime(clock, now = Date.now()) {
  if (!clock) return null;
  const focusEnd = Date.parse(clock.focus_ends_at);
  const end = Date.parse(clock.ends_at);
  if (!Number.isFinite(focusEnd) || !Number.isFinite(end)) return null;
  const phase = now < focusEnd ? "focus" : now < end ? "recovery" : "ended";
  const seconds = Math.max(0, Math.ceil(((phase === "focus" ? focusEnd : end) - now) / 1000));
  return {
    phase,
    seconds,
    label: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
  };
}

export function PersonalRoomClockProvider({ roomId, ritualToken = "", children }) {
  const [clock, setClock] = useState(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  useSprintRoomChimes(!!clock, clock?.focus_ends_at, clock?.ends_at);
  const token = localStorage.getItem("ultradia-token") || ritualToken;
  const load = useCallback(async (signal) => {
    setError("");
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/room-clock`, {
        method: "POST", credentials: "include", signal,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ room_id: roomId }),
      });
      if (!response.ok) throw new Error("Your timer could not start.");
      const data = await response.json();
      if (!personalRoomTime(data.clock)) throw new Error("Your timer is unavailable.");
      if (!signal?.aborted) { setClock(data.clock); setNow(Date.now()); }
    } catch (err) {
      if (!signal?.aborted) setError(err.message || "Your timer is unavailable.");
    }
  }, [roomId, token]);
  useEffect(() => {
    const controller = new AbortController();
    setClock(null);
    if (roomId && token) load(controller.signal);
    return () => controller.abort();
  }, [load, roomId, token]);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const interval = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  const time = personalRoomTime(clock, now);
  return <PersonalClockContext.Provider value={roomId && token ? { time, clock, error, load } : null}>{children}</PersonalClockContext.Provider>;
}

export default function PersonalRoomTimer({ variant = "full" } = {}) {
  const state = useContext(PersonalClockContext);
  if (!state) return null;
  const { time, clock, error, load } = state;
  if (variant === "compact") {
    return (
      <aside
        className="inline-flex min-h-8 items-center justify-center rounded-full border border-[var(--room-line)] bg-[var(--room-panel)] px-2.5 text-[var(--room-text)]"
        data-testid="personal-room-timer"
        aria-label="Your personal Sprint timer"
      >
        {time ? (
          <div
            data-testid="personal-room-round"
            role="timer"
            aria-label={`${time.phase === "recovery" ? "Recovery" : "Focus"} time remaining`}
            className="flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="text-[10px] font-medium text-[var(--room-secondary)]">
              {time.phase === "recovery" ? "Recovery" : time.phase === "ended" ? "Complete" : "Focus"}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums" data-testid="personal-room-countdown">
              {time.label}
            </span>
          </div>
        ) : error ? (
          <div className="flex items-center gap-1.5" role="alert" title={error}>
            <span className="text-[10px] text-[var(--room-secondary)]">Timer unavailable</span>
            <button
              type="button"
              onClick={() => load()}
              className="inline-flex h-8 w-8 min-h-8 min-w-8 items-center justify-center rounded-full text-[var(--room-text)] hover:bg-[var(--room-panel-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--room-accent)]"
              aria-label="Retry personal timer"
              title="Retry personal timer"
            >
              <RefreshCw size={13} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <span className="text-[10px] text-[var(--room-secondary)]">Starting timer</span>
        )}
      </aside>
    );
  }
  return (
    <aside className="border-b border-[var(--line)] bg-[var(--surface)] px-3 py-3 text-[var(--ink)]" data-testid="personal-room-timer" aria-label="Your personal Sprint timer">
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
        {time ? (
          <div data-testid="personal-room-round" role="timer" aria-label={`${time.phase === "recovery" ? "Recovery" : "Focus"} time remaining`} className="flex items-center gap-3">
            <UltradianDial
              remaining={time.seconds}
              phase={time.phase === "recovery" ? "recovery" : "execution"}
              executeMin={Number(clock.focus_minutes) || 75}
              recoverMin={15}
              dialClassName="h-20 w-20"
              showLegend={false}
              label={time.phase === "recovery" ? "recover" : time.phase === "ended" ? "complete" : "focus"}
              countdownTestId="personal-room-countdown"
            />
            <div>
              <p className={`text-xs font-semibold ${time.phase === "recovery" ? "text-[var(--recovery)]" : "text-[var(--app-action)]"}`}>
                {time.phase === "recovery" ? "Your recovery" : time.phase === "ended" ? "Sprint complete" : "Your Sprint"}
              </p>
              <p className="mt-1 text-xs text-[var(--ink-2)]">
                {time.phase === "recovery" ? "The focus round is complete." : `${clock.focus_minutes} minutes from your arrival`}
              </p>
            </div>
          </div>
        ) : !error ? <p className="text-xs text-[var(--ink-2)]">Starting your timer…</p> : null}
        {error && <p role="alert" className="text-xs">{error} <button type="button" onClick={() => load()} className="underline">Retry</button></p>}
      </div>
    </aside>
  );
}
