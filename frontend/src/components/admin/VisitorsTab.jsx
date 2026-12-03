import { useState, useEffect, useCallback, useRef } from 'react';

const REFRESH_MS = 12000;
const WINDOW_MINUTES = 5;

const timeAgo = (iso) => {
  if (!iso) return '·';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '·';
  const secs = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (secs < 10) return 'just now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
};

const onSiteFor = (firstIso, lastIso) => {
  if (!firstIso || !lastIso) return '·';
  const ms = new Date(lastIso).getTime() - new Date(firstIso).getTime();
  if (Number.isNaN(ms) || ms < 60000) return '<1m';
  return `${Math.round(ms / 60000)}m`;
};

const DeviceIcon = ({ device }) => {
  if (device === 'Mobile') {
    return (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
        <rect x="7" y="3" width="10" height="18" rx="2" />
        <path strokeLinecap="round" d="M11 18h2" />
      </svg>
    );
  }
  if (device === 'Tablet') {
    return (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path strokeLinecap="round" d="M11 18h2" />
      </svg>
    );
  }
  return (
    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path strokeLinecap="round" d="M8 20h8M12 16v4" />
    </svg>
  );
};

const initials = (s) => {
  const str = (s || '').trim();
  if (!str) return '?';
  const parts = str.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const StatCard = ({ label, value, sub, accent }) => (
  <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
    <p className="text-sm text-[var(--text-secondary)] mb-1">{label}</p>
    <p className={`text-3xl font-bold ${accent || 'text-[var(--text-primary)]'}`}>{value}</p>
    {sub && <p className="text-xs text-[var(--text-secondary)] mt-2">{sub}</p>}
  </div>
);

const VisitorsTab = ({ token, API_URL }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [, setTick] = useState(0);
  const timerRef = useRef(null);

  const fetchData = useCallback(async () => {
    try {
      setRefreshing(true);
      const res = await fetch(
        `${API_URL}/api/admin/visitors/live?window_minutes=${WINDOW_MINUTES}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) throw new Error('Failed to load visitor data');
      const json = await res.json();
      setData(json);
      setError(null);
    } catch (e) {
      setError(e.message || 'Failed to load visitor data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [API_URL, token]);

  useEffect(() => {
    fetchData();
    timerRef.current = setInterval(fetchData, REFRESH_MS);
    return () => clearInterval(timerRef.current);
  }, [fetchData]);

  // Keep relative timestamps fresh between fetches.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 15000);
    return () => clearInterval(t);
  }, []);

  if (loading) {
    return (
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center">
        <div className="animate-spin w-8 h-8 border-2 border-app-action border-t-transparent rounded-full mx-auto mb-3" />
        <p className="text-[var(--text-secondary)]">Loading live visitors...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center">
        <p className="text-red-500 font-medium">{error}</p>
        <button
          onClick={fetchData}
          className="mt-4 px-5 py-2.5 rounded-lg bg-app-action text-white font-medium hover:bg-app-action-hover transition-colors"
        >
          Retry
        </button>
      </div>
    );
  }

  const sessions = data?.active_sessions || [];
  const topPages = data?.top_pages || [];
  const maxPageVisitors = Math.max(1, ...topPages.map((p) => p.visitors || 0));

  return (
    <div className="space-y-6" data-testid="visitors-tab">
      {/* Live header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-app-action opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-app-action" />
          </span>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">Live now</h2>
          <span className="text-sm text-[var(--text-secondary)]">· active in the last {data?.window_minutes || WINDOW_MINUTES} min</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-[var(--text-light)]">
            Auto-refreshing{refreshing ? '…' : ' every 12s'}
          </span>
          <button
            onClick={fetchData}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[var(--border-light)] text-[var(--text-primary)] text-sm font-medium hover:bg-[var(--section-tint)] transition-colors"
            data-testid="visitors-refresh"
          >
            <svg className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Refresh
          </button>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard
          label="Visitors Active Now"
          value={data?.live_visitors ?? 0}
          accent="text-app-action"
          sub={`${data?.authenticated_visitors ?? 0} signed in · ${data?.anonymous_visitors ?? 0} anonymous`}
        />
        <StatCard label="Unique Visitors Today" value={data?.unique_visitors_today ?? 0} />
        <StatCard label="Events Today" value={data?.events_today ?? 0} />
        <StatCard label="Active Pages" value={topPages.length} sub="distinct pages in window" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Active sessions */}
        <div className="lg:col-span-2 bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden">
          <div className="p-5 border-b border-[var(--border-light)] flex items-center justify-between">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Active Sessions</h3>
            <span className="text-sm text-[var(--text-secondary)]">{sessions.length} live</span>
          </div>
          {sessions.length === 0 ? (
            <div className="p-12 text-center">
              <svg className="w-12 h-12 mx-auto mb-3 text-[var(--border-light)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
              <p className="text-[var(--text-secondary)] font-medium">No visitors active right now</p>
              <p className="text-sm text-[var(--text-light)] mt-1">Sessions appear here the moment someone is browsing the site.</p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-light)]">
              {sessions.map((s) => (
                <div key={s.session_id} className="p-4 flex items-center gap-4">
                  {/* Avatar */}
                  {s.picture ? (
                    <img src={s.picture} alt="" className="w-9 h-9 rounded-full flex-shrink-0 object-cover" />
                  ) : (
                    <div className={`w-9 h-9 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-semibold ${s.is_authenticated ? 'bg-app-action/10 text-app-action' : 'bg-[var(--section-tint)] text-[var(--text-light)]'}`}>
                      {s.is_authenticated ? initials(s.name) : '👤'}
                    </div>
                  )}
                  {/* Identity + page */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-[var(--text-primary)] text-sm truncate">
                        {s.is_authenticated ? (s.name || s.email || 'Member') : 'Anonymous'}
                      </span>
                      {!s.is_authenticated && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[var(--section-tint)] text-[var(--text-light)] font-medium flex-shrink-0">Visitor</span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate font-mono">{s.page}</p>
                  </div>
                  {/* Source */}
                  <div className="hidden md:block w-28 min-w-0">
                    <p className="text-[10px] text-[var(--text-light)] uppercase tracking-wide">Source</p>
                    <p className="text-xs text-[var(--text-primary)] truncate">{s.source}</p>
                  </div>
                  {/* Device */}
                  <div className="hidden sm:flex items-center gap-1.5 text-[var(--text-secondary)] w-24 min-w-0">
                    <DeviceIcon device={s.device} />
                    <span className="text-xs truncate">{s.device}</span>
                  </div>
                  {/* Timing */}
                  <div className="text-right w-20 flex-shrink-0">
                    <p className="text-xs font-medium text-[var(--text-primary)]">{timeAgo(s.last_seen)}</p>
                    <p className="text-[10px] text-[var(--text-light)] mt-0.5">{onSiteFor(s.first_seen, s.last_seen)} on site</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top pages */}
        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden">
          <div className="p-5 border-b border-[var(--border-light)]">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Pages Active Now</h3>
          </div>
          {topPages.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--text-light)]">No page activity in the last few minutes.</div>
          ) : (
            <div className="p-4 space-y-3">
              {topPages.map((p) => (
                <div key={p.page}>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs text-[var(--text-primary)] truncate font-mono">{p.page}</span>
                    <span className="text-xs text-[var(--text-secondary)] flex-shrink-0">{p.visitors}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--section-tint)] overflow-hidden">
                    <div
                      className="h-full bg-app-action rounded-full"
                      style={{ width: `${Math.max(6, ((p.visitors || 0) / maxPageVisitors) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default VisitorsTab;
