import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import FeedbackWidget from './FeedbackWidget';
import analytics from '../utils/analytics';

const API = process.env.REACT_APP_BACKEND_URL;

/**
 * PickPlanPage, shown right after Google OAuth for new users (subscription_status: "needs_checkout")
 * or any user who has lost subscription access (canceled/expired/past_due).
 *
 * They pick monthly or annual, then we redirect them to Stripe Checkout (with 7-day trial
 * and card capture). Stripe brings them back to /subscription/success.
 */
export default function PickPlanPage({ user }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [selected, setSelected] = useState('annual');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const tier = 'pro';

  // Inferred from route state, set when AuthCallback or the paywall redirects here.
  // Anyone arriving because their trial ended (or subscription lapsed) gets NO
  // second free week at checkout, the backend skips trial_period_days, so the
  // price captions must not promise "after trial" for them.
  // Fallback: on a direct visit (bookmark / new tab) route state is absent, so
  // derive the reason from the user's subscription status to keep copy honest.
  const STATUS_REASON = {
    expired: 'expired',
    canceled: 'canceled',
    incomplete_expired: 'canceled',
    unpaid: 'past_due',
    past_due: 'past_due',
  };
  const reason =
    location.state?.reason ||
    STATUS_REASON[user?.subscription_status] ||
    (user ? 'upgrade' : 'new_signup');
  const trialEligible = false; // Signup starts the card-free trial, not checkout.

  const PRICING = {
    pro: {
      monthly: { price: '$29', sub: trialEligible ? 'per month, after trial' : 'per month', note: 'Cancel any time inside the app.' },
      annual: { price: '$265', sub: trialEligible ? 'per year, after trial' : 'per year', note: 'Equivalent to $22.08 a month.', badge: 'Save 24%' },
    },
  };
  const price = PRICING[tier];

  // If we somehow land here without a logged-in user, bounce to /auth.
  useEffect(() => {
    const token = localStorage.getItem('ultradia-token');
    if (!token && !user) {
      navigate('/auth');
    }
  }, [user, navigate]);

  const startCheckout = async () => {
    if (user?.subscription_status === 'trialing' && new Date(user.trial_expires_at).getTime() > Date.now()) {
      setError('Your trial is still active. Return to UpSprint and choose a subscription when your 7 days end.');
      return;
    }
    setSubmitting(true);
    setError('');
    try { analytics.checkoutStarted({ plan: 'pro', billing_period: selected, reason }); } catch (_) { /* best effort */ }
    try {
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API}/api/subscription/checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          tier,
          billing_period: selected,
          origin_url: window.location.origin,
        }),
      });

      // Defensive body read, clone first to avoid stream-already-consumed
      // by third-party fetch wrappers (Sentry / Emergent dev tools).
      let data = {};
      try {
        data = await res.clone().json();
      } catch (_) {
        try {
          const text = await res.clone().text();
          if (text) data = JSON.parse(text);
        } catch (_) { data = {}; }
      }

      if (!res.ok) {
        const detail = typeof data.detail === 'string'
          ? data.detail
          : data.detail?.message || `HTTP ${res.status}`;
        throw new Error(`Could not start checkout: ${detail}`);
      }

      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error('Checkout session created but no redirect URL was returned');
      }
    } catch (e) {
      setError(e.message || 'Could not start checkout');
      setSubmitting(false);
    }
  };

  const headline =
    reason === 'free'
      ? 'Keep everything you started.'
      : reason === 'expired'
      ? 'Your trial has ended.'
      : reason === 'canceled'
      ? 'Your subscription is no longer active.'
      : reason === 'past_due'
      ? 'Your last payment did not go through.'
      : reason === 'upgrade'
      ? 'Make more room for your progress.'
      : 'One last step before you start.';

  const sub =
    reason === 'free'
      ? 'Choose a subscription to continue your Commitments, Sprints, Rooms, and progress. Cancel any time inside the app.'
      : reason === 'expired'
      ? 'Your 7 free days are used up. Choose a subscription to keep sprinting. Nothing is charged unless you subscribe.'
      : reason === 'canceled'
      ? 'Pick a plan to come back. Billing starts right away.'
      : reason === 'past_due'
      ? 'Confirm your card to keep your sprints flowing.'
      : reason === 'upgrade'
      ? 'Choose a subscription for your Commitments, Sprints, shared Rooms, and progress. Your billing terms are shown before you confirm payment.'
      : 'Your 7-day trial starts without a card. Choose a subscription when you’re ready to continue. Review your billing terms in secure checkout.';

  // Referrer-aware back: if the user came from somewhere inside the app, send them
  // back there; otherwise fall back to the marketing home. Never strand them here.
  const goBack = () => {
    const cameFromApp =
      location.state?.from ||
      (typeof document !== 'undefined' &&
        document.referrer &&
        document.referrer.startsWith(window.location.origin));
    if (location.state?.from) {
      navigate(location.state.from);
    } else if (cameFromApp && window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  return (
    <div className="theme-app-warm min-h-screen bg-[var(--bg-primary)] text-[var(--ink)] flex items-center justify-center px-6 py-16 font-body" data-testid="pick-plan-page">
      {/* FeedbackWidget for logged-in users bounced here by the paywall.
          isDarkMode=false: pick-plan is always warm/light.
          No timer or room-video guards needed, this page has neither. */}
      {user && <FeedbackWidget user={user} isDarkMode={false} />}
      <div className="max-w-2xl w-full">
        {/* Referrer-aware exit, never a dead-end. */}
        <div className="mb-6">
          <button
            onClick={goBack}
            data-testid="pick-plan-back"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--ink)] transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
            Back
          </button>
        </div>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <div className="text-center mb-10">
            {/* Clickable mandala/wordmark → home (discoverable exit). */}
            <img
              src="/upsprint-logo-red-dots.svg"
              alt="UpSprint.io, back to home"
              onClick={() => navigate('/')}
              data-testid="pick-plan-logo-home"
              className="w-12 h-12 mx-auto mb-6 cursor-pointer hover:opacity-80 transition-opacity"
            />
            <p className="text-[11px] font-body uppercase tracking-[0.25em] text-app-action mb-3">
              {trialEligible ? 'Start your 7-day trial' : 'Choose your plan'}
            </p>
            <h1 className="text-3xl md:text-4xl font-display font-semibold text-[var(--ink)] tracking-tight leading-tight mb-3">
              {headline}
            </h1>
            <p className="text-base md:text-lg text-[var(--text-secondary)] max-w-lg mx-auto leading-relaxed">
              {sub}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4 mb-6">
            <button
              onClick={() => setSelected('monthly')}
              data-testid="plan-monthly"
              className={`text-left p-6 rounded-2xl border-2 transition-all ${
                selected === 'monthly'
                  ? 'border-app-action bg-[var(--surface)] shadow-[var(--shadow-md)]'
                  : 'border-[var(--border-light)] bg-[var(--surface)] hover:border-app-action'
              }`}
            >
              <p className="text-[11px] uppercase tracking-widest text-app-action font-semibold mb-2">Monthly</p>
              <p className="text-3xl font-display font-semibold text-[var(--ink)] mb-1">{price.monthly.price}</p>
              <p className="text-sm text-[var(--text-secondary)] mb-3">{price.monthly.sub}</p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{price.monthly.note}</p>
            </button>

            <button
              onClick={() => setSelected('annual')}
              data-testid="plan-annual"
              className={`text-left p-6 rounded-2xl border-2 transition-all relative ${
                selected === 'annual'
                  ? 'border-app-action bg-[var(--surface)] shadow-[var(--shadow-md)]'
                  : 'border-[var(--border-light)] bg-[var(--surface)] hover:border-app-action'
              }`}
            >
              <span className="absolute top-3 right-3 text-[10px] font-semibold uppercase tracking-wider bg-app-action text-[var(--app-on-action)] px-2 py-0.5 rounded-full">
                {price.annual.badge}
              </span>
              <p className="text-[11px] uppercase tracking-widest text-app-action font-semibold mb-2">Annual</p>
              <p className="text-3xl font-display font-semibold text-[var(--ink)] mb-1">{price.annual.price}</p>
              <p className="text-sm text-[var(--text-secondary)] mb-3">{price.annual.sub}</p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{price.annual.note}</p>
            </button>
          </div>

          <div className="bg-[var(--section-tint)] border border-[var(--border-light)] rounded-2xl p-5 mb-6 text-sm text-[var(--text-secondary)] leading-relaxed">
            <p className="mb-2 text-[var(--ink)] font-semibold">{trialEligible ? 'How the trial works' : 'How billing works'}</p>
            {trialEligible ? (
              <ul className="space-y-1.5">
                <li className="flex items-start gap-2"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-app-action flex-shrink-0" />Stripe collects your card today. We do not charge for 7 days.</li>
                <li className="flex items-start gap-2"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-app-action flex-shrink-0" />Reminder email 2 days before trial ends.</li>
                <li className="flex items-start gap-2"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-app-action flex-shrink-0" />Cancel inside the app any time. Cancel before day 7 and you pay nothing.</li>
                <li className="flex items-start gap-2"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-app-action flex-shrink-0" />Your card is charged only after day 7. We email you the receipt.</li>
              </ul>
            ) : (
              <ul className="space-y-1.5">
                <li className="flex items-start gap-2"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-app-action flex-shrink-0" />Stripe charges your card today and your access starts right away.</li>
                <li className="flex items-start gap-2"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-app-action flex-shrink-0" />Cancel inside the app any time, you keep access until the end of the billing period.</li>
              </ul>
            )}
          </div>

          {error && (
            <div className="mb-4 px-4 py-3 rounded-lg bg-[var(--g-red-tile)] border border-[var(--status-error)] text-sm text-[var(--status-error)]" data-testid="checkout-error">
              {error}
            </div>
          )}

          <button
            onClick={startCheckout}
            disabled={submitting}
            data-testid="start-checkout-btn"
            className="w-full bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] disabled:opacity-60 disabled:cursor-not-allowed rounded-full px-8 py-4 font-semibold text-base transition-all shadow-[var(--shadow-md)] motion-safe:hover:-translate-y-0.5"
          >
            {submitting ? 'Redirecting to secure checkout…' : `Continue with ${selected === 'annual' ? 'annual' : 'monthly'}`}
          </button>

          {/* What membership includes, set expectations right below the CTA. */}
          <div className="mt-5 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5" data-testid="pick-plan-features">
            <p className="text-sm font-semibold text-[var(--ink)] mb-3">You're getting:</p>
            <ul className="grid sm:grid-cols-2 gap-x-5 gap-y-2 text-sm text-[var(--ink)]">
              {[
                'AI Coach and smart planning',
                'Sprint Rooms and shared accountability',
                'Connected apps and Google integrations',
                'Progress analytics and Results',
              ].map((f) => (
                <li key={f} className="flex items-center gap-2">
                  {/* Single small green check for an eligible/included state (brand rule). */}
                  <svg className="w-4 h-4 flex-shrink-0 text-[var(--status-success)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  {f}
                </li>
              ))}
            </ul>
          </div>

          <p className="mt-4 text-center text-xs text-[var(--text-light)]">
            Secure checkout by Stripe. Card details never touch our servers.
          </p>

          {/* Trial access is temporary; account controls stay reachable. */}
          {user && !user.requires_checkout && (
            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => navigate(location.state?.from || '/home', { replace: true })}
                data-testid="pick-plan-free-continue"
                className="text-sm font-semibold text-app-action hover:underline"
              >
                Return to UpSprint
              </button>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Your current access remains available.
              </p>
            </div>
          )}
          {user?.requires_checkout && (
            <p className="mt-6 text-center text-sm">
              <a href="/profile" className="text-app-action hover:underline">Manage your account</a>
            </p>
          )}

          {/* Escape hatch, never strand a user on the plan page. */}
          <div className="mt-8 pt-6 border-t border-[var(--border-light)] text-center text-sm text-[var(--text-secondary)]">
            <button
              onClick={() => {
                try {
                  localStorage.removeItem('ultradia-token');
                  localStorage.removeItem('ultradia-user');
                } catch (_) { /* ignore */ }
                navigate('/');
              }}
              data-testid="pick-plan-signout"
              className="text-app-action hover:underline font-medium"
            >
              Sign out
            </button>
            <span className="mx-2 text-[var(--border-light)]">·</span>
            <a href="mailto:support@upsprint.io" className="hover:text-[var(--ink)] hover:underline transition-colors" data-testid="pick-plan-support">
              Questions? support@upsprint.io
            </a>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
