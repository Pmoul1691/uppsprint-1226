import React, { useState, useEffect, useRef, useCallback } from "react";
import { X, Users } from "lucide-react";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

/* ============================================================
 * WatchSprintPeek, a REAL, privacy-safe "watch a sprint" peek for
 * anonymous visitors. Fetches the public, unauthenticated
 * /api/live-rooms/peek (sanitized snapshot) and shows the always-on
 * Live Rooms with their current Ultradian phase, a live ticking
 * countdown to the next phase change (driven by the real global
 * clock, so it's honest even at zero occupancy) and an aggregate
 * headcount.
 *
 * Deliberately shows NO video, names, faces, or commitments, nothing
 * that reveals who is working or what they're working on. Those stay
 * private until the visitor signs up and joins.
 *
 * SSG-safe: when closed it renders null (so the prerendered marketing
 * island ships nothing), and all Date/fetch use happens in effects.
 * ============================================================ */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const EXEC = "#EA4335"; // focus / execution
const REST = "#0F9D58"; // break / recovery
const OPEN = "#C8862C"; // freeform / always open

const mmss = (s) => {
  const m = Math.floor(s / 60);
  const ss = s % 60;
  return `${m}:${ss.toString().padStart(2, "0")}`;
};

const phaseMeta = (phase) => {
  if (phase === "focus") return { label: "In focus", color: EXEC };
  if (phase === "break") return { label: "On break", color: REST };
  return { label: "Open", color: OPEN };
};

// Seconds left until the relevant phase end. Pure given (room, nowMs);
// nowMs is supplied from state that only updates inside an effect.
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

const WatchSprintPeek = ({ open, onClose, onJoin }) => {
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

  // Fetch on open + safety refetch; tick the countdowns every second.
  useEffect(() => {
    if (!open) return undefined;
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
  }, [open, load]);

  // Refetch the instant the soonest phase boundary passes, so phase
  // labels/timers never sit stale (all rhythm rooms flip on one global clock).
  useEffect(() => {
    if (!open || !data) return undefined;
    const ends = ((data.rooms || []))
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
  }, [open, data, load]);

  // Escape to close + lock body scroll while open.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  const rooms = (data && data.rooms) || [];
  const totalLive = data ? data.total_live : 0;

  // Privacy-safe ambient lines, derived only from the already-sanitized peek
  // data (aggregate counts + phase, never who anyone is or what they're working
  // on). Rotated via the existing 1s tick so no extra timers are needed.
  const ambientLines = [];
  if (rooms.length) {
    const focusRooms = rooms.filter((r) => r.phase === "focus");
    const breakRooms = rooms.filter((r) => r.phase === "break");
    const peopleInFocus = focusRooms.reduce((n, r) => n + (r.occupancy || 0), 0);
    const peopleOnBreak = breakRooms.reduce((n, r) => n + (r.occupancy || 0), 0);
    const soonest = (list) => {
      const secs = list
        .map((r) => remainingFor(r, nowMs))
        .filter((s) => s != null && s > 0);
      return secs.length ? Math.min(...secs) : null;
    };
    if (peopleInFocus > 0)
      ambientLines.push(
        `${peopleInFocus} ${peopleInFocus === 1 ? "person is" : "people are"} heads-down in focus right now`
      );
    if (peopleOnBreak > 0)
      ambientLines.push(
        `${peopleOnBreak} ${peopleOnBreak === 1 ? "person is" : "people are"} stepping away on a recovery break`
      );
    const nextBreak = soonest(focusRooms);
    if (nextBreak != null)
      ambientLines.push(`Next recovery break in about ${Math.max(1, Math.round(nextBreak / 60))} min`);
    const nextFocus = soonest(breakRooms);
    if (nextFocus != null)
      ambientLines.push(`A new sprint begins in about ${Math.max(1, Math.round(nextFocus / 60))} min`);
  }
  // Always-true warm line so there's something human even at zero occupancy.
  ambientLines.push("Sit down and someone could be focusing beside you within minutes");
  const ambientLine = ambientLines[Math.floor(nowMs / 4000) % ambientLines.length];

  return (
    <AccessibleDialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose?.(); }}
      title="Watch a live sprint"
      description="See anonymous live room activity and join a focus room."
      overlayClassName="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-[#1A1714]/60 p-0 backdrop-blur-sm sm:p-4"
      className="relative w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl"
      testId="watch-sprint-peek"
    >
        {/* header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[#E7E0D8] bg-white/95 backdrop-blur px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
              {totalLive > 0 && (
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#0F9D58] opacity-60 animate-ping" />
              )}
              <span
                className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                  totalLive > 0 ? "bg-[#0F9D58]" : "bg-[#7B756E]"
                }`}
              />
            </span>
            <div>
              <div className="text-sm font-semibold text-[#1A1714]">
                {totalLive > 0 ? "Live right now" : "Live room status"}
              </div>
              <div className="text-xs text-[#7B756E]">
                {totalLive > 0
                  ? `${totalLive} ${totalLive === 1 ? "person" : "people"} working in the rooms`
                  : "Always-on rooms. The rhythm never stops"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1.5 text-[#7B756E] hover:bg-[#F4EEE3] hover:text-[#1A1714] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8862C]"
          >
            <X size={18} />
          </button>
        </div>

        {/* ambient presence strip, privacy-safe, derived from peek data */}
        {rooms.length > 0 && ambientLine && (
          <div className="flex items-center justify-center gap-2 border-b border-[#E7E0D8] bg-[#F4EEE3] px-5 py-2.5 text-center">
            {totalLive > 0 && (
              <span className="relative flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#0F9D58] opacity-60 animate-ping" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#0F9D58]" />
              </span>
            )}
            <span className="text-xs text-[#7B756E]">{ambientLine}</span>
          </div>
        )}

        {/* body */}
        <div className="px-5 py-4">
          {status === "error" && rooms.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#7B756E]">
              The live rooms are catching their breath. Try again in a moment.
            </p>
          ) : rooms.length === 0 ? (
            <div className="space-y-3 py-6">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-[#F4EEE3]" />
              ))}
            </div>
          ) : (
            <ul className="space-y-2.5">
              {rooms.map((room) => {
                const meta = phaseMeta(room.phase);
                const remaining = remainingFor(room, nowMs);
                return (
                  <li key={room.key}>
                    <button
                      type="button"
                      onClick={() => onJoin?.(room.key)}
                      aria-label={`Join ${room.name}`}
                      data-testid={`watch-sprint-room-${room.key}`}
                      className="group flex w-full items-center gap-3 rounded-xl border border-[#E7E0D8] p-3.5 text-left transition-colors hover:border-[#C8862C] hover:bg-[#F4EEE3] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8862C]"
                    >
                      <span
                        className="h-9 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: meta.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[#1A1714]">
                            {room.name}
                          </span>
                          <span
                            className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                            style={{ backgroundColor: `${meta.color}1A`, color: meta.color }}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[#7B756E]">{room.description}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        {remaining != null ? (
                          <div className="tabular-nums text-sm font-semibold text-[#1A1714]">
                            {mmss(remaining)}
                            <span className="ml-1 text-[11px] font-normal text-[#7B756E]">
                              {room.phase === "focus" ? "to break" : "to focus"}
                            </span>
                          </div>
                        ) : (
                          <div className="text-xs font-medium text-[#C8862C]">Always on</div>
                        )}
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-[#7B756E]">
                          <Users size={12} />
                          {room.occupancy > 0 ? `${room.occupancy} here` : "Be the first"}
                        </div>
                      </div>
                      <span
                        className="ml-0.5 shrink-0 text-[#C8862C] opacity-0 transition-all group-hover:translate-x-0.5 group-hover:opacity-100"
                        aria-hidden="true"
                      >
                        →
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="mt-4 text-center text-[11px] leading-relaxed text-[#7B756E]">
            You&#39;re seeing the real synced rhythm and live headcount. Faces, names and what
            people are working on stay private until you join.
          </p>

          <button
            type="button"
            onClick={() => onJoin?.()}
            className="mt-3 w-full rounded-full bg-[#C8862C] px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#B57522] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8862C] focus-visible:ring-offset-2"
            data-testid="watch-sprint-join"
          >
            Join a room free
          </button>
        </div>
    </AccessibleDialog>
  );
};

export default WatchSprintPeek;
