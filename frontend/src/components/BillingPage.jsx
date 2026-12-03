import { useState, useEffect, useCallback } from 'react';
import { openBillingPortal } from '../lib/billingPortal';
import CancelSubscriptionModal from './CancelSubscriptionModal';
import { getIncludedAccessLabels } from '../lib/upgradeCopy';
import { trackUpgradeIntent } from '../lib/upgradeIntentAnalytics';

const API = process.env.REACT_APP_BACKEND_URL;

/**
 * BillingPage, the in-app "Your Subscription" view.
 *
 * Replaces the old kebab "Manage Subscription → /pick-plan" mistake. Paid users
 * see their real plan, next charge, card, and invoice history here, and Cancel
 * lives INSIDE this page (crimson text-link), not as a separate top-level menu item.
 *
 * Data comes from GET /api/billing/subscription. We never fabricate numbers:
 *   - {has_subscription:false, has_pro_access:true} → permanent/included Pro
 *   - {has_subscription:false} → "no active subscription" state
 *   - 503 → honest error with retry
 */

// Semantic member-theme tokens, inherited from AppShell's .theme-app-warm.
const ACTION = 'var(--app-action)';
const ACTION_HOVER = 'var(--app-action-hover)';
const ERROR = 'var(--status-error)';
const ERROR_WASH = 'color-mix(in srgb, var(--status-error) 12%, var(--surface))';
const INK = 'var(--ink)';
const INK_SOFT = 'var(--text-secondary)';
const MIST = 'var(--bg-primary)';
const SECTION_TINT = 'var(--section-tint)';
const SURFACE = 'var(--surface)';
const BORDER = 'var(--border-light)';
const RECOVERY = 'var(--status-recovery)';
const RECOVERY_WASH = 'color-mix(in srgb, var(--status-recovery) 14%, var(--surface))';

function formatMoney(cents, currency) {
  if (cents === null || cents === undefined) return '·';
  const amount = (cents / 100).toFixed((cents % 100 === 0) ? 0 : 2);
  const sym = (currency || 'USD') === 'USD' ? '$' : '';
  return `${sym}${amount}${sym ? '' : ' ' + (currency || '')}`;
}

function formatDate(unixSeconds) {
  if (!unixSeconds) return '·';
  const d = new Date(unixSeconds * 1000);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

function titleCase(s) {
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default function BillingPage() {
  const [state, setState] = useState('loading'); // loading | ready | access | empty | error
  const [data, setData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [portalError, setPortalError] = useState('');
  const [busyAction, setBusyAction] = useState(null); // 'plan' | 'card' | null
  const [showCancelModal, setShowCancelModal] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    setErrorMsg('');
    try {
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API}/api/billing/subscription`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setErrorMsg(body.detail || "We couldn't load your billing details right now.");
        setState('error');
        return;
      }
      const body = await res.json();
      if (body.has_pro_access) {
        setData(body);
        setState('access');
        return;
      }
      if (!body.has_subscription) {
        setState('empty');
        return;
      }
      setData(body);
      setState('ready');
    } catch (e) {
      setErrorMsg(e.message || 'Network error loading billing details.');
      setState('error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // "Change plan" and "Update card" both route through the Stripe portal.
  const goToPortal = async (action) => {
    if (busyAction) return;
    setPortalError('');
    setBusyAction(action);
    const err = await openBillingPortal({ returnPath: '/app' });
    if (err) {
      setPortalError(err);
      setBusyAction(null);
    }
    // success → browser redirected to Stripe; leave the spinner until nav completes.
  };

  const accessLabels = state === 'access' && data ? getIncludedAccessLabels(data) : null;

  return (
    <div className="min-h-screen" style={{ backgroundColor: MIST }} data-testid="billing-page">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <header className="mb-8">
          <h1
            className="text-3xl font-heading tracking-tight"
            style={{ color: INK, fontFamily: 'var(--font-heading)' }}
          >
            Your subscription
          </h1>
          <p className="mt-2 text-base" style={{ color: INK_SOFT }}>
            Everything about your plan and billing, in one place.
          </p>
        </header>

        {state === 'loading' && (
          <div className="flex items-center justify-center py-24" data-testid="billing-loading">
            <div
              className="w-8 h-8 rounded-full animate-spin"
              style={{ border: `2px solid ${BORDER}`, borderTopColor: ACTION }}
            />
          </div>
        )}

        {state === 'error' && (
          <div
            className="rounded-2xl p-6"
            style={{ backgroundColor: SURFACE, border: `1px solid ${BORDER}` }}
            data-testid="billing-error"
          >
            <p className="font-semibold" style={{ color: INK }}>
              We couldn't load your billing details.
            </p>
            <p className="mt-1 text-sm" style={{ color: INK_SOFT }}>{errorMsg}</p>
            <button
              onClick={load}
              data-testid="billing-retry"
              className="mt-4 rounded-full px-5 py-2.5 text-sm font-semibold transition-colors"
              style={{ backgroundColor: ACTION, color: 'var(--app-on-action)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = ACTION_HOVER)}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = ACTION)}
            >
              Try again
            </button>
          </div>
        )}

        {state === 'empty' && (
          <div
            className="rounded-2xl p-6"
            style={{ backgroundColor: SURFACE, border: `1px solid ${BORDER}` }}
            data-testid="billing-empty"
          >
            <p className="font-semibold" style={{ color: INK }}>
              You're on Free.
            </p>
            <p className="mt-1 text-sm" style={{ color: INK_SOFT }}>
              Your Commitments and personal timer are available. Pro adds unlimited Commitments, integrations, coaching, Results, and coworking Rooms.
            </p>
            <a
              href="/pick-plan"
              onClick={() => trackUpgradeIntent({ feature_key: 'other', surface: 'billing' })}
              data-testid="billing-pick-plan"
              className="inline-block mt-4 rounded-full px-5 py-2.5 text-sm font-semibold transition-colors"
              style={{ backgroundColor: ACTION, color: 'var(--app-on-action)' }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = ACTION_HOVER)}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = ACTION)}
            >
              Upgrade to Pro
            </a>
          </div>
        )}

        {state === 'access' && data && accessLabels && (
          <section
            className="rounded-2xl p-6"
            style={{ backgroundColor: SURFACE, border: `1px solid ${BORDER}` }}
            data-testid="billing-pro-access"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] uppercase tracking-[0.2em] font-semibold" style={{ color: INK_SOFT }}>
                  Current access
                </p>
                <h2 className="mt-1 text-2xl font-heading" style={{ color: INK }}>
                  {accessLabels.title}
                </h2>
              </div>
              <StatusPill status={accessLabels.status} cancelAtPeriodEnd={false} />
            </div>
            <div className="mt-6 rounded-xl p-4" style={{ backgroundColor: SECTION_TINT }}>
              <p className="text-sm font-semibold" style={{ color: INK }}>
                {accessLabels.included}
              </p>
              <p className="mt-1 text-sm" style={{ color: INK_SOFT }}>
                {accessLabels.detail}
              </p>
            </div>
          </section>
        )}

        {state === 'ready' && data && (
          <div className="space-y-6">
            {portalError && (
              <div
                className="rounded-xl px-4 py-3 text-sm"
                style={{ backgroundColor: ERROR_WASH, border: `1px solid ${ERROR}`, color: ERROR }}
                data-testid="billing-portal-error"
              >
                {portalError}
              </div>
            )}

            {/* Current plan card */}
            <section
              className="rounded-2xl p-6"
              style={{ backgroundColor: SURFACE, border: `1px solid ${BORDER}` }}
              data-testid="billing-plan-card"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.2em] font-semibold" style={{ color: INK_SOFT }}>
                    Current plan
                  </p>
                  <h2 className="mt-1 text-2xl font-heading" style={{ color: INK }}>
                    {data.plan?.name}
                  </h2>
                  <p className="mt-1 text-sm" style={{ color: INK_SOFT }}>
                    {formatMoney(data.plan?.amount_cents, data.plan?.currency)}
                    {data.plan?.interval ? ` / ${data.plan.interval}` : ''}
                  </p>
                </div>
                <StatusPill status={data.status} cancelAtPeriodEnd={data.cancel_at_period_end} />
              </div>

              <div className="mt-6 grid sm:grid-cols-2 gap-4">
                <div className="rounded-xl p-4" style={{ backgroundColor: SECTION_TINT }}>
                  <p className="text-xs font-semibold" style={{ color: INK_SOFT }}>
                    {data.cancel_at_period_end ? 'Access ends' : 'Renews on'}
                  </p>
                  <p className="mt-1 text-sm font-medium" style={{ color: INK }}>
                    {formatDate(data.current_period_end)}
                  </p>
                </div>
                <div className="rounded-xl p-4" style={{ backgroundColor: SECTION_TINT }}>
                  <p className="text-xs font-semibold" style={{ color: INK_SOFT }}>Next charge</p>
                  <p className="mt-1 text-sm font-medium" style={{ color: INK }}>
                    {data.next_charge
                      ? `${formatMoney(data.next_charge.amount_cents, data.next_charge.currency)} on ${formatDate(data.next_charge.date)}`
                      : 'No further charges'}
                  </p>
                </div>
              </div>
            </section>

            {/* Payment method */}
            <section
              className="rounded-2xl p-6"
              style={{ backgroundColor: SURFACE, border: `1px solid ${BORDER}` }}
              data-testid="billing-payment-method"
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.2em] font-semibold" style={{ color: INK_SOFT }}>
                    Payment method
                  </p>
                  {data.payment_method ? (
                    <p className="mt-1 text-sm font-medium" style={{ color: INK }}>
                      {titleCase(data.payment_method.brand)} ending in {data.payment_method.last4}
                      {data.payment_method.exp_month && data.payment_method.exp_year
                        ? ` · exp ${String(data.payment_method.exp_month).padStart(2, '0')}/${String(data.payment_method.exp_year).slice(-2)}`
                        : ''}
                    </p>
                  ) : (
                    <p className="mt-1 text-sm" style={{ color: INK_SOFT }}>No card on file.</p>
                  )}
                </div>
                <button
                  onClick={() => goToPortal('card')}
                  disabled={!!busyAction}
                  data-testid="billing-update-card"
                  className="rounded-full px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-60"
                  style={{ border: `1px solid ${INK}`, color: INK, backgroundColor: 'transparent' }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = SECTION_TINT)}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  {busyAction === 'card' ? 'Opening…' : 'Update'}
                </button>
              </div>
            </section>

            {/* Actions */}
            <section className="flex flex-wrap items-center gap-4" data-testid="billing-actions">
              {/* Change plan, solid coral primary */}
              <button
                onClick={() => goToPortal('plan')}
                disabled={!!busyAction}
                data-testid="billing-change-plan"
                className="rounded-full px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60"
                style={{ backgroundColor: ACTION, color: 'var(--app-on-action)' }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = ACTION_HOVER)}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = ACTION)}
              >
                {busyAction === 'plan' ? 'Opening…' : 'Change plan'}
              </button>

              {/* Update card, outlined ink secondary */}
              <button
                onClick={() => goToPortal('card')}
                disabled={!!busyAction}
                data-testid="billing-update-card-secondary"
                className="rounded-full px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60"
                style={{ border: `1px solid ${INK}`, color: INK, backgroundColor: 'transparent' }}
                onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = SECTION_TINT)}
                onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
              >
                Update card
              </button>

              {/* Cancel, crimson text-link (destructive). Reuses the existing cancel flow. */}
              {!data.cancel_at_period_end && (
                <button
                  onClick={() => setShowCancelModal(true)}
                  data-testid="billing-cancel-subscription"
                  className="text-sm font-semibold underline underline-offset-2 transition-opacity hover:opacity-80"
                  style={{ color: ERROR, background: 'none' }}
                >
                  Cancel subscription
                </button>
              )}
            </section>

            {/* Billing history */}
            <section
              className="rounded-2xl overflow-hidden"
              style={{ backgroundColor: SURFACE, border: `1px solid ${BORDER}` }}
              data-testid="billing-history"
            >
              <div className="px-6 py-4" style={{ borderBottom: `1px solid ${BORDER}` }}>
                <p className="text-[11px] uppercase tracking-[0.2em] font-semibold" style={{ color: INK_SOFT }}>
                  Billing history
                </p>
              </div>
              {(!data.billing_history || data.billing_history.length === 0) ? (
                <p className="px-6 py-6 text-sm" style={{ color: INK_SOFT }}>
                  No invoices yet.
                </p>
              ) : (
                <ul>
                  {data.billing_history.map((inv, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between gap-4 px-6 py-3.5 text-sm"
                      style={{ borderTop: i === 0 ? 'none' : `1px solid ${BORDER}` }}
                    >
                      <span style={{ color: INK }}>{formatDate(inv.date)}</span>
                      <span className="flex items-center gap-3">
                        <span style={{ color: INK }}>{formatMoney(inv.amount_cents, inv.currency)}</span>
                        <InvoiceStatus status={inv.status} />
                        {inv.hosted_invoice_url && (
                          <a
                            href={inv.hosted_invoice_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-2 font-medium"
                            style={{ color: INK }}
                          >
                            Receipt
                          </a>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>

      <CancelSubscriptionModal
        isOpen={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        onCanceled={() => {
          setShowCancelModal(false);
          load();
        }}
      />
    </div>
  );
}

function StatusPill({ status, cancelAtPeriodEnd }) {
  let label = titleCase(status);
  let bg = RECOVERY_WASH;
  let color = RECOVERY;
  if (cancelAtPeriodEnd) {
    label = 'Ending';
    bg = ERROR_WASH;
    color = ERROR;
  } else if (status === 'past_due') {
    bg = ERROR_WASH;
    color = ERROR;
  } else if (status === 'trialing') {
    label = 'Trial';
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
      style={{ backgroundColor: bg, color }}
      data-testid="billing-status-pill"
    >
      {!cancelAtPeriodEnd && (status === 'active' || status === 'trialing') && (
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke={RECOVERY} strokeWidth={2.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      )}
      {label}
    </span>
  );
}

function InvoiceStatus({ status }) {
  const paid = status === 'paid';
  return (
    <span className="text-xs" style={{ color: paid ? RECOVERY : ERROR }}>
      {titleCase(status)}
    </span>
  );
}
