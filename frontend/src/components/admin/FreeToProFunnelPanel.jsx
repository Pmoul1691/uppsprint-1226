import { useCallback, useEffect, useState } from 'react';

const EXCLUDED_LABELS = [
  ['oneday', 'OneDay access'],
  ['complimentary', 'Complimentary access'],
  ['team', 'Team access'],
  ['founder', 'Founder access'],
  ['test', 'Test accounts'],
  ['other_signup_plan', 'Other signup plans'],
];

function count(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString() : '0';
}

function knownCount(value) {
  return value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? 'Unknown'
    : count(value);
}

function percentage(value) {
  return Number.isFinite(Number(value)) ? `${Number(value)}%` : '·';
}

function formatDate(value) {
  if (!value) return '·';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
}

export default function FreeToProFunnelPanel({ API_URL, token }) {
  const [days, setDays] = useState(30);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState('loading');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async (signal) => {
    setState('loading');
    setData(null);
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/admin/analytics/free-to-pro-funnel?days=${days}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        if (signal.aborted) return;
        throw new Error(body.detail || `The report could not be loaded (${response.status}).`);
      }
      const result = await response.json();
      if (signal.aborted) return;
      setData(result);
      setState('ready');
    } catch (requestError) {
      if (signal.aborted || requestError.name === 'AbortError') return;
      setError(requestError.message || 'Check your connection and try again.');
      setState('error');
    }
  }, [API_URL, days, token]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load, retry]);

  const cohort = data?.cohort;
  const stages = data?.stages || [];
  const sources = data?.sources || [];
  const features = data?.upgrade_features || [];
  const noEligibleSignups = state === 'ready' && Number(cohort?.free_signups || 0) === 0;
  const stageRows = stages.length ? stages.map((stage) => (
    <tr key={stage.key}>
      <td className="px-4 py-3 text-[var(--text-primary)]">{stage.label}</td>
      <td className="px-4 py-3 text-right font-medium text-[var(--text-primary)]">{count(stage.count)}</td>
      <td className="px-4 py-3 text-right text-[var(--text-secondary)]">{percentage(stage.rate)}</td>
    </tr>
  )) : (
    <tr><td colSpan={3} className="px-4 py-5 text-center text-sm text-[var(--text-light)]">No milestone data is available for this period.</td></tr>
  );
  const sourceRows = sources.length ? sources.map((source) => (
    <tr key={source.source}>
      <td className="px-3 py-3 text-[var(--text-primary)]">{source.source || 'Unknown'}</td>
      <td className="px-3 py-3 text-right">{count(source.signups)}</td>
      <td className="px-3 py-3 text-right">{count(source.first_sprint)}</td>
      <td className="px-3 py-3 text-right">{count(source.upgrade_intent)}</td>
      <td className="px-3 py-3 text-right">{count(source.paid)}</td>
    </tr>
  )) : (
    <tr><td colSpan={5} className="px-3 py-5 text-center text-sm text-[var(--text-light)]">No acquisition source data for this period.</td></tr>
  );
  const featureRows = features.length ? features.map((feature) => (
    <tr key={feature.feature_key}>
      <td className="px-4 py-3 text-[var(--text-primary)]">{feature.feature_key}</td>
      <td className="px-4 py-3 text-right">{count(feature.members)}</td>
      <td className="px-4 py-3 text-right">{count(feature.paid_members)}</td>
    </tr>
  )) : (
    <tr><td colSpan={3} className="px-4 py-5 text-center text-sm text-[var(--text-light)]">No upgrade feature clicks in this period.</td></tr>
  );
  const noteItems = data?.notes?.map((note, index) => <li key={`${index}-${note}`}>{note}</li>);

  return (
    <section
      className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6"
      data-testid="free-pro-funnel"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">Free-to-Pro funnel</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Signup cohorts from the selected period. Each milestone is measured within the same cohort, not as an enforced sequence.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          <span>Signup period</span>
          <select
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-[var(--text-primary)]"
            data-testid="free-pro-funnel-period"
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </label>
      </div>

      {state === 'loading' && (
        <p className="py-10 text-center text-sm text-[var(--text-secondary)]" role="status" data-testid="free-to-pro-loading">
          Loading the Free-to-Pro report…
        </p>
      )}

      {state === 'error' && (
        <div className="mt-5 rounded-xl border border-[var(--status-error)]/30 bg-[var(--g-red-tile)] p-4" role="alert" data-testid="free-to-pro-error">
          <p className="text-sm font-medium text-[var(--status-error)]">We couldn't load this report.</p>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">{error}</p>
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="mt-3 rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover"
            data-testid="free-to-pro-retry"
          >
            Retry
          </button>
        </div>
      )}

      {state === 'ready' && data && (
        <div className="mt-5 space-y-6" data-testid="free-to-pro-report">
          <div className="rounded-xl bg-[var(--section-tint)] p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                {count(cohort?.free_signups)} eligible Free signups
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {formatDate(data.period_start)} to {formatDate(data.period_end)}
              </p>
            </div>
            {cohort?.definition && (
              <p className="mt-2 text-sm text-[var(--text-secondary)]">{cohort.definition}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[var(--text-secondary)]">
              <span>
                Older signups with unknown access plan: <strong className="text-[var(--text-primary)]">{knownCount(cohort?.unknown_signup_plan)}</strong>
              </span>
              <span>Older account payment status without reliable history is unknown, not assumed to be zero.</span>
              <span>
                Excluded from this cohort:
                {EXCLUDED_LABELS.map(([key, label]) => (
                  <span key={key} className="ml-2 whitespace-nowrap">
                    {label} {count(cohort?.excluded?.[key])}
                  </span>
                ))}
              </span>
            </div>
          </div>

          {noEligibleSignups && (
            <p className="rounded-xl border border-[var(--border-light)] p-4 text-sm text-[var(--text-secondary)]" data-testid="free-to-pro-empty">
              No eligible Free signups were recorded in this period.
            </p>
          )}

          <div>
            <h3 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Cohort milestones</h3>
            <div className="overflow-x-auto rounded-xl border border-[var(--border-light)]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--section-tint)] text-xs uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Milestone</th>
                    <th className="px-4 py-3 text-right font-medium">Members</th>
                    <th className="px-4 py-3 text-right font-medium">Of cohort</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-light)]" children={stageRows} />
              </table>
            </div>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              Paid means a positive Stripe invoice. Complimentary and founder access are not conversions.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Acquisition sources</h3>
              <div className="overflow-x-auto rounded-xl border border-[var(--border-light)]">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[var(--section-tint)] text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-3 font-medium">Source</th>
                      <th className="px-3 py-3 text-right font-medium">Signups</th>
                      <th className="px-3 py-3 text-right font-medium">Sprint</th>
                      <th className="px-3 py-3 text-right font-medium">Intent</th>
                      <th className="px-3 py-3 text-right font-medium">Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-light)]" children={sourceRows} />
                </table>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-[var(--text-primary)]">Upgrade feature interest</h3>
              <div className="overflow-x-auto rounded-xl border border-[var(--border-light)]">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[var(--section-tint)] text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Feature</th>
                      <th className="px-4 py-3 text-right font-medium">Members</th>
                      <th className="px-4 py-3 text-right font-medium">Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-light)]" children={featureRows} />
                </table>
              </div>
            </div>
          </div>

          {data.notes?.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--text-secondary)]" data-testid="free-to-pro-notes" children={noteItems} />
          )}
        </div>
      )}
    </section>
  );
}