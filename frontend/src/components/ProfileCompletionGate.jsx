import { useCallback, useEffect, useMemo, useState } from 'react';
import PopupCloseButton from './PopupCloseButton';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const DISMISS_PREFIX = 'upsprint-profile-completion-dismissed:';
const GOOGLE_DISMISS_PREFIX = 'upsprint-google-connect-dismissed:';
const GOOGLE_REMINDER_MS = 7 * 24 * 60 * 60 * 1000;
const FALLBACK_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Anchorage',
  'Pacific/Honolulu',
  'America/Toronto',
  'America/Vancouver',
  'America/Mexico_City',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Dublin',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Amsterdam',
  'Europe/Stockholm',
  'Europe/Athens',
  'Europe/Warsaw',
  'Europe/Istanbul',
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Lagos',
  'Asia/Jerusalem',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Perth',
  'Australia/Adelaide',
  'Australia/Sydney',
  'Pacific/Auckland',
];

const readToken = () => {
  try { return localStorage.getItem('ultradia-token') || ''; } catch { return ''; }
};

const isComplete = (payload) => {
  if (!payload) return false;
  if (typeof payload.complete === 'boolean') return payload.complete;
  const fields = payload.fields || {};
  return Boolean(fields.first_name && fields.last_name && fields.occupation && fields.timezone);
};

const detectedTimezone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

export const getTimezoneOptions = (selectedTimezone = '') => {
  let supported = [];
  try {
    supported = typeof Intl.supportedValuesOf === 'function'
      ? Intl.supportedValuesOf('timeZone')
      : FALLBACK_TIMEZONES;
  } catch {
    supported = FALLBACK_TIMEZONES;
  }
  return Array.from(new Set(['UTC', selectedTimezone, ...supported].filter(Boolean))).sort((a, b) => a.localeCompare(b));
};

export default function ProfileCompletionGate({ user, children }) {
  const [status, setStatus] = useState('loading');
  const [form, setForm] = useState({ first_name: '', last_name: '', timezone: detectedTimezone(), role: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [forced, setForced] = useState(false);
  const [showGooglePrompt, setShowGooglePrompt] = useState(false);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [googleError, setGoogleError] = useState('');

  const userKey = useMemo(() => String(user?.id || user?.user_id || user?.email || 'member'), [user]);
  const timezoneOptions = useMemo(() => getTimezoneOptions(form.timezone), [form.timezone]);
  const timezoneOptionsHtml = useMemo(
    () => timezoneOptions
      .map((timezone) => `<option value="${timezone}">${timezone.replaceAll('_', ' ')}</option>`)
      .join(''),
    [timezoneOptions]
  );

  const cleanForceParam = useCallback(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('complete-profile')) return;
    params.delete('complete-profile');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('complete-profile') === '1';
    const googleMismatch = params.get('google-connect') === 'account-mismatch';
    setForced(requested);
    if (googleMismatch) {
      setGoogleError('Choose the Google account that uses the same email address as your UpSprint.io account.');
    }
    let dismissedUntil = 0;
    try { dismissedUntil = Number(localStorage.getItem(`${DISMISS_PREFIX}${userKey}`) || 0); } catch { /* storage unavailable */ }
    const load = async () => {
      try {
        const token = readToken();
        const response = await fetch(`${API_URL}/api/profile/completion`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: 'include',
        });
        if (!response.ok) throw new Error('profile lookup failed');
        const data = await response.json();
        // First work comes before enrichment for every signup method,
        // including magic links and return visits in a new browser.
        if (!requested && data.has_completed_sprint === false) {
          setShowGooglePrompt(false);
          setStatus('complete');
          return;
        }
        const next = data.fields || {};
        setForm({
          first_name: next.first_name || user.first_name || '',
          last_name: next.last_name || user.last_name || '',
          timezone: next.timezone || detectedTimezone(),
          role: next.occupation || user.occupation || '',
        });
        let googleDismissedUntil = 0;
        try { googleDismissedUntil = Number(localStorage.getItem(`${GOOGLE_DISMISS_PREFIX}${userKey}`) || 0); } catch { /* storage unavailable */ }
        const shouldEncourageGoogle = Boolean(
          data.google_prompt?.eligible
          && !data.google_prompt?.connected
          && googleDismissedUntil <= Date.now()
        );
        setShowGooglePrompt(shouldEncourageGoogle);
        if (!requested && (isComplete(data) || dismissedUntil > Date.now())) {
          setStatus(shouldEncourageGoogle && isComplete(data) ? 'google-encouragement' : 'complete');
        } else {
          setStatus('needs-completion');
        }
      } catch {
        // Profile setup is helpful, never a reason to strand a member.
        setStatus('unavailable');
      }
    };
    load();
    return () => {};
  }, [user, userKey]);

  const dismiss = () => {
    try { localStorage.setItem(`${DISMISS_PREFIX}${userKey}`, String(Date.now() + 24 * 60 * 60 * 1000)); } catch { /* storage unavailable */ }
    cleanForceParam();
    setStatus('complete');
  };

  const dismissGoogle = () => {
    try { localStorage.setItem(`${GOOGLE_DISMISS_PREFIX}${userKey}`, String(Date.now() + GOOGLE_REMINDER_MS)); } catch { /* storage unavailable */ }
    const params = new URLSearchParams(window.location.search);
    params.delete('google-connect');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    setStatus('complete');
  };

  const connectGoogle = async () => {
    setConnectingGoogle(true);
    setGoogleError('');
    try {
      const token = readToken();
      const response = await fetch(`${API_URL}/api/profile/google-link-intent`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.oauth_url || !data.oauth_url.startsWith('/')) {
        throw new Error(data.detail || 'Google connection could not be started.');
      }
      window.location.assign(data.oauth_url);
    } catch (err) {
      setGoogleError(err.message || 'Google connection could not be started.');
      setConnectingGoogle(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const token = readToken();
      const response = await fetch(`${API_URL}/api/profile/completion`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        credentials: 'include',
        body: JSON.stringify({
          first_name: form.first_name,
          last_name: form.last_name,
          timezone: form.timezone,
          occupation: form.role,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'We could not save that yet.');
      setStatus(showGooglePrompt ? 'google-encouragement' : 'complete');
      cleanForceParam();
    } catch (err) {
      setError(err.message || 'We could not save that yet. You can try again.');
    } finally {
      setSaving(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="theme-app-warm flex min-h-screen items-center justify-center bg-[var(--bg-primary)]">
        <p className="text-sm text-[var(--text-secondary)]">Preparing your workspace…</p>
      </div>
    );
  }
  if (status === 'google-encouragement') {
    return (
      <main className="relative theme-app-warm flex min-h-screen items-center justify-center bg-[var(--bg-primary)] px-4 pb-4 pt-20" data-testid="google-connect-encouragement">
        <PopupCloseButton onClose={dismissGoogle} label="Skip connecting Google" />
        <section className="w-full max-w-lg rounded-[2rem] border border-[var(--border-light)] bg-[var(--surface)] p-7 text-center shadow-[var(--shadow-lg)] sm:p-9" aria-labelledby="google-connect-title">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-light)] bg-white text-2xl font-semibold shadow-sm" aria-hidden="true">
            <span className="text-[#4285F4]">G</span>
          </div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-app-action">One useful connection</p>
          <h1 id="google-connect-title" className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">Bring your Google day into focus.</h1>
          <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-[var(--text-secondary)]">
            Connect Google Calendar, Tasks, and contacts to reduce duplicate entry, keep your Commitments current, and make each focused-work plan easier to start.
          </p>
          <div className="mt-6 rounded-2xl bg-[var(--section-tint)] px-4 py-3 text-left text-xs leading-5 text-[var(--text-secondary)]">
            This links the Google account with the same email address to your existing UpSprint.io account. Permissions include Gmail message metadata such as sender, recipient, subject, and date for relationship activity; UpSprint never stores email bodies.
          </div>
          {googleError && <p role="alert" className="mt-4 text-sm text-[var(--status-error)]">{googleError}</p>}
          <div className="mt-7 flex flex-col gap-3">
            <button type="button" onClick={connectGoogle} disabled={connectingGoogle} data-testid="button-connect-google" className="rounded-full bg-app-action px-5 py-3 text-sm font-semibold text-[var(--app-on-action)] transition-transform motion-safe:hover:-translate-y-0.5 disabled:cursor-wait disabled:opacity-60">
              {connectingGoogle ? 'Opening Google…' : 'Connect Google'}
            </button>
            <button type="button" data-testid="button-google-maybe-later" onClick={dismissGoogle} className="text-sm font-medium text-[var(--text-secondary)] underline decoration-[var(--border-light)] underline-offset-4 hover:text-[var(--text-primary)]">
              Maybe later
            </button>
          </div>
        </section>
      </main>
    );
  }
  if (status !== 'needs-completion') return children;

  return (
      <main className="relative theme-app-warm flex min-h-screen items-center justify-center bg-[var(--bg-primary)] px-4 pb-4 pt-20" data-testid="profile-completion-screen">
        <PopupCloseButton onClose={dismiss} label="Skip profile setup" />
        <section className="w-full max-w-lg rounded-[2rem] border border-[var(--border-light)] bg-[var(--surface)] p-6 shadow-[var(--shadow-lg)] sm:p-8" aria-labelledby="profile-completion-title">
          <div className="mb-6 flex items-start justify-between gap-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-app-action">A small head start</p>
              <h1 id="profile-completion-title" className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">Help UpSprint feel like yours.</h1>
              <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">A few details help us make your focus time more useful. Nothing here changes your plan.</p>
            </div>
            <span className="rounded-full bg-[var(--section-tint)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">About 30 sec</span>
          </div>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-[var(--text-primary)]">First name
                <input data-testid="input-profile-first-name" required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} className="mt-1.5 w-full rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] px-3.5 py-3 outline-none focus:border-app-action focus:ring-2 focus:ring-[var(--app-action-dim)]" />
              </label>
              <label className="text-sm font-medium text-[var(--text-primary)]">Last name
                <input data-testid="input-profile-last-name" required value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} className="mt-1.5 w-full rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] px-3.5 py-3 outline-none focus:border-app-action focus:ring-2 focus:ring-[var(--app-action-dim)]" />
              </label>
            </div>
            <label className="block text-sm font-medium text-[var(--text-primary)]">Role or profession
              <input data-testid="input-profile-role" required placeholder="What are you working on these days?" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="mt-1.5 w-full rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] px-3.5 py-3 outline-none focus:border-app-action focus:ring-2 focus:ring-[var(--app-action-dim)]" />
            </label>
            <label className="block text-sm font-medium text-[var(--text-primary)]">Your timezone
              <select
                data-testid="input-profile-timezone"
                required
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                className="mt-1.5 w-full rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] px-3.5 py-3 outline-none focus:border-app-action focus:ring-2 focus:ring-[var(--app-action-dim)]"
                dangerouslySetInnerHTML={{ __html: timezoneOptionsHtml }}
              />
              <span className="mt-1 block text-xs font-normal text-[var(--text-secondary)]">We detected this device’s timezone. Choose another location if it better matches where you live or work.</span>
            </label>
            {error && <p role="alert" data-testid="profile-completion-error" className="rounded-xl bg-[#f3e2e3] px-3 py-2 text-sm text-[var(--status-error)]">{error}</p>}
            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <button type="button" data-testid="button-profile-not-now" onClick={dismiss} className="text-sm font-medium text-[var(--text-secondary)] underline decoration-[var(--border-light)] underline-offset-4 hover:text-[var(--text-primary)]">{forced ? 'Skip for now' : 'Not now'}</button>
              <button type="submit" data-testid="button-profile-save" disabled={saving} className="rounded-full bg-app-action px-5 py-3 text-sm font-semibold text-[var(--app-on-action)] transition-transform hover:-translate-y-0.5 disabled:cursor-wait disabled:opacity-60">{saving ? 'Saving…' : 'Save and get back to it'}</button>
            </div>
          </form>
        </section>
      </main>
  );
}