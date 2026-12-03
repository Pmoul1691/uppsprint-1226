import { useCallback, useEffect, useRef, useState } from 'react';
import { Heart } from 'lucide-react';
import CollapsibleMemberCard, { MemberCardTitle } from './CollapsibleMemberCard';
import useCardPreferences from './useCardPreferences';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const headers = (json = false) => {
  const token = localStorage.getItem('ultradia-token');
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
};

export async function circleRequest(path, method = 'GET', body, organizationId = null) {
  const scopedPath = (path === '/me' || path === '/boards') && organizationId
    ? `${path}?organization_id=${encodeURIComponent(organizationId)}`
    : path;
  const response = await fetch(`${API_URL}/api/circle-layer${scopedPath}`, {
    method,
    headers: headers(method !== 'GET'),
    credentials: 'include',
    ...(body ? { body: JSON.stringify(path === '/match' && organizationId ? { ...body, organization_id: organizationId } : body) } : {}),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.detail || 'Circle is unavailable. Try again.');
  }
  return response.json();
}

const Panel = ({ children, className = '' }) => (
  <section className={`rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] ${className}`}>{children}</section>
);
const ACTION_VARIANTS = {
  primary: 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover',
  secondary: 'border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--line-strong)]',
};
const Action = ({ children, className = '', variant = 'primary', ...props }) => (
  <button type="button" className={`min-h-11 rounded-full px-5 py-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:cursor-not-allowed disabled:opacity-50 ${ACTION_VARIANTS[variant] || ACTION_VARIANTS.primary} ${className}`} {...props}>{children}</button>
);
const PRESENCE_PILLS = {
  focusing: { label: 'Focusing', className: 'bg-[var(--accent-wash)] text-[var(--app-action)]' },
  recovering: { label: 'On recovery', className: 'bg-[var(--recovery-wash)] text-[var(--recovery-text)]' },
  away: { label: 'Away', className: 'bg-[var(--section-tint)] text-[var(--ink-2)]' },
};
const firstName = (name) => (name || '').trim().split(/\s+/)[0] || 'Member';
// The server stores a Circle's regular slot as UTC "HH:MM"; show it in local time.
const localSlot = (slot) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(slot || '');
  if (!match) return null;
  const date = new Date();
  date.setUTCHours(Number(match[1]), Number(match[2]), 0, 0);
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

export function CircleBoard({ onMatch, organizationId = null, compactEmpty = false, circleId = null, showJoin = true }) {
  const [board, setBoard] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState(null);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');
  const [recap, setRecap] = useState(false);
  const [now, setNow] = useState(Date.now());
  // Optimistic cheers keyed by session_id; they win over a stale 5s poll
  // until the server reports the cheer too.
  const [cheers, setCheers] = useState({});
  const acknowledged = useRef(new Set());

  const load = useCallback(async () => {
    try {
      const path = circleId ? `/me?circle_id=${encodeURIComponent(circleId)}${organizationId ? `&organization_id=${encodeURIComponent(organizationId)}` : ''}` : '/me';
      const data = await circleRequest(path, 'GET', undefined, organizationId);
      setBoard(data);
      setRecap(Boolean(data.recap_enabled));
      setError('');
      const ids = (data.notifications || []).map((item) => item.id).filter((id) => !acknowledged.current.has(id));
      if (ids.length) {
        // Keep notifications in the board itself; never interrupt focus with a toast.
        await circleRequest('/notifications/read', 'POST', { ids });
        ids.forEach((id) => acknowledged.current.add(id));
      }
    } catch (err) { setError(err.message); }
  }, [organizationId, circleId]);

  useEffect(() => {
    load();
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        setNow(Date.now());
        load();
      }
    }, 5000);
    const visible = () => { if (!document.hidden) { setNow(Date.now()); load(); } };
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', visible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', visible);
    };
  }, [load]);

  const match = async (kind) => {
    setBusy(true);
    setError('');
    try {
      const data = await circleRequest('/match', 'POST', { kind }, organizationId);
      setBoard(data);
      const memberCount = Number(data.circle?.member_count ?? data.member_count ?? data.members?.length ?? 0);
      const waiting = data.waiting === true || memberCount < 2;
      setNotice(kind === 'partner'
        ? waiting
          ? memberCount === 1 ? 'You are first. We’ll let you know when your partner joins.' : 'Waiting for your partner.'
          : 'Your accountability partner is ready.'
        : waiting
          ? 'Your Circle is waiting for another member.'
          : 'Your Circle is ready.');
    }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const makeInvite = async () => {
    setBusy(true);
    try { setInvite(await circleRequest('/invite', 'POST', {})); setError(''); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const copyInvite = async () => {
    if (!invite?.url) return;
    try { await navigator.clipboard.writeText(invite.url); setNotice('Invite link copied.'); }
    catch { setNotice(`Copy unavailable. Share this link: ${invite.url}`); }
  };
  const join = async (event) => {
    event.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    try { setBoard(await circleRequest('/join', 'POST', { code: code.trim() })); setCode(''); setError(''); setNotice('You joined the Circle.'); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  };
  const updateRecap = async (checked) => {
    const previous = recap;
    setRecap(checked);
    try {
      await circleRequest('/preferences', 'POST', { recap_enabled: checked });
      setBoard((value) => value ? { ...value, recap_enabled: checked } : value);
    } catch (err) { setRecap(previous); setError(err.message); }
  };
  const cheerState = (item) => {
    const local = cheers[item.session_id];
    const server = { cheers: Number(item.cheers || 0), cheered: Boolean(item.cheered_by_me) };
    if (!local || server.cheered) return server;
    return { cheers: Math.max(server.cheers, local.cheers), cheered: true };
  };
  const cheer = async (item) => {
    const state = cheerState(item);
    if (state.cheered) return;
    setCheers((value) => ({ ...value, [item.session_id]: { cheers: state.cheers + 1 } }));
    try {
      const data = await circleRequest('/cheer', 'POST', {
        session_id: item.session_id,
        ...(organizationId ? { organization_id: organizationId } : {}),
      });
      setCheers((value) => ({ ...value, [item.session_id]: { cheers: Number(data.cheers || state.cheers + 1) } }));
    } catch (err) {
      setCheers((value) => { const next = { ...value }; delete next[item.session_id]; return next; });
      setError(err.message);
    }
  };
  const circle = board?.circle;
  const week = circle?.week;
  const slot = localSlot(circle?.slot);
  const firstResult = Boolean(board?.first_done);
  const members = board?.members || [];
  // A member without a Circle has no roster yet. The server's first_done
  // flag is the authority, not the presence of a result in a nonexistent board.
  if (compactEmpty && !circle && !firstResult && !error && !board?.notifications?.length) return null;

  return <section className="mx-auto mb-6 max-w-5xl space-y-4" data-testid="circle-board">
    <CollapsibleMemberCard cardKey={circle?.circle_id ? `circle:${circle.circle_id}` : `card:circle-empty-${organizationId || 'public'}`}
      title={circle?.name || 'Your Circle'}
      activeCount={members.filter((member) => member.presence === 'focusing' || member.presence === 'recovering').length}
      weeklySprints={circle ? Number(week?.sprints_done || 0) : undefined}>
    <Panel className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#ECECF1] bg-white px-5 py-6 pr-14 sm:px-7 sm:pr-14">
        <div>
          <div className="flex items-center gap-3">
            {circle?.logo_url && <img src={circle.logo_url} alt={`${circle.name || 'Circle'} logo`} className="h-10 w-10 shrink-0 rounded-xl border border-[#E4E4EB] bg-white object-contain p-1" />}
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#6B6B7B]">Circle · live board</p>
              <h2 className="mt-1.5 pr-10 font-heading text-[26px] font-semibold leading-tight tracking-[-0.03em] text-[var(--ink)]"><MemberCardTitle>{circle?.name || 'Your Circle'}</MemberCardTitle></h2>
            </div>
          </div>
          <p className="mt-1.5 text-sm text-[#6B6B7B]">{circle ? `${circle.member_count || members.length} members · updated live` : board?.waiting ? 'Finding your place…' : 'A small place to show up together.'}</p>
          {circle && (week || slot) && <div className="mt-3 flex flex-wrap gap-2" data-testid="circle-week">
            {week && <span className="rounded-full bg-[#EAF5EE] px-3 py-1 text-[13px] font-semibold text-[#2F7A4A]">
              {`Your Circle did ${week.sprints_done} Sprint${week.sprints_done === 1 ? '' : 's'} this week · ${week.members_active} of ${circle.member_count || members.length} active`}
            </span>}
            {slot && <span className="rounded-full bg-[#F2F2F6] px-3 py-1 text-[13px] font-medium text-[#4A4A5A]" data-testid="circle-slot">Usually sprints at {slot}</span>}
          </div>}
        </div>
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#2F9E5B]" aria-hidden="true" />
          <span className="text-[13px] font-medium text-[#4A4A5A]" data-testid="circle-updated-at">Live · {new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
        </div>
      </div>
      {error && <div className="mx-5 mt-4 rounded-2xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 p-3 text-sm text-[var(--status-error)] sm:mx-7" role="alert">{error}<button type="button" onClick={load} className="ml-3 font-semibold underline">Retry</button></div>}
      {notice && <p role="status" className="mx-5 mt-4 rounded-2xl bg-[#F6ECED] px-4 py-3 text-sm text-[#AE4F56] sm:mx-7">{notice}</p>}
      {board?.notifications?.length > 0 && <div className="mx-5 mt-4 rounded-2xl border border-[#E4E4EB] bg-white px-4 py-3 text-sm text-[#3A3A48] sm:mx-7" data-testid="circle-notifications">
        {board.notifications.map((item) => <p key={item.id}>{item.text}</p>)}
      </div>}
      {!board && !error ? <div role="status" className="space-y-3 p-5 sm:px-7" aria-label="Loading Circle"><div className="h-5 w-40 rounded-full bg-[var(--section-tint)]" /><div className="h-16 rounded-2xl bg-[var(--section-tint)]" /></div> : (
        <div className="divide-y divide-[#F2F2F6] px-5 sm:px-7">
          {members.length ? members.map((member) => {
            const presence = PRESENCE_PILLS[member.presence === 'focusing' ? 'focusing' : member.presence === 'recovering' ? 'recovering' : 'away'];
            const isSelf = Boolean(board?.viewer_id) && member.user_id === board.viewer_id;
            const displayName = isSelf ? (member.name || 'You') : firstName(member.name);
            return <article key={member.user_id} className="flex items-center gap-3.5 py-3.5" data-testid={`circle-member-${member.user_id}`}>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#F2F2F6] text-sm font-semibold text-[var(--ink)]">
              {member.avatar_url ? <img src={member.avatar_url} alt="" className="h-full w-full object-cover" /> : (displayName || 'M').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-semibold text-[var(--ink)]">{displayName}</h3>
              {(member.intentions || []).map((item) => <div key={item.session_id} className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[#4A4A5A]">
                <span>{item.intention || 'Sprint intention'}</span>
                <span className="text-xs text-[#8A8A99]">Sprint {item.ordinal}</span>
                {item.result && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${item.result === 'done' ? 'bg-[#EAF5EE] text-[#2F7A4A]' : 'bg-[#F2F2F6] text-[#4A4A5A]'}`}>{item.result === 'done' ? 'Done' : item.result === 'skipped' ? 'No answer' : 'Not done'}</span>}
                {item.result === 'done' && (() => {
                  const state = cheerState(item);
                  if (isSelf) {
                    return state.cheers > 0 ? <span className="inline-flex items-center gap-1 text-xs text-[var(--ink-2)]" data-testid={`circle-cheers-${item.session_id}`}><Heart size={13} strokeWidth={1.5} aria-hidden="true" /><span>{state.cheers}</span></span> : null;
                  }
                  return <button type="button" onClick={() => cheer(item)} disabled={state.cheered}
                    aria-pressed={state.cheered}
                    aria-label={state.cheered ? `You cheered ${displayName}'s sprint` : `Cheer ${displayName}'s sprint`}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#AE4F56] disabled:cursor-default ${state.cheered ? 'border-[#F0D9DB] bg-[#F6ECED] text-[#AE4F56]' : 'border-[#DCDCE4] bg-white text-[var(--ink)] hover:border-[#C4C4CE]'}`}
                    data-testid={`circle-cheer-${item.session_id}`}>
                    <Heart size={14} strokeWidth={1.5} aria-hidden="true" />{state.cheers > 0 && <span>{state.cheers}</span>}
                  </button>;
                })()}
              </div>)}
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${presence.className}`}>{presence.label}</span>
          </article>;
          }) : <div className="py-7 text-sm text-[#6B6B7B]">Your Circle board will appear here when you join or match.</div>}
        </div>
      )}
      {firstResult && board?.can_match && !circle && <div className="mx-5 mb-5 mt-1 rounded-[20px] border border-[#E4E4EB] bg-white p-5 sm:mx-7" data-testid="circle-first-result-match">
        <p className="font-heading text-base font-semibold tracking-[-0.02em] text-[var(--ink)]">Want people expecting you tomorrow?</p>
        <p className="mt-1 text-sm text-[#6B6B7B]">Match with one accountability partner, or invite someone you know.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Action disabled={busy} onClick={() => { onMatch?.(); match('partner'); }}>Match me with one partner</Action>
          <Action variant="secondary" disabled={busy} onClick={makeInvite}>Invite someone instead</Action>
        </div>
      </div>}
      {firstResult && !circle && board?.can_match && <div className="px-5 pb-4 sm:px-7"><button type="button" disabled={busy} onClick={() => match('circle')} className="text-[13px] font-semibold text-[var(--ink)] underline decoration-[#DCDCE4] underline-offset-4 hover:decoration-current disabled:opacity-50">Match with a small Circle instead</button></div>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECECF1] px-5 py-[18px] sm:px-7">
        <label className="flex items-center gap-2.5 text-sm text-[#3A3A48]"><input type="checkbox" checked={recap} onChange={(event) => updateRecap(event.target.checked)} className="h-[17px] w-[17px] accent-[#AE4F56]" data-testid="circle-recap-toggle" />Allow session recaps</label>
        <div className="flex flex-wrap gap-2">
          <Action disabled={busy} onClick={makeInvite}>Invite someone</Action>
          {invite && <Action variant="secondary" onClick={copyInvite} className="px-4" data-testid="circle-copy-invite">Copy invite</Action>}
        </div>
      </div>
      {invite && <div className="px-5 pb-5 sm:px-7"><p className="text-xs text-[#6B6B7B]">Code: <strong className="font-semibold text-[var(--ink)]">{invite.code}</strong></p><input readOnly aria-label="Circle invite link" value={invite.url} className="mt-2 w-full rounded-full border border-[#DCDCE4] bg-white px-4 py-2.5 text-sm text-[var(--ink)]" /></div>}
    </Panel>
    </CollapsibleMemberCard>
    {showJoin && <CollapsibleMemberCard cardKey="card:circle-join" title="Joining a Circle?">
    <Panel className="flex flex-col gap-4 rounded-[20px] p-5 pr-14 sm:flex-row sm:items-center sm:justify-between sm:px-7 sm:py-[22px] sm:pr-14">
      <div className="pr-8"><p className="text-base font-semibold text-[var(--ink)]"><MemberCardTitle>Joining a Circle?</MemberCardTitle></p><p className="mt-1 text-sm text-[#6B6B7B]">Use an invitation code from someone you trust.</p></div>
      <form onSubmit={join} className="flex w-full gap-2 sm:w-auto"><label className="sr-only" htmlFor="circle-invite-code">Invitation code</label><input id="circle-invite-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Invitation code" className="min-h-11 min-w-0 flex-1 rounded-full border border-[#DCDCE4] bg-white px-4 py-2.5 text-[15px] text-[var(--ink)] placeholder:text-[#8A8A99] sm:w-[220px]" data-testid="circle-invite-code" /><Action variant="secondary" disabled={busy || !code.trim()}>Join</Action></form>
    </Panel>
    </CollapsibleMemberCard>}
  </section>;
}

export function MemberCircleBoards({ organizationId = null }) {
  const [circles, setCircles] = useState(null);
  const { states, loading, saving, error, save } = useCardPreferences();
  useEffect(() => {
    let active = true;
    const load = () => circleRequest('/boards', 'GET', undefined, organizationId)
      .then((data) => { if (active) setCircles(data.circles || []); })
      .catch(() => { /* The existing board below displays its own retry state. */ });
    load();
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [organizationId]);
  if (!circles?.length) return <CircleBoard organizationId={organizationId} compactEmpty />;
  const allCollapsed = circles.every((circle) => states[`circle:${circle.circle_id}`] === true);
  return <>
    {circles.length >= 3 && <div className="mx-auto mb-3 max-w-5xl">
      <button type="button" disabled={loading || saving} onClick={() => save(Object.fromEntries(circles.map((circle) => [`circle:${circle.circle_id}`, !allCollapsed])))}
        className="rounded text-sm font-medium text-[var(--text-secondary)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--app-action)]">{allCollapsed ? 'Expand all' : 'Collapse all'}</button>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--status-error)]">{error}</p>}
    </div>}
    {circles.map((circle, index) => <CircleBoard key={circle.circle_id} circleId={circle.circle_id} organizationId={organizationId} showJoin={index === circles.length - 1} />)}
  </>;
}

export default function CircleLayer() {
  return <main className="theme-app-warm min-h-[100dvh] bg-white px-4 py-8 text-[var(--ink)] sm:px-8 sm:py-11">
    <div className="mx-auto max-w-5xl"><header className="mb-9"><p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[var(--workspace-primary,#AE4F56)]" data-testid="circle-eyebrow">Circle</p><h1 className="mt-3 font-heading text-4xl font-semibold leading-[1.04] tracking-[-0.035em] sm:text-5xl"><span className="text-[#8A8A99]">Your people,</span> your pace.</h1><p className="mt-3.5 text-base text-[#4A4A5A]">Share intentions and outcomes. No personal stats, no leaderboard.</p></header><CircleBoard /></div>
  </main>;
}
