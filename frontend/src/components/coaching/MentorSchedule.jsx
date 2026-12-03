import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deferWithUndo } from '@/lib/undoableAction';

const fieldClass = 'mt-1 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--app-action)] focus:ring-2 focus:ring-[var(--app-action)]/15 disabled:opacity-60';
const primaryButton = 'inline-flex items-center justify-center rounded-full bg-app-action px-4 py-2.5 text-sm font-semibold text-[var(--app-on-action)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButton = 'inline-flex items-center justify-center rounded-full border border-[var(--border-light)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:opacity-50';

function localDateTime(value) {
  if (!value) return 'Time not set';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Time not available'
    : date.toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function sessionOrder(a, b) {
  return new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime();
}

function validCalendlyUrl(value) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    const segments = parsed.pathname.split('/').filter(Boolean);
    return parsed.protocol === 'https:' && parsed.hostname === 'calendly.com'
      && !parsed.username && !parsed.password && segments.length === 2
      && !parsed.search && !parsed.hash;
  } catch {
    return false;
  }
}

function validHttpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function toIso(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function Card({ children, className = '', ...props }) {
  return <section className={`rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-7 ${className}`} {...props}>{children}</section>;
}

export default function MentorSchedule({ api, context }) {
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [calendlyUrl, setCalendlyUrl] = useState('');
  const [settingsMessage, setSettingsMessage] = useState('');
  const [sessionForm, setSessionForm] = useState({ starts_at: '', ends_at: '', join_url: '' });
  const mountedRef = useRef(true);
  const requestNumber = useRef(0);
  const calendlyDirty = useRef(false);
  const timezone = useMemo(() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'your local timezone'; }
    catch { return 'your local timezone'; }
  }, []);

  const loadSchedule = useCallback(async ({ quiet = false } = {}) => {
    const currentRequest = ++requestNumber.current;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const result = await api('/mentors/schedule');
      if (!mountedRef.current || currentRequest !== requestNumber.current) return;
      setSchedule(result || {});
      if (!calendlyDirty.current) setCalendlyUrl(result?.own_settings?.calendly_url || '');
    } catch (loadError) {
      if (!mountedRef.current || currentRequest !== requestNumber.current) return;
      setSchedule(null);
      setCalendlyUrl('');
      calendlyDirty.current = false;
      setSessionForm({ starts_at: '', ends_at: '', join_url: '' });
      setError(loadError.message || 'We could not load the mentor schedule.');
    } finally {
      if (mountedRef.current && currentRequest === requestNumber.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api]);

  useEffect(() => {
    mountedRef.current = true;
    loadSchedule();
    const refresh = () => {
      if (!document.hidden) loadSchedule({ quiet: true });
    };
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => {
      mountedRef.current = false;
      requestNumber.current += 1;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [loadSchedule]);

  const refreshAfterWrite = async () => {
    await loadSchedule({ quiet: true });
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    if (busy) return;
    const value = calendlyUrl.trim();
    if (!validCalendlyUrl(value)) {
      setActionError('Enter an HTTPS Calendly event URL in the form calendly.com/your-name/your-event.');
      return;
    }
    setBusy('settings');
    setActionError('');
    setNotice('');
    setSettingsMessage('');
    try {
      await api('/mentors/settings', { method: 'PUT', body: JSON.stringify({ calendly_url: value }) });
      calendlyDirty.current = false;
      setSettingsMessage(value ? 'Link saved. Authorize verification below to show confirmed bookings.' : 'Calendly booking is turned off.');
      await refreshAfterWrite();
    } catch (saveError) {
      setActionError(saveError.message || 'Your settings could not be saved.');
    } finally {
      setBusy('');
    }
  };

  const calendlyAction = async (path, method, message) => {
    if (busy) return;
    setBusy(path);
    setActionError('');
    setNotice('');
    try {
      await api(path, { method });
      setNotice(message);
      await refreshAfterWrite();
    } catch (actionError) {
      setActionError(actionError.message || 'Calendly could not be checked. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const createSession = async (event) => {
    event.preventDefault();
    if (busy) return;
    const startsAt = toIso(sessionForm.starts_at);
    const endsAt = toIso(sessionForm.ends_at);
    if (!startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)) {
      setActionError('Choose an end time that comes after the start time.');
      return;
    }
    if (!validHttpsUrl(sessionForm.join_url.trim())) {
      setActionError('Add a valid HTTPS link for the office hour.');
      return;
    }
    setBusy('create-session');
    setActionError('');
    setNotice('');
    try {
      await api('/mentors/office-hours', {
        method: 'POST',
        body: JSON.stringify({ starts_at: startsAt, ends_at: endsAt, join_url: sessionForm.join_url.trim() }),
      });
      setNotice('Office hour added to your schedule.');
      setSessionForm({ starts_at: '', ends_at: '', join_url: '' });
      await refreshAfterWrite();
    } catch (saveError) {
      setActionError(saveError.message || 'The office hour could not be added.');
    } finally {
      setBusy('');
    }
  };

  const cancelSession = async (sessionId) => {
    if (busy || !(await deferWithUndo('Office hour cancelled. Members will no longer see it.'))) return;
    setBusy(`cancel-${sessionId}`);
    setActionError('');
    setNotice('');
    try {
      await api(`/mentors/office-hours/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
      setNotice('Office hour cancelled.');
      await refreshAfterWrite();
    } catch (cancelError) {
      setActionError(cancelError.message || 'The office hour could not be cancelled.');
    } finally {
      setBusy('');
    }
  };

  const openBooking = async (mentorId) => {
    if (busy) return;
    setBusy(`booking-${mentorId}`);
    setActionError('');
    setNotice('');
    try {
      const result = await api(`/mentors/${encodeURIComponent(mentorId)}/booking`, { method: 'POST', body: JSON.stringify({}) });
      if (!validHttpsUrl(result?.url)) throw new Error('The booking link was not available. Please try again.');
      await refreshAfterWrite();
      window.location.assign(result.url);
    } catch (bookingError) {
      setActionError(bookingError.message || 'The booking link could not be opened.');
    } finally {
      setBusy('');
    }
  };

  const joinOfficeHour = async (sessionId) => {
    if (busy) return;
    setBusy(`join-${sessionId}`);
    setActionError('');
    setNotice('');
    try {
      const result = await api(`/mentors/office-hours/${encodeURIComponent(sessionId)}/join`, { method: 'POST', body: JSON.stringify({}) });
      if (!validHttpsUrl(result?.url)) throw new Error('The meeting link was not available. Please try again.');
      await refreshAfterWrite();
      window.location.assign(result.url);
    } catch (joinError) {
      setActionError(joinError.message || 'You could not join this office hour.');
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return <Card aria-label="Loading mentor schedule" data-testid="mentor-schedule-loading">
      <div className="animate-pulse space-y-4">
        <div className="h-3 w-32 rounded bg-[var(--section-tint)]" />
        <div className="h-7 w-56 rounded bg-[var(--section-tint)]" />
        <div className="h-24 rounded-2xl bg-[var(--section-tint)]" />
      </div>
    </Card>;
  }

  if (error && !schedule) {
    return <Card data-testid="mentor-schedule-error">
      <p className="text-xs font-bold uppercase tracking-widest text-app-action">Mentor support</p>
      <h2 className="mt-2 text-xl font-semibold">Schedule unavailable</h2>
      <p role="alert" className="mt-2 text-sm text-[var(--status-error)]">{error}</p>
      <button className={`${secondaryButton} mt-4`} onClick={() => loadSchedule()} data-testid="retry-mentor-schedule">Try again</button>
    </Card>;
  }

  const leadersView = context?.role === 'leader' || (!!schedule?.participation && !schedule?.can_manage);
  const mentors = schedule?.mentors || [];
  const officeHours = [...(schedule?.office_hours || [])].sort(sessionOrder);
  const ownSessions = [...(schedule?.own_sessions || [])].sort(sessionOrder);
  const canManage = schedule?.can_manage === true;
  const now = Date.now();

  if (leadersView) {
    const participation = schedule?.participation;
    return <Card data-testid="mentor-schedule-participation">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Mentor support</p><h2 className="mt-1 text-xl font-semibold">Program activity</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">Requests and verified Calendly bookings are counted separately. Neither confirms attendance.</p></div>
        <button className={secondaryButton} onClick={() => loadSchedule({ quiet: true })} disabled={refreshing} data-testid="refresh-mentor-participation">{refreshing ? 'Refreshing…' : 'Refresh'}</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-[var(--status-error)]">{error}</p>}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-[var(--section-tint)] p-4"><p className="text-xs font-semibold text-[var(--text-secondary)]">Office-hour joins</p><p className="mt-2 text-2xl font-semibold" data-testid="mentor-office-hour-join-count">{participation?.office_hour_joins ?? 0}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">One count per member and session.</p></div>
        <div className="rounded-2xl bg-[var(--section-tint)] p-4"><p className="text-xs font-semibold text-[var(--text-secondary)]">Unique Calendly booking requests</p><p className="mt-2 text-2xl font-semibold" data-testid="mentor-booking-request-count">{participation?.booking_requests ?? 0}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">One count per member and mentor; not confirmed meetings.</p></div>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {['booked', 'canceled', 'rescheduled'].map((state) => <div key={state} className="rounded-2xl bg-[var(--section-tint)] p-4">
          <p className="text-xs font-semibold capitalize">Verified {state}</p>
          <p className="mt-2 text-2xl font-semibold">{participation?.verified_bookings?.[state] ?? 0}</p>
        </div>)}
      </div>
      <p className="mt-4 text-xs leading-5 text-[var(--text-secondary)]">Verified totals reflect each appointment’s last checked state for active assignments, not attendance. Leaders see totals only. Member identities, individual bookings, answers, meeting details, and links stay private.</p>
    </Card>;
  }

  return <Card data-testid="mentor-schedule">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Mentor support</p><h2 className="mt-1 text-xl font-semibold">Make room for a conversation.</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">Find a time with an assigned mentor, or join an office hour when it is underway.</p></div>
      <button className={secondaryButton} onClick={() => loadSchedule({ quiet: true })} disabled={refreshing || !!busy} data-testid="refresh-mentor-schedule">{refreshing ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    {error && <p role="alert" className="mt-4 rounded-xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 px-4 py-3 text-sm text-[var(--status-error)]">{error}</p>}
    {actionError && <p role="alert" className="mt-4 rounded-xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 px-4 py-3 text-sm text-[var(--status-error)]">{actionError}</p>}
    {notice && <p role="status" className="mt-4 rounded-xl border border-[var(--app-action)]/20 bg-[var(--app-action-dim)] px-4 py-3 text-sm">{notice}</p>}

    {canManage && <div className="mt-6 grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
      <div className="space-y-5">
        <form onSubmit={saveSettings} className="rounded-2xl bg-[var(--section-tint)] p-4 sm:p-5" data-testid="mentor-settings-form">
          <p className="text-xs font-bold uppercase tracking-widest text-app-action">One-to-one availability</p>
          <h3 className="mt-1 text-lg font-semibold">Set your booking link</h3>
          <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Manage your actual availability in Calendly, then add the dedicated event link members should use here.</p>
          <a href="https://calendly.com/app/availability" target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex text-sm font-semibold text-app-action underline underline-offset-4" data-testid="mentor-calendly-availability">Open Calendly availability</a>
          <label className="mt-4 block text-sm font-medium" htmlFor="mentor-calendly-url">Dedicated event URL
            <input id="mentor-calendly-url" type="url" className={fieldClass} value={calendlyUrl} onChange={(event) => { calendlyDirty.current = true; setCalendlyUrl(event.target.value); }} placeholder="https://calendly.com/name/mentor-session" disabled={!!busy} aria-describedby="mentor-calendly-help" data-testid="mentor-calendly-url" />
          </label>
          <p id="mentor-calendly-help" className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">Use an HTTPS calendly.com/name/event link. Leave it empty to turn off booking requests.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3"><button type="submit" className={primaryButton} disabled={!!busy || !validCalendlyUrl(calendlyUrl.trim())} data-testid="save-mentor-settings">{busy === 'settings' ? 'Saving…' : 'Save booking link'}</button>{settingsMessage && <span role="status" className="text-xs text-[var(--text-secondary)]">{settingsMessage}</span>}</div>
          <p className="mt-4 text-xs leading-5 text-[var(--text-secondary)]">Booking verification is optional. Authorizing lets assigned members check appointment states and times. Leaders receive totals only, never answers, meeting content, or links. Your connected Calendly account must match your mentor email and own this dedicated one-to-one event. Availability stays in Calendly.</p>
          <button type="button" className={`${secondaryButton} mt-3`} disabled={!!busy || !schedule?.own_settings?.calendly_url || calendlyDirty.current}
            data-testid="mentor-calendly-authorize"
            onClick={() => calendlyAction('/mentors/calendly/authorize', schedule?.own_settings?.sync_enabled ? 'DELETE' : 'POST', schedule?.own_settings?.sync_enabled ? 'Booking verification turned off.' : 'Booking verification authorized.')}>
            {schedule?.own_settings?.sync_enabled ? 'Turn off booking verification' : 'Authorize booking verification'}
          </button>
        </form>
        <form onSubmit={createSession} className="rounded-2xl border border-[var(--border-light)] p-4 sm:p-5" data-testid="mentor-office-hour-form">
          <p className="text-xs font-bold uppercase tracking-widest text-app-action">Small-group support</p>
          <h3 className="mt-1 text-lg font-semibold">Add an office hour</h3>
          <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">Times are entered in {timezone} and shown to members in their own local time.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">Starts<input required type="datetime-local" className={fieldClass} value={sessionForm.starts_at} onChange={(event) => setSessionForm((current) => ({ ...current, starts_at: event.target.value }))} disabled={!!busy} data-testid="mentor-office-hour-start" /></label>
            <label className="text-sm font-medium">Ends<input required type="datetime-local" className={fieldClass} value={sessionForm.ends_at} onChange={(event) => setSessionForm((current) => ({ ...current, ends_at: event.target.value }))} disabled={!!busy} data-testid="mentor-office-hour-end" /></label>
          </div>
          <label className="mt-3 block text-sm font-medium">Secure meeting link<input required type="url" className={fieldClass} value={sessionForm.join_url} onChange={(event) => setSessionForm((current) => ({ ...current, join_url: event.target.value }))} placeholder="https://…" disabled={!!busy} data-testid="mentor-office-hour-link" /></label>
          <button type="submit" className={`${primaryButton} mt-4`} disabled={!!busy || !validHttpsUrl(sessionForm.join_url.trim())} data-testid="add-mentor-office-hour">{busy === 'create-session' ? 'Adding…' : 'Add office hour'}</button>
        </form>
      </div>

      <section aria-labelledby="own-office-hours-heading">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-[var(--text-secondary)]">Your schedule</p><h3 id="own-office-hours-heading" className="mt-1 text-lg font-semibold">Office hours</h3><p className="mt-1 text-xs text-[var(--text-secondary)]">Displayed in {timezone}.</p></div></div>
        {ownSessions.length ? <div className="mt-4 divide-y divide-[var(--border-light)]">
          {ownSessions.map((session) => <div key={session.session_id} className="flex flex-wrap items-center justify-between gap-3 py-4" data-testid={`mentor-own-session-${session.session_id}`}>
            <div><p className="text-sm font-semibold">{localDateTime(session.starts_at)}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Until {localDateTime(session.ends_at)}{session.status ? ` · ${session.status}` : ''}</p></div>
            <div className="flex flex-wrap gap-2">
              {validHttpsUrl(session.join_url) && <a className={secondaryButton} href={session.join_url} target="_blank" rel="noopener noreferrer">Open meeting</a>}
              <button type="button" className="rounded-full px-3 py-2 text-sm font-semibold text-[var(--status-error)] hover:bg-[var(--status-error)]/5 disabled:opacity-50" onClick={() => cancelSession(session.session_id)} disabled={!!busy || session.status === 'cancelled'} data-testid={`cancel-mentor-session-${session.session_id}`}>{busy === `cancel-${session.session_id}` ? 'Cancelling…' : 'Cancel'}</button>
            </div>
          </div>)}
        </div> : <div className="mt-4 rounded-2xl border border-dashed border-[var(--border-light)] p-6"><p className="text-sm font-semibold">No office hours on your schedule.</p><p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">Add a time above when you are ready to meet with members.</p></div>}
      </section>
    </div>}

    {!canManage && <div className="mt-6 space-y-6">
      <section>
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-[var(--text-secondary)]">Assigned support</p><h3 className="mt-1 text-lg font-semibold">Your mentors</h3><p className="mt-1 text-xs text-[var(--text-secondary)]">Booking opens the mentor’s Calendly page after your request is recorded. A request is not a confirmed meeting.</p></div></div>
        {mentors.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {mentors.map((mentor) => <article key={mentor.mentor_id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[var(--section-tint)] p-4" data-testid={`mentor-card-${mentor.mentor_id}`}>
            <div><p className="font-semibold">{mentor.name || 'Assigned mentor'}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{mentor.booking_available ? 'One-to-one booking available' : 'Booking link not set'}</p>
              {mentor.requested && <p className="mt-2 text-sm">Requested · Booking link opened. This does not confirm a booking.</p>}
              {(mentor.appointments || []).map((appointment, index) => <p key={`${appointment.starts_at}-${index}`} className="mt-2 text-sm" data-testid={`mentor-appointment-${appointment.state}`}>
                <strong>{{ booked: 'Booked', canceled: 'Canceled', rescheduled: 'Rescheduled' }[appointment.state]}</strong>
                {' · '}{localDateTime(appointment.starts_at)}{appointment.previous_time ? ' · Previous time' : ''}
              </p>)}
              <p className="mt-2 text-xs text-[var(--text-secondary)]">{mentor.checked_at ? `Last checked ${localDateTime(mentor.checked_at)}. Shows the last verified state.` : mentor.sync_enabled ? 'Check Calendly to verify a booking made with your account email.' : 'Verification is not authorized. Use your Calendly confirmation email to manage bookings.'}</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">Cancel or reschedule from your Calendly confirmation email. Bookings are checked for the past 90 days and next 180 days.</p>
              {mentor.sync_enabled && <button type="button" className={`${secondaryButton} mt-3`} disabled={!!busy} data-testid={`check-mentor-booking-${mentor.mentor_id}`}
                onClick={() => calendlyAction(`/mentors/${encodeURIComponent(mentor.mentor_id)}/sync`, 'POST', 'Booking states checked with Calendly.')}>{busy === `/mentors/${encodeURIComponent(mentor.mentor_id)}/sync` ? 'Checking…' : 'Check Calendly'}</button>}
            </div>
            <button type="button" className={primaryButton} onClick={() => openBooking(mentor.mentor_id)} disabled={!mentor.booking_available || !!busy} data-testid={`request-mentor-booking-${mentor.mentor_id}`}>{busy === `booking-${mentor.mentor_id}` ? 'Opening…' : 'Request a time'}</button>
          </article>)}
        </div> : <div className="mt-4 rounded-2xl border border-dashed border-[var(--border-light)] p-6"><p className="text-sm font-semibold">No mentor is assigned yet.</p><p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">When a mentor is matched to you, their booking options and office hours will appear here.</p></div>}
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-[var(--text-secondary)]">Drop-in support</p><h3 className="mt-1 text-lg font-semibold">Upcoming office hours</h3><p className="mt-1 text-xs text-[var(--text-secondary)]">Times are shown in {timezone}.</p></div></div>
        {officeHours.length ? <div className="mt-3 divide-y divide-[var(--border-light)]">
          {officeHours.map((session) => {
            const starts = new Date(session.starts_at).getTime();
            const ends = new Date(session.ends_at).getTime();
            const isLive = now >= starts && now <= ends;
            const isPast = now > ends;
            return <article key={session.session_id} className="flex flex-wrap items-center justify-between gap-4 py-4" data-testid={`mentor-office-hour-${session.session_id}`}>
              <div><p className="text-sm font-semibold">{session.mentor_name || 'Mentor'} · {localDateTime(session.starts_at)}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Until {localDateTime(session.ends_at)}{isLive ? ' · In progress' : isPast ? ' · Ended' : ''}</p></div>
              {isLive ? <button type="button" className={primaryButton} onClick={() => joinOfficeHour(session.session_id)} disabled={!!busy} data-testid={`join-mentor-office-hour-${session.session_id}`}>{busy === `join-${session.session_id}` ? 'Opening…' : session.joined ? 'Join again' : 'Join office hour'}</button>
                : <span className="rounded-full bg-[var(--section-tint)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)]">{isPast ? 'Finished' : 'Opens at start time'}</span>}
            </article>;
          })}
        </div> : <div className="mt-4 rounded-2xl border border-dashed border-[var(--border-light)] p-6"><p className="text-sm font-semibold">No office hours are listed right now.</p><p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">Check back later. New times from your assigned mentors will show up here.</p></div>}
      </section>
    </div>}
  </Card>;
}
