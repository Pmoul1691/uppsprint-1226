import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart, Bar, XAxis, YAxis, Tooltip as ReTooltip, ResponsiveContainer } from 'recharts';
import { authFetch } from '../../../lib/queryClient';
import { useAiCall } from '../../../hooks/useAiCall';
import { AiSkeleton } from '../../ui/AiCallState';
import { toast } from '@/lib/toast';
import { MessageCircle } from 'lucide-react';

/* ─── shared eyebrow (kept in lockstep with sections.jsx) ─── */
const SectionEyebrow = ({ label }) => (
  <div className="flex items-center gap-3 mb-4">
    <p className="font-sans text-xs font-medium text-[var(--ink-3)] whitespace-nowrap">
      {label}
    </p>
    <div className="h-px flex-1 bg-[var(--line)]" />
  </div>
);

/* Big-number type shared by the Progress stats (heading font, tight tracking). */
const BIG_NUMBER_STYLE = { fontFamily: 'var(--font-heading)', fontWeight: 600, letterSpacing: '-0.03em' };

/* Scope-labeled stat, every number on Results says what it counts and over
 * what window ("130 · COMMITMENTS EXECUTED · lifetime"). */
export const ScopedStat = ({ value, label, scope, accent = false }) => (
  <div className="p-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)]" data-testid={`scoped-stat-${label.toLowerCase().replace(/\s+/g, '-')}`}>
    <p className="font-sans text-xs font-medium text-[var(--ink-3)]">
      {label} <span className="font-normal text-[var(--ink-3)]">· {scope}</span>
    </p>
    <p className={`mt-2.5 leading-none ${accent ? 'text-app-action' : 'text-[var(--ink)]'}`} style={{ ...BIG_NUMBER_STYLE, fontSize: '2.5rem' }}>
      {value}
    </p>
  </div>
);

/* ──────────────────────────────────────────────────────────────────────────
 * Accountability Score hero, display-only (same formula as the retired
 * Profile & Stats page). Benchmark, trend vs last week, 30-day sparkline,
 * and a tap-to-reveal component breakdown. No algorithm changes.
 * ────────────────────────────────────────────────────────────────────────── */
export const AccountabilityHero = ({ profile, dailyCounts = [], comparisonData, weekly }) => {
  const [showBreakdown, setShowBreakdown] = useState(false);
  // The helper normalizes current_streak_days ?? current_streak itself, so
  // both profile shapes score identically, pass the profile straight through.
  const score = weekly?.score ?? 0;

  // Display-only trend: compare this week's sprint volume to last week's
  // (score history isn't stored, so the trend is derived from the daily counts).
  const { trend, spark } = useMemo(() => {
    const days = dailyCounts.slice(-30);
    const last7 = days.slice(-7).reduce((a, d) => a + (d.sprints || 0), 0);
    const prev7 = days.slice(-14, -7).reduce((a, d) => a + (d.sprints || 0), 0);
    return { trend: last7 - prev7, spark: days };
  }, [dailyCounts]);

  // Benchmark: real percentile from /api/stats/community-comparison,
  // never a fabricated number. Hidden when unavailable.
  const benchmark = null;

  // Score-milestone toasts (70/80/90), fire once per threshold crossing.
  useEffect(() => {
    if (!profile) return;
    try {
      const lastSeen = Number(localStorage.getItem('ultradia-score-last-seen') || 0);
      const crossed = [70, 80, 90].filter((m) => score >= m && lastSeen < m);
      if (crossed.length) {
        const top = Math.max(...crossed);
        toast.success(`Accountability Score ${score}. You just crossed ${top}. That's earned, not given.`, { duration: 6000 });
      }
      if (score > lastSeen) localStorage.setItem('ultradia-score-last-seen', String(score));
    } catch { /* noop */ }
  }, [score, profile]);

  if (!weekly) return null;
  if (!weekly.sprints_done) return <section className="mb-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-8" data-testid="accountability-no-data"><h2 className="text-xs font-semibold text-app-action">Accountability Score · This week</h2><p className="mt-3 text-[var(--ink)]" style={{ ...BIG_NUMBER_STYLE, fontSize: '2rem' }}>No data yet</p></section>;

  const completionScore = weekly.sprints_chosen ? Math.min(weekly.sprints_done / weekly.sprints_chosen * 100, 100) : 0;
  const consistencyScore = weekly.commitments_total ? Math.min(weekly.commitments_done / weekly.commitments_total * 100, 100) : 0;

  const maxSpark = Math.max(1, ...spark.map((d) => d.sprints || 0));

  return (
    <button
      type="button"
      onClick={() => setShowBreakdown((v) => !v)}
      className="w-full text-left mb-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)] transition-colors p-6 sm:p-8 cursor-pointer"
      data-testid="accountability-hero"
      aria-expanded={showBreakdown}
    >
      <div className="flex items-end justify-between gap-6 flex-wrap">
        <div>
          <p className="font-sans text-xs font-semibold text-app-action">Accountability Score · This week</p>
          <div className="mt-3 flex items-baseline gap-3 flex-wrap">
            <p className="text-[var(--ink)]" style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, fontSize: 'clamp(3.5rem, 9vw, 5.25rem)', lineHeight: 0.9, letterSpacing: '-0.05em' }} data-testid="accountability-score">
              {score}
            </p>
            <p className="text-lg text-[var(--ink-3)]">/ 100</p>
            {trend !== 0 && (
              <p className={`text-sm font-semibold ${trend > 0 ? 'text-[var(--recovery-text)]' : 'text-[var(--status-error)]'}`} data-testid="score-trend">
                {trend > 0 ? '↑' : '↓'}{Math.abs(trend)} sprints vs last week
              </p>
            )}
          </div>
          {benchmark != null && benchmark > 0 && (
            <p className="mt-2 text-sm text-[var(--ink-3)]" data-testid="score-benchmark">
              {/* The endpoint's percentile ranks COMPLETION RATE, not this composite
                  score, label it honestly so the benchmark never overclaims. */}
              Completion rate higher than {benchmark}% of Ultradians
            </p>
          )}
          <p className="mt-3.5 text-sm text-[var(--ink-2)]">{weekly.sprints_chosen ? `${weekly.sprints_done} of ${weekly.sprints_chosen} chosen Sprints` : `${weekly.sprints_done} Sprints completed · No daily targets chosen yet`} · {weekly.commitments_done} Commitments completed</p>
          <p className="mt-2 text-xs text-[var(--ink-3)]">
            {showBreakdown ? 'Tap to hide how it\u2019s built' : 'Tap to see how it\u2019s built'}
          </p>
        </div>

        {/* 30-day sprint sparkline */}
        {spark.length > 0 && (
          <div className="flex items-end gap-[3px] h-24" data-testid="score-sparkline" aria-hidden="true">
            {spark.map((d, i) => {
              const isToday = i === spark.length - 1;
              const hasSprints = (d.sprints || 0) > 0;
              return (
                <div
                  key={i}
                  className={`w-[6px] rounded-[3px] ${isToday ? 'bg-app-action' : hasSprints ? 'bg-[var(--ink)]' : 'bg-[var(--line)]'}`}
                  style={{ height: hasSprints ? `${Math.max(((d.sprints || 0) / maxSpark) * 100, 6)}%` : '6px' }}
                />
              );
            })}
          </div>
        )}
      </div>

      {showBreakdown && (
        <div className="mt-6 grid sm:grid-cols-3 gap-3" data-testid="score-breakdown">
          {[
            { label: 'Daily Sprint goals reached', value: Math.round(completionScore), weight: '50%' },
            { label: "This week's Commitments completed", value: Math.round(consistencyScore), weight: '50%' },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl bg-[var(--surface)] border border-[var(--line)] p-4">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-[var(--ink)]">{c.label}</p>
                <p className="text-[11px] text-[var(--ink-3)]">weighted {c.weight}</p>
              </div>
              <div className="h-1.5 rounded-full bg-[var(--paper)] overflow-hidden">
                <div className="h-full rounded-full bg-[var(--ink)]" style={{ width: `${c.value}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-[var(--ink-3)]">{c.value} / 100</p>
            </div>
          ))}
        </div>
      )}
    </button>
  );
};

/* ──────────────────────────────────────────────────────────────────────────
 * Coach narration, the weekly coached paragraph above the stats, via the
 * shared AI-call wrapper. Degrades quietly: no card at all on failure with
 * no known-good copy (the scoreboard must never block on the model).
 * ────────────────────────────────────────────────────────────────────────── */
/* Coach's note chrome: plain text section, small speech-bubble mark + grey label. */
const CoachNoteIcon = () => (
  <span className="flex-none w-10 h-10 rounded-full bg-[var(--accent-wash)] grid place-items-center text-app-action" aria-hidden="true">
    <MessageCircle size={18} strokeWidth={1.5} />
  </span>
);
const CoachNoteLabel = () => (
  <h2 className="text-xs font-semibold text-[var(--ink-3)]">Coach&rsquo;s Note</h2>
);

// scope="today" (one-screen Today): the note is dated to the member's local
// day and narrates the same numbers as the Progress cards.
export const CoachNarrationSection = ({ scope } = {}) => {
  const ai = useAiCall({ timeoutMs: 10000 });
  const today = scope === 'today';

  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('Coach note timed out')); }, 10000);
    });
    ai.run(() => Promise.race([
      authFetch(today ? '/api/coach/results-narration?scope=today' : '/api/coach/results-narration', { signal: controller.signal }),
      deadline,
    ])).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const narration = ai.data?.narration;
  if (ai.error) return null;

  if (ai.loading && !narration) {
    return (
      <div className="mb-7 flex gap-[18px] items-start py-6 border-t border-[var(--line)]" data-testid="coach-narration-loading">
        <CoachNoteIcon />
        <div>
          <CoachNoteLabel />
          <p role="status" className="mt-2 text-[15px] text-[var(--ink-3)]">Coach is writing...</p>
        </div>
      </div>
    );
  }
  if (!narration) return null; // honest quiet degrade, never a fake paragraph

  return (
    <div className="mb-7 flex gap-[18px] items-start py-6 border-t border-[var(--line)]" data-testid="coach-narration">
      <CoachNoteIcon />
      <div>
        <CoachNoteLabel />
        <p className="mt-2 max-w-[760px] text-[17px] leading-[1.6] text-[var(--ink)]">{narration}</p>
        <p className="mt-2 text-[13px] text-[var(--ink-3)]" data-testid="coach-narration-date">{today && ai.data?.local_date
          ? `Your coach, ${new Date(`${ai.data.local_date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}`
          : 'Your coach, this week'}</p>
      </div>
    </div>
  );
};

/* ──────────────────────────────────────────────────────────────────────────
 * Visualizations, GitHub-style 12-week contribution grid + 30-day
 * sprints-per-day bar chart (Recharts) + personal records + Circle comparison.
 * All fed by /api/sprints/stats?days=84 (authoritative: sprint_logs completed).
 * ────────────────────────────────────────────────────────────────────────── */
const gridCellClass = (sprints) => {
  if (!sprints) return 'bg-[var(--paper)]';
  if (sprints <= 1) return 'bg-[var(--ink)]/25';
  if (sprints <= 3) return 'bg-[var(--ink)]/50';
  if (sprints <= 5) return 'bg-[var(--ink)]/75';
  return 'bg-[var(--ink)]';
};

export const VisualizationsSection = ({ comparisonData }) => {
  const statsQuery = useQuery({
    queryKey: ['sprints', 'stats', 84],
    queryFn: () => authFetch('/api/sprints/stats?days=84'),
    staleTime: 5 * 60_000,
  });

  const days = statsQuery.data?.daily_breakdown || [];

  const { weeks, last30, records } = useMemo(() => {
    // Pad the front so columns align Monday-first like GitHub.
    const cells = days.map((d) => ({ date: d.date, sprints: d.sprints || 0 }));
    const first = cells[0]?.date ? new Date(`${cells[0].date}T12:00:00`) : null;
    const lead = first ? (first.getDay() + 6) % 7 : 0; // Monday=0
    const padded = [...Array.from({ length: lead }, () => null), ...cells];
    const weeks = [];
    for (let i = 0; i < padded.length; i += 7) weeks.push(padded.slice(i, i + 7));

    const last30 = cells.slice(-30).map((c) => ({
      ...c,
      label: c.date ? new Date(`${c.date}T12:00:00`).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }) : '',
    }));

    // Personal records over the window
    let bestDay = 0;
    cells.forEach((c) => { if (c.sprints > bestDay) bestDay = c.sprints; });
    let bestWeek = 0;
    weeks.forEach((w) => {
      const total = w.reduce((a, c) => a + (c?.sprints || 0), 0);
      if (total > bestWeek) bestWeek = total;
    });
    return { weeks: weeks.slice(-12), last30, records: { bestDay, bestWeek } };
  }, [days]);

  if (statsQuery.isLoading) return null;

  const you = comparisonData?.user_rank?.weekly_sprints;
  const circleAvg = comparisonData?.community_stats?.avg_weekly_sprints;

  return (
    <div className="mb-8" data-testid="visualizations-section">
      <SectionEyebrow label="Visualizations" />

      {/* Contribution grid, 12 weeks */}
      <div className="p-6 sm:p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] mb-4" data-testid="contribution-grid">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-lg font-semibold text-[var(--ink)]">Sprint Consistency</h2>
          <p className="text-xs text-[var(--ink-3)]">Last 12 weeks · one square per day</p>
        </div>
        <div className="flex gap-[3px] overflow-x-auto pb-1">
          {weeks.map((week, wi) => (
            <div key={wi} className="flex flex-col gap-[3px]">
              {Array.from({ length: 7 }).map((_, di) => {
                const cell = week[di];
                return (
                  <div
                    key={di}
                    className={`w-3.5 h-3.5 rounded-[3px] ${cell ? gridCellClass(cell.sprints) : 'bg-transparent'}`}
                    title={cell ? `${cell.date}: ${cell.sprints} sprint${cell.sprints === 1 ? '' : 's'}` : ''}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-1.5 mt-3 text-[11px] text-[var(--ink-3)]">
          Less
          {[0, 1, 3, 5, 7].map((n) => (
            <span key={n} className={`w-3 h-3 rounded-[3px] inline-block ${gridCellClass(n)}`} />
          ))}
          More
        </div>
      </div>

      {/* 30-day sprints-per-day bar chart */}
      <div className="p-6 sm:p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] mb-4" data-testid="sprints-bar-chart">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <h2 className="text-lg font-semibold text-[var(--ink)]">Sprints per Day</h2>
          <p className="text-xs text-[var(--ink-3)]">Last 30 days</p>
        </div>
        <div className="h-48">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={last30} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--ink-3)' }} interval={4} tickLine={false} axisLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--ink-3)' }} tickLine={false} axisLine={false} />
              <ReTooltip
                formatter={(v) => [`${v} sprint${v === 1 ? '' : 's'}`, null]}
                labelFormatter={(l) => l}
                cursor={{ fill: 'var(--paper)' }}
              />
              <Bar dataKey="sprints" fill="var(--ink)" radius={[3, 3, 3, 3]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Personal records + Circle comparison */}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="p-6 sm:p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)]" data-testid="personal-records">
          <h2 className="text-lg font-semibold text-[var(--ink)] mb-3">Personal Records</h2>
          <div className="space-y-2 text-sm text-[var(--ink-3)]">
            <p><span className="font-semibold text-[var(--ink)]">Best week:</span> {records.bestWeek} sprint{records.bestWeek === 1 ? '' : 's'} <span className="text-[var(--ink-3)]">· last 12 weeks</span></p>
            <p><span className="font-semibold text-[var(--ink)]">Best day:</span> {records.bestDay} sprint{records.bestDay === 1 ? '' : 's'} <span className="text-[var(--ink-3)]">· last 12 weeks</span></p>
          </div>
        </div>
        <div className="p-6 sm:p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)]" data-testid="circle-comparison">
          <h2 className="text-lg font-semibold text-[var(--ink)] mb-3">Your pace &amp; overall</h2>
          {you != null && circleAvg != null ? (
            <div className="space-y-2 text-sm text-[var(--ink-3)]">
              <p><span className="font-semibold text-[var(--ink)]">You:</span> {you} sprint{you === 1 ? '' : 's'} <span className="text-[var(--ink-3)]">· this week</span></p>
              <p><span className="font-semibold text-[var(--ink)]">Active-member average:</span> {Math.round(circleAvg)} sprints <span className="text-[var(--ink-3)]">· this week</span></p>
            </div>
          ) : (
            <p className="text-sm text-[var(--ink-3)]">Comparison data isn't available yet.</p>
          )}
        </div>
      </div>
    </div>
  );
};
