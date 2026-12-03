import { useCallback, useEffect, useMemo, useState } from 'react';

const number = (value) => Number(value || 0).toLocaleString();
const percent = (value) => {
  const numeric = Number(value || 0);
  return `${Math.round(numeric)}%`;
};
const minutes = (value) => {
  const total = Math.round(Number(value || 0));
  if (total < 60) return `${total}m`;
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return mins ? `${hours}h ${mins}m` : `${hours}h`;
};
const dateLabel = (value, long = false) => {
  if (!value) return '—';
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(String(value))
    ? new Date(`${value}T00:00:00`)
    : new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-US', long
    ? { month: 'short', day: 'numeric', year: 'numeric' }
    : { month: 'short', day: 'numeric' });
};
const initials = (value) => {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase() : (parts[0] || '?').slice(0, 2).toUpperCase();
};
const csvValue = (value) => {
  if (value === null || value === undefined) return '';
  const rawValue = String(value);
  const safeValue = /^[=+\-@]/.test(rawValue) ? `'${rawValue}` : rawValue;
  const stringValue = safeValue.replace(/"/g, '""');
  return /[,"\n]/.test(stringValue) ? `"${stringValue}"` : stringValue;
};

const Skeleton = () => (
  <div className="space-y-6 animate-pulse" data-testid="engagement-loading">
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {[1, 2, 3, 4].map((item) => <div key={item} className="h-28 rounded-2xl bg-[var(--section-tint)]" />)}
    </div>
    <div className="h-72 rounded-2xl bg-[var(--section-tint)]" />
    <div className="h-64 rounded-2xl bg-[var(--section-tint)]" />
  </div>
);

const StatCard = ({ label, value, detail, accent = false, testId }) => (
  <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-5 transition-transform duration-200 hover:-translate-y-0.5" data-testid={testId}>
    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-light)]">{label}</p>
    <p className={`mt-3 text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums ${accent ? 'text-app-action' : 'text-[var(--text-primary)]'}`}>{value}</p>
    {detail && <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{detail}</p>}
  </div>
);

const EngagementOverviewTab = ({ token, API_URL }) => {
  const [range, setRange] = useState('30d');
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [definitionsOpen, setDefinitionsOpen] = useState(false);
  const [sort, setSort] = useState({ key: 'focus_minutes', direction: 'desc' });

  const fetchData = useCallback(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`${API_URL}/api/admin/engagement-overview?range=${range}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      if (!response.ok) throw new Error(`Unable to load engagement data (${response.status})`);
      setPayload(await response.json());
    } catch (fetchError) {
      if (fetchError.name !== 'AbortError') setError(fetchError.message || 'Unable to load engagement data.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [API_URL, range, token]);

  useEffect(() => {
    const controller = new AbortController();
    fetchData(controller.signal);
    return () => controller.abort();
  }, [fetchData]);

  const summary = payload?.summary || {};
  const platform = payload?.platform || {};
  const trend = payload?.trend || [];
  const members = payload?.members || [];
  const definitions = payload?.metric_definitions || [];
  const maxFocus = Math.max(1, ...trend.map((day) => Number(day.focus_minutes || 0)));
  const sortedMembers = useMemo(() => [...members].sort((a, b) => {
    const aValue = a[sort.key] || 0;
    const bValue = b[sort.key] || 0;
    if (sort.key === 'name' || sort.key === 'email') return sort.direction === 'asc' ? String(aValue).localeCompare(String(bValue)) : String(bValue).localeCompare(String(aValue));
    return sort.direction === 'asc' ? Number(aValue) - Number(bValue) : Number(bValue) - Number(aValue);
  }), [members, sort]);

  const changeSort = (key) => setSort((current) => ({
    key,
    direction: current.key === key && current.direction === 'desc' ? 'asc' : 'desc',
  }));

  const downloadCSV = () => {
    const headers = ['Name', 'Email', 'Subscription tier', 'Focus minutes', 'Sprints completed', 'Commitments completed', 'Commitments created', 'Last activity'];
    const rows = members.map((member) => [
      member.name, member.email, member.subscription_tier, member.focus_minutes, member.sprints_completed,
      member.commitments_completed, member.commitments_created, member.last_activity,
    ].map(csvValue).join(','));
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ultradia-engagement-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  if (loading) return <Skeleton />;

  if (error) {
    return (
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center" data-testid="engagement-error">
        <div className="mx-auto w-10 h-10 rounded-full bg-[#FDF3F3] text-[#B42318] flex items-center justify-center text-lg">!</div>
        <p className="mt-3 font-medium text-[var(--text-primary)]">Engagement data could not be loaded</p>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{error}</p>
        <button type="button" onClick={() => fetchData()} className="mt-5 px-4 py-2 rounded-lg bg-app-action text-white text-sm font-medium hover:bg-app-action-hover transition-colors" data-testid="button-engagement-retry">Try again</button>
      </div>
    );
  }

  if (!payload || (members.length === 0 && trend.length === 0 && !summary.member_count)) {
    return (
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center" data-testid="engagement-empty">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[var(--section-tint)] text-app-action flex items-center justify-center text-xl">—</div>
        <p className="mt-4 font-medium text-[var(--text-primary)]">No engagement activity yet</p>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">Focus and follow-through will appear here as members use Ultradia.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="engagement-overview-tab">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-app-action">Member practice</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">Engagement overview</h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">A steady read on focus and follow-through, not a scorecard.</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="engagement-range" className="sr-only">Engagement date range</label>
          <select id="engagement-range" value={range} onChange={(event) => setRange(event.target.value)} className="h-9 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm text-[var(--text-primary)] outline-none focus:border-app-action" data-testid="select-engagement-range">
            <option value="all">All time</option>
            <option value="30d">Last 30 days</option>
            <option value="7d">Last 7 days</option>
          </select>
          <button type="button" onClick={downloadCSV} disabled={!members.length} className="h-9 px-3 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--section-tint)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors" data-testid="button-engagement-csv">Export CSV</button>
        </div>
      </header>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Engagement summary">
        <StatCard label="Active members" value={`${number(summary.active_members)} / ${number(summary.member_count)}`} detail="members with activity" accent testId="metric-active-members" />
        <StatCard label="Focused time" value={minutes(summary.total_focus_minutes)} detail={`${number(summary.total_sprints_completed)} sprints completed`} testId="metric-focus-time" />
        <StatCard label="Commitments kept" value={percent(summary.commitment_completion_rate)} detail={`${number(summary.total_commitments_completed)} completed`} accent testId="metric-commitment-rate" />
        <StatCard label="Sprint completion" value={percent(summary.sprint_completion_rate)} detail="completed across the range" testId="metric-sprint-rate" />
      </section>

      <section className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-5" aria-label="Platform summary" data-testid="platform-summary">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-4">
          <div>
            <h3 className="font-semibold text-[var(--text-primary)]">Platform snapshot</h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Accounts, access, and community structure for this view</p>
          </div>
          <p className="text-xs text-[var(--text-light)]">{number(platform.test_accounts_excluded)} test accounts excluded</p>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[var(--section-tint)] p-4">
            <p className="text-xs text-[var(--text-secondary)]">Members</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">{number(platform.member_count)}</p>
            <p className="mt-1 text-[11px] text-[var(--text-light)]">{number(platform.signups_in_range)} joined in range</p>
          </div>
          <div className="rounded-xl bg-[var(--section-tint)] p-4">
            <p className="text-xs text-[var(--text-secondary)]">Member access</p>
            <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">{number(platform.subscription_tiers?.pro)} Pro · {number(platform.subscription_tiers?.trial)} trial</p>
            <p className="mt-1 text-[11px] text-[var(--text-light)]">{number(platform.subscription_tiers?.free)} free · {number(platform.subscription_tiers?.coaching)} coaching</p>
          </div>
          <div className="rounded-xl bg-[var(--section-tint)] p-4">
            <p className="text-xs text-[var(--text-secondary)]">Sign-in mix</p>
            <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">{number(platform.auth_types?.google)} Google</p>
            <p className="mt-1 text-[11px] text-[var(--text-light)]">{number(platform.auth_types?.email)} email</p>
          </div>
          <div className="rounded-xl bg-[var(--section-tint)] p-4">
            <p className="text-xs text-[var(--text-secondary)]">Community</p>
            <p className="mt-1 text-sm font-medium text-[var(--text-primary)]">{number(platform.circles)} circles</p>
            <p className="mt-1 text-[11px] text-[var(--text-light)]">{number(platform.active_circle_memberships)} active memberships</p>
          </div>
        </div>
      </section>

      <section className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden" data-testid="engagement-trend">
        <div className="px-5 py-4 border-b border-[var(--border-light)] flex items-start justify-between gap-4">
          <div>
            <h3 className="font-semibold text-[var(--text-primary)]">Daily practice</h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Focus minutes and completed actions over time</p>
          </div>
          <span className="hidden sm:block text-xs text-[var(--text-light)]">Focus minutes</span>
        </div>
        {trend.length === 0 ? <p className="p-10 text-center text-sm text-[var(--text-light)]">No daily activity in this range.</p> : (
          <div className="px-5 pt-6 pb-4 overflow-x-auto">
            <div className="min-w-[520px]">
              <div className="h-48 flex items-end gap-1.5 sm:gap-2 border-b border-[var(--border-light)]">
                {trend.map((day) => {
                  const focus = Number(day.focus_minutes || 0);
                  return (
                    <div key={day.date} className="group flex-1 h-full flex flex-col justify-end items-center min-w-[10px]" title={`${dateLabel(day.date, true)}: ${minutes(focus)} focused`}>
                      <div className="w-full max-w-[28px] rounded-t-md bg-app-action/75 group-hover:bg-app-action transition-colors" style={{ height: `${Math.max(focus ? 5 : 1, (focus / maxFocus) * 100)}%` }} />
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-1.5 sm:gap-2 mt-2">
                {trend.map((day, index) => <div key={day.date} className="flex-1 text-center text-[10px] text-[var(--text-light)] min-w-[10px]">{index === 0 || index === trend.length - 1 || trend.length < 10 ? dateLabel(day.date) : ''}</div>)}
              </div>
              <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs text-[var(--text-secondary)]">
                <span><b className="text-[var(--text-primary)]">{number(summary.total_focus_minutes)}</b> minutes focused</span>
                <span><b className="text-[var(--text-primary)]">{number(summary.total_sprints_completed)}</b> sprints completed</span>
                <span><b className="text-[var(--text-primary)]">{number(summary.total_commitments_created)}</b> commitments created</span>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden" data-testid="engagement-members">
        <div className="px-5 py-4 border-b border-[var(--border-light)] flex items-center justify-between gap-3">
          <div><h3 className="font-semibold text-[var(--text-primary)]">Member detail</h3><p className="mt-0.5 text-xs text-[var(--text-secondary)]">{number(members.length)} members in this view</p></div>
          <span className="text-xs text-[var(--text-light)] hidden sm:block">Select a column to sort</span>
        </div>
        {members.length === 0 ? <p className="p-10 text-center text-sm text-[var(--text-light)]">No members match this range.</p> : (
          <div className="overflow-x-auto">
            <div className="min-w-[760px]" role="table" aria-label="Member engagement detail">
              <div className="grid grid-cols-[2fr_repeat(4,minmax(88px,0.75fr))_1fr] bg-[var(--section-tint)] px-5 py-3 text-[10px] uppercase tracking-[0.1em] text-[var(--text-light)]" role="row">
                <button type="button" onClick={() => changeSort('name')} className="text-left font-semibold hover:text-[var(--text-primary)] transition-colors" data-testid="sort-member-name">Member {sort.key === 'name' ? (sort.direction === 'asc' ? '↑' : '↓') : ''}</button>
                <button type="button" onClick={() => changeSort('focus_minutes')} className="text-left font-semibold hover:text-[var(--text-primary)] transition-colors" data-testid="sort-member-focus_minutes">Focused {sort.key === 'focus_minutes' ? (sort.direction === 'asc' ? '↑' : '↓') : ''}</button>
                <button type="button" onClick={() => changeSort('sprints_completed')} className="text-left font-semibold hover:text-[var(--text-primary)] transition-colors" data-testid="sort-member-sprints_completed">Sprints {sort.key === 'sprints_completed' ? (sort.direction === 'asc' ? '↑' : '↓') : ''}</button>
                <button type="button" onClick={() => changeSort('commitments_completed')} className="text-left font-semibold hover:text-[var(--text-primary)] transition-colors" data-testid="sort-member-commitments_completed">Kept {sort.key === 'commitments_completed' ? (sort.direction === 'asc' ? '↑' : '↓') : ''}</button>
                <button type="button" onClick={() => changeSort('commitments_created')} className="text-left font-semibold hover:text-[var(--text-primary)] transition-colors" data-testid="sort-member-commitments_created">Created {sort.key === 'commitments_created' ? (sort.direction === 'asc' ? '↑' : '↓') : ''}</button>
                <button type="button" onClick={() => changeSort('last_activity')} className="text-left font-semibold hover:text-[var(--text-primary)] transition-colors" data-testid="sort-member-last_activity">Last activity {sort.key === 'last_activity' ? (sort.direction === 'asc' ? '↑' : '↓') : ''}</button>
              </div>
              <div className="divide-y divide-[var(--border-light)]" role="rowgroup">
                {sortedMembers.map((member) => <div key={member.user_id} className="grid grid-cols-[2fr_repeat(4,minmax(88px,0.75fr))_1fr] items-center px-5 py-3.5 hover:bg-[var(--section-tint)] transition-colors" role="row" data-testid={`member-row-${member.user_id}`}>
                  <div className="flex items-center gap-3" role="cell"><span className="w-8 h-8 rounded-full bg-[var(--app-action-dim)] text-app-action flex items-center justify-center text-xs font-semibold">{initials(member.name || member.email)}</span><div><p className="text-sm font-medium text-[var(--text-primary)]">{member.name || 'Unnamed member'}</p><p className="text-xs text-[var(--text-light)]">{member.email || 'No email'}</p></div></div>
                  <div className="text-sm tabular-nums text-[var(--text-primary)]" role="cell">{minutes(member.focus_minutes)}</div>
                  <div className="text-sm tabular-nums text-[var(--text-primary)]" role="cell">{number(member.sprints_completed)}</div>
                  <div className="text-sm tabular-nums text-[var(--text-primary)]" role="cell">{number(member.commitments_completed)}</div>
                  <div className="text-sm tabular-nums text-[var(--text-secondary)]" role="cell">{number(member.commitments_created)}</div>
                  <div className="text-xs text-[var(--text-secondary)]" role="cell">{dateLabel(member.last_activity, true)}</div>
                </div>)}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden" data-testid="engagement-definitions">
        <button type="button" onClick={() => setDefinitionsOpen((open) => !open)} className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[var(--section-tint)] transition-colors" data-testid="button-toggle-definitions">
          <span><span className="font-semibold text-[var(--text-primary)]">How these measures work</span><span className="ml-2 text-xs text-[var(--text-secondary)]">{definitions.length} definitions</span></span>
          <span className={`text-[var(--text-light)] transition-transform ${definitionsOpen ? 'rotate-180' : ''}`}>⌄</span>
        </button>
        {definitionsOpen && <div className="border-t border-[var(--border-light)] divide-y divide-[var(--border-light)]">{definitions.map((definition) => <div key={definition.key} className="px-5 py-3.5 sm:flex sm:gap-6"><p className="sm:w-48 flex-shrink-0 text-sm font-medium text-[var(--text-primary)]">{definition.label || definition.key}</p><p className="mt-1 sm:mt-0 text-sm leading-relaxed text-[var(--text-secondary)]">{definition.definition}</p></div>)}</div>}
      </section>
    </div>
  );
};

export default EngagementOverviewTab;