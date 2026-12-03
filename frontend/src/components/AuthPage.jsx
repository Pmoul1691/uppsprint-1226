import { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import analytics, { getReferralCode } from '@/utils/analytics';
import { isFultonGraceDevHostOverride, isFultonGraceHost } from '@/lib/fultonGraceHost';
import { useSiteBrand } from '@/context/SiteBrandContext';
import { SITE_BRANDS, siteBrandStyle } from '@/lib/siteBrand';
import SharedAuthBrandHeader from './shared/SharedAuthBrandHeader';
import { AUTH_EXPERIENCE_CONTENT } from './shared/sharedEntryContent';

const API = process.env.REACT_APP_BACKEND_URL;

// Inline confirmation shown once a recognized promo code is entered. Keys must be
// UPPERCASE (the input is normalized) and mirror the backend's PROMO_CODES.
const PROMO_CONFIRM = {
  ONEDAY: 'OneDay access confirmed. Your focused member flow unlocks after you sign in.',
  BETA26: '6 months free unlocks right after you sign in.',
  KICKSTARTER: 'Lifetime Pro access unlocks right after you sign in.',
  FGR: 'Fulton Grace Focus uses your verified work email. No code is needed.',
};

import { isSoberFoundersHost, SOBER_FOUNDERS_PATH } from '@/lib/soberFounders';
import { InlineError, PublicEntryFrame } from '@/components/shared/Stage1Components';

const AuthPage = ({ onLogin }) => {
  const siteBrand = useSiteBrand();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [emailError, setEmailError] = useState('');
  const fultonReturn = searchParams.get('redirect') || searchParams.get('next') || '';
  const isFultonGraceExperience = isFultonGraceHost() || (
    !isSoberFoundersHost() && window.location.hostname !== 'oneday.upsprint.io'
    && ['/fulton-grace', '/program/fulton-grace', '/join?program=fulton-grace'].includes(fultonReturn)
  );
  // 'idle' | 'sending' | 'sent', state of the "Resend link" action on the
  // post-send card. Resets whenever a fresh email is submitted.
  const [resendStatus, setResendStatus] = useState('idle');
  // Accept both ?redirect= and ?next= (older links use next=). Same-app paths only.
  const requestedDest = searchParams.get('redirect') || searchParams.get('next') || '';
  const redirect = (requestedDest.startsWith('/') && !requestedDest.startsWith('//'))
    ? requestedDest
    : (isFultonGraceExperience ? '/' : isSoberFoundersHost() ? SOBER_FOUNDERS_PATH : '/app');
  const isSoberFoundersExperience = !isFultonGraceExperience && (isSoberFoundersHost() || redirect === SOBER_FOUNDERS_PATH);
  const magicError = searchParams.get('magic_error');
  const [promo, setPromo] = useState(() => {
    const urlCode = (searchParams.get('code') || '').trim().toUpperCase();
    if (urlCode) return urlCode;
    try {
      return (localStorage.getItem('ultradia-promo-code') || '').trim().toUpperCase();
    } catch (e) {
      return '';
    }
  });
  const mode = searchParams.get('mode') || 'login'; // 'signup' | 'login'
  const isSignup = mode === 'signup';
  const isOneDayHost = !isFultonGraceExperience && typeof window !== 'undefined' && window.location.hostname === 'oneday.upsprint.io';
  const isOneDayExperience = !isFultonGraceExperience && (isOneDayHost || redirect.startsWith('/oneday') || promo === 'ONEDAY');
  const isPartnerProgramExperience = !isFultonGraceExperience && !isSoberFoundersExperience
    && !isOneDayExperience && (redirect.startsWith('/program/') || redirect.startsWith('/join?program='));
  const experienceKey = isFultonGraceExperience
    ? 'fultongrace'
    : isOneDayExperience
      ? 'oneday'
      : isSoberFoundersExperience
        ? 'soberfounders'
        : isPartnerProgramExperience ? 'partner' : 'upsprint';
  const experienceContent = AUTH_EXPERIENCE_CONTENT[experienceKey];
  const presentationBrand = SITE_BRANDS[experienceKey] || siteBrand;
  // Promo code hides behind a "Have a promo code?" toggle, most users don't
  // have one. Auto-open when a code arrived via ?code= or a previous visit.
  const [showPromo, setShowPromo] = useState(Boolean(promo));
  // Fire form_start exactly once when the user first engages the email input.
  const formStartFired = useRef(false);

  useEffect(() => {
    const token = localStorage.getItem('ultradia-token');
    if (token) navigate(redirect, { replace: true });
  }, [navigate, redirect]);

  // Persist the promo code so it survives the OAuth / magic-link round-trip and
  // can be redeemed once the user lands back authenticated.
  useEffect(() => {
    try {
      if (promo) localStorage.setItem('ultradia-promo-code', promo);
      else localStorage.removeItem('ultradia-promo-code');
    } catch (e) { /* ignore */ }
  }, [promo]);

  // Append the promo code to a post-auth destination URL. Covers cross-device
  // magic links, where localStorage on the opening device won't carry over.
  const withPromo = (url) => (promo ? `${url}${url.includes('?') ? '&' : '?'}promo=${encodeURIComponent(promo)}` : url);
  const withHostContext = (url) => {
    if (!isFultonGraceExperience || !isFultonGraceDevHostOverride()) return url;
    const destination = new URL(url, window.location.origin);
    destination.searchParams.set('host', 'fultongrace');
    return destination.toString();
  };

  // Fire form_start once when the user clicks/focuses the Google button or email input.
  const fireFormStart = (method) => {
    if (formStartFired.current) return;
    formStartFired.current = true;
    analytics.formStart({ source: isSignup ? 'signup_page' : 'login_page', method });
  };

  const handleGoogleLogin = () => {
    fireFormStart('google');
    setIsLoading(true);
    // Stash the intended in-app destination so it survives the Google OAuth
    // round-trip. The backend callback preserves only the originating *domain*
    // (for multi-domain support) and always returns to /auth/callback, dropping
    // the path/query, so AuthCallback restores it from here. Mirrors the
    // promo-code persistence above; same-origin localStorage survives the
    // redirect. Skip the default so ordinary logins don't carry a stale value.
    try {
      if (redirect && redirect !== '/app') {
        localStorage.setItem('ultradia-post-auth-redirect', redirect);
      } else {
        localStorage.removeItem('ultradia-post-auth-redirect');
      }
    } catch (e) { /* ignore */ }
    const currentUrl = withHostContext(withPromo(window.location.origin + redirect));
    window.location.href = `${API}/api/oauth/start/google?final_destination=${encodeURIComponent(currentUrl)}`;
  };

  // Shared POST to the magic-link endpoint, used by both the initial submit
  // and the "Resend link" button on the post-send card.
  const requestLink = async (trimmed) => {
    const res = await fetch(`${API}/api/auth/email-link/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: trimmed,
        final_destination: withHostContext(withPromo(window.location.origin + redirect)),
        ...(getReferralCode() ? { referral_code: getReferralCode() } : {}),
      }),
    });
    // Backend always returns 200 (anti-enumeration). UX is the same either way.
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || 'Could not send the link. Try again.');
    }
  };

  const handleEmailLink = async (e) => {
    e.preventDefault();
    setEmailError('');
    fireFormStart('email');
    const trimmed = (email || '').trim();
    // Real email shape check. Don't rely on browser's HTML5 tooltip, it
    // doesn't show on programmatic submit and varies by browser.
    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
    if (!emailRe.test(trimmed)) {
      setEmailError('Enter a valid email address.');
      return;
    }
    setEmailLoading(true);
    try {
      await requestLink(trimmed);
      setResendStatus('idle');
      setEmailSent(true);
    } catch (err) {
      setEmailError(err.message);
    } finally {
      setEmailLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendStatus !== 'idle') return;
    setResendStatus('sending');
    try {
      await requestLink((email || '').trim());
    } catch (e) { /* same UX either way, anti-enumeration */ }
    setResendStatus('sent');
  };

  const magicErrorMessage = magicError ? ({
    expired: 'That link expired. Send yourself a fresh one.',
    invalid: 'That link is not valid. Try again.',
    already_used_or_expired: 'That link was already used or expired. Send yourself a fresh one.',
    not_a_magic_token: 'That link is not valid. Try again.',
    malformed: 'That link is not valid. Try again.',
  }[magicError] || 'Sign-in link failed. Try again.') : '';

  const switchTo = (m) =>
    navigate(`/auth?mode=${m}${redirect !== '/app' ? `&redirect=${encodeURIComponent(redirect)}` : ''}`);

  return (
    <div className="theme-app-warm min-h-[100dvh] bg-[var(--bg-primary)] text-[var(--ink)] flex flex-col font-body" style={siteBrandStyle(presentationBrand)}>
      <SharedAuthBrandHeader brandOverride={presentationBrand} />
      <PublicEntryFrame minHeight={false} showBrand={false} className="flex-1 flex flex-col items-center justify-center px-6 py-12">
      <div className="mx-auto w-full max-w-sm">
        {/* Back-to-marketing anchor */}
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-app-action hover:text-[var(--app-action-hover)] transition-colors mb-6"
          data-testid="auth-back-to-marketing"
        >
           Back to {presentationBrand.displayName}
        </Link>
        <div className="text-center mb-8">
          {isSignup ? (
            <>
              <h1 className="text-3xl text-[var(--ink)] font-display font-semibold tracking-tight mb-3" data-testid="auth-heading">
                 {experienceContent.signupHeading}
              </h1>
              <p className="text-base text-[var(--text-secondary)]">
                {experienceContent.signupDescription}
              </p>
            </>
          ) : (
            <>
              <h1 className="text-3xl text-[var(--ink)] font-display font-semibold tracking-tight mb-3" data-testid="auth-heading">
                 {experienceContent.loginHeading}
              </h1>
              <p className="text-base text-[var(--text-secondary)]">
                {experienceContent.loginDescription}
              </p>
            </>
          )}
        </div>

        {experienceContent.privacyNote && <p className="mb-5 text-sm text-[var(--text-secondary)]">{experienceContent.privacyNote}</p>}
        {/* Segmented Sign in / Create account tabs, the signup path is a
            first-class choice, not a buried link. */}
        <div className="mb-7 grid grid-cols-2 rounded-full border border-[var(--border-light)] bg-[var(--surface)] p-1 shadow-[var(--shadow-sm)]" role="tablist" aria-label="Sign in or create account">
          <button
            type="button"
            role="tab"
            aria-selected={!isSignup}
            onClick={() => switchTo('login')}
            className={`min-h-11 py-2.5 rounded-full text-sm font-medium transition-colors ${!isSignup ? 'bg-[var(--paper)] text-[var(--ink)]' : 'text-[var(--text-secondary)] hover:text-[var(--ink)]'}`}
            data-testid="auth-tab-login"
          >
            Sign in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isSignup}
            onClick={() => switchTo('signup')}
            className={`min-h-11 py-2.5 rounded-full text-sm font-medium transition-colors ${isSignup ? 'bg-[var(--paper)] text-[var(--ink)]' : 'text-[var(--text-secondary)] hover:text-[var(--ink)]'}`}
            data-testid="auth-tab-signup"
          >
            Create account
          </button>
        </div>

        {magicErrorMessage && (
          <InlineError className="mb-6 rounded-md border border-[var(--error)] bg-[var(--error-wash)] px-4 py-3" data-testid="auth-magic-error">
            {magicErrorMessage}
          </InlineError>
        )}

        {/* Primary: Google, using the site action color; official G preserved.
            Google brand guidelines permit restyling the surrounding button as long
            as the multicolor 'G' mark stays intact. */}
        <button
          onClick={handleGoogleLogin}
          disabled={isLoading}
          className="w-full min-h-11 flex items-center justify-center gap-3 py-4 px-6 rounded-full bg-app-action text-[var(--app-on-action)] font-medium hover:bg-app-action-hover transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--app-action-dim)] disabled:opacity-50"
          data-testid="google-login-btn"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
          </svg>
          {isLoading ? 'Connecting…' : isSignup ? 'Sign up with Google' : 'Continue with Google'}
        </button>
        {isSignup && !isLoading && (
          <p className="text-center text-xs text-[var(--text-secondary)] mt-2.5">One click, no password ever.</p>
        )}

        {/* Divider */}
        <div className="flex items-center gap-3 my-7" aria-hidden="true">
          <div className="flex-1 h-px bg-[var(--border-light)]" />
          <span className="text-xs tracking-[0.22em] uppercase text-[var(--text-light)] font-semibold">or</span>
          <div className="flex-1 h-px bg-[var(--border-light)]" />
        </div>

        {/* Secondary: Email magic link */}
        {emailSent ? (
          <div
            className="rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-5 py-6 text-center shadow-[var(--shadow-sm)]"
            data-testid="auth-email-link-sent"
          >
            <p className="text-base font-semibold text-[var(--ink)]">Check your email.</p>
            <p className="mt-2 text-sm text-[var(--text-secondary)] leading-relaxed">
              We sent a one-time sign-in link to <span className="font-semibold text-app-action">{email}</span>.
              It works once and expires in 15 minutes.
            </p>
            <p className="mt-3 text-sm text-[var(--text-secondary)] leading-relaxed" data-testid="auth-email-link-spam-hint">
              Don't see it? <span className="font-semibold text-[var(--ink)]">Check your spam or promotions folder</span>,
              then mark it "Not spam" so the link opens.
            </p>
            {resendStatus === 'sent' && (
              <p className="mt-3 text-sm text-[var(--text-secondary)] font-medium flex items-center justify-center gap-1.5" data-testid="auth-email-link-resent">
                {/* Single small green check for the confirmed/success state (palette-allowed green) */}
                <svg className="w-3.5 h-3.5 flex-shrink-0 text-[var(--status-success)]" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                  <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 011.4-1.4l3.3 3.29 6.8-6.8a1 1 0 011.4 0z" clipRule="evenodd" />
                </svg>
                A fresh link is on its way.
              </p>
            )}
            <div className="mt-5 flex items-center justify-center gap-5">
              {resendStatus !== 'sent' && (
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resendStatus === 'sending'}
                  className="text-xs tracking-wide text-app-action hover:text-[var(--app-action-hover)] font-medium disabled:opacity-50"
                  data-testid="auth-email-link-resend"
                >
                  {resendStatus === 'sending' ? 'Sending…' : 'Resend the link'}
                </button>
              )}
              <button
                type="button"
                onClick={() => { setEmailSent(false); setEmail(''); setResendStatus('idle'); }}
                className="text-xs tracking-wide text-app-action hover:text-[var(--app-action-hover)] font-medium"
                data-testid="auth-email-link-reset"
              >
                Use a different email
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleEmailLink} noValidate className="space-y-3" data-testid="auth-email-link-form">
            <label htmlFor="email-link-input" className="block text-xs tracking-[0.22em] uppercase text-[var(--text-secondary)] font-semibold">
              {isSignup ? experienceContent.signupEmailLabel : experienceContent.loginEmailLabel}
            </label>
            <input
              id="email-link-input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onFocus={() => fireFormStart('email')}
              placeholder="you@company.com"
              autoComplete="email"
              className="w-full px-4 py-3 rounded-xl border border-[var(--border-light)] focus:border-app-action focus:outline-none focus:ring-4 focus:ring-[var(--accent-dim)] bg-[var(--surface)] text-[var(--ink)] text-base placeholder:text-[var(--text-light)]"
              data-testid="auth-email-link-input"
            />
            {emailError && (
              <InlineError data-testid="auth-email-link-error">{emailError}</InlineError>
            )}
            <button
              type="submit"
              disabled={emailLoading}
              className="w-full py-3.5 px-6 rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--section-tint)] font-semibold transition disabled:opacity-50"
              data-testid="auth-email-link-submit"
            >
              {emailLoading ? 'Sending…' : isSignup ? experienceContent.emailButtonLabel : 'Send me a sign-in link'}
            </button>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isSignup ? experienceContent.emailHelper : experienceContent.loginEmailHelper}
            </p>
          </form>
        )}

        {/* Promo code, collapsed behind a toggle; most users don't have one.
            Prefilled/auto-opened from ?code=. */}
        {experienceContent.showPromo && <div className="mt-6">
          {!showPromo && (
            <button
              type="button"
              onClick={() => setShowPromo(true)}
              className="text-sm text-app-action hover:text-[var(--app-action-hover)] hover:underline font-medium"
              data-testid="auth-promo-toggle"
            >
              Have a promo code?
            </button>
          )}
          {showPromo && (<>
          <label htmlFor="promo-input" className="block text-xs tracking-[0.22em] uppercase text-[var(--text-secondary)] font-semibold mb-2">
            Promo code (optional)
          </label>
          <input
            id="promo-input"
            type="text"
            value={promo}
            onChange={(e) => setPromo(e.target.value.trim().toUpperCase())}
            autoComplete="off"
            className="w-full px-4 py-3 rounded-xl border border-[var(--border-light)] focus:border-app-action focus:outline-none focus:ring-4 focus:ring-[var(--accent-dim)] bg-[var(--surface)] text-[var(--ink)] text-base placeholder:text-[var(--text-light)] uppercase tracking-wide"
            data-testid="auth-promo-input"
          />
          {PROMO_CONFIRM[promo] && (
            <p className="mt-2 text-sm text-[var(--text-secondary)] flex items-center gap-1.5" data-testid="auth-promo-confirm">
              {/* Single small green check for the eligible/confirmed state (palette-allowed green) */}
              <svg className="flex-shrink-0 w-3.5 h-3.5 text-[var(--status-success)]" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 011.4-1.4l3.3 3.29 6.8-6.8a1 1 0 011.4 0z" clipRule="evenodd" />
              </svg>
              {PROMO_CONFIRM[promo]}
            </p>
          )}
          </>)}
        </div>

        }
        <div className="text-center mt-8 pt-6 border-t border-[var(--border-light)]">
          <p className="text-xs text-[var(--text-secondary)]">
            By signing in, you agree to our{' '}
            <Link to="/terms" className="text-app-action hover:underline">Terms</Link>
            {' '}and{' '}
            <Link to="/privacy" className="text-app-action hover:underline">Privacy Policy</Link>.
          </p>
          <p className="text-xs text-[var(--text-secondary)] mt-3">
            {experienceContent.accessNote}
          </p>
        </div>
      </div>
      </PublicEntryFrame>
    </div>
  );
};

export default AuthPage;
