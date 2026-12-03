import { useState, useEffect, useCallback } from 'react';

const WINDOWS = [
  { label: 'All time', days: 0 },
  { label: 'Last 30 days', days: 30 },
  { label: 'Last 7 days', days: 7 },
];

const formatKey = (key) =>
  (key || 'unknown')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());

const formatDate = (iso) => {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return null;
  }
};

const FALLBACK_DECISION = {
  recorded_on: '2026-08-21',
  keep: ['sprint', 'room', 'commitments', 'coach', 'plan'],
  demote: ['people'],
  basis: 'No production picks are recorded yet; this first pass prioritizes the daily work loop.',
};

const QuickLaunchSummaryCard = ({ token, API_URL }) => {
  const [days, setDays] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = `${API_URL}/api/analytics/quicklaunch/summary${days > 0 ? `?days=${days}` : ''}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `HTTP ${res.status}`);
      }
      setData(await res.json());
    } catch (e) {
      setError(e.message || 'Failed to load Quick Launch data');
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, days]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const picks = data?.picks_by_action || [];
  const maxCount = picks.length > 0 ? picks[0].count : 1; // already sorted desc
  const decision = data?.nav_decision || FALLBACK_DECISION;

  return (
    <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-1">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">Quick Launch Picks</h2>
          {data && !loading && (
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              {data.total_picks} total picks · {data.dismiss_forever_count} dismissed forever
              {data.period_days !== 'all' && ` · last ${data.period_days} days`}
            </p>
          )}
        </div>

        {/* Window selector */}
        <div className="flex gap-1 bg-[var(--section-tint)] rounded-lg p-1">
          {WINDOWS.map((w) => (
            <button
              key={w.days}
              onClick={() => setDays(w.days)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                days === w.days
                  ? 'bg-[var(--surface)] text-app-action shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)] px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-primary)]">Nav decision</p>
          <p className="text-[11px] text-[var(--text-secondary)]">recorded {decision.recorded_on}</p>
        </div>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{decision.basis}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-app-action/10 px-2 py-1 font-medium text-app-action">
            Keep: {decision.keep.map(formatKey).join(' · ')}
          </span>
          <span className="rounded-full bg-[var(--bg-primary)] px-2 py-1 font-medium text-[var(--text-secondary)]">
            Demote: {decision.demote.map(formatKey).join(' · ')}
          </span>
        </div>
      </div>

      {/* Body */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="animate-spin w-7 h-7 border-2 border-app-action border-t-transparent rounded-full" />
        </div>
      ) : error ? (
        <div className="py-10 text-center">
          <p className="text-red-500 font-medium text-sm">{error}</p>
          <button
            onClick={fetchData}
            className="mt-3 px-4 py-2 rounded-lg bg-app-action text-white text-sm font-medium hover:bg-app-action-hover transition-colors"
          >
            Retry
          </button>
        </div>
      ) : picks.length === 0 ? (
        <div className="py-12 text-center">
          <svg
            className="w-12 h-12 mx-auto mb-3 text-[var(--border-light)]"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3.75 6A2.25 2.25 0 016 3.75h12A2.25 2.25 0 0120.25 6v12A2.25 2.25 0 0118 20.25H6A2.25 2.25 0 013.75 18V6z"
            />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M8.25 12h7.5M12 8.25v7.5"
            />
          </svg>
          <p className="text-[var(--text-secondary)] font-medium">No Quick Launch picks yet</p>
          <p className="text-sm text-[var(--text-light)] mt-1">
            Data will appear as members use the inline Home actions.
          </p>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {picks.map((row) => {
            const pct = maxCount > 0 ? Math.round((row.count / maxCount) * 100) : 0;
            const lastSeen = formatDate(row.last_seen);
            return (
              <div key={row.action_key} className="flex items-center gap-4">
                <div className="w-36 flex-shrink-0">
                  <div className="text-sm text-[var(--text-primary)] font-medium leading-tight">
                    {formatKey(row.action_key)}
                  </div>
                  {lastSeen && (
                    <div className="text-[10px] text-[var(--text-light)] mt-0.5">last: {lastSeen}</div>
                  )}
                </div>
                <div className="flex-1 bg-[var(--section-tint)] rounded-full h-8 overflow-hidden">
                  <div
                    className="bg-app-action h-full rounded-full flex items-center justify-end pr-3 transition-all duration-500"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  >
                    <span className="text-white text-sm font-medium">{row.count}</span>
                  </div>
                </div>
                <div className="w-12 text-right flex-shrink-0">
                  <span className="text-sm text-[var(--text-secondary)]">{pct}%</span>
                </div>
              </div>
            );
          })}

          {/* Dismiss-forever row, separate metric, displayed distinctly */}
          {data.dismiss_forever_count > 0 && (
            <div className="mt-5 pt-5 border-t border-[var(--border-light)] flex items-center gap-4">
              <div className="w-36 flex-shrink-0">
                <div className="text-sm text-[var(--text-secondary)] font-medium leading-tight">Dismissed forever</div>
                <div className="text-[10px] text-[var(--text-light)] mt-0.5">opted out</div>
              </div>
              <div className="flex-1 bg-[var(--section-tint)] rounded-full h-8 overflow-hidden">
                <div
                  className="bg-[var(--text-light)] h-full rounded-full flex items-center justify-end pr-3 transition-all duration-500"
                  style={{
                    width: `${Math.max(4, Math.round((data.dismiss_forever_count / Math.max(data.total_picks, data.dismiss_forever_count)) * 100))}%`,
                  }}
                >
                  <span className="text-white text-sm font-medium">{data.dismiss_forever_count}</span>
                </div>
              </div>
              <div className="w-12 text-right flex-shrink-0">
                <span className="text-sm text-[var(--text-light)]">·</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default QuickLaunchSummaryCard;
