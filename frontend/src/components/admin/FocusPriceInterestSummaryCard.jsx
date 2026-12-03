import { useCallback, useEffect, useState } from 'react';

const ANSWERS = [
  { key: 'yes', label: 'Yes' },
  { key: 'no', label: 'No' },
  { key: 'not_now', label: 'Skipped' },
];

export default function FocusPriceInterestSummaryCard({ token, API_URL }) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(`${API_URL}/api/focus-price-interest/summary`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSummary(await res.json());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);

  useEffect(() => { refresh(); }, [refresh]);

  return (
    <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6" aria-labelledby="focus-price-interest-heading">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="focus-price-interest-heading" className="text-lg font-semibold text-[var(--text-primary)]">
            Daily focus price question
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Would new members pay $0.95 per day? All-time answers, including skips.
          </p>
        </div>
        <button type="button" onClick={refresh} disabled={loading}
          className="text-sm font-medium text-app-action hover:underline disabled:opacity-50">
          Refresh
        </button>
      </div>
      {loading && !summary ? (
        <p className="mt-5 text-sm text-[var(--text-secondary)]">Loading answers...</p>
      ) : error ? (
        <p role="alert" className="mt-5 text-sm text-red-700">Couldn't load answers. Try Refresh.</p>
      ) : (
        <>
          <p className="mt-5 text-2xl font-semibold text-[var(--text-primary)]">
            {summary?.total ?? 0} <span className="text-sm font-normal text-[var(--text-secondary)]">responses</span>
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {ANSWERS.map(({ key, label }) => {
              const count = summary?.counts?.[key] ?? 0;
              const percentage = summary?.total ? Math.round(count * 100 / summary.total) : 0;
              return (
                <div key={key} className="rounded-xl bg-[var(--section-tint)] p-4">
                  <p className="text-sm text-[var(--text-secondary)]">{label}</p>
                  <p className="mt-1 text-xl font-semibold text-[var(--text-primary)]">
                    {count} <span className="text-sm font-normal text-[var(--text-secondary)]">({percentage}%)</span>
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}