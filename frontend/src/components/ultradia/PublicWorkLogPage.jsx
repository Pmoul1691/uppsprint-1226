import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import MetaDescription from '../MetaDescription';

// Public, read-only work log a member opted in to publish at /log/:handle.
// Fetched without credentials: the payload is identical for every viewer and
// a signed-in Free viewer's session must not trip the plan gate.

const SIGNUP_PATH = '/auth?mode=signup';

const formatDay = (iso, opts = { month: 'short', day: 'numeric' }) => {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts);
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const Shell = ({ children }) => (
  <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--ink)]" data-testid="public-work-log">
    <header className="max-w-2xl mx-auto px-4 sm:px-6 pt-6 flex items-center justify-between">
      <Link to="/" className="font-heading text-lg font-semibold tracking-tight text-[var(--ink)]">
        UpSprint
      </Link>
      <Link
        to={SIGNUP_PATH}
        className="text-sm font-semibold text-app-action hover:underline"
      >
        Try it free
      </Link>
    </header>
    <main className="max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-12">{children}</main>
  </div>
);

const Avatar = ({ src, name }) => {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    return (
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="w-16 h-16 rounded-full object-cover border border-[var(--border-light)]"
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className="w-16 h-16 rounded-full flex items-center justify-center bg-app-action/15 text-app-action font-heading text-2xl font-semibold"
    >
      {(name || '?').charAt(0).toUpperCase()}
    </div>
  );
};

const Stat = ({ value, label, testId }) => (
  <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4 text-center">
    <p className="font-heading text-3xl font-semibold tracking-tight text-[var(--ink)]" data-testid={testId}>
      {value}
    </p>
    <p className="text-xs mt-1 text-[var(--text-secondary)]">{label}</p>
  </div>
);

const DotGrid = ({ days }) => {
  const max = Math.max(1, ...days.map((d) => d.sprints || 0));
  return (
    <div>
      <div className="grid grid-cols-10 gap-2 sm:gap-2.5" role="list" aria-label="Sprints over the last 30 days" data-testid="public-log-grid">
        {days.map((day) => {
          const count = day.sprints || 0;
          const label = `${formatDay(day.date, { weekday: 'short', month: 'short', day: 'numeric' })}: ${plural(count, 'Sprint', 'Sprints')}`;
          return (
            <div
              key={day.date}
              role="listitem"
              title={label}
              aria-label={label}
              className={`aspect-square rounded-full ${count ? 'bg-app-action' : 'bg-[var(--border-light)]'}`}
              style={count ? { opacity: 0.45 + 0.55 * (count / max) } : undefined}
            />
          );
        })}
      </div>
      <div className="flex justify-between text-xs mt-2 text-[var(--text-secondary)]">
        <span>{formatDay(days[0]?.date)}</span>
        <span>Today</span>
      </div>
    </div>
  );
};

const PublicWorkLogPage = () => {
  const { handle = '' } = useParams();
  const [state, setState] = useState({ status: 'loading', data: null });

  useEffect(() => {
    let cancelled = false;
    const API = process.env.REACT_APP_BACKEND_URL || '';
    setState({ status: 'loading', data: null });
    fetch(`${API}/api/public/log/${encodeURIComponent(handle.toLowerCase())}`, { credentials: 'omit' })
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 404) return setState({ status: 'missing', data: null });
        if (!res.ok) return setState({ status: 'error', data: null });
        setState({ status: 'ready', data: await res.json() });
      })
      .catch(() => { if (!cancelled) setState({ status: 'error', data: null }); });
    return () => { cancelled = true; };
  }, [handle]);

  if (state.status === 'loading') {
    return (
      <Shell>
        <div className="py-24 flex justify-center" role="status" aria-label="Loading work log">
          <div className="w-8 h-8 border-2 rounded-full animate-spin border-[var(--app-action)] border-t-transparent" />
        </div>
      </Shell>
    );
  }

  if (state.status !== 'ready') {
    const missing = state.status === 'missing';
    return (
      <Shell>
        <MetaDescription
          title={missing ? 'Work log not found' : 'Work log unavailable'}
          description="Work in public with focused Sprints on UpSprint."
          url={`/log/${handle}`}
        />
        <section className="text-center py-16" data-testid={missing ? 'public-log-not-found' : 'public-log-error'}>
          <p className="text-xs uppercase tracking-[0.12em] font-semibold text-app-action">
            {missing ? '404' : 'Something went wrong'}
          </p>
          <h1 className="font-heading text-3xl font-semibold tracking-tight mt-3">
            {missing ? "This work log isn't public" : "We couldn't load this work log"}
          </h1>
          <p className="mt-3 text-[var(--text-secondary)]">
            {missing
              ? 'The link may be wrong, or its owner has turned their public work log off.'
              : 'Please refresh the page in a moment.'}
          </p>
          <Link
            to={SIGNUP_PATH}
            className="inline-flex mt-8 px-6 py-3 rounded-full font-semibold bg-app-action text-[var(--app-on-action)] hover:opacity-90"
          >
            Start your own work log on UpSprint
          </Link>
        </section>
      </Shell>
    );
  }

  const log = state.data;
  const name = log.first_name || 'This member';
  const streak = log.streak_days || 0;
  const description = `${name} is working in public on UpSprint: ${plural(streak, 'day', 'days')} streak, ${plural(log.sprints_last_30_days || 0, 'Sprint', 'Sprints')} in the last 30 days.`;

  return (
    <Shell>
      <MetaDescription
        title={`${name} is working in public`}
        description={description}
        url={`/log/${log.handle}`}
        image={log.avatar_url || undefined}
        ogType="profile"
      />
      <section className="flex flex-col items-center text-center">
        <Avatar src={log.avatar_url} name={name} />
        <h1 className="font-heading text-3xl sm:text-4xl font-semibold tracking-tight mt-5 leading-tight">
          {name} is working in public on UpSprint
        </h1>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border border-app-action/30 bg-app-action/10 text-app-action text-sm font-semibold"
            data-testid="public-log-streak"
          >
            {streak > 0 ? `${plural(streak, 'day', 'days')} streak` : 'Starting a new streak'}
          </span>
          <span className="inline-flex items-center px-4 py-1.5 rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-sm text-[var(--text-secondary)]">
            Focused Sprints, one finish line at a time
          </span>
        </div>
      </section>

      <section className="grid grid-cols-3 gap-3 mt-10" aria-label="Sprint stats">
        <Stat value={log.sprints_this_week || 0} label="Sprints this week" testId="public-log-week" />
        <Stat value={log.sprints_last_30_days || 0} label="Sprints, last 30 days" testId="public-log-month" />
        <Stat value={`${log.focus_hours_last_30_days || 0}h`} label="Focus, last 30 days" testId="public-log-hours" />
      </section>

      <section className="mt-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6">
        <h2 className="font-heading text-lg font-semibold tracking-tight mb-4">Last 30 days</h2>
        <DotGrid days={log.days || []} />
      </section>

      <section className="mt-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="public-log-finish-lines">
        <h2 className="font-heading text-lg font-semibold tracking-tight">Finish lines</h2>
        {log.finish_lines_visible && log.finish_lines?.length > 0 ? (
          <ul className="mt-3 divide-y divide-[var(--border-light)]">
            {log.finish_lines.map((line, i) => (
              <li key={`${line.date}-${i}`} className="py-3 flex items-start justify-between gap-4">
                <span className="text-[var(--ink)]">
                  <span aria-hidden="true" className="text-app-action font-semibold mr-2">✓</span>
                  {line.text}
                </span>
                <span className="text-xs whitespace-nowrap text-[var(--text-secondary)] pt-1">{formatDay(line.date)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {plural(log.finished_last_30_days || 0, 'finish line', 'finish lines')} reached in the last 30 days.
            {log.finish_lines_visible ? '' : ` ${name} keeps the details private.`}
          </p>
        )}
      </section>

      <section className="mt-10 text-center">
        <Link
          to={SIGNUP_PATH}
          className="inline-flex px-7 py-3.5 rounded-full font-semibold bg-app-action text-[var(--app-on-action)] hover:opacity-90"
          data-testid="public-log-cta"
        >
          Sprint with {name} on UpSprint
        </Link>
        <p className="mt-3 text-sm text-[var(--text-secondary)]">
          Name one finish line, focus for a Sprint, and show up again tomorrow.
        </p>
      </section>
    </Shell>
  );
};

export default PublicWorkLogPage;
