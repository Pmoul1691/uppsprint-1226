import { useEffect, useRef } from 'react';
import GroupWeekSummary from './GroupWeekSummary';
import GroupSpaceNavigation from './GroupSpaceNavigation';
import CoachWalkthroughCallout from '@/components/onboarding/CoachWalkthroughCallout';

const buttonQuiet = 'inline-flex items-center justify-center rounded-full border border-[var(--border-light)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:opacity-50';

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

export default function GroupWorkspaceProgress({
  spaceId,
  spaceName,
  api,
  weekData,
  weekBusy,
  weekError,
  weekStart,
  currentWeek,
  actionBusy,
  actionError,
  notice,
  invite,
  inviteBusy,
  inviteMessage,
  walkthroughStep,
  walkthroughSpaceStep,
  walkthrough,
  loadWeek,
  goToWeek,
  loadInvite,
  copyInvite,
  toggleShare,
  toggleCompletion,
  openNextWalkthroughStep,
  skipWorkspaceWalkthrough,
  finishWalkthrough,
}) {
  const detailsOpen = walkthroughStep === 'progress' || walkthroughStep === 'admin';
  const detailsRef = useRef(null);

  useEffect(() => {
    if (detailsOpen && detailsRef.current) detailsRef.current.open = true;
  }, [detailsOpen]);

  return (
    <>
    {/* Classroom and Mentors stay one tap away instead of hiding inside the
        collapsed progress panel, where the workspace looked empty. */}
    <div className="mt-8"><GroupSpaceNavigation spaceId={spaceId} api={api} /></div>
    <details
      ref={detailsRef}
      className="group mt-4 rounded-3xl border border-[var(--border-light)] bg-[var(--bg-primary)]"
      id="group-workspace-progress-details"
      data-testid="group-workspace-progress-details"
      onToggle={(event) => {
        if (event.currentTarget.open) void loadWeek({ start: weekStart, quiet: true });
      }}
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-5 py-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action sm:px-6">
        <span>
          <span className="block text-xs font-bold uppercase tracking-[0.16em] text-app-action">{spaceName} progress</span>
          <span className="mt-1 block text-sm text-[var(--text-secondary)]">Weekly sharing and workspace tools</span>
        </span>
        <span className="text-sm font-semibold text-app-action group-open:hidden">Open group progress</span>
        <span className="hidden text-sm font-semibold text-app-action group-open:inline">Close group progress</span>
      </summary>
      <section className="space-y-5 border-t border-[var(--border-light)] p-4 sm:p-6" data-testid="group-space-week">
        <p className="text-xs leading-5 text-[var(--text-secondary)]" data-testid="text-private-by-default">Only Commitments you share appear in this space. Sharing here doesn't change what your coach or leader can already see.</p>
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-7">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.15em] text-app-action">Shared weekly view</p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl" data-testid="text-space-name">{weekData.space?.name || spaceName}</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]" data-testid="text-week-range">
              {dateText(weekData.week?.start)} to {dateText(shiftDate(weekData.week?.end, -1))}
              {weekData.week?.timezone ? ` · ${weekData.week.timezone}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonQuiet} disabled={!currentWeek || !weekData.week?.start || weekBusy} onClick={() => goToWeek(shiftDate(weekData.week.start, -7))} data-testid="button-previous-week">Previous week</button>
            {!currentWeek && <button type="button" className={buttonQuiet} disabled={weekBusy} onClick={() => goToWeek('')} data-testid="button-current-week">Current week</button>}
            <button type="button" className={buttonQuiet} disabled={weekBusy} onClick={() => loadWeek({ start: weekStart })} data-testid="button-refresh-week">Refresh</button>
          </div>
        </div>

        {actionError && <p role="alert" className="rounded-2xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 px-4 py-3 text-sm text-[var(--status-error)]" data-testid="status-group-action-error">{actionError}</p>}
        {weekError && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--status-error)]/20 bg-[var(--status-error)]/5 px-4 py-3 text-sm text-[var(--status-error)]" data-testid="group-space-refresh-error"><span role="alert">{weekError}</span><button type="button" className="font-semibold underline" onClick={() => loadWeek({ start: weekStart })} data-testid="button-retry-week">Retry refresh</button></div>}
        {notice && <p role="status" className="rounded-2xl border border-[var(--app-action)]/20 bg-[var(--app-action-dim)] px-4 py-3 text-sm" data-testid="status-group-action">{notice}</p>}

        {walkthroughSpaceStep === 'progress' && (
          <CoachWalkthroughCallout
            step="progress"
            onSkip={skipWorkspaceWalkthrough}
            nextLabel={weekData.can_manage ? 'Next: workspace tools' : undefined}
            onNext={() => openNextWalkthroughStep('admin')}
            onComplete={!weekData.can_manage ? () => { void finishWalkthrough('completed'); } : undefined}
            saveError={walkthrough.saveError}
            onRetrySave={() => walkthrough.saveError && void walkthrough.saveStatus(walkthrough.saveError)}
          />
        )}
        <div id="shared-progress" className="scroll-mt-6">
          <GroupWeekSummary members={weekData.members || []} isCurrent={currentWeek} />
        </div>

        {currentWeek && <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="group-space-share-panel">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-app-action">Your Commitments</p>
            <h3 className="mt-1 text-xl font-semibold">Choose what to share</h3>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">Your open Commitments and anything already shared appear here. Sharing is optional and applies to this week only.</p>
          </div>
          {(weekData.my_commitments || []).length ? <div className="mt-4 divide-y divide-[var(--border-light)]">
            {weekData.my_commitments.map((commitment) => <label key={commitment.id} className="flex cursor-pointer items-center justify-between gap-4 py-3" data-testid={`row-share-commitment-${commitment.id}`}>
              <span className="min-w-0 text-sm font-medium">{commitment.title}</span>
              <span className="flex shrink-0 items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                <span>{commitment.shared ? 'Shared' : 'Private'}</span>
                <input type="checkbox" checked={Boolean(commitment.shared)} disabled={!!actionBusy || weekBusy} onChange={() => toggleShare(commitment)} aria-label={`${commitment.shared ? 'Unshare' : 'Share'} ${commitment.title}`} data-testid={`input-share-commitment-${commitment.id}`} className="h-4 w-4 accent-[var(--app-action)]" />
              </span>
            </label>)}
          </div> : <p className="mt-4 rounded-2xl bg-[var(--section-tint)] px-4 py-5 text-sm text-[var(--text-secondary)]" data-testid="text-no-own-commitments">No Commitments are available to share this week.</p>}
        </section>}
        {!currentWeek && <p className="rounded-2xl bg-[var(--surface)] px-4 py-3 text-xs text-[var(--text-secondary)]">Sharing can only be changed for the current week.</p>}

        <section className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="group-space-members">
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
                  {person.is_self ? <input type="checkbox" checked={Boolean(commitment.completed)} disabled={!!actionBusy || weekBusy} onChange={() => toggleCompletion(commitment)} aria-label={`Mark ${commitment.title} ${commitment.completed ? 'not complete' : 'complete'}`} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--app-action)]" data-testid={`input-complete-commitment-${commitment.id}`} /> : <span aria-hidden="true" className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${commitment.completed ? 'bg-[var(--app-action)]' : 'border border-[var(--border-light)]'}`} />}
                  <span className={`min-w-0 flex-1 text-sm leading-5 ${commitment.completed ? 'text-[var(--text-secondary)] line-through' : ''}`}>{commitment.title}</span>
                  <span className="shrink-0 text-xs text-[var(--text-secondary)]">{commitment.completed ? 'Complete' : 'Open'}</span>
                  {person.is_self && currentWeek && <button type="button" className="shrink-0 text-xs font-semibold text-app-action underline underline-offset-2 disabled:opacity-50" disabled={!!actionBusy || weekBusy} onClick={() => toggleShare({ ...commitment, shared: true })} data-testid={`button-unshare-commitment-${commitment.id}`}>Unshare</button>}
                </li>)}
              </ul> : <p className="mt-3 pl-12 text-sm text-[var(--text-secondary)]">No Commitments shared this week.</p>}
            </article>)}
          </div>}
        </section>

        {weekData.can_manage && <section id="workspace-admin-tools" className="scroll-mt-6 rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5" data-testid="group-space-member-invite">
          {walkthroughSpaceStep === 'admin' && <CoachWalkthroughCallout
            step="admin"
            onSkip={skipWorkspaceWalkthrough}
            onComplete={() => { void finishWalkthrough('completed'); }}
            saveError={walkthrough.saveError}
            onRetrySave={() => walkthrough.saveError && void walkthrough.saveStatus(walkthrough.saveError)}
          />}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-xs font-bold uppercase tracking-widest text-app-action">Member access</p><h3 className="mt-1 text-lg font-semibold">{weekData.space?.link_join_enabled ? 'Share the group link' : 'Share a member code'}</h3><p className="mt-1 text-sm text-[var(--text-secondary)]">{weekData.space?.link_join_enabled ? 'Anyone with the link can sign in and join. No code needed.' : 'Codes are for members. No email is sent.'}</p></div>
            <button type="button" className={buttonQuiet} onClick={loadInvite} disabled={inviteBusy} data-testid="button-load-member-code">{weekData.space?.link_join_enabled ? (inviteBusy ? 'Loading link…' : 'Get group link') : inviteBusy ? 'Loading code…' : invite ? 'Refresh code' : 'Get member code'}</button>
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
      </section>
    </details>
    </>
  );
}
