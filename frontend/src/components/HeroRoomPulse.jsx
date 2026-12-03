import React, { useState, useEffect } from "react";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";

// Hero "room pulse", a live, honest, AGGREGATE-ONLY social-proof pill that
// reads the public live-rooms peek (server-cached, global Ultradian clock that's
// honest even at zero occupancy). Shows the live headcount when people are in a
// room; otherwise shows when the next shared focus block begins. Never renders
// any face, name, or roster. SSR-safe: renders nothing until data loads after
// mount, so the prerendered marketing island and client hydration agree.
//
// Shared between the homepage hero (LandingPage) and the flagship ADHD page so
// the live social-proof copy never drifts between surfaces.
export default function HeroRoomPulse() {
  const [peek, setPeek] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetch(`${API_URL}/api/live-rooms/peek`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => { if (!cancelled && data) setPeek(data); })
        .catch(() => {});
    };
    load();
    const poll = setInterval(load, 20000);
    return () => { cancelled = true; clearInterval(poll); };
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!peek) return null;

  const totalLive = Number(peek.total_live || 0);
  const rooms = Array.isArray(peek.rooms) ? peek.rooms : [];
  // Only people in a room that's actually in its focus phase are "focusing".
  // Everyone else (open/freeform rooms, or rooms on break) is present but not
  // focusing, so we never overstate the focus headcount.
  const focusingNow = rooms
    .filter((r) => r.phase === "focus")
    .reduce((sum, r) => sum + Number(r.occupancy || 0), 0);
  const live = totalLive > 0;

  let label;
  if (focusingNow > 0) {
    label = `${focusingNow} ${focusingNow === 1 ? "person" : "people"} focusing right now`;
  } else if (live) {
    label = `${totalLive} ${totalLive === 1 ? "person" : "people"} in live rooms right now`;
  } else {
    const upcoming = rooms
      .filter((r) => r.phase === "break" && r.break_ends_at)
      .map((r) => new Date(r.break_ends_at).getTime())
      .filter((t) => Number.isFinite(t) && t > now)
      .sort((a, b) => a - b);
    if (upcoming.length > 0) {
      const remaining = Math.max(0, upcoming[0] - now);
      const mins = Math.floor(remaining / 60000);
      const secs = Math.floor((remaining % 60000) / 1000);
      label = `Next focus block starts in ${mins}:${String(secs).padStart(2, "0")}`;
    } else {
      label = "Live Rooms open now. Start a Sprint";
    }
  }

  return (
    <div
      className="inline-flex items-center gap-2 rounded-full border border-[#E7E0D8] bg-white px-4 py-1.5 text-sm font-medium text-[#1A1714] shadow-sm"
      data-testid="hero-room-pulse"
      aria-live="polite"
    >
      <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
        {live && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0F9D58] opacity-60 motion-reduce:hidden" />
        )}
        <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${live ? "bg-[#0F9D58]" : "bg-[#7B756E]"}`} />
      </span>
      {label}
    </div>
  );
}
