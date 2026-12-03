import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { authFetch } from '../lib/queryClient';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';

const DEFAULT_EXCLUSIONS = [
  'No access to your password or sign-in credentials',
  'No access to billing or subscription details',
  'No ability to delete your account',
];
const ConnectorLogo = () => {
  const fultonGrace = isFultonGraceHost();
  if (fultonGrace) return <img src="/brands/fulton-grace-icon.png" alt="Fulton Grace Focus" className="mb-5 h-14 w-14" width="56" height="56" />;
  return <img src="/upsprint-logo-red-dots.svg" alt="UpSprint.io" className="mb-5 h-14 w-14" width="56" height="56" />;
};

const asList = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return value ? [value] : [];
  return [];
};

export default function McpAuthorizePage({ isDarkMode = false }) {
  const [searchParams] = useSearchParams();
  const requestId = searchParams.get('request_id') || '';
  const token = typeof window !== 'undefined' ? localStorage.getItem('ultradia-token') : null;
  const relativeRoute = `${window.location.pathname}${window.location.search}`;
  const signInUrl = `/auth?redirect=${encodeURIComponent(relativeRoute)}`;
  const [request, setRequest] = useState(null);
  const [state, setState] = useState(!requestId ? 'error' : (token ? 'loading' : 'signed-out'));
  const [error, setError] = useState(!requestId ? 'This authorization link is missing its request ID.' : '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token || !requestId) {
      if (!requestId) {
        setState('error');
        setError('This authorization link is missing its request ID.');
      }
      return;
    }
    let active = true;
    authFetch(`/api/mcp/oauth/authorize/${encodeURIComponent(requestId)}`)
      .then((data) => {
        if (!active) return;
        setRequest(data);
        setState('ready');
      })
      .catch((fetchError) => {
        if (!active) return;
        setState(fetchError.status === 404 || fetchError.status === 410 ? 'expired' : 'error');
        setError(fetchError.status === 404 || fetchError.status === 410
          ? 'This authorization request has expired. Ask the app to start again.'
          : 'We could not load this authorization request. Please try again.');
      });
    return () => { active = false; };
  }, [requestId, token]);

  const details = useMemo(() => {
    const read = asList(request?.read_capabilities || request?.read_scopes || request?.permissions?.read);
    const write = asList(request?.write_capabilities || request?.write_scopes || request?.permissions?.write);
    const exclusions = asList(request?.exclusions || request?.excluded_capabilities);
    return {
      appName: request?.app_name || request?.client_name || request?.application_name || 'This app',
      read,
      write,
      exclusions: exclusions.length ? exclusions : DEFAULT_EXCLUSIONS,
    };
  }, [request]);

  const decide = async (decision) => {
    setSubmitting(true);
    setError('');
    try {
      const result = await authFetch(`/api/mcp/oauth/authorize/${encodeURIComponent(requestId)}`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      if (!result?.redirect_url) throw new Error('Missing redirect URL');
      window.location.assign(result.redirect_url);
    } catch (submitError) {
      setSubmitting(false);
      setError(submitError.status === 404 || submitError.status === 410
        ? 'This authorization request has expired. Ask the app to start again.'
        : 'We could not send your choice. Please try again.');
    }
  };

  const shell = isDarkMode
    ? 'bg-[#202124] text-white'
    : 'theme-app-warm bg-[var(--bg-primary)] text-[var(--ink)]';
  const muted = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const card = isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]';

  if (state === 'signed-out') {
    return (
      <main className={`min-h-screen flex items-center justify-center p-6 ${shell}`}>
        <section className={`w-full max-w-lg rounded-2xl border p-8 ${card}`} aria-labelledby="mcp-sign-in-heading">
          <ConnectorLogo />
          <h1 id="mcp-sign-in-heading" className="text-2xl font-semibold">Sign in to review access</h1>
          <p className={`mt-3 ${muted}`}>Sign in to UpSprint to decide what this app can access.</p>
          <a className="mt-6 inline-flex rounded-xl bg-app-action px-5 py-3 font-semibold text-white focus:outline-none focus:ring-2 focus:ring-[var(--app-action)]" href={signInUrl}>
            Sign in to UpSprint
          </a>
        </section>
      </main>
    );
  }

  if (state === 'loading') {
    return <main className={`min-h-screen flex items-center justify-center p-6 ${shell}`}><p role="status">Loading access request…</p></main>;
  }

  return (
    <main className={`min-h-screen flex items-center justify-center p-6 ${shell}`}>
      <section className={`w-full max-w-2xl rounded-2xl border p-6 sm:p-8 ${card}`} aria-labelledby="mcp-consent-heading">
        <ConnectorLogo />
        <p className={`text-sm font-semibold uppercase tracking-wide ${muted}`}>UpSprint connected app</p>
        <h1 id="mcp-consent-heading" className="mt-2 text-2xl font-semibold">
          {state === 'ready' ? `${details.appName} wants to connect` : 'Access request unavailable'}
        </h1>
        {state === 'ready' ? (
          <>
            <p className={`mt-3 ${muted}`}>Choose what this app can do for you. You can revoke access anytime in Settings.</p>
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <CapabilityList title="Can read" items={details.read} empty="No read access requested." isDarkMode={isDarkMode} />
              <CapabilityList title="Can write" items={details.write} empty="No write access requested." isDarkMode={isDarkMode} />
            </div>
            <div className={`mt-5 rounded-xl border p-4 ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`}>
              <h2 className="font-semibold">Explicitly excluded</h2>
              <ul className={`mt-2 list-disc pl-5 text-sm ${muted}`}>
                {details.exclusions.map((item) => <li key={String(item)}>{String(item)}</li>)}
              </ul>
            </div>
            {error && <p className="mt-4 text-sm text-[var(--status-error)]" role="alert">{error}</p>}
            <div className="mt-7 flex flex-wrap gap-3">
              <button type="button" disabled={submitting} onClick={() => decide('approve')} className="rounded-xl bg-app-action px-5 py-3 font-semibold text-white focus:outline-none focus:ring-2 focus:ring-[var(--app-action)] disabled:opacity-50" data-testid="mcp-approve">
                {submitting ? 'Saving…' : 'Allow access'}
              </button>
              <button type="button" disabled={submitting} onClick={() => decide('deny')} className={`rounded-xl border px-5 py-3 font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--app-action)] disabled:opacity-50 ${isDarkMode ? 'border-[#5f6368]' : 'border-[var(--border-light)]'}`} data-testid="mcp-deny">
                Don’t allow
              </button>
            </div>
          </>
        ) : (
          <p className={`mt-3 ${muted}`} role={state === 'expired' ? 'status' : 'alert'}>{error}</p>
        )}
      </section>
    </main>
  );
}

function CapabilityList({ title, items, empty, isDarkMode }) {
  return (
    <div>
      <h2 className="font-semibold">{title}</h2>
      {items.length ? (
        <ul className={`mt-2 list-disc pl-5 text-sm ${isDarkMode ? 'text-neutral-300' : 'text-[var(--text-secondary)]'}`}>
          {items.map((item) => <li key={String(item)}>{String(item)}</li>)}
        </ul>
      ) : <p className="mt-2 text-sm opacity-70">{empty}</p>}
    </div>
  );
}