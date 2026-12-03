import React, { useState, useEffect } from "react";
import { SPRINT_SCHEDULE } from "../../utils/constants";

/* ============================================================
 * LiveNowProof, REAL, live social proof for the hero. Replaces the
 * old fabricated "sprints this week" counter. Fetches the public,
 * unauthenticated /api/coworking/live-counter (30s server cache) and
 * renders the highest-priority non-zero, truthful, AGGREGATE number:
 *   1. live_now        → people in active focus rooms (pulsing)
 *   2. sprinted_today  → people who sprinted today
 *   3. completed_24h   → commitments completed in the last 24h
 * Only aggregate counts are shown, deliberately NO member faces or
 * names, so amplifying social proof on the public homepage never
 * exposes who is currently working or what they're working on. Plus a
 * "next sprint at HH:MM, join free" CTA computed from the fixed
 * daily schedule.
 *
 * SSG-safe: deterministic initial render (no number, evergreen line,
 * no Date use in render) so the prerendered marketing island and the
 * first client paint agree; real data + next-sprint time are filled
 * in by an effect after hydration.
 * ============================================================ */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const fmt = (n) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

// Next sprint start (HH:MM) after `now`, from the fixed daily schedule.
// Date-dependent → only called inside an effect, never during render.
const computeNextStart = () => {
  try {
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    for (const s of SPRINT_SCHEDULE) {
      const [h, m] = s.start.split(":").map(Number);
      if (h * 60 + m > mins) return s.start;
    }
    return SPRINT_SCHEDULE[0].start; // past today's last → tomorrow's first
  } catch (_) {
    return null;
  }
};

const LiveNowProof = ({ onJoin }) => {
  const [data, setData] = useState(null);
  const [nextStart, setNextStart] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/coworking/live-counter`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d) setData(d);
      })
      .catch(() => {});
    setNextStart(computeNextStart());
    return () => {
      cancelled = true;
    };
  }, []);

  // Highest-priority non-zero, truthful stat.
  let valueStr = null;
  let rest = null;
  let live = false;
  if (data) {
    if (data.live_now > 0) {
      valueStr = fmt(data.live_now);
      rest = `${data.live_now === 1 ? "person" : "people"} in active focus rooms`;
      live = true;
    } else if (data.sprinted_today > 0) {
      valueStr = fmt(data.sprinted_today);
      rest = `${data.sprinted_today === 1 ? "person has" : "people have"} sprinted today`;
    } else if (data.completed_24h > 0) {
      valueStr = fmt(data.completed_24h);
      rest = "commitments completed in the last 24 hours";
    }
  }

  return (
    <div className="mt-6 flex flex-col items-center gap-2.5" data-testid="hero-live-proof">
      {valueStr && (
        <div className="inline-flex items-center gap-2.5 rounded-full bg-white border border-[#DADCE0] px-3.5 py-1.5">
          <span className="inline-flex items-center gap-1.5 text-sm text-[#5F6368]">
            {live && (
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#0F9D58] opacity-60 animate-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#0F9D58]" />
              </span>
            )}
            <span>
              <span className="font-semibold text-[#202124]">{valueStr}</span> {rest}
            </span>
          </span>
        </div>
      )}

      {nextStart && (
        <button
          type="button"
          onClick={onJoin}
          className="group inline-flex items-center gap-1 text-sm font-medium text-[#1A73E8] hover:gap-1.5 transition-all rounded-full px-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1A73E8] focus-visible:ring-offset-2"
          data-testid="hero-next-sprint"
        >
          Next sprint at <span className="tabular-nums font-semibold">{nextStart}</span>, join free
          <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );
};

export default LiveNowProof;
