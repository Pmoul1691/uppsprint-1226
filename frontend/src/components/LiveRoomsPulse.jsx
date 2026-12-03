import React, { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";

/**
 * LiveRoomsPulse, tiny, public social-proof pill for the /rooms hero.
 *
 * The Live Rooms are always-on, so this always renders an inviting "drop in"
 * affordance, upgrading to a live headcount the moment anyone is inside.
 * Clicking takes a signed-in user straight to the in-app rooms; a visitor goes
 * to sign-up with a next= back to the app.
 */
const API_URL = process.env.REACT_APP_BACKEND_URL;

const LiveRoomsPulse = ({ authed, className = "" }) => {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const r = await fetch(`${API_URL}/api/live-rooms/live-count`);
        if (!r.ok) return;
        const j = await r.json();
        if (!cancelled) setCount(Number(j.count || 0));
      } catch { /* keep the always-open CTA */ }
    };
    load();
    const id = setInterval(load, 60000);
    return () => { cancelled = true; clearInterval(id); };
  }, []);

  const live = count > 0;
  const href = authed ? "/app" : "/auth?mode=register&next=/app";
  const label = live
    ? `${count.toLocaleString()} ${count === 1 ? "person" : "people"} working in live rooms now`
    : "Live rooms are open right now";

  return (
    <a
      href={href}
      data-testid="rooms-live-rooms-pulse"
      className={`inline-flex min-h-11 items-center gap-2.5 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--line-strong)] ${className}`}
      aria-live="polite"
    >
      <span className={`h-2 w-2 rounded-full ${live ? "bg-[var(--recovery)]" : "bg-[var(--ink-3)]"}`} />
      {label}
      <span className="inline-flex items-center gap-1 text-[var(--app-action)]">Drop in <ArrowRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></span>
    </a>
  );
};

export default LiveRoomsPulse;
