import React, { useState } from 'react';
import { SPRINT_SCHEDULE, SPRINTS_PER_DAY_TIERS, getSprintsPerDay, setSprintsPerDay, getPlannedSprints, isSprintPast } from './sprintConstants';
import { useSprintSchedule } from '../../hooks/useSprintSchedule';

/* ============================================================
 * SprintRhythmBar, horizontal strip showing the user's planned
 * sprints for the day (their chosen "sprints per day", 1–6) with
 * status (past / active / future) and assigned-commitment count.
 *
 * Includes a sprints-per-day picker: starting with 1–2 sprints is
 * the norm; six represents operational + biological mastery. The
 * plan is always the first N sprints in the canonical order.
 * ============================================================ */
const SprintRhythmBar = ({ commitments, currentSprintId, isDarkMode }) => {
  const [perDay, setPerDay] = useState(getSprintsPerDay);
  // Subscribe so the displayed clock times re-render live when the user changes
  // their personal day-start (getPlannedSprints reads the shifted schedule).
  useSprintSchedule();
  const planned = getPlannedSprints(perDay);

  const byId = {};
  for (const c of commitments || []) {
    const id = c.sprintSlot || c.sprint_slot;
    if (!id) continue;
    if (!byId[id]) byId[id] = { total: 0, done: 0 };
    byId[id].total += 1;
    if (c.completed) byId[id].done += 1;
  }

  const bar = "bg-[var(--surface)]";
  const muted = "text-[var(--text-secondary)]";

  const choose = (n) => {
    setPerDay(setSprintsPerDay(n));
    // Mirror to the server preference (best-effort, fire-and-forget).
    const token = typeof window !== 'undefined' ? localStorage.getItem('ultradia-token') : null;
    if (token) {
      fetch(`${process.env.REACT_APP_BACKEND_URL}/api/user/preferences`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sprints_per_day: n }),
      }).catch(() => {});
    }
  };

  return (
    <div className={`rounded-2xl ${bar} border border-[var(--border-light)] p-4 mb-8`}
      data-testid="sprint-rhythm-bar">
      {/* Sprints-per-day picker */}
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <div>
          <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-app-action">
            Your day · {perDay} {perDay === 1 ? 'sprint' : 'sprints'}
          </p>
          <p className={`font-sans text-[11px] ${muted}`}>{SPRINTS_PER_DAY_TIERS[perDay]}</p>
        </div>
        <div className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] border border-[var(--border-light)] p-1" data-testid="sprints-per-day-picker">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <button
              key={n}
              onClick={() => choose(n)}
              data-testid={`sprints-per-day-${n}`}
              aria-pressed={perDay === n}
              className={`h-7 w-7 rounded-full text-sm font-semibold tabular-nums transition-colors ${
                perDay === n
                  ? 'bg-app-action text-[var(--app-on-action)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--section-tint)]'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {planned.map((s) => {
          const [sh, sm] = s.start.split(":").map(Number);
          const isPast = isSprintPast(s);
          const isActive = currentSprintId === s.id;
          const counts = byId[s.id] || { total: 0, done: 0 };
          const allDone = counts.total > 0 && counts.done === counts.total;

          const eyebrowCls = isActive
            ? "text-[var(--status-error)]"
            : allDone
              ? "text-app-action"
              : isPast
                ? "text-[var(--text-light)]"
                : "text-app-action";

          const titleCls = isActive
            ? "text-[var(--status-error)]"
            : isPast
                ? "text-[var(--text-light)]"
              : "text-[var(--ink)]";

          return (
            <div
              key={s.id}
              className="text-left"
              data-testid={`rhythm-sprint-${s.id}`}
            >
              <p className={`font-sans text-[10px] font-bold tracking-[0.22em] uppercase ${eyebrowCls}`}>
                Sprint {s.id}{s.type === 'NON-NEGOTIABLE' ? ' ·' : ''}
              </p>
              <p
                className={`mt-1.5 font-sans text-sm font-semibold truncate ${titleCls}`}
              >
                {s.name}
              </p>
              <p className={`mt-0.5 font-sans text-[11px] ${muted} tabular-nums`}>
                {sh.toString().padStart(2,"0")}:{sm.toString().padStart(2,"0")} {counts.total > 0 ? `· ${counts.done}/${counts.total}` : ""}
              </p>
              {isActive && (
                <span className="mt-2 inline-block h-0.5 w-8 bg-app-action" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SprintRhythmBar;
