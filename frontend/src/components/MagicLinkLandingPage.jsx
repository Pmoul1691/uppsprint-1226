import React, { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';
import { isSoberFoundersHost } from '@/lib/soberFounders';
import SharedSignInProgress from '@/components/shared/SharedSignInProgress';
import { SITE_BRANDS } from '@/lib/siteBrand';

const API = process.env.REACT_APP_BACKEND_URL;

/**
 * MagicLinkLandingPage, minimal bridge that hands off to the backend
 * consume endpoint, which itself returns the HTML bootstrap that drops the
 * session JWT into localStorage and redirects to /app.
 *
 * We do the indirection through the frontend so the user lands on the
 * canonical upsprint.io URL first (cleaner mobile share preview) before the
 * backend serves the bootstrap.
 */
const MagicLinkLandingPage = () => {
  const { token } = useParams();
  let pendingDestination = '';
  try { pendingDestination = localStorage.getItem('ultradia-post-auth-redirect') || ''; } catch { /* no storage */ }
  const isFultonGraceExperience = isFultonGraceHost() || pendingDestination.includes('fulton-grace');
  const isSoberFoundersExperience = !isFultonGraceExperience && (
    isSoberFoundersHost() || pendingDestination.includes('sober-founders')
  );
  const isOneDayExperience = !isFultonGraceExperience && (
    window.location.hostname === 'oneday.upsprint.io' || pendingDestination.startsWith('/oneday')
  );
  useEffect(() => {
    if (!token) return;
    // Full-page navigation so the backend can return HTML that runs the
    // localStorage bootstrap (cannot do that from a fetch).
    window.location.replace(`${API}/api/auth/email-link/consume/${encodeURIComponent(token)}`);
  }, [token]);

  const brandOverride = isFultonGraceExperience
    ? SITE_BRANDS.fultongrace
    : isOneDayExperience ? SITE_BRANDS.oneday
      : isSoberFoundersExperience ? SITE_BRANDS.soberfounders : undefined;
  return <div data-testid="magic-link-landing"><SharedSignInProgress
    brandOverride={brandOverride}
    message="Signing you in"
  /></div>;
};

export default MagicLinkLandingPage;
