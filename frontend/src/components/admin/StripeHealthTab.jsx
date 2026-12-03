import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, CreditCard } from 'lucide-react';

const API_URL = process.env.REACT_APP_BACKEND_URL;

const money = (cents) => `$${((cents || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

const Metric = ({ label, value, detail, testId, tone = 'plain' }) => (
  <div className={`rounded-xl border p-4 ${tone === 'quiet' ? 'bg-[var(--section-tint)] border-transparent' : 'bg-[var(--surface)] border-[var(--border-light)]'}`} data-testid={testId}>
    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">{label}</p>
    <p className="mt-2 text-2xl font-semibold text-[var(--text-primary)]">{value}</p>
    {detail && <p className="mt-1 text-xs text-[var(--text-secondary)]">{detail}</p>}
  </div>
);

const StripeHealthTab = ({ token }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/admin/stripe-health`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json) => { if (!cancelled) setData(json); })
      .catch((err) => { if (!cancelled) setError(err.message || 'Failed to load Stripe health'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token]);

  if (loading) return (
    <div className="space-y-4" data-testid="stripe-health-loading">
      <div className="h-32 animate-pulse rounded-2xl bg-[var(--section-tint)]" />
      <div className="grid grid-cols-2 gap-4"><div className="h-24 animate-pulse rounded-xl bg-[var(--section-tint)]" /><div className="h-24 animate-pulse rounded-xl bg-[var(--section-tint)]" /></div>
    </div>
  );
  if (error) return <div className="rounded-2xl border border-[var(--status-error)] bg-[var(--surface)] p-6" data-testid="stripe-health-error"><p className="font-semibold text-[var(--status-error)]">Stripe health is unavailable</p><p className="mt-1 text-sm text-[var(--text-secondary)]">{error}</p></div>;
  if (!data) return null;

  const externalMrr = data.mrr_cents || 0;
  const internalMrr = data.internal_mrr_cents || 0;
  const hasExternal = (data.external_paying_count || 0) > 0;
  const churnRate = data.active_count > 0 ? ((data.churn_count_this_month / (data.active_count + data.churn_count_this_month)) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-6" data-testid="stripe-health-tab">
      {!data.stripe_connected && (
        <div className="flex items-start gap-3 rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)] p-4" data-testid="stripe-disconnected-banner">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-[var(--status-warning)]" />
          <div><p className="text-sm font-semibold text-[var(--text-primary)]">Stripe data unavailable</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{data.stripe_error || 'Stripe could not be reached. Local activity is still shown.'}</p></div>
        </div>
      )}

      <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6" data-testid="stripe-health-hero">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--text-secondary)]">External customer revenue</p>
            <div className="mt-2 flex items-baseline gap-3">
              <h2 className="text-5xl font-semibold tracking-tight text-[var(--text-primary)]" data-testid="stripe-health-mrr">{money(externalMrr)}</h2>
              <span className="text-sm text-[var(--text-secondary)]">MRR</span>
            </div>
            <p className="mt-2 max-w-xl text-sm text-[var(--text-secondary)]">
              {hasExternal ? 'Revenue from external paying customers only.' : 'No external paying customers yet. Founder-paid Stripe activity is kept separate below.'}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--section-tint)] px-4 py-3 text-sm text-[var(--text-primary)]">
            ARR <strong data-testid="stripe-health-arr">{money(data.arr_cents || 0)}</strong>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 border-t border-[var(--border-light)] pt-4 md:grid-cols-4">
          <div><p className="text-xs text-[var(--text-secondary)]">External customers</p><p className="mt-1 text-lg font-semibold" data-testid="stripe-external-count">{data.external_paying_count || 0}</p></div>
          <div><p className="text-xs text-[var(--text-secondary)]">Founder-paid accounts</p><p className="mt-1 text-lg font-semibold" data-testid="stripe-internal-count">{data.internal_active_count || 0}</p></div>
          <div><p className="text-xs text-[var(--text-secondary)]">Founder-paid MRR</p><p className="mt-1 text-lg font-semibold" data-testid="stripe-internal-mrr">{money(internalMrr)}</p></div>
          <div><p className="text-xs text-[var(--text-secondary)]">Stage</p><p className="mt-1 text-lg font-semibold" data-testid="stripe-business-stage">{data.business_stage === 'prerevenue' ? 'Pre-revenue' : 'Revenue'}</p><p className="text-xs text-[var(--text-light)]">Gross MRR {money(data.gross_mrr_cents)}</p></div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Metric label="General beta" value={data.general_beta_total || 0} detail="General beta access, not revenue" testId="stripe-beta-members" tone="quiet" />
        <Metric label="OneDay free" value={data.oneday_free_total || 0} detail="Complimentary OneDay cohort access" testId="stripe-oneday-free" tone="quiet" />
        <Metric label="Trialing" value={data.trialing_count || 0} detail={`${data.new_trials_this_month || 0} new this month`} testId="kpi-trialing" />
        <Metric label="Past due" value={data.past_due_count || 0} detail="Accounts needing attention" testId="kpi-past-due" />
      </div>

      <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6">
        <div className="flex items-start justify-between gap-4">
          <div><h3 className="text-base font-semibold text-[var(--text-primary)]">Stripe account health</h3><p className="mt-1 text-sm text-[var(--text-secondary)]">Operational signals are separate from the revenue story.</p></div>
          {data.stripe_connected ? <CheckCircle2 className="h-5 w-5 text-[var(--status-success)]" /> : <AlertTriangle className="h-5 w-5 text-[var(--status-warning)]" />}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 md:grid-cols-4">
          <Metric label="Active external" value={data.active_count || 0} detail="customer subscriptions" testId="kpi-active" />
          <Metric label="Trial to paid" value={hasExternal ? `${data.trial_conversion_rate || 0}%` : 'Not meaningful yet'} detail={hasExternal ? 'external conversion' : 'no external cohort'} testId="kpi-conversion" />
          <Metric label="Churn this month" value={hasExternal ? money(data.churn_cents_this_month) : 'Not meaningful yet'} detail={hasExternal ? `${data.churn_count_this_month || 0} cancels · ${churnRate}%` : 'no external customers'} testId="kpi-churn" />
          <Metric label="Permanent access" value={data.permanent_count || 0} detail="lifetime access grants" testId="kpi-permanent" />
          <Metric label="Gross Stripe ARR" value={money(data.gross_arr_cents)} detail="includes internal payer activity" testId="stripe-gross-arr" />
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6" data-testid="stripe-health-trend">
        <div className="flex items-center gap-2"><Clock className="h-4 w-4 text-[var(--text-secondary)]" /><h3 className="text-base font-semibold text-[var(--text-primary)]">New external subscriptions</h3></div>
        {data.mrr_trend?.some((bucket) => bucket.new_paid > 0) ? <div className="mt-5 flex h-36 items-end gap-3">{data.mrr_trend.map((bucket) => { const max = Math.max(...data.mrr_trend.map((item) => item.new_paid || 0), 1); return <div key={bucket.month} className="flex flex-1 flex-col items-center gap-2"><span className="text-xs font-medium">{bucket.new_paid || 0}</span><div className="w-full rounded-t bg-[var(--app-action)] transition-all" style={{ height: `${Math.max(((bucket.new_paid || 0) / max) * 100, 2)}%` }} /><span className="text-xs text-[var(--text-secondary)]">{bucket.month}</span></div>; })}</div> : <div className="mt-5 rounded-xl bg-[var(--section-tint)] p-5 text-sm text-[var(--text-secondary)]">No external subscription trend yet. This is expected while the product is in beta.</div>}
      </section>
      <p className="px-1 text-xs leading-relaxed text-[var(--text-light)]"><CreditCard className="mr-1 inline h-3.5 w-3.5" />External MRR, ARR, and active counts exclude the founder-paid account and beta access. Gross Stripe totals are not presented as customer revenue.</p>
    </div>
  );
};

export default StripeHealthTab;