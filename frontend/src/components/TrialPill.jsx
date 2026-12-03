import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { openBillingPortal } from '../lib/billingPortal';

/**
 * TrialPill, persistent, gentle trial countdown in the header for `trialing`
 * users. Never a modal: a small coral pill ("Trial · N days left") that
 * turns crimson on the last day, with a click-popover explaining what happens
 * at the end of the trial, a Manage Subscription action, and a referral
 * mention. Dismissable per day (X hides it until tomorrow).
 */

const dismissKey = () => `ultradia-trial-pill-dismissed-${new Date().toDateString()}`;

export default function TrialPill({ user, onOpenReferral }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(dismissKey()) === '1'; } catch { return false; }
  });
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const rootRef = useRef(null);

  const meta = useMemo(() => {
    if (!user || user.subscription_status !== 'trialing' || !user.trial_expires_at) return null;
    const endMs = new Date(user.trial_expires_at).getTime();
    if (!endMs || isNaN(endMs)) return null;
    const daysLeft = Math.ceil((endMs - Date.now()) / 86400000);
    if (daysLeft < 0) return null; // expiry flip is handled server-side
    const lastDay = daysLeft <= 1;
    const promo = !!user.promo_code_redeemed;
    return {
      daysLeft,
      lastDay,
      promo,
      label: lastDay
        ? 'Trial ends tomorrow · Manage'
        : `Trial ends in ${daysLeft} days · See what happens next`,
      explainer: promo
        ? "When your free access ends, you'll pick a plan to keep going. Nothing is charged automatically, and your sprints and history stay safe either way."
        : "When your trial ends, the card on file starts your Pro plan automatically. Cancel any time before then and you won't be charged. Your history stays either way.",
      cta: promo ? 'Choose a plan' : 'Manage subscription',
    };
  }, [user]);

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!meta || dismissed) return null;

  const dismissToday = (e) => {
    e.stopPropagation();
    try { localStorage.setItem(dismissKey(), '1'); } catch { /* private mode */ }
    setDismissed(true);
    setOpen(false);
  };

  const onManage = async () => {
    if (meta.promo) { navigate('/pick-plan'); return; }
    if (opening) return;
    setOpening(true);
    setError('');
    const err = await openBillingPortal({ navigate });
    if (err) setError(err);
    setOpening(false);
  };

  const pillColors = meta.lastDay
    ? 'bg-[#D6153C] text-white hover:bg-[#b81134]'
    : 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover';

  return (
    <div className="relative" ref={rootRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        data-testid="trial-pill"
        className={`hidden sm:flex items-center gap-1.5 text-xs font-semibold pl-3 pr-1.5 py-1.5 rounded-full transition-colors ${pillColors}`}
      >
        <span>{meta.label}</span>
        <span
          role="button"
          aria-label="Hide for today"
          onClick={dismissToday}
          className="w-4 h-4 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-black/10"
          data-testid="trial-pill-dismiss"
        >
          ×
        </span>
      </button>

      {open && (
        <div
          className="absolute right-0 top-full mt-2 w-80 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] shadow-xl p-4 z-50"
          data-testid="trial-pill-popover"
        >
          <p className="text-sm font-semibold text-[var(--ink)] mb-1">
            {meta.lastDay ? 'Your trial ends tomorrow' : `${meta.daysLeft} days left in your trial`}
          </p>
          <p className="text-sm text-[var(--ink)] opacity-80 mb-3">{meta.explainer}</p>
          {error && <p className="text-xs text-red-600 mb-2">{error}</p>}
          <button
            onClick={onManage}
            disabled={opening}
            data-testid="trial-pill-manage"
            className="w-full text-sm font-semibold px-3 py-2 rounded-full bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover disabled:opacity-60"
          >
            {opening ? 'Opening…' : meta.cta}
          </button>
          {onOpenReferral && (
            <p className="text-xs text-[var(--ink)] opacity-60 mt-2.5">
              Know someone who'd sprint with you?{' '}
              <button
                onClick={() => { setOpen(false); onOpenReferral(); }}
                className="underline underline-offset-2"
                data-testid="trial-pill-referral"
              >
                Invite a friend
              </button>
              .
            </p>
          )}
        </div>
      )}
    </div>
  );
}
