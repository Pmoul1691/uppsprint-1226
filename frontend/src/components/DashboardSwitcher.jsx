import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { FULTON_GRACE_HOST, isFultonGraceHost } from '@/lib/fultonGraceHost';
import { SOBER_FOUNDERS_HOST, SOBER_FOUNDERS_PATH, isSoberFoundersHost } from '@/lib/soberFounders';
import { showsDashboardSwitcher } from '@/lib/dashboardSwitcherAccess';

const MAIN_ORIGIN = 'https://upsprint.io';

// Partner sites live on their own domains; the rest are paths on the main site.
const DESTINATIONS = [
  { key: 'upsprint', label: 'UpSprint', path: '/app' },
  { key: 'oneday', label: 'OneDay', path: '/oneday' },
  { key: 'admin', label: 'Admin', path: '/admin' },
  { key: 'fultongrace', label: 'Fulton Grace', origin: `https://${FULTON_GRACE_HOST}`, path: '/app' },
  { key: 'soberfounders', label: 'Sober Founders', origin: `https://${SOBER_FOUNDERS_HOST}`, path: SOBER_FOUNDERS_PATH },
];

export const currentSite = () => {
  if (isFultonGraceHost()) return 'fultongrace';
  if (isSoberFoundersHost()) return 'soberfounders';
  return 'main';
};

/** Same-site links stay relative; anything on another domain is absolute. */
export const destinationHref = (destination, site = currentSite()) => {
  if (destination.origin) return site === destination.key ? destination.path : destination.origin + destination.path;
  return site === 'main' ? destination.path : MAIN_ORIGIN + destination.path;
};

/**
 * Workspace switcher for the master account (UpSprint / OneDay / Admin).
 *
 * variant="band" (default): the full-width row of links (Admin page header).
 * variant="pill": one compact pill beside the logo that opens a small menu
 *   with the same destinations, routes and visibility rule.
 */
const DashboardSwitcher = ({ user, variant = 'band' }) => {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  const isMasterAccount = showsDashboardSwitcher(user);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!isMasterAccount) return null;

  const site = currentSite();
  const active =
    site !== 'main' ? site
    : location.pathname.startsWith('/admin') ? 'admin'
    : location.pathname.startsWith('/oneday') ? 'oneday'
    : 'upsprint';

  if (variant === 'pill') {
    const current = DESTINATIONS.find((destination) => destination.key === active);
    return (
      <div ref={wrapperRef} className="relative" data-testid="dashboard-switcher">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-haspopup="true"
          aria-expanded={open}
          aria-controls="dashboard-switcher-menu"
          aria-label={`Switch dashboard, current: ${current.label}`}
          className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-3 py-1.5 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
          data-testid="dashboard-switcher-toggle"
        >
          {current.label}
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        {open && (
          <nav
            id="dashboard-switcher-menu"
            aria-label="Switch dashboard"
            className="absolute left-0 top-[calc(100%+0.5rem)] z-[83] w-44 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-lg)]"
          >
            {DESTINATIONS.map((destination) => (
              <a
                key={destination.key}
                href={destinationHref(destination, site)}
                aria-current={active === destination.key ? 'page' : undefined}
                className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${
                  active === destination.key
                    ? 'bg-[var(--section-tint)] text-[var(--ink)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--section-tint)] hover:text-[var(--ink)]'
                }`}
                data-testid={`dashboard-switch-${destination.key}`}
              >
                {destination.label}
                {active === destination.key && <span className="h-1.5 w-1.5 rounded-full bg-[var(--app-action)]" aria-hidden="true" />}
              </a>
            ))}
          </nav>
        )}
      </div>
    );
  }

  return (
    <nav
      aria-label="Switch dashboard"
      className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-light)] bg-[var(--section-tint)] px-4 py-2 sm:justify-center"
      data-testid="dashboard-switcher"
    >
      {DESTINATIONS.map((destination) => (
        <a
          key={destination.key}
          href={destinationHref(destination, site)}
          aria-current={active === destination.key ? 'page' : undefined}
          className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
            active === destination.key
              ? 'bg-[var(--ink)] text-[var(--surface)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
          }`}
          data-testid={`dashboard-switch-${destination.key}`}
        >
          {destination.label}
        </a>
      ))}
    </nav>
  );
};

export default DashboardSwitcher;
