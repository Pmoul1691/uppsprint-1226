import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  GoogleCalendarLogo,
  GoogleTasksLogo,
  AnthropicClaudeLogo,
  FollowUpBossLogo,
} from './integrations/IntegrationLogos';

/**
 * Homepage integrations strip, four official brand logos, hover-animated,
 * with live aggregate counters pulled from /api/integrations/stats.
 */
const HomeIntegrationStrip = () => {
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const [stats, setStats] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/integrations/stats`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (!cancelled && data) setStats(data); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [API_URL]);

  const formatStat = (n) => {
    if (n == null) return null;
    if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
    return String(n);
  };

  // Pick "this week" if it's a meaningful number, else fall back to all-time
  const pickCount = (bucket) => {
    if (!bucket) return { value: null, label: '' };
    if (bucket.week >= 5) return { value: bucket.week, label: 'this week' };
    if (bucket.total > 0) return { value: bucket.total, label: 'since launch' };
    return { value: null, label: '' };
  };

  const items = [
    {
      Logo: FollowUpBossLogo,
      label: 'Follow Up Boss',
      caption: 'CRM contacts touched',
      bucket: stats?.fub,
    },
    {
      Logo: GoogleCalendarLogo,
      label: 'Google Calendar',
      caption: 'Sprints logged',
      bucket: stats?.calendar,
    },
    {
      Logo: GoogleTasksLogo,
      label: 'Google Tasks',
      caption: 'Commitments tracked',
      bucket: stats?.tasks,
    },
    {
      Logo: AnthropicClaudeLogo,
      label: 'Claude AI',
      caption: 'AI strategy sessions',
      bucket: stats?.claude,
    },
  ];

  return (
    <section
      className="py-16 md:py-20 px-6 md:px-12 bg-[var(--surface)] border-y border-[var(--border-light)]"
      data-testid="home-integrations-strip"
    >
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-12">
          <p className="font-body text-[11px] uppercase tracking-[0.25em] text-[var(--app-action)] mb-3">
            Integrations
          </p>
          <h2 className="text-3xl md:text-4xl font-normal text-[var(--ink)] tracking-tight font-heading mb-3">
            Plays nicely with the tools you already run on.
          </h2>
          <p className="text-base text-[var(--text-secondary)] max-w-2xl mx-auto">
            Your CRM, your calendar, your task list, and the strategic AI that ties them together, all in lockstep with your daily sprint.
          </p>
        </div>

        <ul className="grid grid-cols-2 md:grid-cols-4 gap-6 md:gap-10 mb-10">
          {items.map((item) => {
            const { value, label } = pickCount(item.bucket);
            const slug = item.label.toLowerCase().replace(/\s+/g, '-');
            return (
              <li
                key={item.label}
                className="flex flex-col items-center text-center"
                data-testid={`home-integration-${slug}`}
              >
                <Link to="/integrations" className="group block">
                  <div
                    className="
                      w-20 h-20 rounded-2xl bg-[var(--surface)] border border-[var(--border-light)]
                      flex items-center justify-center p-3
                      transition-all duration-300 ease-out
                      group-hover:-translate-y-1
                      group-hover:shadow-[0_10px_30px_-12px_rgba(26,115,232,0.45)]
                      group-hover:border-[var(--app-action)]
                      group-hover:bg-[var(--surface)]
                    "
                  >
                    <item.Logo className="w-full h-full transition-transform duration-300 group-hover:scale-105" />
                  </div>
                </Link>
                <span className="mt-3 text-sm font-semibold text-[var(--ink)]">{item.label}</span>
                {value != null ? (
                  <span
                    className="mt-1 text-xs text-[var(--text-secondary)]"
                    data-testid={`home-integration-stat-${slug}`}
                  >
                    <span className="font-semibold text-[var(--app-action)]">{formatStat(value)}</span>
                    {' '}{item.caption.toLowerCase()} {label}
                  </span>
                ) : (
                  <span className="mt-1 text-xs text-[var(--text-muted)]">{item.caption}</span>
                )}
              </li>
            );
          })}
        </ul>

        <div className="text-center">
          <Link
            to="/integrations"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--app-action)] hover:text-[var(--app-action-hover)] transition-colors"
            data-testid="home-integrations-link"
          >
            See how each one works
            <svg className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </Link>
        </div>
      </div>
    </section>
  );
};

export default HomeIntegrationStrip;
