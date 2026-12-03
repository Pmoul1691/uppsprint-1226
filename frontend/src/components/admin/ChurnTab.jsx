import { useState, useEffect, useCallback } from 'react';

/**
 * ChurnTab, admin panel widget showing recent cancellation feedback + counts by reason.
 * Reads from GET /api/subscription/admin/cancellation-feedback
 */
const ChurnTab = ({ token, API_URL }) => {
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({});
  const [reasons, setReasons] = useState({});
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_URL}/api/subscription/admin/cancellation-feedback?limit=100`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      setItems(data.items || []);
      setCounts(data.counts || {});
      setReasons(data.reasons || {});
    } catch (e) {
      console.error('Churn fetch error:', e);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const totalCancellations = items.length;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  // Sort reason keys by count descending
  const sortedReasons = Object.keys(reasons).map(k => ({
    key: k,
    label: reasons[k],
    count: counts[k] || 0,
    pct: total > 0 ? Math.round(((counts[k] || 0) / total) * 100) : 0,
  })).sort((a, b) => b.count - a.count);

  const formatDate = (iso) => {
    try {
      return new Date(iso).toLocaleString();
    } catch { return iso; }
  };

  const downloadCSV = () => {
    const headers = ['Date', 'Email', 'Name', 'Reason', 'Comment', 'Allow Followup', 'Outcome', 'Source'];
    const escape = (val) => {
      if (val == null) return '';
      const s = String(val).replace(/"/g, '""');
      return /[,"\n]/.test(s) ? `"${s}"` : s;
    };
    const rows = items.map(it => [
      it.created_at,
      it.user_email,
      it.user_name,
      it.reason_label || it.reason_key,
      it.comment || '',
      it.allow_followup ? 'yes' : 'no',
      it.outcome,
      it.source,
    ].map(escape).join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cancellation-feedback-${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center">
        <p className="text-[var(--text-light)]">Loading cancellation data...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="churn-tab">
      {/* Reason breakdown */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-semibold text-[var(--text-primary)]">Cancellation reasons</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">{totalCancellations} entries total</p>
          </div>
          <button
            onClick={downloadCSV}
            data-testid="churn-download-csv"
            className="px-3 py-1.5 text-xs font-medium bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--bg-primary)] border border-[var(--border-light)] rounded-full transition-colors"
          >
            Download CSV
          </button>
        </div>

        {sortedReasons.length === 0 ? (
          <p className="text-sm text-[var(--text-light)] py-6 text-center" data-testid="churn-empty">
            No cancellation feedback recorded yet.
          </p>
        ) : (
          <div className="space-y-2">
            {sortedReasons.map(r => (
              <div key={r.key} data-testid={`churn-reason-${r.key}`} className="flex items-center gap-3">
                <div className="flex-1">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm text-[var(--text-primary)]">{r.label}</span>
                    <span className="text-xs text-[var(--text-light)] tabular-nums">
                      {r.count} <span className="text-app-action">({r.pct}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 bg-[var(--section-tint)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-app-action rounded-full transition-all"
                      style={{ width: `${r.pct}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent entries */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--border-light)]">
          <h3 className="text-lg font-semibold text-[var(--text-primary)]">Recent feedback</h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">Tap a row to expand</p>
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-[var(--text-light)] py-12 text-center">Nothing yet.</p>
        ) : (
          <div className="divide-y divide-[var(--border-light)]">
            {items.map(it => (
              <div key={it.feedback_id} data-testid={`churn-row-${it.feedback_id}`} className="px-6 py-3">
                <button
                  onClick={() => setExpandedId(expandedId === it.feedback_id ? null : it.feedback_id)}
                  className="w-full flex items-center justify-between text-left"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {it.user_name || it.user_email}
                      {it.allow_followup && (
                        <span className="ml-2 text-[10px] uppercase tracking-wider bg-app-action/10 text-app-action px-1.5 py-0.5 rounded-full">opted-in</span>
                      )}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      {it.reason_label || it.reason_key}
                    </p>
                  </div>
                  <div className="text-right ml-4">
                    <p className="text-xs text-[var(--text-light)]">{formatDate(it.created_at)}</p>
                    <p className="text-[10px] text-app-action uppercase tracking-wider mt-0.5">{it.outcome.replace(/_/g, ' ')}</p>
                  </div>
                </button>
                {expandedId === it.feedback_id && (
                  <div className="mt-3 pl-3 border-l-2 border-app-action text-xs text-[var(--text-secondary)] space-y-1.5">
                    <p><span className="text-[var(--text-light)]">Email:</span> {it.user_email}</p>
                    <p><span className="text-[var(--text-light)]">Source:</span> {it.source}</p>
                    {it.comment && (
                      <p><span className="text-[var(--text-light)]">Comment:</span> "{it.comment}"</p>
                    )}
                    {it.period_end_at && (
                      <p><span className="text-[var(--text-light)]">Cancels on:</span> {formatDate(it.period_end_at)}</p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ChurnTab;
