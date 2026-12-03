import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { queryClient } from '@/lib/queryClient';
import GroupWorkspaceProgress from './GroupWorkspaceProgress';
import GroupSpaceLinkJoin, { SOBER_SPACE_ID } from './GroupSpaceLinkJoin';
import WorkspaceRoomWelcome from './WorkspaceRoomWelcome';
import { getWorkspaceRoom } from '@/lib/workspaceRooms';
import { isSoberFoundersHost } from '@/lib/soberFounders';
import GroupWeekSummary from './GroupWeekSummary';
import GroupSpaceNavigation from './GroupSpaceNavigation';
import useWalkthrough from '@/components/onboarding/useWalkthrough';
import { getWalkthroughAudience } from '@/components/onboarding/walkthroughRules';
import CoachWalkthroughCallout from '@/components/onboarding/CoachWalkthroughCallout';

// constants.js does not currently export API_URL; keep the existing app's
// REACT_APP_BACKEND_URL convention until that shared export is available.
const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const buttonPrimary = 'inline-flex items-center justify-center rounded-full bg-app-action px-4 py-2.5 text-sm font-semibold text-[var(--app-on-action)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
const buttonQuiet = 'inline-flex items-center justify-center rounded-full border border-[var(--border-light)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:opacity-50';
const fieldClass = 'mt-1 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--app-action)] focus:ring-2 focus:ring-[var(--app-action)]/15';

const messageFrom = async (response, fallback) => {
  const body = await response.json().catch(() => ({}));
  const detail = body.detail || body.message;
  return typeof detail === 'string' ? detail : fallback;
};

const dateText = (value) => {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  }).format(date);
};

const shiftDate = (dateString, amount) => {
  if (!dateString) return '';
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
};
const shiftWeek = (dateString, amount) => shiftDate(dateString, amount * 7);

function WeekSkeleton() {
  return <div className="space-y-4" aria-label="Loading shared week" data-testid="groups-week-loading">
    <div className="h-8 w-44 animate-pulse rounded-lg bg-[var(--section-tint)]" />
    <div className="h-28 animate-pulse rounded-3xl bg-[var(--section-tint)]" />
    <div className="h-36 animate-pulse rounded-3xl bg-[var(--section-tint)]" />
  </div>;
}

export default function GroupSpacesPage({ user, renderWorkspace, onUserRefresh }) {
  const params = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const userId = user?.id || user?.user_id || '';
  const walkthroughStep = searchParams.get('walkthrough');
  const walkthrough = useWalkthrough(walkthroughStep ? userId : null);
  const isCoachWalkthrough = Boolean(
    walkthroughStep &&
    getWalkthroughAudience(walkthrough.record?.role) === 'coach'
  );
  const token = useMemo(() => localStorage.getItem('ultradia-token') || '', [userId]);
  const routeSpaceId = params.spaceId ? String(params.spaceId) : '';
  const [spaces, setSpaces] = useState([]);
  const [canSetup, setCanSetup] = useState(false);
  const [listBusy, setListBusy] = useState(true);
  const [listError, setListError] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinMessage, setJoinMessage] = useState('');
  const [weekData, setWeekData] = useState(null);
  const [weekContext, setWeekContext] = useState({ userId: '', spaceId: '' });
  const [weekBusy, setWeekBusy] = useState(false);
  const [weekError, setWeekError] = useState('');
  const [actionBusy, setActionBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [invite, setInvite] = useState(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMessage, setInviteMessage] = useState('');
  const [weekStart, setWeekStart] = useState('');
  const listSequence = useRef(0);
  const weekSequence = useRef(0);
  const inviteSequence = useRef(0);
  const userIdRef = useRef(userId);
  const routeSpaceRef = useRef(routeSpaceId);
  const currentWeekStartRef = useRef(weekData?.week?.start || '');
  userIdRef.current = userId;
  routeSpaceRef.current = routeSpaceId;
  currentWeekStartRef.current = weekData?.week?.start || '';

  const finishWalkthrough = async (status = 'completed') => {
    const saved = await walkthrough.saveStatus(status);
    if (saved) navigate('/group-spaces', { replace: true });
  };
  const retryWalkthroughSave = () => {
    if (walkthrough.saveError) void walkthrough.saveStatus(walkthrough.saveError);
  };
  const openNextWalkthroughStep = (step) => {
    if (!routeSpaceId || (step === 'admin' && !weekData?.can_manage)) return;
    navigate(`/group-spaces/${encodeURIComponent(routeSpaceId)}?walkthrough=${step}`);
  };

  const api = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    if (!response.ok) {
      const error = new Error(await messageFrom(response, 'Could not complete that request. Please try again.'));
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }, [token]);

  const loadSpaces = useCallback(async ({ quiet = false } = {}) => {
    const sequence = ++listSequence.current;
    if (!quiet) {
      setListBusy(true);
      setListError('');
    }
    try {
      const data = await api('/api/group-spaces');
      if (sequence !== listSequence.current || userIdRef.current !== userId) return data;
      setSpaces(Array.isArray(data?.spaces) ? data.spaces : []);
      setCanSetup(Boolean(data?.can_setup));
      setListError('');
      return data;
    } catch (error) {
      if (sequence === listSequence.current && userIdRef.current === userId) setListError(error.message);
      return null;
    } finally {
      if (sequence === listSequence.current && userIdRef.current === userId && !quiet) setListBusy(false);
    }
  }, [api, userId]);

  const activeSpace = spaces.find((space) => String(space.space_id) === routeSpaceId);
  const loadWeek = useCallback(async ({ start = '', quiet = false } = {}) => {
    if (!routeSpaceId || !activeSpace) return;
    const sequence = ++weekSequence.current;
    const requestedUser = userId;
    const requestedSpace = routeSpaceId;
    const requestedStart = start || '';
    if (!quiet) {
      setWeekBusy(true);
      setWeekError('');
    }
    try {
      const query = requestedStart ? `?week_start=${encodeURIComponent(requestedStart)}` : '';
      const data = await api(`/api/group-spaces/${encodeURIComponent(requestedSpace)}/week${query}`);
      if (sequence !== weekSequence.current || userIdRef.current !== requestedUser
        || routeSpaceRef.current !== requestedSpace) return;
      setWeekData(data);
      setWeekContext({ userId: requestedUser, spaceId: requestedSpace });
      setWeekStart(data?.week?.start || '');
      setWeekError('');
    } catch (error) {
      if (sequence === weekSequence.current && userIdRef.current === requestedUser
        && routeSpaceRef.current === requestedSpace) {
        setWeekError(error.message);
        if ([401, 403, 404].includes(error.status)) {
          setWeekData(null);
          setWeekContext({ userId: '', spaceId: '' });
          setWeekStart('');
        }
      }
    } finally {
      if (sequence === weekSequence.current && userIdRef.current === requestedUser
        && routeSpaceRef.current === requestedSpace && !quiet) setWeekBusy(false);
    }
  }, [activeSpace, api, routeSpaceId, userId]);

  useEffect(() => {
    setSpaces([]);
    setCanSetup(false);
    setListBusy(true);
    setListError('');
    setWeekData(null);
    setWeekContext({ userId: '', spaceId: '' });
    setWeekStart('');
    setWeekError('');
    setWeekBusy(false);
    setActionBusy('');
    setActionError('');
    setNotice('');
    setInvite(null);
    setInviteBusy(false);
    setInviteMessage('');
    setJoinMessage('');
    setJoinCode('');
    listSequence.current += 1;
    weekSequence.current += 1;
    inviteSequence.current += 1;
    loadSpaces();
  }, [userId, loadSpaces]);

  useEffect(() => {
    setWeekData(null);
    setWeekContext({ userId: '', spaceId: '' });
    setWeekStart('');
    setWeekError('');
    setWeekBusy(Boolean(routeSpaceId));
    setActionBusy('');
    setActionError('');
    setNotice('');
    setInvite(null);
    setInviteBusy(false);
    setInviteMessage('');
    weekSequence.current += 1;
    inviteSequence.current += 1;
    if (activeSpace) loadWeek();
    else if (routeSpaceId && !listBusy) {
      setWeekBusy(false);
      setWeekError(listError || 'This room is not available to your account.');
    }
  }, [activeSpace?.space_id, routeSpaceId, userId, spaces.length, listBusy, listError, loadWeek]);

  useEffect(() => {
    if (!routeSpaceId || !activeSpace) return undefined;
    const refresh = () => {
      if (document.hidden) return;
      loadWeek({ start: weekStart, quiet: true });
    };
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [activeSpace, loadWeek, routeSpaceId, weekStart]);

  const setupSpaces = async () => {
    setSetupBusy(true);
    setListError('');
    try {
      await api('/api/group-spaces/setup', { method: 'POST', body: JSON.stringify({}) });
      await loadSpaces();
    } catch (error) {
      setListError(error.message);
    } finally {
      setSetupBusy(false);
    }
  };

  const redeemCode = async (event) => {
    event.preventDefault();
    if (!joinCode.trim()) return;
    setJoinBusy(true);
    setJoinMessage('');
    try {
      const result = await api('/api/partner-organizations/codes/redeem', {
        method: 'POST', body: JSON.stringify({ code: joinCode.trim(), membership_only: true }),
      });
      const refreshed = await loadSpaces();
      const organizationId = result?.organization_id ?? result?.organization?.organization_id;
      const matching = refreshed?.spaces?.find((space) => (
        String(space.space_id) === String(organizationId)
        || (space.organization_id != null && String(space.organization_id) === String(organizationId))
      ));
      if (matching) {
        setJoinCode('');
        navigate(`/group-spaces/${encodeURIComponent(matching.space_id)}`);
      } else {
        setJoinMessage('The code was accepted, but no matching room was returned. Your rooms have been refreshed.');
      }
    } catch (error) {
      setJoinMessage(error.message);
    } finally {
      setJoinBusy(false);
    }
  };

  const runSpaceAction = async (action, work) => {
    if (weekBusy) return;
    const actionSpace = routeSpaceId;
    const actionUser = userId;
    const actionWeek = weekData?.week?.start || '';
    setActionBusy(action);
    setActionError('');
    setNotice('');
    try {
      await work();
      if (routeSpaceRef.current !== actionSpace || userIdRef.current !== actionUser
        || (actionWeek && currentWeekStartRef.current !== actionWeek)) return;
      setNotice('Your update is saved.');
    } catch (error) {
      if (routeSpaceRef.current === actionSpace && userIdRef.current === actionUser
        && (!actionWeek || currentWeekStartRef.current === actionWeek)) setActionError(error.message);
    } finally {
      if (routeSpaceRef.current === actionSpace && userIdRef.current === actionUser) setActionBusy('');
    }
  };

  const toggleShare = (commitment) => runSpaceAction(`share-${commitment.id}`, async () => {
    await api(`/api/group-spaces/${encodeURIComponent(routeSpaceId)}/commitments/${encodeURIComponent(commitment.id)}`, {
      method: 'PUT',
      body: JSON.stringify({ shared: !commitment.shared, week_start: weekData.week.start }),
    });
    await loadWeek({ start: weekStart, quiet: true });
  });

  const toggleCompletion = (commitment) => runSpaceAction(`complete-${commitment.id}`, async () => {
    await api(`/api/commitments/${encodeURIComponent(commitment.id)}`, {
      method: 'PUT',
      body: JSON.stringify({ completed: !commitment.completed }),
    });
    await queryClient.invalidateQueries({ queryKey: ['commitments'] });
    await loadWeek({ start: weekStart, quiet: true });
  });

  const joinSpace = () => runSpaceAction('join-space', async () => {
    await api(`/api/group-spaces/${encodeURIComponent(routeSpaceId)}/join`, {
      method: 'POST', body: JSON.stringify({}),
    });
    await loadSpaces({ quiet: true });
    await loadWeek({ start: weekStart, quiet: true });
  });

  const loadInvite = async () => {
    const sequence = ++inviteSequence.current;
    const requestedSpace = routeSpaceId;
    const requestedUser = userId;
    setInviteBusy(true);
    setInviteMessage('');
    try {
      const data = await api(`/api/group-spaces/${encodeURIComponent(requestedSpace)}/invite`);
      if (sequence === inviteSequence.current && routeSpaceRef.current === requestedSpace
        && userIdRef.current === requestedUser) setInvite(data);
    } catch (error) {
      if (sequence === inviteSequence.current && routeSpaceRef.current === requestedSpace
        && userIdRef.current === requestedUser) setInviteMessage(error.message);
    } finally {
      if (sequence === inviteSequence.current && routeSpaceRef.current === requestedSpace
        && userIdRef.current === requestedUser) setInviteBusy(false);
    }
  };

  const copyInvite = async () => {
    if (!invite?.join_path && !invite?.code) return;
    const link = `${window.location.origin}${invite.join_path || '/group-spaces'}`;
    const text = invite.code ? `${invite.code}\n${link}` : link;
    try {
      await navigator.clipboard.writeText(text);
      setInviteMessage(invite.code ? 'Member code and join link copied.' : 'Group link copied.');
    } catch {
      setInviteMessage(`Copy is unavailable here. ${invite.code ? `Member code: ${invite.code}. ` : ''}Join link: ${link}`);
    }
  };

  const goToWeek = (start) => {
    // Keep Today, its setup state, and the open progress panel mounted while
    // another reporting week loads. loadWeek publishes the new week on success.
    setActionError('');
    setNotice('');
    loadWeek({ start });
  };

  const currentWeek = weekData?.week?.is_current === true;
  const weekMatchesRoute = weekContext.userId === userId && weekContext.spaceId === routeSpaceId;
  const canJoin = canSetup && weekData && !weekData.is_member;
  const showWalkthroughSpaces = isCoachWalkthrough && walkthroughStep === 'spaces' && !routeSpaceId;
  const walkthroughSpaceStep = isCoachWalkthrough && routeSpaceId && weekData
    ? (!weekData.is_member
      ? (canJoin ? 'join' : null)
      : (walkthroughStep === 'admin' && weekData.can_manage ? 'admin' : 'progress'))
    : null;
  const skipWorkspaceWalkthrough = () => { void finishWalkthrough('skipped'); };

  if (routeSpaceId && weekData && !weekMatchesRoute) {
    return <main className="theme-app-warm min-h-[100dvh] bg-[var(--bg-primary)] px-4 pb-16 pt-7 text-[var(--ink)] sm:px-8 sm:pt-10" data-testid="group-spaces-page">
      <div className="mx-auto max-w-5xl"><WeekSkeleton /></div>
    </main>;
  }

  if (routeSpaceId && weekMatchesRoute && weekData?.is_member === true && typeof renderWorkspace === 'function') {
    const spaceName = weekData.space?.name || activeSpace?.name || 'Shared room';
    const progressContent = (
      <GroupWorkspaceProgress
        spaceId={routeSpaceId}
        spaceName={spaceName}
        api={api}
        weekData={weekData}
        weekBusy={weekBusy}
        weekError={weekError}
        weekStart={weekStart}
        currentWeek={currentWeek}
        actionBusy={actionBusy}
        actionError={actionError}
        notice={notice}
        invite={invite}
        inviteBusy={inviteBusy}
        inviteMessage={inviteMessage}
        walkthroughStep={walkthroughStep}
        walkthroughSpaceStep={walkthroughSpaceStep}
        walkthrough={walkthrough}
        loadWeek={loadWeek}
        goToWeek={goToWeek}
        loadInvite={loadInvite}
        copyInvite={copyInvite}
        toggleShare={toggleShare}
        toggleCompletion={toggleCompletion}
        openNextWalkthroughStep={openNextWalkthroughStep}
        skipWorkspaceWalkthrough={skipWorkspaceWalkthrough}
        finishWalkthrough={finishWalkthrough}
      />
    );
    const workspaceContent = <>
      <WorkspaceRoomWelcome user={user} configuration={getWorkspaceRoom(routeSpaceId)} />
      {progressContent}
    </>;
    return renderWorkspace({
      workspace: {
        space_id: routeSpaceId,
        organization_id: weekData.space?.organization_id || activeSpace?.organization_id || null,
        name: spaceName,
        logo_url: weekData.space?.logo_url || activeSpace?.logo_url,
        spacesHref: '/group-spaces',
        progressHref: '#shared-progress',
      },
      workspaceContent,
    });
  }

  return <main className="theme-app-warm min-h-[100dvh] bg-[var(--bg-primary)] px-4 pb-16 pt-7 text-[var(--ink)] sm:px-8 sm:pt-10" data-testid="group-spaces-page">
    <div className="mx-auto max-w-5xl">
      <header className="mb-7">
        <Link to="/app" className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-secondary)] transition hover:text-app-action" data-testid="link-back-today">Back to Today</Link>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-app-action">UpSprint / Rooms</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Your rooms</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">Choose a room. Only Commitments you share appear in its weekly view.</p>
          </div>
          <p className="max-w-xs rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 text-xs leading-5 text-[var(--text-secondary)]" data-testid="text-private-by-default">Only Commitments you share appear in this room. Sharing here doesn't change what your coach or leader can already see.</p>
        </div>
      </header>

      {showWalkthroughSpaces && (
        <CoachWalkthroughCallout
          step="spaces"
          onSkip={skipWorkspaceWalkthrough}
          saveError={walkthrough.saveError}
          onRetrySave={retryWalkthroughSave}
        />
      )}
      {routeSpaceId ? <>
        {routeSpaceId === SOBER_SPACE_ID && !activeSpace && !listBusy && !listError && (
          <GroupSpaceLinkJoin key={`${userId}:${routeSpaceId}`} api={api} autoJoin={isSoberFoundersHost()} onJoined={async () => {
            // Refresh effective access before mounting the workday, so an
            // expired trial does not leave a new complimentary member paywalled.
            await onUserRefresh?.();
            return loadSpaces();
          }} />
        )}
        {weekBusy && !weekData && <WeekSkeleton />}
        {weekError && !weekData && !(routeSpaceId === SOBER_SPACE_ID && !activeSpace && !listBusy && !listError) && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-6" data-testid="group-space-week-error">
          <p role="alert" className="text-sm text-[var(--status-error)]">{weekError}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className={buttonQuiet} type="button" onClick={() => (activeSpace ? loadWeek({ start: weekStart }) : loadSpaces())} data-testid="button-retry-week">{activeSpace ? 'Try again' : 'Retry rooms'}</button>
            <Link to="/group-spaces" className={buttonQuiet} data-testid="link-exit-inaccessible-space">All rooms</Link>
          </div>
        </section>}
        {weekData && <section className="space-y-5" data-testid="group-space-week">
          <div className="flex flex-wrap items-start justify-between gap-4 rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-7">
            <div className="min-w-0">
              <Link to="/group-spaces" className="text-xs font-semibold text-app-action hover:underline" data-testid="link-all-spaces">All rooms</Link>
              <div className="mt-4 flex items-center gap-3">
                {(weekData.space?.logo_url || activeSpace?.logo_url) && <img src={weekData.space?.logo_url || activeSpace?.logo_url} alt={`${weekData.space?.name || activeSpace?.name || 'Room'} logo`} className="h-11 w-11 shrink-0 rounded-xl border border-[var(--border-light)] bg-[var(--bg-primary)] object-contain p-1" />}
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-app-action">Shared room</p>
                  <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl" data-testid="text-space-name">{weekData.space?.name || activeSpace?.name}</h2>
                </div>
              </div>
              <p className="mt-2 text-sm text-[var(--text-secondary)]" data-testid="text-week-range">{dateText(weekData.week?.start)} to {dateText(shiftDate(weekData.week?.end, -1))}{weekData.week?.timezone ? ` · ${weekData.week.timezone}` : ''}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonQuiet} disabled={!currentWeek || !weekData.week?.start || weekBusy} onClick={() => goToWeek(shiftWeek(weekData.week.start, -1))} data-testid="button-previous-week">Previous week</button>
              {!currentWeek && <button type="button" className={buttonQuiet} disabled={weekBusy} onClick={() => goToWeek('')} data-testid="button-current-week">Current week</button>}
              <button type="button" className={buttonQuiet} disabled={weekBusy} onClick={() => loadWeek({ start: weekStart })} data-testid="button-refresh-week">Refresh</button>
            </div>
          </div>

          {actionError && <p role="alert" className="rounded-2xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 px-4 py-3 text-sm text-[var(--status-error)]" data-testid="status-group-action-error">{actionError}</p>}
          {weekError && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 px-4 py-3 text-sm text-[var(--status-error)]" data-testid="group-space-refresh-error"><span role="alert">{weekError}</span><button type="button" className="font-semibold underline" onClick={() => loadWeek({ start: weekStart })} data-testid="button-retry-week">Retry refresh</button></div>}
          {notice && <p role="status" className="rounded-2xl border border-[var(--app-action)]/20 bg-[var(--app-action-dim)] px-4 py-3 text-sm" data-testid="status-group-action">{notice}</p>}

          {walkthroughSpaceStep === 'join' && (
            <CoachWalkthroughCallout
              step="join"
              onSkip={skipWorkspaceWalkthrough}
              saveError={walkthrough.saveError}
              onRetrySave={retryWalkthroughSave}
            />
          )}
          {canJoin && <section className="rounded-3xl border border-[var(--app-action)]/20 bg-[var(--app-action-dim)] p-5" data-testid="group-space-admin-join">
            <h3 className="font-semibold">Join this room</h3>
            <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">Joining adds you to the member view for this room.</p>
            <button type="button" className={`${buttonPrimary} mt-4`} disabled={!!actionBusy} onClick={joinSpace} data-testid="button-join-space">{actionBusy === 'join-space' ? 'Joining…' : 'Join this room'}</button>
          </section>}

          {weekData.is_member && <>
            <GroupSpaceNavigation spaceId={routeSpaceId} api={api} />
            {walkthroughSpaceStep === 'progress' && (
              <CoachWalkthroughCallout
                step="progress"
                onSkip={skipWorkspaceWalkthrough}
                nextLabel={weekData.can_manage ? 'Next: workspace tools' : undefined}
                onNext={() => openNextWalkthroughStep('admin')}
                onComplete={!weekData.can_manage ? () => { void finishWalkthrough('completed'); } : undefined}
                saveError={walkthrough.saveError}
                onRetrySave={retryWalkthroughSave}
              />
            )}
            <div id="shared-progress" className="scroll-mt-6">
              <GroupWeekSummary members={weekData.members || []} isCurrent={currentWeek} />
            </div>
          </>}

          {weekData.is_member && currentWeek && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="group-space-share-panel">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Your Commitments</p><h3 className="mt-1 text-xl font-semibold">Choose what to share</h3><p className="mt-1 text-sm text-[var(--text-secondary)]">Your open Commitments and anything already shared appear here. Sharing is optional and applies to this week only.</p></div>
            </div>
            {(weekData.my_commitments || []).length ? <div className="mt-4 divide-y divide-[var(--border-light)]">
              {weekData.my_commitments.map((commitment) => <label key={commitment.id} className="flex cursor-pointer items-center justify-between gap-4 py-3" data-testid={`row-share-commitment-${commitment.id}`}>
                <span className="min-w-0 text-sm font-medium">{commitment.title}</span>
                <span className="flex shrink-0 items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                  <span>{commitment.shared ? 'Shared' : 'Private'}</span>
                  <input type="checkbox" checked={Boolean(commitment.shared)} disabled={!!actionBusy || !currentWeek} onChange={() => toggleShare(commitment)} aria-label={`${commitment.shared ? 'Unshare' : 'Share'} ${commitment.title}`} data-testid={`input-share-commitment-${commitment.id}`} className="h-4 w-4 accent-[var(--app-action)]" />
                </span>
              </label>)}
            </div> : <p className="mt-4 rounded-2xl bg-[var(--section-tint)] px-4 py-5 text-sm text-[var(--text-secondary)]" data-testid="text-no-own-commitments">No Commitments are available to share this week.</p>}
            {!currentWeek && <p className="mt-3 text-xs text-[var(--text-secondary)]">Sharing can only be changed for the current week.</p>}
          </section>}

          {!weekData.is_member && !canJoin && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-6" data-testid="group-space-not-member">
            <h3 className="text-lg font-semibold">You are not a member of this room yet.</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Use a member code from the Rooms page. Your Commitments stay private until you choose to share them.</p>
            <Link to="/group-spaces" className={`${buttonQuiet} mt-4`}>Enter a member code</Link>
          </section>}

          {weekData.is_member && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="group-space-members">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border-light)] pb-4">
              <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Shared weekly view</p><h3 className="mt-1 text-xl font-semibold">By member</h3></div>
              <span className="text-xs text-[var(--text-secondary)]">{weekData.members?.length || 0} members</span>
            </div>
            {!weekData.members?.length ? <p className="py-8 text-center text-sm text-[var(--text-secondary)]" data-testid="text-no-members">No shared Commitments for this week.</p> : <div className="divide-y divide-[var(--border-light)]">
              {weekData.members.map((person) => <article key={person.user_id} className="py-5" data-testid={`member-shared-commitments-${person.user_id}`}>
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--app-action-dim)] text-sm font-semibold text-app-action">{(person.name || 'M').trim().charAt(0).toUpperCase()}</span>
                  <h4 className="text-sm font-semibold">{person.name || 'Member'}{person.is_self ? <span className="ml-2 text-xs font-normal text-[var(--text-secondary)]">You</span> : null}</h4>
                </div>
                <p className="mt-1 pl-12 text-xs text-[var(--text-secondary)]" data-testid={`member-week-total-${person.user_id}`}>
                  {(person.commitments || []).filter(commitment => commitment.completed).length} of {(person.commitments || []).length} complete
                </p>
                {(person.commitments || []).length ? <ul className="mt-3 space-y-2 pl-12">
                  {person.commitments.map((commitment) => <li key={commitment.id} className="flex items-start gap-3 rounded-2xl bg-[var(--bg-primary)] px-3.5 py-3" data-testid={`shared-commitment-${commitment.id}`}>
                    {person.is_self ? <input type="checkbox" checked={Boolean(commitment.completed)} disabled={!!actionBusy} onChange={() => toggleCompletion(commitment)} aria-label={`Mark ${commitment.title} ${commitment.completed ? 'not complete' : 'complete'}`} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--app-action)]" data-testid={`input-complete-commitment-${commitment.id}`} /> : <span aria-hidden="true" className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${commitment.completed ? 'bg-[var(--app-action)]' : 'border border-[var(--border-light)]'}`} />}
                    <span className={`min-w-0 flex-1 text-sm leading-5 ${commitment.completed ? 'text-[var(--text-secondary)] line-through' : ''}`}>{commitment.title}</span>
                    <span className="shrink-0 text-xs text-[var(--text-secondary)]">{commitment.completed ? 'Complete' : 'Open'}</span>
                    {person.is_self && currentWeek && <button type="button" className="shrink-0 text-xs font-semibold text-app-action underline underline-offset-2 disabled:opacity-50" disabled={!!actionBusy} onClick={() => toggleShare({ ...commitment, shared: true })} data-testid={`button-unshare-commitment-${commitment.id}`}>Unshare</button>}
                  </li>)}
                </ul> : <p className="mt-3 pl-12 text-sm text-[var(--text-secondary)]">No Commitments shared this week.</p>}
              </article>)}
            </div>}
          </section>}

          {weekData.can_manage && <section id="workspace-admin-tools" className="scroll-mt-6 rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5" data-testid="group-space-member-invite">
            {walkthroughSpaceStep === 'admin' && (
              <CoachWalkthroughCallout
                step="admin"
                onSkip={skipWorkspaceWalkthrough}
                onComplete={() => { void finishWalkthrough('completed'); }}
                saveError={walkthrough.saveError}
                onRetrySave={retryWalkthroughSave}
              />
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Member access</p><h3 className="mt-1 text-lg font-semibold">{weekData.space?.link_join_enabled ? 'Share the room link' : 'Share a member code'}</h3><p className="mt-1 text-sm text-[var(--text-secondary)]">{weekData.space?.link_join_enabled ? 'Anyone with the link can sign in and join. No code needed.' : 'Codes are for members. No email is sent.'}</p></div>
              <button type="button" className={buttonQuiet} onClick={loadInvite} disabled={inviteBusy} data-testid="button-load-member-code">{weekData.space?.link_join_enabled ? (inviteBusy ? 'Loading link…' : 'Get room link') : inviteBusy ? 'Loading code…' : invite ? 'Refresh code' : 'Get member code'}</button>
            </div>
            {invite && <div className="mt-4 rounded-2xl bg-[var(--section-tint)] p-4" data-testid="group-space-invite-details">
              {invite.code && <><p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">Member code</p>
              <p className="mt-1 break-all font-mono text-lg font-semibold" data-testid="text-member-code">{invite.code}</p></>}
              <p className="mt-3 break-all text-sm text-app-action" data-testid="text-member-join-link">{window.location.origin}{invite.join_path || '/group-spaces'}</p>
              {invite.expires_at && <p className="mt-2 text-xs text-[var(--text-secondary)]">Expires {new Date(invite.expires_at).toLocaleString()}</p>}
              <button type="button" className={`${buttonQuiet} mt-3`} onClick={copyInvite} data-testid="button-copy-member-code">{invite.code ? 'Copy code and link' : 'Copy group link'}</button>
            </div>}
            {inviteMessage && <p role="status" className="mt-3 text-sm text-[var(--text-secondary)]" data-testid="status-member-code">{inviteMessage}</p>}
          </section>}
        </section>}
      </> : <section className="space-y-5">
        <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Your rooms</p><h2 className="mt-1 text-xl font-semibold">Choose one to open</h2></div>
            <button type="button" className={buttonQuiet} disabled={listBusy} onClick={() => loadSpaces()} data-testid="button-refresh-spaces">Refresh</button>
          </div>
          {listBusy && <div className="mt-5 space-y-3" aria-label="Loading rooms" data-testid="group-spaces-loading"><div className="h-16 animate-pulse rounded-2xl bg-[var(--section-tint)]" /><div className="h-16 animate-pulse rounded-2xl bg-[var(--section-tint)]" /></div>}
          {listError && <div className="mt-4 rounded-2xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 p-4" data-testid="group-spaces-error"><p role="alert" className="text-sm text-[var(--status-error)]">{listError}</p><button className="mt-3 text-sm font-semibold text-app-action underline" type="button" onClick={() => loadSpaces()} data-testid="button-retry-spaces">Try again</button></div>}
          {!listBusy && !listError && spaces.length > 0 && <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="group-space-list">{spaces.map((space) => <Link key={space.space_id} to={`/group-spaces/${encodeURIComponent(space.space_id)}${showWalkthroughSpaces ? '?walkthrough=progress' : ''}`} className="group flex min-h-24 items-center justify-between gap-4 rounded-2xl border border-[var(--border-light)] bg-[var(--bg-primary)] p-4 transition hover:border-[var(--app-action)]/40 hover:bg-[var(--app-action-dim)]" data-testid={`link-group-space-${space.space_id}`}><span className="flex min-w-0 items-center gap-3">{space.logo_url && <img src={space.logo_url} alt={`${space.name} logo`} className="h-10 w-10 shrink-0 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] object-contain p-1" />}<span><span className="block font-semibold">{space.name}</span><span className="mt-1 block text-xs text-[var(--text-secondary)]">{space.is_member ? 'Member' : 'Not joined'}</span></span></span><span aria-hidden="true" className="text-xl text-app-action transition group-hover:translate-x-1">→</span></Link>)}</div>}
          {!listBusy && !listError && spaces.length === 0 && <div className="mt-5 rounded-2xl bg-[var(--section-tint)] p-5" data-testid="group-spaces-empty">
            <h3 className="font-semibold">No rooms available yet.</h3>
            <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">When a room is available to you, it will appear here.</p>
            {canSetup && <button type="button" className={`${buttonPrimary} mt-4`} disabled={setupBusy} onClick={setupSpaces} data-testid="button-setup-spaces">{setupBusy ? 'Setting up…' : 'Set up rooms'}</button>}
          </div>}
        </section>

        <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="group-space-code-form">
          <p className="text-xs font-bold uppercase tracking-widest text-app-action">Have a member code?</p>
          <h2 className="mt-1 text-xl font-semibold">Join a room</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">Enter the code shared by a room manager. The code joins you to the organization linked to it.</p>
          <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={redeemCode}>
            <label className="min-w-0 flex-1 text-sm font-medium">Member code<input className={fieldClass} value={joinCode} onChange={(event) => setJoinCode(event.target.value)} autoComplete="off" data-testid="input-member-code" /></label>
            <button type="submit" className={`${buttonPrimary} self-end`} disabled={joinBusy || !joinCode.trim()} data-testid="button-redeem-member-code">{joinBusy ? 'Joining…' : 'Join with code'}</button>
          </form>
          {joinMessage && <p role="status" className="mt-3 text-sm text-[var(--text-secondary)]" data-testid="status-redeem-member-code">{joinMessage}</p>}
        </section>
      </section>}
    </div>
  </main>;
}
