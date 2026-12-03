import { useEffect, useRef, useState } from 'react';

function displayCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? count.toLocaleString() : '0';
}

function displayKnownCount(value) {
  if (value === null || value === undefined || value === '') return 'Not reported';
  const count = Number(value);
  return Number.isFinite(count) ? count.toLocaleString() : 'Not reported';
}

export function formatProgramPeriod(start, end) {
  const format = (value) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? null
      : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };
  const first = format(start);
  const last = format(end);
  if (first && last) return `${first} to ${last} UTC`;
  return 'Rolling 7 day window, UTC';
}

export default function CustomerProgramOverview({ API_URL = '', token, onViewMembers }) {
  const [summary, setSummary] = useState(null);
  const [requestState, setRequestState] = useState('loading');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const requestGeneration = ++generation.current;
    let active = true;
    setRequestState('loading');
    setError('');

    fetch(`${API_URL || ''}/api/admin/customer-program-summary`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.detail || `The program summary could not be loaded (${response.status}).`);
        }
        return response.json();
      })
      .then((data) => {
        if (!active || generation.current !== requestGeneration) return;
        setSummary(data);
        setRequestState('ready');
      })
      .catch((requestError) => {
        if (!active || requestError.name === 'AbortError' || generation.current !== requestGeneration) return;
        setError(requestError.message || 'Check your connection and try again.');
        setRequestState('error');
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [API_URL, token, retry]);

  const programs = Array.isArray(summary?.programs) ? summary.programs : [];
  const programByName = Object.fromEntries(programs.map((program) => [program.customer_program, program]));
  const period = formatProgramPeriod(summary?.period_start, summary?.period_end);

  return (
    <section
      className="mb-6 overflow-hidden rounded-2xl border border-[var(--border-light)] bg-[var(--surface)]"
      data-testid="customer-program-overview"
      aria-labelledby="customer-program-overview-heading"
    >
      <div className="flex flex-col gap-2 border-b border-[var(--border-light)] px-5 py-4 sm:flex-row sm:items-end sm:justify-between sm:px-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--app-action)]">Member activity</p>
          <h2 id="customer-program-overview-heading" className="mt-1 text-xl font-semibold text-[var(--text-primary)]">
            Member overview
          </h2>
        </div>
        <p className="text-xs text-[var(--text-secondary)]" data-testid="program-summary-period">
          Last 7 days · {period}
        </p>
      </div>

      {requestState === 'loading' && (
        <div className="grid gap-px bg-[var(--border-light)] sm:grid-cols-2" role="status" data-testid="program-summary-loading">
          {['oneday', 'upsprint'].map((program) => (
            <div key={program} className="animate-pulse bg-[var(--surface)] p-5 sm:p-6">
              <div className="h-5 w-24 rounded bg-[var(--section-tint)]" />
              <div className="mt-5 h-10 w-20 rounded bg-[var(--section-tint)]" />
              <div className="mt-5 grid grid-cols-3 gap-3">
                {[0, 1, 2].map((item) => <div key={item} className="h-12 rounded bg-[var(--section-tint)]" />)}
              </div>
            </div>
          ))}
        </div>
      )}

      {requestState === 'error' && (
        <div className="m-5 rounded-xl border border-[var(--status-error)]/25 bg-[var(--g-red-tile)] p-4 sm:m-6" role="alert" data-testid="program-summary-error">
          <p className="text-sm font-semibold text-[var(--status-error)]">Program activity is unavailable</p>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{error}</p>
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="mt-3 rounded-lg bg-app-action px-3.5 py-2 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover"
            data-testid="program-summary-retry"
          >
            Retry summary
          </button>
        </div>
      )}

      {requestState === 'ready' && (
        <>
          <div className="grid divide-y divide-[var(--border-light)] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            {[
              { id: 'oneday', name: 'OneDay', marker: 'bg-[#b67b47]' },
              { id: 'upsprint', name: 'UpSprint', marker: 'bg-app-action' },
            ].map(({ id, name, marker }) => {
              const program = programByName[id] || {};
              const activeMemberships = program.active_memberships;
              const inactiveMemberships = program.inactive_memberships;
              return (
                <article key={id} className="p-5 sm:p-6" data-testid={`program-summary-${id}`}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className={`h-2.5 w-2.5 rounded-full ${marker}`} aria-hidden="true" />
                      <h3 className="text-base font-semibold text-[var(--text-primary)]">{name}</h3>
                    </div>
                    <span className="text-xs text-[var(--text-secondary)]">All members</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onViewMembers(id)}
                    className="group mt-4 flex flex-col items-start gap-1 text-left"
                    aria-label={`View ${name} members`}
                    data-testid={`view-${id}-members`}
                  >
                    <span className="text-4xl font-semibold tracking-tight text-[var(--text-primary)] group-hover:text-app-action">
                      {displayCount(program.members)}
                    </span>
                    <span className="text-sm text-[var(--text-secondary)]">members</span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-app-action">
                      View members
                      <svg className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                        <path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                  </button>

                  <div className="mt-5 grid grid-cols-3 gap-3 border-t border-[var(--border-light)] pt-4">
                    <div>
                      <p className="text-lg font-semibold text-[var(--text-primary)]">{displayCount(program.new_members)}</p>
                      <p className="mt-0.5 text-xs leading-4 text-[var(--text-secondary)]">New in 7 days</p>
                    </div>
                    <div>
                      <p className="text-lg font-semibold text-[var(--text-primary)]">{displayCount(program.sprints_completed)}</p>
                      <p className="mt-0.5 text-xs leading-4 text-[var(--text-secondary)]">Sprints completed</p>
                    </div>
                    <div>
                      <p className="text-lg font-semibold text-[var(--text-primary)]">{displayCount(program.paid_members)}</p>
                      <p className="mt-0.5 text-xs leading-4 text-[var(--text-secondary)]">Paid members</p>
                    </div>
                  </div>

                  <p className="mt-3 text-xs leading-5 text-[var(--text-secondary)]">
                    {displayCount(program.members_with_completed_sprint)} members completed a Sprint in the last 7 days.
                  </p>
                  {id === 'oneday' && (activeMemberships != null || inactiveMemberships != null) && (
                    <p className="mt-2 rounded-lg bg-[var(--section-tint)] px-3 py-2 text-xs text-[var(--text-secondary)]" data-testid="oneday-membership-breakdown">
                      Memberships: {displayKnownCount(activeMemberships)} active, {displayKnownCount(inactiveMemberships)} inactive. Inactive OneDay members remain included above.
                    </p>
                  )}
                  {id === 'oneday' && activeMemberships == null && inactiveMemberships == null && (
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">Inactive OneDay memberships are included in the member total.</p>
                  )}
                </article>
              );
            })}
          </div>

          <div className="flex flex-col gap-1 border-t border-[var(--border-light)] bg-[var(--section-tint)]/55 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-xs leading-5 text-[var(--text-secondary)]">
              Paid members have confirmed payment history. This is not a count of current Pro access or monthly recurring revenue.
            </p>
            <p className="text-xs text-[var(--text-light)]" data-testid="program-summary-exclusions">
              {displayCount(summary?.excluded?.founder)} internal accounts and {displayCount(summary?.excluded?.test)} test accounts excluded
            </p>
          </div>
          {Array.isArray(summary?.notes) && summary.notes.length > 0 && (
            <details className="border-t border-[var(--border-light)] px-5 py-3 text-xs text-[var(--text-secondary)] sm:px-6">
              <summary className="cursor-pointer font-medium">About these numbers</summary>
              <ul className="mt-2 list-disc space-y-1 pl-4">
                {summary.notes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}