import React, { useMemo, useEffect, useState } from "react";
import { useSprintRoom } from "../contexts/SprintRoomContext";
import CreateRoomNowButton from "./CreateRoomNowButton";
import { SPRINT_SCHEDULE } from "./focus/sprintConstants";

/**
 * SprintRoomFocusCard, Digital Vellum edition.
 *
 * Replaces the previous ring + avatar + objectives card with a minimalist
 * editorial row that reads like a single line in a physical day planner.
 * Anatomy:
 *   eyebrow (slot label · time · live count), typographic only
 *   headline (Georgia serif), "Sprint 1 opens in 14 minutes." / "On break."
 *   sub copy, explains the moment
 *   primary action (dark pill) + ghost secondary
 *
 * Per "Digital Vellum" spec: no shadow, single 1px border, generous whitespace.
 */

// Derived from the single frontend sprint-schedule source (./focus/sprintConstants)
// so the room card never drifts from the Focus page schedule.
const SPRINT_WINDOWS = Object.fromEntries(
  SPRINT_SCHEDULE.map((s) => [s.id, { start: s.start, end: s.end, label: s.name }])
);

const nextSprintWindow = (now = new Date()) => {
  const todayMin = now.getHours() * 60 + now.getMinutes();
  let best = null;
  Object.entries(SPRINT_WINDOWS).forEach(([slot, w]) => {
    const [sh, sm] = w.start.split(":").map(Number);
    const startMin = sh * 60 + sm;
    if (startMin >= todayMin && (!best || startMin < best.startMin)) {
      best = { slot: Number(slot), label: w.label, startMin, start: w.start, end: w.end };
    }
  });
  if (!best) return null;
  return { ...best, minutesUntil: best.startMin - todayMin };
};

const formatStart = (hhmm) => {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  const period = h >= 12 ? "pm" : "am";
  const h12 = ((h + 11) % 12) + 1;
  return m === 0 ? `${h12}:${m.toString().padStart(2, "0")} ${period}` : `${h12}:${m.toString().padStart(2, "0")} ${period}`;
};

const SprintRoomFocusCard = ({ sprintRoomMatches = [] }) => {
  const { openRoom } = useSprintRoom();

  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const liveRoom = sprintRoomMatches[0] || null;
  const nextSprint = useMemo(() => nextSprintWindow(new Date()), [
    // tick triggers recompute
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ]);

  // Headline & sub
  let eyebrow = "SPRINT ROOM";
  let headline = "No more sprints today.";
  let sub = `Tomorrow at ${formatStart(SPRINT_SCHEDULE[0].start)}.`;
  let primary = null;
  let isLive = false;

  if (liveRoom) {
    isLive = true;
    eyebrow = `SPRINT ${liveRoom.sprint_slot} · LIVE`;
    headline = liveRoom.phase === "break" ? "On the break." : "Sprint in progress.";
    sub = liveRoom.teammates_count === 1
      ? "1 teammate is in the room with you."
      : `${liveRoom.teammates_count || 0} teammates are in the room with you.`;
    primary = (
      <button
        onClick={() => openRoom(liveRoom.sprint_slot)}
        className="inline-flex items-center gap-2 rounded-full bg-app-action text-[var(--app-on-action)] px-6 py-3 text-sm font-semibold hover:bg-app-action-hover transition-colors"
        data-testid="sprint-room-focus-card-join-btn"
      >
        Join Sprint Room
      </button>
    );
  } else if (nextSprint) {
    const mu = nextSprint.minutesUntil;
    eyebrow = `SPRINT ${nextSprint.slot} · ${nextSprint.label.toUpperCase()}`;
    if (mu <= 0) {
      headline = "The window is open.";
      sub = `${formatStart(nextSprint.start)} to ${formatStart(nextSprint.end)}. Drop in when you're ready.`;
    } else if (mu < 60) {
      headline = `Sprint ${nextSprint.slot} opens in ${mu} ${mu === 1 ? "minute" : "minutes"}.`;
      sub = `${formatStart(nextSprint.start)} to ${formatStart(nextSprint.end)}.`;
    } else {
      const h = Math.floor(mu / 60);
      const m = mu % 60;
      headline = `Next Sprint at ${formatStart(nextSprint.start)}.`;
      sub = `Starts in ${h}h ${m}m. ${nextSprint.label}.`;
    }
    primary = <CreateRoomNowButton variant="primary" className="justify-center" />;
  } else {
    primary = <CreateRoomNowButton variant="primary" className="justify-center" />;
  }

  return (
    <section
      className={`mb-10 rounded-2xl border bg-[var(--surface)] px-6 py-8 sm:px-10 ${isLive ? "border-2 border-[var(--status-error)]" : "border-[var(--border-light)]"}`}
      data-testid="sprint-room-focus-card"
    >
      <div className="flex items-center gap-2 mb-3">
        {isLive && <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-status-error" />}
        <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-app-action">
          {eyebrow}
        </p>
      </div>
      <h2
        className="mb-2 font-heading text-[clamp(1.5rem,3vw,2rem)] leading-tight text-[var(--ink)]"
        data-testid="sprint-room-focus-card-headline"
      >
        {headline}
      </h2>
      <p className="max-w-xl font-sans text-base leading-relaxed text-[var(--text-secondary)]">
        {sub}
      </p>
      <div className="mt-6 flex items-center gap-3 flex-wrap">
        {primary}
        {!isLive && nextSprint && (
          <button
            onClick={() => openRoom(nextSprint.slot)}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-sans text-sm font-medium text-app-action transition-colors hover:bg-[var(--section-tint)] hover:text-[var(--ink)]"
            data-testid="sprint-room-focus-card-preview-btn"
          >
            Preview Sprint {nextSprint.slot}
          </button>
        )}
      </div>
    </section>
  );
};

export default SprintRoomFocusCard;
