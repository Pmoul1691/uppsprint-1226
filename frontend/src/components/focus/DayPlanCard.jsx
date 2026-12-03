import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Utensils } from 'lucide-react';
import { SPRINT_SCHEDULE, LUNCH_BREAK } from '../../utils/constants';

/* "Here's your day" card (spec Part 5, sprint sequencing from chronotype).
 * On demand, fetches GET /api/focus/day-plan and lays the day's open
 * commitments into the six fixed sprint slots so the hardest, highest-value
 * work lands in the user's peak-capacity slot. Deterministic on the backend
 * (services.capacity_model.build_day_sequence), this is purely presentational.
 * A recommendation the user can override; anchored on the declared chronotype. */

const LEVEL_STYLES = {
  Peak: { label: 'Peak', dot: 'var(--status-success)', tint: 'var(--section-tint)', why: 'PEAK slot · Revenue-generating work belongs in your peak cognitive window (Ultradian Method©).' },
  High: { label: 'High', dot: 'var(--status-success)', tint: 'var(--section-tint)', why: 'HIGH slot · Still strong. Put deep, generative work here (Ultradian Method©).' },
  Moderate: { label: 'Moderate', dot: 'var(--app-action)', tint: 'var(--section-tint)', why: 'MODERATE slot · The post-lunch dip. Good for admin that survives tired attention (Ultradian Method©).' },
  Low: { label: 'Low', dot: 'var(--text-secondary)', tint: 'transparent', why: 'LOW slot · End-of-day energy. Learning, research, and closing loops (Ultradian Method©).' },
  Lowest: { label: 'Lowest', dot: 'var(--text-light)', tint: 'transparent', why: 'LOWEST slot · Save this for light close-out work, not your hardest task (Ultradian Method©).' },
};

// Legend rows, mapped to the five capacity bands above.
const LEGEND = [
  ['PEAK', "your body's peak cognitive window (mornings)"],
  ['HIGH', 'strong'],
  ['LOW', 'post-lunch dip and end-of-day'],
];

// Canonical per-slot focus/recovery from the shared schedule (slot N -> sprint N).
const slotDurationLabel = (slotNumber) => {
  const s = SPRINT_SCHEDULE[slotNumber - 1];
  if (!s) return null;
  return `${s.focus} focus + ${s.recovery} recovery`;
};

const commitmentTitle = (c) => (c && (c.title || c.name)) ? (c.title || c.name) : null;

const DayPlanCard = ({ API_URL, token }) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [plan, setPlan] = useState(null);

  const loadPlan = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/focus/day-plan`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`day-plan ${res.status}`);
      const data = await res.json();
      setPlan(data);
      setOpen(true);
    } catch (err) {
      console.error('Day plan failed:', err);
      setError('Could not load your day plan. Try again in a moment.');
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    if (open) { setOpen(false); return; }
    if (plan) { setOpen(true); return; }
    loadPlan();
  };

  const sequence = plan?.sequence || [];
  const currentSlot = plan?.current_slot || null;
  const anyPlaced = sequence.some((s) => commitmentTitle(s.commitment));
  // Only claim peak-window matching when the day was actually ordered by capacity.
  // Priority/order rungs of the ladder get honest copy (backend sends the basis).
  const basis = plan?.sequencing_basis || 'order';
  const introCopy =
    basis === 'capacity'
      ? 'Your hardest work is placed in your peak window. A suggestion you can always override.'
      : basis === 'priority'
        ? 'Ordered by priority for now. Classify your tasks by energy demand to place them on your curve. A suggestion you can always override.'
        : 'Listed in the order you added them. Classify your tasks by energy demand to place them on your curve. A suggestion you can always override.';

  return (
    <div className="-mt-2 mb-8 px-2" data-testid="day-plan-card">
      <button
        onClick={toggle}
        className="font-sans text-sm font-semibold text-app-action hover:underline underline-offset-4 transition-colors"
        data-testid="day-plan-toggle"
        title="Reorders sprints by projected cognitive availability"
      >
        {open ? 'Hide today\u2019s plan' : 'See today\u2019s plan by energy'}
      </button>

      {loading && (
        <div className="mt-2 flex items-center gap-2.5" data-testid="day-plan-loading">
          <div className="animate-spin w-3.5 h-3.5 border-2 border-app-action border-t-transparent rounded-full" />
          <span className="font-sans text-sm text-[var(--text-secondary)]">Sequencing your day by your energy curve...</span>
        </div>
      )}

      {error && !loading && (
        <p className="mt-1.5 font-sans text-xs text-[var(--text-secondary)]" data-testid="day-plan-error">{error}</p>
      )}

      <AnimatePresence initial={false}>
        {open && plan && !loading && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="mt-3 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6">
              <p className="font-sans text-[11px] font-bold tracking-[0.2em] uppercase text-app-action mb-1">
                Your day by energy
              </p>
              <p className="font-sans text-sm text-[var(--text-secondary)] mb-3">
                {introCopy}
              </p>

              {/* Legend, what the energy bands mean */}
              <div
                className="mb-4 flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-[var(--section-tint)] px-3 py-2"
                data-testid="day-plan-legend"
              >
                {LEGEND.map(([band, meaning]) => (
                  <span key={band} className="font-sans text-[11px] text-[var(--text-secondary)]">
                    <span className="font-bold tracking-[0.08em] text-[var(--ink)]">{band}</span>
                    {' = '}
                    {meaning}.
                  </span>
                ))}
              </div>

              <ul className="space-y-1.5" data-testid="day-plan-slots">
                {sequence.map((slot) => {
                  const style = LEVEL_STYLES[slot.band_level] || LEVEL_STYLES.Moderate;
                  const title = commitmentTitle(slot.commitment);
                  const isNow = currentSlot === slot.slot;
                  const durationLabel = slotDurationLabel(slot.slot);
                  return (
                    <React.Fragment key={slot.slot}>
                      <li
                        className="flex items-center gap-3 rounded-xl px-3 py-2.5"
                        style={{ background: isNow ? 'var(--section-tint)' : style.tint }}
                        title={style.why}
                        data-testid={`day-plan-slot-${slot.slot}`}
                      >
                        <span
                          className="inline-block w-2 h-2 rounded-full shrink-0"
                          style={{ background: style.dot }}
                          aria-hidden="true"
                        />
                        <span className="font-sans text-xs font-semibold tabular-nums text-[var(--text-secondary)] w-28 shrink-0">
                          {slot.time_label}
                        </span>
                        <span className="font-sans text-[10px] font-bold tracking-[0.1em] uppercase text-[var(--text-light)] w-16 shrink-0">
                          {style.label}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-sans text-sm text-[var(--ink)] truncate">
                            {title || <span className="text-[var(--text-light)]">Open</span>}
                          </span>
                          {durationLabel && (
                            <span className="block font-sans text-[10px] text-[var(--text-light)]">
                              {durationLabel}
                            </span>
                          )}
                        </span>
                        {isNow && (
                          <span className="font-sans text-[10px] font-bold tracking-[0.1em] uppercase text-app-action shrink-0">
                            Now
                          </span>
                        )}
                      </li>

                      {/* Lunch is a first-class row between Sprint 3 and Sprint 4. */}
                      {slot.slot === 3 && (
                        <li
                          className="flex items-center gap-3 rounded-xl px-3 py-2.5"
                          title="LUNCH · Step away from the desk so the body can reset before the afternoon."
                          data-testid="day-plan-lunch"
                        >
                          <Utensils className="w-3.5 h-3.5 shrink-0 text-[var(--text-light)]" aria-hidden="true" />
                          <span className="font-sans text-xs font-semibold tabular-nums text-[var(--text-secondary)] w-28 shrink-0">
                            {LUNCH_BREAK.start.replace(/^0/, '')} to {LUNCH_BREAK.end.replace(/^0/, '')}
                          </span>
                          <span className="font-sans text-[10px] font-bold tracking-[0.1em] uppercase text-[var(--text-light)] w-16 shrink-0">
                            Lunch
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-sans text-sm text-[var(--text-secondary)]">
                              LUNCH · {LUNCH_BREAK.minutes} min
                            </span>
                            <span className="block font-sans text-[10px] text-[var(--text-light)]">
                              Eat away from the desk.
                            </span>
                          </span>
                        </li>
                      )}
                    </React.Fragment>
                  );
                })}
              </ul>

              {!anyPlaced && (
                <p className="mt-3 font-sans text-xs text-[var(--text-secondary)]">
                  Add commitments to see them sequenced into your peak windows.
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default DayPlanCard;
