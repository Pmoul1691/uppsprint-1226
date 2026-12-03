import React, { useState, useEffect, useRef, useCallback } from "react";

/* ============================================================
 * HeroLivePeek, an always-visible, privacy-safe proof strip for the
 * landing hero. Backs the hero claim ("a live coworking room that's
 * already running") with the REAL synced rhythm: it fetches the public,
 * unauthenticated /api/live-rooms/peek (sanitized aggregate snapshot)
 * and shows each always-on room with its current Ultradian phase, a live
 * ticking countdown to the next phase change (driven by the real global
 * clock, so it stays honest even at zero occupancy) and a headcount when
 * anyone is present.
 *
 * Shows NO video, names, faces, or commitments, only aggregate, non-
 * identifying fields. Clicking opens the fuller WatchSprintPeek modal.
 *
 * SSG-safe: the first (pre-hydration) render is a deterministic skeleton
 * so the prerendered marketing island and the first client paint match;
 * all Date/fetch use happens inside effects.
 * ============================================================ */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const EXEC = "#EA4335"; // focus / execution
const REST = "#0F9D58"; // break / recovery
const OPEN = "#1A73E8"; // freeform / always open

const mmss = (s) => {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, "0")}`;
};

const phaseColor = (phase) => {
  if (phase === "focus") return EXEC;
  if (phase === "break") return REST;
  return OPEN;
};

const remainingFor = (room, nowMs) => {
  const endIso =
    room.phase === "focus"
      ? room.focus_ends_at
      : room.phase === "break"
      ? room.break_ends_at
      : null;
  if (!endIso) return null;
  const end = new Date(endIso).getTime();
  if (Number.isNaN(end)) return null;
  return Math.max(0, Math.round((end - nowMs) / 1000));
};

const HeroLivePeek = ({ onOpen }) => {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState("loading"); // loading | ok | error
  const [nowMs, setNowMs] = useState(0);
  const mountedRef = useRef(false);

  const load = useCallback(() => {
    fetch(`${API_URL}/api/live-rooms/peek`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => {
        if (!mountedRef.current) return;
        setData(d);
        setStatus("ok");
      })
      .catch(() => {
        if (mountedRef.current) setStatus((s) => (s === "ok" ? "ok" : "error"));
      });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    setNowMs(Date.now());
    load();
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    const refetch = setInterval(load, 20000);
    return () => {
      mountedRef.current = false;
      clearInterval(tick);
      clearInterval(refetch);
    };
  }, [load]);

  // Refetch the instant the soonest phase boundary passes, so the labels
  // and timers never sit stale (all rhythm rooms flip on one global clock).
  useEffect(() => {
    if (!data) return undefined;
    const ends = (data.rooms || [])
      .map((r) =>
        r.phase === "focus"
          ? r.focus_ends_at
          : r.phase === "break"
          ? r.break_ends_at
          : null
      )
      .map((iso) => (iso ? new Date(iso).getTime() : NaN))
      .filter((t) => !Number.isNaN(t));
    if (ends.length === 0) return undefined;
    const delay = Math.max(0, Math.min(...ends) - Date.now()) + 1200;
    const id = setTimeout(load, delay);
    return () => clearTimeout(id);
  }, [data, load]);

  const rooms = (data && data.rooms) || [];
  const totalLive = data ? data.total_live : 0;

  // Pre-hydration / first load: deterministic placeholder (matches prerender).
  if (status === "loading" && !data) {
    return (
      <div
        className="mb-10 mx-auto h-8 w-72 max-w-full animate-pulse rounded-full bg-[#F1F3F4]"
        aria-hidden="true"
      />
    );
  }

  // No rooms reachable: a static, always-true honest line (no false promise).
  if (rooms.length === 0) {
    return (
      <p className="mb-10 text-sm text-[#5F6368]" data-testid="hero-live-peek">
        Sprint rooms use a 90-minute cycle: up to 75 minutes of focused work and 15 minutes of recovery.
      </p>
    );
  }

  const summary =
    totalLive > 0
      ? `${totalLive} ${totalLive === 1 ? "person" : "people"} working right now`
      : `${rooms.length} ${rooms.length === 1 ? "room" : "rooms"} running right now`;

  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="hero-live-peek"
      aria-label="See the live coworking rooms"
      className="group mb-10 flex w-full flex-col items-center gap-2.5"
    >
      <span className="inline-flex items-center gap-2 rounded-full border border-[#DADCE0] bg-white px-3.5 py-1.5 text-sm font-medium text-[#202124] shadow-sm transition-colors group-hover:border-[#1A73E8]/50">
        <span className="relative flex h-2 w-2" aria-hidden="true">
          {totalLive > 0 && (
            <span className="absolute inline-flex h-full w-full rounded-full bg-[#0F9D58] opacity-60 animate-ping" />
          )}
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              totalLive > 0 ? "bg-[#0F9D58]" : "bg-[#9AA0A6]"
            }`}
          />
        </span>
        {summary}
      </span>

      <span className="flex flex-wrap items-center justify-center gap-1.5">
        {rooms.slice(0, 4).map((room) => {
          const remaining = remainingFor(room, nowMs);
          return (
            <span
              key={room.key}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F8F9FA] px-2.5 py-1 text-xs text-[#5F6368]"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: phaseColor(room.phase) }}
                aria-hidden="true"
              />
              <span className="font-medium text-[#202124]">{room.name}</span>
              {remaining != null ? (
                <span className="tabular-nums">
                  {mmss(remaining)} {room.phase === "focus" ? "to break" : "to focus"}
                </span>
              ) : (
                <span>open</span>
              )}
            </span>
          );
        })}
        {rooms.length > 4 && (
          <span className="inline-flex items-center rounded-full bg-[#F8F9FA] px-2.5 py-1 text-xs text-[#5F6368]">
            +{rooms.length - 4} more
          </span>
        )}
      </span>
    </button>
  );
};

export default HeroLivePeek;
