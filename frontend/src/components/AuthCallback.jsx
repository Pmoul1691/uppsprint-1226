import React, { useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import analytics, { getReferralCode, clearReferralCode } from '@/utils/analytics';
import { isSoberFoundersHost, SOBER_FOUNDERS_PATH } from '@/lib/soberFounders';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';
import SharedSignInProgress from '@/components/shared/SharedSignInProgress';
import { SITE_BRANDS } from '@/lib/siteBrand';

const readPendingPartnerDestination = () => {
  try { return localStorage.getItem('ultradia-post-auth-redirect') || ''; } catch { return ''; }
};

// Read-and-clear a post-auth destination stashed before the Google OAuth
// round-trip (see AuthPage.handleGoogleLogin). The backend OAuth callback
// preserves only the originating *domain* and always returns to /auth/callback,
// dropping the path/query, so we restore the intended in-app destination here
// (e.g. a specific coworking room picked from the anonymous landing peek).
// Only same-app relative paths are honored, to prevent open-redirect.
const popPostAuthRedirect = () => {
  let next = null;
  try {
    next = localStorage.getItem('ultradia-post-auth-redirect');
    localStorage.removeItem('ultradia-post-auth-redirect');
  } catch (e) { /* ignore */ }
  if (next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\')) return next;
  return null;
};

const AuthCallback = ({ onLogin }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const hasProcessed = useRef(false);
  const API_URL = process.env.REACT_APP_BACKEND_URL || '';
  const pendingDestination = readPendingPartnerDestination();
  const isFultonGraceExperience = isFultonGraceHost() || pendingDestination.includes('fulton-grace');
  const isSoberFoundersExperience = !isFultonGraceExperience && (
    isSoberFoundersHost() || pendingDestination.includes('sober-founders')
  );
  const isOneDayExperience = !isFultonGraceExperience && (
    window.location.hostname === 'oneday.upsprint.io' || pendingDestination.startsWith('/oneday')
  );

  useEffect(() => {
    // Prevent double processing in StrictMode
    if (hasProcessed.current) return;
    hasProcessed.current = true;

    const processAuth = async () => {
      try {
        const fragment = new URLSearchParams(window.location.hash.slice(1));
        const code = fragment.get('code');
        window.history.replaceState(null, '', window.location.pathname);
        // Check for error first
        const error = searchParams.get('error');
        if (error) {
          navigate('/auth?error=' + encodeURIComponent(error));
          return;
        }

        // Read and erase the one-use code before any network or analytics call.
        // Do not accept session JWTs from old URLs. Existing stored sessions
        // remain valid, but old callback URLs must start a fresh sign-in.
        if (code) {
          const exchange = await fetch(`${API_URL}/api/auth/handoff`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            credentials: 'omit',
            body: JSON.stringify({ code }),
          });
          if (!exchange.ok) throw new Error('Sign-in expired');
          const handoff = await exchange.json();
          const token = handoff.token;
          if (!token) throw new Error('Missing session');
          const emailHandoff = handoff.auth_method === 'magic_link';
          
          // Fetch user data using the token (no credentials: include - Bearer token is sufficient
          // and avoids CORS issues when frontend domain differs from API domain)
          const response = await fetch(`${API_URL}/api/auth/me`, {
            headers: { 
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json'
            }
          });
          
          if (!response.ok) {
            throw new Error('Failed to get user data');
          }
          
          const userData = await response.json();
          userData.token = token;
          localStorage.setItem('ultradia-token', token);
          
          // Fire account_created for brand-new signups.
          const isNew = handoff.is_new_user === true;
          if (isNew) {
            try {
              sessionStorage.setItem('upsprint-stage1-new-member', '1');
              sessionStorage.removeItem('upsprint-stage1-guide-seen');
            } catch (_) {}
            analytics.accountCreated({
              source: emailHandoff ? 'magic_link' : 'google_oauth',
              plan: userData.subscription_tier || 'free',
            });
            analytics.closeConvertLead({
              source: emailHandoff ? 'magic_link' : 'google_oauth',
              email: userData.email,
            });
            // Attribute the referral using the code captured before the OAuth round-trip.
            // Fire-and-forget, link_referral is idempotent so retries are safe.
            const refCode = getReferralCode();
            if (refCode) {
              fetch(`${API_URL}/api/referral/attribute`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${token}`,
                },
                body: JSON.stringify({ referral_code: refCode }),
              }).catch(() => {});
              clearReferralCode();
            }
          }

          // Call onLogin callback with user data
          onLogin(userData);

          // Restore the destination chosen before the OAuth round-trip (e.g. a
          // specific coworking room picked from the anonymous landing peek).
          // Always read-and-clear so a stale value can't leak into a later login.
          const storedDest = popPostAuthRedirect();
          const serverDest = handoff.next_path;
          const safeServerDest = typeof serverDest === 'string' && serverDest.startsWith('/') && !serverDest.startsWith('//') && !serverDest.includes('\\') ? serverDest : null;
          const nextDest = safeServerDest || storedDest || (isFultonGraceExperience ? '/' : isSoberFoundersHost() ? SOBER_FOUNDERS_PATH : null);

          // The destination enforces subscription access after the trial,
          // while preserving approved complimentary workspaces.

          // New members land in Today and can begin their first Sprint without
          // profile setup or a room-discovery detour.
          const defaultDest = '/app';
          navigate(nextDest || defaultDest, { state: { user: userData } });
          return;
        }
        
        navigate('/auth');
      } catch (error) {
        console.error('Auth callback error:', error);
        navigate('/auth');
      }
    };

    processAuth();
  }, [navigate, onLogin, API_URL, searchParams]);

  const brandOverride = isFultonGraceExperience
    ? SITE_BRANDS.fultongrace
    : isOneDayExperience ? SITE_BRANDS.oneday
      : isSoberFoundersExperience ? SITE_BRANDS.soberfounders : undefined;
  return <SharedSignInProgress brandOverride={brandOverride} />;
};

export default AuthCallback;
