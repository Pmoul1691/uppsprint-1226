import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { openBillingPortal } from '../lib/billingPortal';
import analytics from '../utils/analytics';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const PRICE = '$29 a month';
const dayKey = (kind) => `upsprint-trial-banner-${kind}-${new Date().toDateString()}`;

const readToken = () => {
  try { return localStorage.getItem('ultradia-token') || ''; } catch { return ''; }
};

// Best-effort upgrade-intent signal for the admin Free-to-Pro funnel.
const recordIntent = (surface) => {
  const token = readToken();
  if (!token) return;
  fetch(`${API_URL}/api/analytics/upgrade-intent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ feature_key: 'other', surface }),
  }).catch(() => {});
};

const sprintWord = (n) => `${n} Sprint${n === 1 ? '' : 's'}`;

/**
 * TrialBanner: the one place in the app that asks for payment.
 *
 *  - momentum: during the trial, once a member has real progress (3+ completed
 *    Sprints) or the trial is nearly over (2 days or less, with at least one
 *    Sprint done). Shows their own numbers. Dismissable for the day.
 *  - ended: trial over or subscription lapsed. Explain the subscription needed
 *    to continue. Account settings remain reachable. Dismissable for the day.
 *  - past_due: card failed, fix it.
 *
 * Nothing shows before the first completed Sprint except past_due.
 */
export default function TrialBanner({ user }) {
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const [stats, setStats] = useState(null);
  const [dismissed, setDismissed] = useState({});
  const viewedRef = useRef('');

  const status = user?.subscription_status;
  const isOneDay = user?.oneday_cohort_member === true;
  const trialEndMs = user?.trial_expires_at ? new Date(user.trial_expires_at).getTime() : NaN;
  const daysLeft = Number.isFinite(trialEndMs) ? Math.ceil((trialEndMs - Date.now()) / 86400000) : null;
  const onFree = Boolean(user?.requires_checkout) && !isOneDay;
  const trialing = status === 'trialing' && !user?.requires_checkout && daysLeft !== null && daysLeft >= 0;

  useEffect(() => {
    if (!user?.user_id || !(onFree || trialing)) return undefined;
    let cancelled = false;
    const token = readToken();
    fetch(`${API_URL}/api/sprints/stats?days=30`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (!cancelled && data) setStats(data); })
      .catch(() => {});
    const onDone = () => setStats((prev) => prev && {
      ...prev,
      completed_sprints: (prev.completed_sprints || 0) + 1,
    });
    window.addEventListener('ultradia-sprint-completed', onDone);
    return () => { cancelled = true; window.removeEventListener('ultradia-sprint-completed', onDone); };
  }, [user?.user_id, onFree, trialing]);

  const meta = useMemo(() => {
    if (!user) return null;
    if (status === 'past_due') {
      return {
        kind: 'past_due',
        title: 'Your last payment did not go through.',
        body: 'Update your card to keep your subscription active.',
        cta: 'Update card',
        action: 'portal',
      };
    }
    const done = stats?.completed_sprints || 0;
    const hours = Math.round(((stats?.total_minutes || 0) / 60) * 10) / 10;
    const progress = done > 0
      ? `${sprintWord(done)}${hours >= 1 ? ` and ${hours} hours of focus` : ''} so far.`
      : '';

    if (onFree) {
      return {
        kind: 'ended',
        title: done > 0 ? `${progress} Your trial has ended.` : 'Your trial has ended.',
        body: `Choose a subscription to keep sprinting for ${PRICE}. Nothing is charged unless you subscribe.`,
        cta: 'Keep Pro',
        action: 'choose-plan',
        dismissable: true,
      };
    }
    if (trialing && stats) {
      const nearEnd = daysLeft <= 2;
      if (done >= 3 || (nearEnd && done >= 1)) {
        const when = daysLeft <= 0 ? 'today' : daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`;
        return {
          kind: 'momentum',
          title: progress,
          body: `Your trial ends ${when}. Keep your streak and your Rooms for ${PRICE}.`,
          cta: 'Keep going with Pro',
          action: 'choose-plan',
          dismissable: true,
        };
      }
    }
    return null;
  }, [user, status, stats, onFree, trialing, daysLeft]);

  const hiddenToday = (() => {
    if (!meta?.dismissable) return false;
    if (dismissed[meta.kind]) return true;
    try { return localStorage.getItem(dayKey(meta.kind)) === '1'; } catch { return false; }
  })();

  useEffect(() => {
    if (!meta || hiddenToday || viewedRef.current === meta.kind) return;
    viewedRef.current = meta.kind;
    if (meta.kind === 'ended' || meta.kind === 'momentum') {
      try { analytics.featureDiscovered(`upgrade_prompt_${meta.kind}`); } catch { /* best effort */ }
    }
  }, [meta, hiddenToday]);

  if (!meta || hiddenToday) return null;

  const onClick = async () => {
    if (meta.action === 'choose-plan') {
      recordIntent(meta.kind === 'ended' ? 'trial_ended' : 'trial_momentum');
      navigate('/pick-plan', { state: { reason: meta.kind === 'ended' ? 'free' : 'upgrade', from: 'app' } });
      return;
    }
    if (opening) return;
    setOpening(true);
    setError('');
    const err = await openBillingPortal({ navigate });
    if (err) setError(err);
    setOpening(false);
  };

  const dismiss = () => {
    try { localStorage.setItem(dayKey(meta.kind), '1'); } catch { /* storage unavailable */ }
    setDismissed((prev) => ({ ...prev, [meta.kind]: true }));
  };

  const isPastDue = meta.kind === 'past_due';

  return (
    <div
      data-testid={`trial-banner-${meta.kind}`}
      className={`w-full px-4 sm:px-8 py-2.5 text-sm flex items-center justify-center gap-3 ${
        isPastDue
          ? 'bg-red-50 text-red-800 border-b border-red-200'
          : 'bg-[var(--surface)] text-[var(--ink)] border-b border-[var(--border-light)]'
      }`}
    >
      <span
        className={`flex-shrink-0 w-2 h-2 rounded-full ${isPastDue ? 'bg-red-500' : 'bg-app-action'} ${isPastDue ? 'animate-pulse' : ''}`}
      />
      <p className="min-w-0 flex-1 text-left">
        {meta.title && <strong className="font-semibold">{meta.title}</strong>}{' '}
        <span className="hidden sm:inline opacity-80">{error || meta.body}</span>
      </p>
      <button
        onClick={onClick}
        disabled={opening}
        data-testid="trial-banner-cta"
        className={`flex-shrink-0 text-xs font-semibold px-3 py-1.5 rounded-full transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
          isPastDue
            ? 'bg-red-600 text-white hover:bg-red-700'
            : 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'
        }`}
      >
        {opening ? 'Opening…' : meta.cta}
      </button>
      {meta.dismissable && (
        <button
          type="button"
          onClick={dismiss}
          aria-label="Hide until tomorrow"
          data-testid="trial-banner-dismiss"
          className="flex-shrink-0 px-1 text-[var(--text-secondary)] hover:text-[var(--ink)]"
        >
          ×
        </button>
      )}
    </div>
  );
}
