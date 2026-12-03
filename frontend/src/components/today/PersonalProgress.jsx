import { useEffect, useState } from 'react';
import { CircleAlert, RotateCw } from 'lucide-react';
import usePersonalProgress from '@/hooks/usePersonalProgress';

const periodValue = (value) => value === 'today' ? 'today' : 'week';
const inclusiveEnd = (value) => {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
};

function PeriodControls({ period, onChange }) {
  return (
    <div className="inline-flex shrink-0 rounded-full border border-[var(--border-light)] bg-[var(--paper)]" role="group" aria-label="Progress period">
      <button
        type="button"
        onClick={() => onChange('today')}
        aria-pressed={period === 'today'}
        data-testid="progress-period-today"
        className={`min-h-11 min-w-11 rounded-full px-2 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] ${period === 'today' ? 'bg-[var(--surface)] font-medium text-[var(--ink)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'}`}
      >
        Today
      </button>
      <button
        type="button"
        onClick={() => onChange('week')}
        aria-pressed={period === 'week'}
        data-testid="progress-period-week"
        className={`min-h-11 min-w-11 rounded-full px-2 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] ${period === 'week' ? 'bg-[var(--surface)] font-medium text-[var(--ink)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'}`}
      >
        This week
      </button>
    </div>
  );
}

function Metric({ label, value, suffix = '', testId }) {
  return (
    <div className="min-w-0">
      <p className="font-display text-lg font-semibold leading-5 tabular-nums text-[var(--ink)]" data-testid={testId}>
        {value}{suffix && <span className="ml-1 text-sm font-normal text-[var(--ink-2)]"> {suffix}</span>}
      </p>
      <p className="mt-0.5 text-xs leading-[14px] text-[var(--ink-2)]">{label}</p>
    </div>
  );
}

function formatCompletedAt(value, timezone) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || 'Date unavailable';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(date);
  } catch {
    return value;
  }
}

function Metrics({ data }) {
  return (
    <div className="grid grid-cols-3 gap-3 border-t border-[var(--border-light)] pt-2" aria-label="Progress totals">
      <div className="min-w-0">
        <p className="font-display text-lg font-semibold leading-5 tabular-nums text-[var(--ink)]" data-testid="personal-progress-sprints">{data.sprints_completed}</p>
        <p className="mt-0.5 text-xs leading-[14px] text-[var(--ink-2)]">
          Sprints completed
        </p>
      </div>
      <Metric label="Commitments completed" value={data.commitments_completed} testId="personal-progress-commitments" />
      <Metric label="Focus time" value={data.focus_minutes} suffix="min" testId="personal-progress-focus" />
    </div>
  );
}

function LoadingState({ details }) {
  return (
    <div role="status" aria-label="Loading personal progress" data-testid="personal-progress-loading" className="space-y-3">
      <span className="sr-only">Loading your progress</span>
      <div className="h-4 w-32 rounded bg-[var(--section-tint)]" />
      <div className={`grid grid-cols-3 gap-3 ${details ? 'pt-2' : ''}`}>
        {[0, 1, 2].map((item) => <div key={item} className="h-10 rounded-md bg-[var(--section-tint)]" />)}
      </div>
    </div>
  );
}

export default function PersonalProgress({ user, onViewResults, initialPeriod = 'week', details = false }) {
  const [period, setPeriod] = useState(() => periodValue(initialPeriod));
  const { data, isLoading, isError, refetch } = usePersonalProgress(user, period);

  useEffect(() => {
    setPeriod(periodValue(initialPeriod));
  }, [initialPeriod]);

  const title = details ? 'Your results' : 'Your progress';

  return (
    <section
      aria-label={title}
      data-testid="personal-progress"
      className={`w-full text-[var(--ink)] ${details ? 'space-y-5 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5' : 'space-y-2 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] px-3 py-1.5'}`}
    >
      <header className={`flex min-h-11 flex-wrap items-center justify-between gap-x-2 gap-y-1 ${details ? 'sm:flex-nowrap' : ''}`}>
        <h2 className={`shrink-0 font-display font-semibold ${details ? 'text-xl leading-7' : 'text-xs leading-5'}`} data-testid="personal-progress-title">
          {title}
        </h2>
        <div className="ml-auto flex min-w-0 items-center gap-1">
          <PeriodControls period={period} onChange={setPeriod} />
          {!details && (
            <button
              type="button"
              onClick={() => onViewResults?.(period)}
              data-testid="personal-progress-results"
              className="min-h-11 shrink-0 rounded-full px-1 text-xs text-[var(--ink-2)] underline decoration-[var(--line-strong)] underline-offset-4 transition-colors hover:text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
            >
              View results
            </button>
          )}
        </div>
      </header>

      {isLoading ? <LoadingState details={details} /> : isError || !data ? (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-2" role="alert" data-testid="personal-progress-error">
          <p className="flex items-center gap-2 text-sm text-[var(--error)]">
            <CircleAlert size={16} strokeWidth={1.5} aria-hidden="true" />
            Progress is unavailable right now.
          </p>
          <button
            type="button"
            onClick={() => refetch?.()}
            data-testid="personal-progress-retry"
            className="inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
          >
            <RotateCw size={14} strokeWidth={1.5} aria-hidden="true" />
            Try again
          </button>
        </div>
      ) : data ? (
        <div className={details ? 'space-y-5' : ''}>
          {details && (
            <p className="text-sm leading-5 text-[var(--ink-2)]" data-testid="personal-progress-range">
              {data.start_date} to {inclusiveEnd(data.end_date)}{data.timezone ? ` · ${data.timezone}` : ''}
            </p>
          )}
          <Metrics data={data} />
          {!details && period === 'week' && Number.isInteger(data.weekly_goal) && data.weekly_goal > 0 && (
            <p className="text-xs leading-4 text-[var(--ink-2)]" data-testid="personal-progress-goal">{data.sprints_completed} of {data.weekly_goal} planned Sprints complete</p>
          )}
          {details && (
            <>
              {period === 'week' && Number.isInteger(data.weekly_goal) && data.weekly_goal > 0 && (
                <p className="text-sm text-[var(--ink-2)]" data-testid="personal-progress-goal">Weekly goal: {data.weekly_goal} Sprints</p>
              )}
              <section aria-labelledby="personal-progress-sprint-heading">
                <h3 id="personal-progress-sprint-heading" className="mb-2 text-sm font-semibold text-[var(--ink)]">Completed Sprints</h3>
                {data.history.length ? (
                  <ol className="divide-y divide-[var(--border-light)] border-y border-[var(--border-light)]" data-testid="personal-progress-history">
                    {[...data.history].sort((a, b) => new Date(a.completed_at) - new Date(b.completed_at)).map((sprint) => (
                      <li key={sprint.id} data-testid={`personal-progress-sprint-${sprint.id}`} className="flex min-h-14 items-center justify-between gap-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[var(--ink)]">{sprint.title || 'Sprint'}</p>
                          <time className="text-xs text-[var(--ink-2)]" dateTime={sprint.completed_at}>
                            {formatCompletedAt(sprint.completed_at, data.timezone)}
                          </time>
                        </div>
                        <span className="shrink-0 text-sm tabular-nums text-[var(--ink-2)]">{sprint.duration_minutes} min</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="rounded-xl border border-dashed border-[var(--border-light)] px-4 py-3 text-sm text-[var(--ink-2)]">No completed Sprints in this period.</p>
                )}
              </section>
              <section aria-labelledby="personal-progress-daily-heading">
                <h3 id="personal-progress-daily-heading" className="mb-2 text-sm font-semibold text-[var(--ink)]">Daily totals</h3>
                {data.daily.length ? (
                  <ul className="divide-y divide-[var(--border-light)] border-y border-[var(--border-light)]" data-testid="personal-progress-daily">
                    {data.daily.map((day) => (
                      <li key={day.date} className="grid grid-cols-[minmax(72px,1fr)_repeat(3,minmax(0,1fr))] items-center gap-2 py-3 text-xs text-[var(--ink-2)]">
                        <time dateTime={day.date}>{day.date}</time>
                        <span className="text-right tabular-nums">{day.sprints_completed} {day.sprints_completed === 1 ? 'Sprint' : 'Sprints'}</span>
                        <span className="text-right tabular-nums">{day.commitments_completed} {day.commitments_completed === 1 ? 'Commitment' : 'Commitments'}</span>
                        <span className="text-right tabular-nums">{day.focus_minutes} min</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-xl border border-dashed border-[var(--border-light)] px-4 py-3 text-sm text-[var(--ink-2)]">No daily totals in this period.</p>
                )}
              </section>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
