import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { queryClient } from '@/lib/queryClient';
import RGClassroom from './RGClassroom';
import MentorSchedule from './MentorSchedule';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const baseField = 'mt-1 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--app-action)] focus:ring-2 focus:ring-[var(--app-action)]/15';
const primaryButton = 'inline-flex items-center justify-center rounded-full bg-app-action px-4 py-2.5 text-sm font-semibold text-[var(--app-on-action)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButton = 'inline-flex items-center justify-center rounded-full border border-[var(--border-light)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:opacity-50';
const dateLabel = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '')
  ? new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  : value || 'No date set';
const newRequestId = () => {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : (random & 0x3) | 0x8).toString(16);
  });
};
const errorText = async (response, fallback) => {
  const body = await response.json().catch(() => ({}));
  const detail = body.detail ?? body.message;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((item) => typeof item === 'string' ? item : item?.msg || JSON.stringify(item)).join('; ');
  }
  return fallback;
};

function Skeleton() {
  return <div className="animate-pulse space-y-4" aria-label="Loading coaching week">
    <div className="h-8 w-48 rounded-lg bg-[var(--section-tint)]" />
    <div className="h-28 rounded-2xl bg-[var(--section-tint)]" />
    <div className="h-44 rounded-2xl bg-[var(--section-tint)]" />
  </div>;
}

function CommitmentCard({ commitment }) {
  return <div className="flex items-start justify-between gap-4 border-b border-[var(--border-light)] py-3 last:border-0">
    <div className="min-w-0">
      <p className={`text-sm font-medium ${commitment.completed ? 'text-[var(--text-secondary)] line-through' : 'text-[var(--ink)]'}`}>{commitment.title}</p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">{commitment.due ? `Due ${dateLabel(commitment.due)}` : 'No due date'}</p>
    </div>
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${commitment.completed ? 'bg-[var(--section-tint)] text-[var(--text-secondary)]' : 'bg-[var(--app-action-dim)] text-app-action'}`}>
      {commitment.completed ? 'Done' : 'Open'}
    </span>
  </div>;
}

export default function WeeklyCoachingPage() {
  const location = useLocation();
  const token = useMemo(() => localStorage.getItem('ultradia-token') || '', []);
  const [context, setContext] = useState(null);
  const [contextBusy, setContextBusy] = useState(true);
  const [contextError, setContextError] = useState('');
  const [setup, setSetup] = useState(null);
  const [setupOrg, setSetupOrg] = useState('');
  const [setupEnabled, setSetupEnabled] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupMessage, setSetupMessage] = useState('');
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [memberData, setMemberData] = useState(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [busyAction, setBusyAction] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const requestId = useRef(newRequestId());
  const weekSavePayload = useRef(null);
  const weekSaveMemberId = useRef('');
  const [weekRetryPending, setWeekRetryPending] = useState(false);
  const selectedFormMember = useRef('');
  const selectedIdRef = useRef('');
  selectedIdRef.current = selectedId;
  const reportInput = useRef(null);
  const isCoach = context?.role === 'coach';
  const isLeader = context?.role === 'leader';
  const isMember = context?.role === 'member'
    || (!!selectedId && selectedId === String(context?.self_user_id));
  const isAdmin = context?.is_platform_admin === true;
  const selectedMember = context?.members?.find((m) => String(m.user_id) === String(selectedId));
  const [weekForm, setWeekForm] = useState({ session_date: new Date().toISOString().slice(0, 10), next_session_date: '', objective_title: '', shared_priority: '', report_text: '', proposals: [{ title: '', due: '' }] });
  const [proposalDrafts, setProposalDrafts] = useState({});
  const formLocked = busyAction === 'save-week' || busyAction === 'extract' || weekRetryPending;
  const memberSelectionLocked = !!busyAction || weekRetryPending;

  const api = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API_URL}/api/coaching-week${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(options.headers || {}) },
    });
    if (!response.ok) {
      const error = new Error(await errorText(response, 'Something went wrong. Please try again.'));
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }, [token]);

  const loadContext = useCallback(async () => {
    setContextError('');
    try {
      const data = await api('/context');
      setContext(data);
      if (!selectedIdRef.current && data?.members?.length) {
        const initial = data.role === 'member' ? data.self_user_id : data.members[0].user_id;
        if (initial) setSelectedId(String(initial));
      }
      if (data?.is_platform_admin) {
        const config = await api('/admin/setup');
        setSetup(config);
        setSetupOrg(String(config.pilot?.organization_id || config.organizations?.[0]?.organization_id || ''));
        setSetupEnabled(!!config.pilot?.enabled);
      }
    } catch (error) {
      setContextError(error.message);
    } finally {
      setContextBusy(false);
    }
  }, [api]);

  const loadMember = useCallback(async (id, { quiet = false } = {}) => {
    if (!id) return;
    if (!quiet) { setDetailBusy(true); setDetailError(''); }
    try {
      const data = await api(`/members/${encodeURIComponent(id)}`);
      if (String(selectedIdRef.current) !== String(id)) return null;
      setDetailError('');
      setMemberData(data);
      setProposalDrafts((previous) => {
        const next = { ...previous };
        (data.weeks || []).forEach((week) => (week.proposals || []).forEach((proposal) => {
          if (!next[proposal.proposal_id]) next[proposal.proposal_id] = { title: proposal.title, due: proposal.due || '' };
        }));
        return next;
      });
      return data;
    } catch (error) {
      if (String(selectedIdRef.current) !== String(id)) return null;
      setDetailError(error.message);
      if (error.status === 403 || error.status === 404) setMemberData(null);
      return null;
    } finally {
      if (!quiet && String(selectedIdRef.current) === String(id)) setDetailBusy(false);
    }
  }, [api]);

  const loadSummary = useCallback(async () => {
    setSummaryError('');
    try { setSummary(await api('/summary')); }
    catch (error) { setSummaryError(error.message); }
  }, [api]);

  useEffect(() => { loadContext(); }, [loadContext]);
  useEffect(() => {
    if (context?.enabled && (context.role === 'leader' || context.is_platform_admin)) loadSummary();
  }, [context?.enabled, context?.role, context?.is_platform_admin, loadSummary]);
  useEffect(() => {
    if (!selectedId) return;
    if (selectedFormMember.current && selectedFormMember.current !== String(selectedId)) {
      requestId.current = newRequestId();
      weekSavePayload.current = null;
      weekSaveMemberId.current = '';
      setWeekRetryPending(false);
      setWeekForm({ session_date: new Date().toISOString().slice(0, 10), next_session_date: '', objective_title: '', shared_priority: '', report_text: '', proposals: [{ title: '', due: '' }] });
    }
    selectedFormMember.current = String(selectedId);
    setMemberData(null);
    loadMember(selectedId);
  }, [selectedId, loadMember]);
  useEffect(() => {
    if (!selectedId) return undefined;
    const poll = () => {
      if (document.hidden) return;
      loadMember(selectedId, { quiet: true });
      if (isLeader) loadSummary();
    };
    const interval = window.setInterval(poll, 45000);
    window.addEventListener('focus', poll);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', poll); };
  }, [selectedId, loadMember, isLeader, loadSummary]);

  const updateWeek = (key, value) => {
    setWeekForm((form) => ({ ...form, [key]: value }));
  };
  const updateProposal = (index, key, value) => {
    setWeekForm((form) => ({ ...form, proposals: form.proposals.map((proposal, i) => i === index ? { ...proposal, [key]: value } : proposal) }));
  };
  const addProposal = () => {
    if (formLocked || weekForm.proposals.length >= 20) return;
    updateWeek('proposals', [...weekForm.proposals, { title: '', due: '' }]);
  };
  const removeProposal = (index) => {
    if (formLocked || weekForm.proposals.length <= 1) return;
    updateWeek('proposals', weekForm.proposals.filter((_, i) => i !== index));
  };

  const extractReport = async (file) => {
    if (!file || formLocked) return;
    const memberId = selectedId;
    setBusyAction('extract'); setActionError('');
    const body = new FormData();
    body.append('report', file);
    try {
      const result = await api('/extract-report', { method: 'POST', body });
      if (String(selectedIdRef.current) !== String(memberId)) return;
      updateWeek('report_text', result.report_text || '');
      setNotice('Report text is ready for your review. Add proposed actions manually.');
    } catch (error) {
      if (String(selectedIdRef.current) === String(memberId)) setActionError(error.message);
    } finally {
      if (String(selectedIdRef.current) === String(memberId)) setBusyAction('');
      if (reportInput.current) reportInput.current.value = '';
    }
  };

  const sendWeekSave = async (payload, memberId) => {
    if (!payload || !memberId) return;
    setBusyAction('save-week'); setActionError(''); setNotice('');
    try {
      await api(`/members/${encodeURIComponent(memberId)}/weeks`, { method: 'POST', body: JSON.stringify(payload) });
      if (String(selectedIdRef.current) !== String(memberId)) return;
      requestId.current = newRequestId();
      weekSavePayload.current = null;
      weekSaveMemberId.current = '';
      setWeekRetryPending(false);
      setWeekForm({ session_date: new Date().toISOString().slice(0, 10), next_session_date: '', objective_title: '', shared_priority: '', report_text: '', proposals: [{ title: '', due: '' }] });
      setNotice('Progress report and proposals saved.');
      await loadMember(memberId, { quiet: true });
    } catch (error) {
      if (String(selectedIdRef.current) === String(memberId)) setActionError(error.message);
    } finally {
      if (String(selectedIdRef.current) === String(memberId)) setBusyAction('');
    }
  };

  const saveWeek = (event) => {
    event.preventDefault();
    if (!selectedId) return;
    if (weekSavePayload.current) return sendWeekSave(weekSavePayload.current, weekSaveMemberId.current);
    if (formLocked) return;
    const payload = {
      request_id: requestId.current,
      session_date: weekForm.session_date,
      next_session_date: weekForm.next_session_date || null,
      objective_title: weekForm.objective_title.trim(),
      shared_priority: weekForm.shared_priority.trim(),
      report_text: weekForm.report_text.trim(),
      proposals: weekForm.proposals.filter((p) => p.title.trim()).map((p) => ({ title: p.title.trim(), due: p.due || null })),
    };
    weekSavePayload.current = payload;
    weekSaveMemberId.current = String(selectedId);
    setWeekRetryPending(true);
    return sendWeekSave(payload, String(selectedId));
  };

  const retryWeekSave = () => sendWeekSave(weekSavePayload.current, weekSaveMemberId.current);
  const editAfterFailedSave = () => {
    weekSavePayload.current = null;
    weekSaveMemberId.current = '';
    requestId.current = newRequestId();
    setWeekRetryPending(false);
    setActionError('');
  };

  const proposalAction = async (proposal, action) => {
    setBusyAction(`${action}-${proposal.proposal_id}`); setActionError(''); setNotice('');
    const draft = proposal.status === 'accepting'
      ? proposal.acceptance
      : proposalDrafts[proposal.proposal_id] || { title: proposal.title, due: proposal.due || '' };
    try {
      if (action === 'accept') {
        if (!draft) throw new Error('The saved acceptance is not available yet. Refresh progress and try again.');
        const snapshot = { title: draft.title.trim(), due: draft.due || '' };
        await api(`/proposals/${proposal.proposal_id}/accept`, { method: 'POST', body: JSON.stringify({ title: snapshot.title, due: snapshot.due || null }) });
        await queryClient.invalidateQueries({ queryKey: ['commitments'] });
        setNotice('Commitment accepted and ready for your work.');
        window.dispatchEvent(new CustomEvent('ultradia-coaching-commitment-accepted'));
      } else {
        await api(`/proposals/${proposal.proposal_id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
        setNotice(action === 'decline' ? 'Proposal declined.' : 'Proposal withdrawn.');
      }
      await loadMember(selectedId, { quiet: true });
    } catch (error) {
      setActionError(error.message);
      if (action === 'accept' && String(selectedIdRef.current) === String(selectedId)) await loadMember(selectedId, { quiet: true });
    }
    finally { setBusyAction(''); }
  };

  const toggleHelp = async (proposal) => {
    setBusyAction(`help-${proposal.proposal_id}`); setActionError('');
    try {
      await api(`/proposals/${proposal.proposal_id}/help`, { method: 'POST', body: JSON.stringify({ needs_help: !proposal.needs_help }) });
      await loadMember(selectedId, { quiet: true });
    } catch (error) { setActionError(error.message); }
    finally { setBusyAction(''); }
  };

  const saveSetup = async (event) => {
    event.preventDefault();
    setSetupBusy(true); setSetupMessage(''); setContextError('');
    try {
      const result = await api('/admin/setup', { method: 'PUT', body: JSON.stringify({ organization_id: setupOrg, enabled: setupEnabled }) });
      setSetup(result);
      setSetupMessage(setupEnabled ? 'Pilot access enabled.' : 'Pilot access disabled.');
      await loadContext();
    } catch (error) { setContextError(error.message); }
    finally { setSetupBusy(false); }
  };

  const startSprint = (commitment) => {
    sessionStorage.setItem('upsprint-coaching-sprint-intent', JSON.stringify({ commitmentId: commitment.id, ts: Date.now() }));
    window.location.assign('/app');
  };

  useEffect(() => {
    if (contextBusy || !context?.enabled) return;
    const sectionId = location.hash.slice(1);
    if (!['classroom', 'mentors'].includes(sectionId)) return;
    const section = document.getElementById(sectionId);
    section?.scrollIntoView({ block: 'start' });
    section?.focus({ preventScroll: true });
  }, [contextBusy, context?.enabled, location.hash]);

  const requestedSpace = new URLSearchParams(location.search).get('space');
  const returnToSpace = context?.enabled && requestedSpace &&
    requestedSpace === context.organization?.organization_id;

  if (contextBusy) return <main className="theme-app-warm min-h-[100dvh] bg-[var(--bg-primary)] px-4 py-10 text-[var(--ink)] sm:px-8"><div className="mx-auto max-w-5xl"><Skeleton /></div></main>;
  if (contextError && !context) return <main className="theme-app-warm min-h-[100dvh] bg-[var(--bg-primary)] px-4 py-10 text-[var(--ink)] sm:px-8"><div className="mx-auto max-w-2xl rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-7"><p role="alert" className="text-sm text-[var(--status-error)]">{contextError}</p><button className={`${secondaryButton} mt-4`} onClick={() => { setContextBusy(true); loadContext(); }}>Try again</button></div></main>;

  const noAccess = !context?.enabled && !isAdmin;
  const progress = memberData?.account_progress;
  const commitments = memberData?.commitments || [];
  const weeks = memberData?.weeks || [];
  const proposals = weeks.flatMap((week) => (week.proposals || []).map((proposal) => ({ ...proposal, week })));
  const activeCommitments = commitments.filter((item) => !item.completed);
  const acceptedCoachingCommitments = activeCommitments.filter((item) => item.coaching_proposal_id || item.coaching_week_id);
  const hasProposedAction = weekForm.proposals.some((proposal) => proposal.title.trim());

  return (
    <main className="theme-app-warm min-h-[100dvh] bg-[var(--bg-primary)] px-4 pb-16 pt-7 text-[var(--ink)] sm:px-8 sm:pt-10" data-testid="weekly-coaching-page">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            {returnToSpace
              ? <Link to={`/group-spaces/${encodeURIComponent(requestedSpace)}`} className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-secondary)] hover:text-app-action" data-testid="coaching-back-space">← Rooms</Link>
              : <Link to="/app" className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-secondary)] hover:text-app-action" data-testid="coaching-back-today">← Today</Link>}
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-app-action">Weekly coaching</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">A clear next Commitment.</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">Turn each coaching conversation into a small set of actions, then use Sprints to move them forward.</p>
          </div>
          {context?.organization?.name && <span className="rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)]">{context.organization.name}</span>}
        </header>

        {(actionError || contextError || detailError) && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 px-4 py-3 text-sm text-[var(--status-error)]"><span>{actionError || contextError || detailError}</span><div className="flex flex-wrap gap-3">{detailError && <button className="font-semibold underline" onClick={() => { setDetailError(''); loadMember(selectedId); }}>Retry refresh</button>}{contextError && <button className="font-semibold underline" onClick={() => { setContextError(''); setContextBusy(true); loadContext(); }}>Retry setup</button>}{weekRetryPending && <><button className="font-semibold underline" disabled={busyAction === 'save-week'} onClick={retryWeekSave}>Retry exact save</button><button className="font-semibold underline" disabled={busyAction === 'save-week'} onClick={editAfterFailedSave}>Edit as a new save</button></>}</div></div>}
        {notice && <p role="status" className="mb-5 rounded-2xl border border-[var(--app-action)]/20 bg-[var(--app-action-dim)] px-4 py-3 text-sm text-[var(--ink)]">{notice}</p>}

        {context?.enabled && <div id="classroom" tabIndex={-1} className="scroll-mt-6"><RGClassroom api={api} context={context} onStartSprint={startSprint} /></div>}

        {isAdmin && <section className="mb-8 rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="coaching-admin-setup">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Pilot controls</p><h2 className="mt-1 text-xl font-semibold">Weekly coaching access</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">Enable this workspace for the existing RG Group organization. Existing partner assignments determine who can access it. Enabling the pilot does not enroll members.</p></div>
            <Link to="/admin/partner-programs" className="text-sm font-semibold text-app-action underline underline-offset-4">Manage partner programs</Link>
          </div>
          {setup?.organizations?.length ? <form onSubmit={saveSetup} className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end">
            <label className="flex-1 text-sm font-medium">Organization<select className={baseField} value={setupOrg} onChange={(event) => setSetupOrg(event.target.value)} data-testid="coaching-setup-organization">{setup.organizations.map((org) => <option key={org.organization_id} value={org.organization_id}>{org.name}</option>)}</select></label>
            <label className="flex items-center gap-3 rounded-xl bg-[var(--section-tint)] px-4 py-3 text-sm font-medium"><input type="checkbox" checked={setupEnabled} onChange={(event) => setSetupEnabled(event.target.checked)} data-testid="coaching-setup-enabled" />Enable pilot</label>
            <button className={primaryButton} disabled={setupBusy || !setupOrg} data-testid="save-coaching-setup">{setupBusy ? 'Saving…' : 'Save access'}</button>
          </form> : <p className="mt-4 text-sm text-[var(--text-secondary)]">No RG Group organization is available yet. Create or connect it from Partner Programs.</p>}
          {setupMessage && <p role="status" className="mt-3 text-sm text-app-action">{setupMessage}</p>}
        </section>}

        {noAccess && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-8 text-center"><p className="text-xs font-bold uppercase tracking-widest text-app-action">Not enabled</p><h2 className="mt-2 text-2xl font-semibold">This pilot is not available for this account.</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--text-secondary)]">Your regular UpSprint workspace is still ready for you.</p><Link to="/app" className={`${primaryButton} mt-5`}>Back to Today</Link></section>}

        {context?.enabled && <div id="mentors" tabIndex={-1} className="mb-6 scroll-mt-6"><MentorSchedule api={api} context={context} /></div>}

        {context?.enabled && <div className={`grid items-start gap-6 ${(isCoach || isLeader) ? 'lg:grid-cols-[260px_minmax(0,1fr)]' : ''}`}>
          {(isCoach || isLeader) && <aside className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-4">
            <p className="px-2 pb-3 text-xs font-bold uppercase tracking-widest text-[var(--text-secondary)]">{isCoach ? 'Your members' : 'Program members'}</p>
            <div className="space-y-1">{(context.members || []).map((member) => <button key={member.user_id} type="button" disabled={memberSelectionLocked} onClick={() => setSelectedId(String(member.user_id))} className={`w-full rounded-2xl px-3 py-3 text-left text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${String(member.user_id) === String(selectedId) ? 'bg-[var(--app-action-dim)] text-app-action' : 'text-[var(--ink)] hover:bg-[var(--section-tint)]'}`} data-testid={`coaching-member-${member.user_id}`}>{member.name || 'Member'}<span className="mt-0.5 block text-xs font-normal text-[var(--text-secondary)]">{String(member.user_id) === String(selectedId) ? 'Selected' : 'View progress'}</span></button>)}
              {!context.members?.length && <p className="px-2 py-5 text-sm text-[var(--text-secondary)]">No members are assigned yet.</p>}
            </div>
          </aside>}
          <div className="min-w-0 space-y-6">
            {isLeader && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="coaching-group-summary">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Program overview</p><h2 className="mt-1 text-xl font-semibold">Coaching progress</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">{summary?.scope || 'Accepted program-linked Commitments'}</p></div><button className={secondaryButton} onClick={loadSummary} data-testid="refresh-coaching-summary">Refresh</button></div>
              {summaryError && <p role="alert" className="mt-3 text-sm text-[var(--status-error)]">{summaryError}</p>}
              {summary ? <><div className="mt-4 grid grid-cols-3 gap-2 sm:max-w-md"><div className="rounded-2xl bg-[var(--section-tint)] p-3"><p className="text-xs text-[var(--text-secondary)]">Accepted</p><p className="mt-1 text-xl font-semibold">{summary.totals?.accepted ?? 0}</p></div><div className="rounded-2xl bg-[var(--section-tint)] p-3"><p className="text-xs text-[var(--text-secondary)]">Completed</p><p className="mt-1 text-xl font-semibold">{summary.totals?.completed ?? 0}</p></div><div className="rounded-2xl bg-[var(--app-action-dim)] p-3"><p className="text-xs text-[var(--text-secondary)]">Needs help</p><p className="mt-1 text-xl font-semibold text-app-action">{summary.totals?.needs_help ?? 0}</p></div></div>
                <div className="mt-4 divide-y divide-[var(--border-light)]">{(summary.members || []).map((member) => <button key={member.user_id} type="button" disabled={memberSelectionLocked} onClick={() => setSelectedId(String(member.user_id))} className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:opacity-60" data-testid={`coaching-summary-member-${member.user_id}`}><span className="text-sm font-semibold">{member.name || 'Member'}</span><span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]"><span>{member.accepted} accepted</span><span>{member.completed} completed</span>{member.needs_help > 0 && <span className="font-semibold text-app-action">{member.needs_help} needs help</span>}</span></button>)}</div></> : !summaryError && <div className="mt-4 space-y-3"><div className="h-12 animate-pulse rounded-xl bg-[var(--section-tint)]" /><div className="h-12 animate-pulse rounded-xl bg-[var(--section-tint)]" /></div>}
            </section>}
            {isCoach && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-7" data-testid="create-progress-report">
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Coach workspace</p><h2 className="mt-1 text-xl font-semibold">Record the week</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">Review the finished report, then author concrete actions for {selectedMember?.name || 'your member'}.</p></div><span className="rounded-full bg-[var(--section-tint)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">Member owns each proposal</span></div>
              <form onSubmit={saveWeek} className="space-y-4">
                <fieldset disabled={formLocked} className="space-y-4 disabled:opacity-80">
                <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-medium">Session date<input required type="date" className={baseField} value={weekForm.session_date} onChange={(e) => updateWeek('session_date', e.target.value)} data-testid="coaching-session-date" /></label><label className="text-sm font-medium">Next session<input type="date" className={baseField} value={weekForm.next_session_date} onChange={(e) => updateWeek('next_session_date', e.target.value)} data-testid="coaching-next-session-date" /></label></div>
                <label className="block text-sm font-medium">Member Objective<input required className={baseField} value={weekForm.objective_title} onChange={(e) => updateWeek('objective_title', e.target.value)} placeholder="The outcome this member is working toward" data-testid="coaching-objective" /></label>
                <label className="block text-sm font-medium">Shared priority this week<input required className={baseField} value={weekForm.shared_priority} onChange={(e) => updateWeek('shared_priority', e.target.value)} placeholder="One focus for the week" data-testid="coaching-shared-priority" /></label>
                <div className="rounded-2xl bg-[var(--section-tint)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="coaching-report-file" className="text-sm font-semibold">Progress report</label><button type="button" onClick={() => reportInput.current?.click()} disabled={busyAction === 'extract'} className="text-sm font-semibold text-app-action underline underline-offset-4">{busyAction === 'extract' ? 'Reading report…' : 'Upload finished report'}</button><input ref={reportInput} id="coaching-report-file" type="file" accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown" className="sr-only" onChange={(e) => extractReport(e.target.files?.[0])} data-testid="coaching-report-file" /></div>
                  <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">The report is visible to the member, its author, and platform admins. Assigned coaches and mentors can see account-wide Commitments and Sprint progress. Brokerage leaders see accepted program-linked work only. Uploading extracts text for review. No actions are imported automatically.</p>
                  <textarea required rows="6" className={`${baseField} resize-y`} value={weekForm.report_text} onChange={(e) => updateWeek('report_text', e.target.value)} placeholder="Paste or review the report text here…" data-testid="coaching-report-text" />
                </div>
                <div><div className="mb-2 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Proposed actions</h3><p className="mt-0.5 text-xs text-[var(--text-secondary)]">Members review each action before it becomes a Commitment. Add up to 20.</p></div><button type="button" onClick={addProposal} disabled={weekForm.proposals.length >= 20} className={secondaryButton} data-testid="add-coaching-proposal">Add action</button></div>
                  <div className="space-y-2">{weekForm.proposals.map((proposal, index) => <div key={index} className="grid gap-2 rounded-2xl border border-[var(--border-light)] p-3 sm:grid-cols-[1fr_170px_auto]"><label className="text-xs font-semibold text-[var(--text-secondary)]">Action<input className={baseField} value={proposal.title} onChange={(e) => updateProposal(index, 'title', e.target.value)} placeholder="A concrete action the member can take" data-testid={`coaching-proposal-title-${index}`} /></label><label className="text-xs font-semibold text-[var(--text-secondary)]">Due date<input type="date" className={baseField} value={proposal.due} onChange={(e) => updateProposal(index, 'due', e.target.value)} data-testid={`coaching-proposal-due-${index}`} /></label><button type="button" onClick={() => removeProposal(index)} disabled={weekForm.proposals.length <= 1} className="self-end rounded-full px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:opacity-40" data-testid={`remove-coaching-proposal-${index}`} aria-label={`Remove proposed action ${index + 1}`}>Remove</button></div>)}</div>
                </div>
                </fieldset>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-light)] pt-4"><p className="text-xs text-[var(--text-secondary)]">Saving shares proposals for member review, not as active work.</p><button type="submit" className={primaryButton} disabled={busyAction === 'save-week' || !selectedId || (!weekRetryPending && (!weekForm.objective_title.trim() || !weekForm.shared_priority.trim() || !weekForm.report_text.trim() || !hasProposedAction))} data-testid="save-coaching-week">{busyAction === 'save-week' ? 'Saving…' : weekRetryPending ? 'Retry save' : 'Save progress report'}</button></div>
              </form>
            </section>}

            {isMember && <section className="rounded-3xl border border-[var(--app-action)]/20 bg-[var(--surface)] p-5 sm:p-7"><p className="text-xs font-bold uppercase tracking-widest text-app-action">Your coaching week</p><h2 className="mt-1 text-2xl font-semibold">Review before it becomes work.</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">Your Objective is individual. The weekly priority is shared with the program. Your progress report is visible only to you, its author, and platform admins. Assigned coaches and mentors can see your account-wide Commitment and Sprint progress. Brokerage leaders see accepted program-linked work only. Only accepted proposals become Commitments.</p>
              <div className="mt-5 space-y-5">{weeks.length ? weeks.map((week) => <div key={week.week_id} className="border-t border-[var(--border-light)] pt-5"><div className="flex flex-wrap justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Week of {dateLabel(week.session_date)}</p>{week.next_session_date && <p className="text-xs text-[var(--text-secondary)]">Next session {dateLabel(week.next_session_date)}</p>}</div><div className="mt-3 grid gap-3 sm:grid-cols-2"><div className="rounded-2xl bg-[var(--section-tint)] p-4"><p className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">Your Objective</p><p className="mt-2 text-sm font-semibold">{week.objective_title}</p></div><div className="rounded-2xl bg-[var(--section-tint)] p-4"><p className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">Shared priority</p><p className="mt-2 text-sm font-semibold">{week.shared_priority}</p></div></div>
                {(week.proposals || []).map((proposal) => <div key={proposal.proposal_id} className="mt-3 rounded-2xl border border-[var(--border-light)] p-4" data-testid={`coaching-proposal-${proposal.proposal_id}`}><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">{proposal.status === 'pending' ? 'Needs your review' : proposal.status === 'accepting' ? 'Acceptance saved' : proposal.status}</p>{proposal.status === 'pending' || proposal.status === 'accepting' ? <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_160px]"><label className="text-xs font-semibold text-[var(--text-secondary)]">Commitment title<input disabled={proposal.status === 'accepting' || busyAction === `accept-${proposal.proposal_id}`} className={`${baseField} disabled:opacity-70`} value={proposal.status === 'accepting' ? proposal.acceptance?.title ?? proposal.title : (proposalDrafts[proposal.proposal_id] || {}).title ?? proposal.title} onChange={(e) => setProposalDrafts((drafts) => ({ ...drafts, [proposal.proposal_id]: { ...(drafts[proposal.proposal_id] || { title: proposal.title, due: proposal.due || '' }), title: e.target.value } }))} data-testid={`edit-proposal-title-${proposal.proposal_id}`} /></label><label className="text-xs font-semibold text-[var(--text-secondary)]">Due date<input type="date" disabled={proposal.status === 'accepting' || busyAction === `accept-${proposal.proposal_id}`} className={`${baseField} disabled:opacity-70`} value={proposal.status === 'accepting' ? proposal.acceptance?.due ?? '' : (proposalDrafts[proposal.proposal_id] || {}).due ?? proposal.due ?? ''} onChange={(e) => setProposalDrafts((drafts) => ({ ...drafts, [proposal.proposal_id]: { ...(drafts[proposal.proposal_id] || { title: proposal.title, due: proposal.due || '' }), due: e.target.value } }))} data-testid={`edit-proposal-due-${proposal.proposal_id}`} /></label></div> : <p className="mt-1 text-sm font-semibold">{proposal.accepted_title || proposal.title}</p>}
                  </div><span className="rounded-full bg-[var(--section-tint)] px-3 py-1 text-xs font-semibold capitalize text-[var(--text-secondary)]">{proposal.status}</span></div>
                  {proposal.status === 'pending' && <div className="mt-4 flex flex-wrap gap-2"><button className={primaryButton} disabled={!!busyAction || !(proposalDrafts[proposal.proposal_id]?.title ?? proposal.title)?.trim()} onClick={() => proposalAction(proposal, 'accept')} data-testid={`accept-proposal-${proposal.proposal_id}`}>Accept as Commitment</button><button className={secondaryButton} disabled={!!busyAction} onClick={() => proposalAction(proposal, 'decline')} data-testid={`decline-proposal-${proposal.proposal_id}`}>Decline</button></div>}
                  {proposal.status === 'accepting' && <div className="mt-4 flex flex-wrap items-center gap-3"><button className={primaryButton} disabled={!!busyAction || !proposal.acceptance} onClick={() => proposalAction(proposal, 'accept')} data-testid={`retry-accept-proposal-${proposal.proposal_id}`}>Retry acceptance</button><p className="text-xs text-[var(--text-secondary)]">{proposal.acceptance ? 'The saved title and due date are locked for this retry.' : 'The saved acceptance is not available. Refresh progress before retrying.'}</p></div>}
                  {proposal.status === 'accepted' && <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-[var(--text-secondary)]">Accepted Commitment{proposal.accepted_due ? ` · due ${dateLabel(proposal.accepted_due)}` : ''}</p><button className={proposal.needs_help ? secondaryButton : 'text-sm font-semibold text-app-action underline underline-offset-4 disabled:opacity-50'} disabled={!!busyAction} onClick={() => toggleHelp(proposal)} data-testid={`help-proposal-${proposal.proposal_id}`}>{proposal.needs_help ? 'Clear help request' : 'I need help'}</button></div>}
                </div>)}
              </div>) : <div className="mt-5 rounded-2xl bg-[var(--section-tint)] p-6 text-sm text-[var(--text-secondary)]">Your coach has not shared a progress report yet.</div>}</div>
            </section>}

            {detailBusy && !memberData ? <Skeleton /> : detailError && !memberData ? <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-6"><p role="alert" className="text-sm text-[var(--status-error)]">{detailError}</p><button onClick={() => loadMember(selectedId)} className={`${secondaryButton} mt-4`}>Retry</button></section> : null}
            {!isCoach && !isMember && !isLeader && !isAdmin && null}

            {memberData && (isCoach || isLeader || isMember) && <>
              <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-7" data-testid="coaching-progress-timeline">
                <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Progress reports</p><h2 className="mt-1 text-xl font-semibold">{memberData.member?.name || selectedMember?.name || 'Member'}’s coaching weeks</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">A record of priorities, proposals, and follow-through.</p></div><button className={secondaryButton} onClick={() => loadMember(selectedId)} disabled={detailBusy} data-testid="refresh-coaching-progress">{detailBusy ? 'Refreshing…' : 'Refresh progress'}</button></div>
                {weeks.length ? <div className="mt-5 space-y-4">{weeks.map((week) => <article key={week.week_id} className="rounded-2xl bg-[var(--section-tint)] p-4"><div className="flex flex-wrap justify-between gap-2"><span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">{dateLabel(week.session_date)}</span><span className="text-xs text-[var(--text-secondary)]">{(week.proposals || []).length} proposed action{week.proposals?.length === 1 ? '' : 's'}</span></div><p className="mt-3 font-semibold">{week.shared_priority}</p><p className="mt-1 text-sm text-[var(--text-secondary)]"><span className="font-medium">Member Objective:</span> {week.objective_title}</p>{!isLeader && week.report_text && <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold text-app-action">View progress report</summary><p className="mt-2 whitespace-pre-wrap rounded-xl bg-[var(--surface)] p-3 text-sm leading-6 text-[var(--text-secondary)]">{week.report_text}</p></details>}{(week.proposals || []).map((p) => <div key={p.proposal_id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-light)] pt-3"><div><p className="text-sm font-medium">{p.accepted_title || p.title}</p><p className="text-xs capitalize text-[var(--text-secondary)]">{p.status}{p.accepted_due ? ` · due ${dateLabel(p.accepted_due)}` : ''}</p></div>{isCoach && p.status === 'pending' && <button className="text-xs font-semibold text-[var(--status-error)] underline underline-offset-4 disabled:opacity-50" disabled={!!busyAction} onClick={() => proposalAction(p, 'withdraw')} data-testid={`withdraw-proposal-${p.proposal_id}`}>Withdraw proposal</button>}</div>)}</article>)}</div> : <div className="mt-5 rounded-2xl border border-dashed border-[var(--border-light)] p-8 text-center"><p className="text-sm font-semibold">No progress reports yet</p><p className="mt-1 text-sm text-[var(--text-secondary)]">A weekly report will appear here after the next coaching session.</p></div>}
              </section>

              {(!isLeader || isMember) && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-7" data-testid="coaching-account-work">
                <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Account-wide work</p><h2 className="mt-1 text-xl font-semibold">Recent Commitments</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">Assigned coaches and mentors can see account-wide Commitment and Sprint progress. Brokerage leaders see accepted program-linked work only. Only the member, report author, and platform admin can see the progress report.</p></div>
                {progress ? <div className="mt-4 grid gap-5 md:grid-cols-2"><div><h3 className="mb-1 text-sm font-semibold">Commitments</h3>{(progress.commitments || []).length ? progress.commitments.map((item) => <CommitmentCard key={item.id} commitment={item} />) : <p className="py-4 text-sm text-[var(--text-secondary)]">No recent Commitments.</p>}</div><div><h3 className="mb-1 text-sm font-semibold">Sprint progress</h3>{(progress.sprints || []).length ? progress.sprints.map((sprint, i) => <div key={sprint.id || i} className="border-b border-[var(--border-light)] py-3 last:border-0"><p className="text-sm font-medium">{sprint.title || sprint.commitment_title || 'Sprint'}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{dateLabel(sprint.completed_at || sprint.started_at || sprint.date)}{sprint.duration_minutes ? ` · ${sprint.duration_minutes} min` : ''}</p></div>) : <p className="py-4 text-sm text-[var(--text-secondary)]">No recent Sprints.</p>}</div></div> : <div className="mt-4 space-y-1"><p className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">Accepted coaching Commitments</p>{acceptedCoachingCommitments.length ? acceptedCoachingCommitments.map((commitment) => <div key={commitment.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-light)] py-3 last:border-0"><div><p className="text-sm font-semibold">{commitment.title}</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{commitment.due ? `Due ${dateLabel(commitment.due)}` : 'Ready when you are'}</p></div>{isMember && !commitment.completed && <button className={primaryButton} onClick={() => startSprint(commitment)} data-testid={`start-coaching-sprint-${commitment.id}`}>Start a Sprint</button>}</div>) : <p className="py-5 text-sm text-[var(--text-secondary)]">Accepted, unfinished coaching actions will be ready here.</p>}</div>}
                {progress && isMember && acceptedCoachingCommitments.length > 0 && <div className="mt-4 border-t border-[var(--border-light)] pt-4"><h3 className="mb-1 text-sm font-semibold">Start a Sprint from an accepted Commitment</h3>{acceptedCoachingCommitments.map((commitment) => <div key={`sprint-${commitment.id}`} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-light)] py-3 last:border-0"><p className="text-sm font-medium">{commitment.title}</p><button className={primaryButton} onClick={() => startSprint(commitment)} data-testid={`start-coaching-sprint-${commitment.id}`}>Start a Sprint</button></div>)}</div>}
              </section>}
            </>}
          </div>
        </div>}
      </div>
    </main>
  );
}
