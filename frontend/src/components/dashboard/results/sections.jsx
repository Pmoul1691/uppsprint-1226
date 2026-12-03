import React from 'react';
import { motion } from 'framer-motion';
import CircleTooltip from '../../CircleTooltip';
import { TAB_LABELS } from '../Header';
import { FOCUS_MINUTES } from '@/utils/constants';
import { getSprintsPerDay } from '@/components/focus/sprintConstants';
import { ArrowRight, BarChart3, Check, CircleCheck, Flame, Timer } from 'lucide-react';

/* ─── shared eyebrow + ruled divider, matches Focus + Coworking voice ─── */
const SectionEyebrow = ({ label }) => (
  <div className="flex items-center gap-3 mb-4">
    <p className="font-sans text-xs font-medium text-[var(--ink-3)] whitespace-nowrap">
      {label}
    </p>
    <div className="h-px flex-1 bg-[var(--line)]" />
  </div>
);

/* Light-design tokens shared by the Progress sections. */
const BIG_NUMBER_STYLE = { fontFamily: 'var(--font-heading)', fontWeight: 600, letterSpacing: '-0.03em' };
const STAT_LABEL = 'font-sans text-xs font-medium text-[var(--ink-3)]';
const STAT_TILE = 'rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6';
const EMPTY_PANEL = 'rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)] py-10 px-8 text-center';
const ROW = 'rounded-xl bg-[var(--paper)]';

/* Big punchy headline metrics at the very top of the Results tab, instant
 * "look what you shipped" dopamine hit (Phase 3 / Results polish). */
export const ResultsHeadlineHero = ({ streak = 0, tasksShipped = 0, tasksScope = 'lifetime', weekSprints = 0, hasHistory = false, setActiveTab }) => {
  const secondary = [
    { value: tasksShipped, label: tasksScope === 'lifetime' ? 'commitments executed' : 'commitments completed', scope: tasksScope },
    { value: weekSprints, label: 'sprints', scope: 'this week' },
  ];
  return (
    <div data-testid="results-headline-hero" className="mb-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
      {/* Streak tile. Zero streak is shown ONCE, honestly, with a Start today action. */}
      <div className={STAT_TILE} data-testid="results-metric-0">
        {streak > 0 ? (
          <div>
            <p className={STAT_LABEL}>day streak</p>
            <div className="mt-2.5 flex items-center gap-3 flex-wrap">
              <p className="leading-none text-[var(--ink)]" style={{ ...BIG_NUMBER_STYLE, fontSize: '2.5rem' }}>
                {streak.toLocaleString()}
              </p>
              {streak >= 7 && (
                <span className="px-3 py-1 rounded-full bg-[var(--paper)] text-[var(--ink)] text-xs font-semibold tracking-wide inline-flex items-center gap-1.5" data-testid="streak-badge-7day">
                  <Flame size={14} strokeWidth={1.5} aria-hidden="true" />7-day streak{streak >= 14 ? ' +' : ''}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm text-[var(--ink-2)] first-letter:uppercase">current</p>
          </div>
        ) : (
          <div data-testid="zero-streak">
            <p className={STAT_LABEL}>Streak</p>
            <p className="mt-2.5 leading-tight text-[var(--ink)]" style={{ ...BIG_NUMBER_STYLE, fontSize: '1.75rem' }}>
              {hasHistory ? 'Streak paused.' : 'No streak yet.'}
            </p>
            <p className="text-sm text-[var(--ink-2)] mt-1.5">
              {hasHistory ? 'One sprint restarts it.' : 'One sprint starts it.'}
            </p>
            {setActiveTab && (
              <button
                onClick={() => setActiveTab('Focus')}
                className="mt-3.5 inline-flex items-center gap-1.5 rounded-full bg-app-action text-[var(--app-on-action)] text-sm font-semibold px-4 py-[9px] hover:bg-app-action-hover transition-colors"
                data-testid="start-today-btn"
              >
                Start today →
              </button>
            )}
          </div>
        )}
      </div>

      {/* Secondary metrics: label, big number, short caption. */}
      {secondary.map(({ value, label, scope }, i) => (
        <div
          key={i}
          className={STAT_TILE}
          data-testid={`results-metric-${i + 1}`}
        >
          <p className={STAT_LABEL}>{label}</p>
          <p className="mt-2.5 leading-none text-[var(--ink)]" style={{ ...BIG_NUMBER_STYLE, fontSize: '2.5rem' }}>
            {value.toLocaleString()}
          </p>
          <p className="mt-1.5 text-sm text-[var(--ink-2)] first-letter:uppercase">{scope}</p>
        </div>
      ))}
    </div>
  );
};

/* Weekly rhythm, folds the retired Analytics "weekly view" into Results as a
 * lightweight, dependency-free 7-day sprint strip (no Recharts). Personal only. */
export const WeeklyRhythmSection = ({ weeklyData = [], weekStats = {}, borderColor, cardBg, textPrimary, textSecondary }) => {
  const days = Array.isArray(weeklyData) ? weeklyData : [];
  const maxSprints = Math.max(1, ...days.map((d) => d?.sprints || 0));
  const focusMinutes = weekStats.focusMinutes || 0;
  const focusLabel = focusMinutes >= 60 ? `${Math.floor(focusMinutes / 60)}h ${focusMinutes % 60}m` : `${focusMinutes}m`;
  const fmtDay = (raw) => {
    if (raw == null) return '';
    if (/\d/.test(String(raw))) {
      const parsed = new Date(raw);
      if (!isNaN(parsed.getTime())) return parsed.toLocaleDateString('en-US', { weekday: 'short' });
    }
    return String(raw).slice(0, 3);
  };
  return (
    <>
      <SectionEyebrow label="This Week" />
      <div className="px-6 sm:px-8 py-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] mb-7" data-testid="weekly-rhythm-section">
        <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
          <div>
            <h2 className={`text-lg font-semibold ${textPrimary}`}>Sprint Rhythm</h2>
            <p className="text-sm text-[var(--ink-3)] mt-0.5">Last 7 days</p>
          </div>
          <div className="flex items-center gap-8">
            <div className="text-right">
              <p className={`text-[1.75rem] leading-none ${textPrimary}`} style={BIG_NUMBER_STYLE}>{focusLabel}</p>
              <p className="mt-1.5 text-xs text-[var(--ink-3)]">Focus · this week</p>
            </div>
            <div className="text-right">
              <p className={`text-[1.75rem] leading-none ${textPrimary}`} style={BIG_NUMBER_STYLE}>{weekStats.tasksCompleted || 0}</p>
              <p className="mt-1.5 text-xs text-[var(--ink-3)]">Commitments · this week</p>
            </div>
          </div>
        </div>
        {days.length > 0 ? (
          <div className="flex items-end justify-between gap-2 sm:gap-3" data-testid="weekly-rhythm-bars">
            {days.map((d, i) => {
              const sprints = d?.sprints || 0;
              const heightPct = (sprints / maxSprints) * 100;
              const isToday = i === days.length - 1;
              return (
                <div key={i} className="flex-1 flex flex-col items-center gap-1.5">
                  <span className={`text-xs font-semibold ${sprints > 0 ? textPrimary : 'text-[var(--ink-3)]'}`}>{sprints || ''}</span>
                  <div className="w-full flex items-end justify-center h-28">
                    <div
                      className={`w-full max-w-[2.75rem] rounded-md transition-[height] duration-500 ${isToday ? 'bg-app-action' : sprints > 0 ? 'bg-[var(--ink)]' : 'bg-[var(--paper)]'}`}
                      style={{ height: sprints > 0 ? `${Math.max(heightPct, 8)}%` : '6px' }}
                    />
                  </div>
                  <span className={`text-[11px] ${isToday ? `${textPrimary} font-bold` : 'text-[var(--ink-3)]'}`}>{fmtDay(d?.day)}</span>
                </div>
              );
            })}
          </div>
        ) : (
          /* Empty state with semantic action and muted cues. */
          <div className={EMPTY_PANEL}>
            <BarChart3 className="mx-auto mb-3 h-9 w-9 text-[var(--ink-3)]" strokeWidth={1.5} aria-hidden="true" />
            <p className={`font-semibold text-sm ${textPrimary} mb-1`}>No Sprints logged this week yet.</p>
            <p className="text-xs text-[var(--ink-3)]">Start a Sprint in Focus to build your rhythm.</p>
          </div>
        )}
      </div>
    </>
  );
};

/* Visible Results-dashboard sections extracted from DashboardPage (Phase 3). */
export const CompletedTodaySection = ({ completedToday, borderColor, cardBg, textPrimary, textSecondary }) => (
  <>
    <SectionEyebrow label="Completed Today" />
    <div className="p-6 sm:p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] mb-7">
      <div className="flex items-center justify-between mb-4">
        <div>
          <div>
            <h2 className={`text-lg font-semibold ${textPrimary}`}>Completed Today</h2>
            <p className="text-sm text-[var(--ink-3)] mt-0.5">{completedToday.length} commitment{completedToday.length === 1 ? '' : 's'} done · today</p>
          </div>
        </div>
        {completedToday.length > 0 && (
          <div className="px-3 py-1.5 rounded-full bg-[var(--paper)] text-[var(--ink-2)] text-[13px] font-semibold">
            {completedToday.reduce((acc, t) => acc + (t.duration_minutes || 0), 0)} min total
          </div>
        )}
      </div>

      {completedToday.length > 0 ? (
        <div className="space-y-3">
          {completedToday.map((task, index) => (
            <div
              key={task.id || index}
              className={`flex items-center justify-between p-4 ${ROW}`}
            >
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-[var(--ink)] flex items-center justify-center flex-shrink-0">
                  <Check className="h-4 w-4 text-[var(--surface)]" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <div>
                  <p className={`font-medium ${textPrimary}`}>{task.title}</p>
                  {task.completed_at && (
                    <p className={`text-xs ${textSecondary}`}>
                      Completed at {new Date(task.completed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right">
                {task.duration_minutes ? (
                  <p className={`font-semibold ${textPrimary}`}>
                    {task.duration_minutes >= 60
                      ? `${Math.floor(task.duration_minutes / 60)}h ${task.duration_minutes % 60}m`
                      : `${task.duration_minutes}m`
                    }
                  </p>
                ) : (
                  <p className={`text-sm ${textSecondary}`}>No time tracked</p>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Empty state */
        <div className={EMPTY_PANEL}>
          <CircleCheck className="mx-auto mb-3 h-9 w-9 text-[var(--ink-3)]" strokeWidth={1.5} aria-hidden="true" />
          <p className={`font-semibold text-sm ${textPrimary} mb-1`}>Nothing closed yet today.</p>
          <p className="text-xs text-[var(--ink-3)]">Start a Sprint in {TAB_LABELS.Focus} to track your work.</p>
        </div>
      )}
    </div>
  </>
);

// ---------------------------------------------------------------------------
// Sprint check-ins ledger, the honest "what did I actually finish?" lines
// written in the post-sprint popup, grouped by day, newest first. Private to
// the user; renders nothing until they have logged at least one check-in.
// ---------------------------------------------------------------------------
const checkinDayLabel = (dateStr) => {
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = new Date();
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  if (dateStr === local(today)) return 'Today';
  if (dateStr === local(yesterday)) return 'Yesterday';
  const parsed = new Date(`${dateStr}T12:00:00`);
  if (isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
};

export const SprintCheckinsSection = ({ reflections = [], borderColor, cardBg, textPrimary, textSecondary }) => {
  if (!reflections.length) return null;

  const byDay = [];
  const dayIndex = {};
  reflections.forEach((r) => {
    if (!r?.text) return;
    const key = r.date || 'Earlier';
    if (!(key in dayIndex)) {
      dayIndex[key] = byDay.length;
      byDay.push({ date: key, items: [] });
    }
    byDay[dayIndex[key]].items.push(r);
  });

  return (
    <>
      <SectionEyebrow label="Sprint Check-ins" />
      <div className="p-6 sm:p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] mb-7" data-testid="sprint-checkins-section">
        <div className="mb-4">
          <div>
            <h2 className={`text-lg font-semibold ${textPrimary}`}>Sprint Check-ins</h2>
            <p className="text-sm text-[var(--ink-3)] mt-0.5">What you actually finished, in your own words</p>
          </div>
        </div>
        <div className="space-y-5">
          {byDay.map((day) => (
            <div key={day.date}>
              <p className="text-xs font-medium mb-2 text-[var(--ink-3)]">
                {checkinDayLabel(day.date)}
              </p>
              <div className="space-y-2">
                {day.items.map((r, i) => (
                  <div
                    key={r.reflection_id || i}
                    className={`p-4 ${ROW}`}
                  >
                    <p className={`text-sm ${textPrimary}`}>{r.text}</p>
                    <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                      {r.task_title && (
                        <p className={`text-xs ${textSecondary}`}>Intention: {r.task_title}</p>
                      )}
                      {r.sprint_minutes ? (
                        <p className={`text-xs ${textSecondary}`}>· {r.sprint_minutes} min sprint</p>
                      ) : null}
                      {r.created_at && (
                        <p className={`text-xs ${textSecondary}`}>
                          · {new Date(r.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
};

export const AverageMetricsSection = ({ avgMetrics, borderColor, cardBg, textPrimary, textSecondary }) => (
  <>
    <SectionEyebrow label="Execution Averages" />
    <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-7">
      {/* Avg Sprint Time */}
      <div className={STAT_TILE}>
        <p className={STAT_LABEL}>Avg Sprint Time</p>
        <p className={`mt-2.5 leading-none text-[2rem] ${textPrimary}`} style={BIG_NUMBER_STYLE}>
          {avgMetrics.avgSprintTime > 0 ? `${avgMetrics.avgSprintTime}m` : '--'}
        </p>
        <p className="mt-1.5 text-sm text-[var(--ink-2)]">Per completed Sprint · lifetime</p>
      </div>

      {/* Avg Task Time */}
      <div className={STAT_TILE}>
        <p className={STAT_LABEL}>Avg Commitment Time</p>
        <p className={`mt-2.5 leading-none text-[2rem] ${textPrimary}`} style={BIG_NUMBER_STYLE}>
          {avgMetrics.avgTaskTime > 0 ? `${avgMetrics.avgTaskTime}m` : '--'}
        </p>
        <p className="mt-1.5 text-sm text-[var(--ink-2)]">Per completed commitment</p>
      </div>

      {/* Total Completed */}
      <div className={`${STAT_TILE} col-span-2 md:col-span-1`}>
        <p className={STAT_LABEL}>Total Completed</p>
        <p className={`mt-2.5 leading-none text-[2rem] ${textPrimary}`} style={BIG_NUMBER_STYLE}>
          {avgMetrics.totalTasksCompleted || 0}
        </p>
        <p className="mt-1.5 text-sm text-[var(--ink-2)]">Commitments · lifetime</p>
      </div>
    </div>
  </>
);


/* Bottom two-column block: Recently Completed + Today's Progress detail
 * (extracted verbatim from DashboardPage, Phase 3). */
const SPRINT_DURATIONS = Array.from({ length: 6 }, () => FOCUS_MINUTES);

/* Group the work log by calendar day and insert honest "no work logged" markers
 * for the gap days between entries (last 7 days window). */
const buildWorkLogDays = (items) => {
  const byDate = {};
  items.forEach((c) => {
    const ts = c.completed_at || c.updated_at || '';
    const key = ts.slice(0, 10) || 'earlier';
    (byDate[key] = byDate[key] || []).push(c);
  });
  const days = [];
  const pad = (n) => String(n).padStart(2, '0');
  for (let i = 1; i <= 7; i++) { // yesterday back 7 days (today lives in Completed Today)
    const d = new Date(Date.now() - i * 86400000);
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    days.push({
      key,
      label: i === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
      items: byDate[key] || [],
    });
  }
  // Trim trailing empty days so a sparse log doesn't render 7 empty rows.
  while (days.length && days[days.length - 1].items.length === 0) days.pop();
  return days;
};

export const BottomSection = ({ recentCommitments, stats, focusMinutesToday = 0, circleStats, isDarkMode, setActiveTab, borderColor, cardBg, textPrimary, textSecondary }) => (
  <>
    <SectionEyebrow label="Work Log" />
    <div className="grid lg:grid-cols-2 gap-4">
      {/* Recently Completed Tasks */}
      <div className="p-6 sm:p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
        <div className="flex items-center justify-between mb-4">
          <h2 className={`text-lg font-semibold ${textPrimary}`}>Recently Completed <span className="text-xs font-normal text-[var(--ink-3)]">· before today</span></h2>
          <button
            onClick={() => setActiveTab('Commitments')}
            className="text-sm font-medium text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors"
          >
            View all →
          </button>
        </div>
        <div className="space-y-3">
          {recentCommitments.length > 0 ? (
            buildWorkLogDays(recentCommitments).map((day) => (
              <div key={day.key}>
                <p className="text-xs font-medium mb-1.5 text-[var(--ink-3)]">{day.label}</p>
                {day.items.length === 0 ? (
                  <p className={`text-xs italic ${textSecondary} py-1.5`} data-testid={`worklog-empty-${day.key}`}>No work logged</p>
                ) : (
                  <div className="space-y-2">
                    {day.items.map((commitment, i) => (
              <div
                key={commitment.commitment_id || commitment.id || i}
                /* neutral row instead of a tinted panel */
                className={`flex items-center gap-3 p-3 rounded-xl ${
                  isDarkMode ? 'bg-neutral-900' : 'bg-[#F7F7F9]'
                }`}
              >
                <div className="w-5 h-5 rounded-full bg-[var(--ink)] flex items-center justify-center flex-shrink-0">
                  <Check className="h-3 w-3 text-[var(--surface)]" strokeWidth={2} aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <span className={`block text-sm ${textPrimary} truncate`}>
                    {commitment.title}
                  </span>
                  <div className="flex items-center gap-2 mt-0.5">
                    {commitment.duration_minutes && (
                      <span className={`text-xs ${textSecondary}`}>
                        <><Timer className="inline h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" /> {commitment.duration_minutes} min</>
                      </span>
                    )}
                    {commitment.completed_at && (
                      <span className={`text-xs ${textSecondary}`}>
                        • {new Date(commitment.completed_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                      </span>
                    )}
                  </div>
                </div>
                {commitment.priority === 'high' && (
                  <span className="px-2 py-0.5 text-xs font-semibold border border-[var(--line)] text-app-action rounded-full flex-shrink-0">
                    High
                  </span>
                )}
              </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          ) : (
            /* Empty state. Brand-new members (0 lifetime sprints) get a
               start-your-first-sprint nudge; returning members with a quiet
               week get honest, non-shaming neutral copy. */
            (stats?.total_sprints_completed || 0) === 0 ? (
              <div className={`${EMPTY_PANEL} px-6`}>
                <CircleCheck className="mx-auto mb-3 h-8 w-8 text-[var(--ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                <p className={`font-semibold text-sm ${textPrimary} mb-2`}>Your first Sprint hasn&rsquo;t happened yet.</p>
                <button
                  onClick={() => setActiveTab('Focus')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink)] text-sm font-semibold px-4 py-2 hover:border-[var(--ink-3)] transition-colors"
                >
                  Start one now <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className={`${EMPTY_PANEL} px-6`}>
                <CircleCheck className="mx-auto mb-3 h-8 w-8 text-[var(--ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                <p className={`font-semibold text-sm ${textPrimary} mb-2`}>Nothing completed in the last few days.</p>
                <button
                  onClick={() => setActiveTab('Focus')}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink)] text-sm font-semibold px-4 py-2 hover:border-[var(--ink-3)] transition-colors"
                >
                  Pick up where you left off <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            )
          )}
        </div>
      </div>

      {/* Today's Progress */}
      <div className="p-6 sm:p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
        <h2 className={`text-lg font-semibold ${textPrimary} mb-4`}>Today's Progress</h2>

        {/* Sprint Progress */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <span className={`text-sm ${textSecondary}`}>Sprints Completed</span>
            <span className={`text-sm font-semibold ${textPrimary}`}>
              {stats?.sprints_today || 0} / {getSprintsPerDay()}
            </span>
          </div>
          {/* Progress track: neutral grey, ink fill */}
          <div className="h-3 rounded-full bg-[var(--paper)]">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${Math.min((stats?.sprints_today || 0) / getSprintsPerDay() * 100, 100)}%` }}
              className="h-full bg-[var(--ink)] rounded-full"
            />
          </div>
        </div>

        {/* Focus Time */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <span className={`text-sm ${textSecondary}`}>Focus Time Today</span>
            <span className={`text-sm font-semibold ${textPrimary}`}>
              {(focusMinutesToday / 60).toFixed(1)}h of {(getSprintsPerDay() * FOCUS_MINUTES / 60).toFixed(1)}h goal
            </span>
          </div>
          <div className="h-3 rounded-full bg-[var(--paper)]">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${Math.min((focusMinutesToday / (getSprintsPerDay() * FOCUS_MINUTES)) * 100, 100)}%` }}
              className="h-full bg-[var(--ink)] rounded-full"
            />
          </div>
        </div>

        {/* Sprint Schedule, dots */}
        <div>
          <p className={`text-sm ${textSecondary} mb-3`}>Sprint Schedule</p>
          <div className="grid grid-cols-6 gap-2">
            {[1, 2, 3, 4, 5, 6].map((num) => {
              const isCompleted = num <= (stats?.sprints_today || 0);
              const isCurrent = num === (stats?.sprints_today || 0) + 1;
              return (
                <div
                  key={num}
                  className={`aspect-square rounded-lg flex flex-col items-center justify-center gap-0.5 text-sm font-semibold transition-all ${
                    isCompleted
                      ? 'bg-[var(--ink)] text-[var(--surface)]'
                      : isCurrent
                        ? 'bg-[var(--surface)] text-app-action border-2 border-app-action border-dashed'
                        : isDarkMode
                          ? 'bg-[var(--paper)] text-[var(--ink-3)]'
                          : 'bg-[var(--paper)] text-[var(--ink-3)]'
                  }`}
                >
                  {isCompleted ? <Check className="h-4 w-4" strokeWidth={1.5} aria-label="Completed" /> : <span>{num}</span>}
                  <span className={`text-[9px] font-normal ${isCompleted ? 'text-[var(--surface)]' : ''}`}>{SPRINT_DURATIONS[num - 1]}m</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Circle Activity Summary */}
        {circleStats && Number.isFinite(circleStats.activeMembers) && (
          <div className="mt-6 pt-6 border-t border-[var(--line)]">
            <div className="flex items-center justify-between">
              <div>
                <p className={`text-sm ${textSecondary} flex items-center gap-1.5`}>
                  <CircleTooltip isDarkMode={isDarkMode}>Circle</CircleTooltip> Activity
                  <span
                    className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-[var(--line)] text-[10px] cursor-help select-none"
                    title="Members of your Circles who completed at least one Sprint today."
                    data-testid="circle-activity-tooltip"
                  >?</span>
                </p>
                <p className={`text-lg font-semibold ${textPrimary}`}>
                  Your Circle · {circleStats.activeMembers} member{circleStats.activeMembers === 1 ? '' : 's'} working today
                </p>
              </div>
              <button
                onClick={() => setActiveTab('Sprint Rooms')}
                className="px-4 py-2 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink)] text-sm font-semibold hover:border-[var(--ink-3)] transition-colors"
              >
                View Circle
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  </>
);

/* Motivational footer CTA (extracted verbatim from DashboardPage, Phase 3). */
export const MotivationalFooter = ({ stats, totalSprints = 0, setActiveTab, borderColor, cardBg, textPrimary }) => {
  // Context-aware: "first sprint" copy only for members with zero history.
  let line;
  if (stats?.current_streak > 0) {
    line = `${stats.current_streak} day streak. Keep building the habit.`;
  } else if (totalSprints > 0) {
    line = `Streak broken. It happens. One sprint starts the next one.`;
  } else {
    line = 'No Sprints yet. Your first one is ready when you are.';
  }
  return (
    <div className="mt-7 p-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] text-center">
      <p className={`text-lg ${textPrimary} mb-2`}>{line}</p>
      <button
        onClick={() => setActiveTab('Focus')}
        className="mt-4 px-[22px] py-[13px] bg-[var(--ink)] text-[var(--surface)] rounded-full text-base font-semibold hover:opacity-90 transition-colors"
      >
        {totalSprints > 0 && !(stats?.current_streak > 0) ? 'Start today' : 'Start Focus Sprint'}
      </button>
    </div>
  );
};
