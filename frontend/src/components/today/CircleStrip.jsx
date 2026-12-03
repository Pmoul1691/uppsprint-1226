import { lazy, Suspense, useEffect, useState } from 'react';
import NowSprintingStrip from '../focus/NowSprintingStrip';
import { firstName, normalizeCircle, usePolledJson } from '../focus/todayPublic';
import { authFetch } from '@/lib/queryClient';
import { shareInvite } from '@/lib/shareApp';
import InPlacePanel from './InPlacePanel';
import { useRoomTaskSelection } from '@/context/RoomTaskSelectionContext';
const YourPeopleSection = lazy(() => import('./YourPeopleSection'));

const MemberCircleBoards = lazy(() => import('@/components/community/CircleLayer').then((mod) => ({ default: mod.MemberCircleBoards })));

const POLL_MS = 60 * 1000;

/** The newest shared check-in on the board, as one short line. */
export function latestCheckIn(members = []) {
  let best = null;
  members.forEach((member) => {
    (member.intentions || []).forEach((item) => {
      const at = Date.parse(item.started_at || '') || 0;
      if (!best || at > best.at) best = { at, member, item };
    });
  });
  if (!best) return '';
  const name = firstName(best.member.name) || 'Someone';
  const what = best.item.intention_shared !== false && best.item.intention ? `“${String(best.item.intention).trim()}”` : `Sprint ${best.item.ordinal || 1}`;
  const result = best.item.result === 'done' ? 'finished' : best.item.result ? 'checked in on' : 'started';
  return `Latest: ${name} ${result} ${what}`;
}

/** Is the member in any Circle? Either source saying yes wins. */
export const inAnyCircle = (boards, me) => (Array.isArray(boards?.circles) && boards.circles.length > 0) || Boolean(me?.circle);

/**
 * One line on Today: who in the Circle is sprinting now, the latest check-in
 * and an Invite button. Tapping it expands the full Circle in place.
 */
export default function CircleStrip({ expanded = false, onToggle, isPro = true, passAvailable = false }) {
  const roomPreview = useRoomTaskSelection();
  const { data: me } = usePolledJson('/api/circle-layer/me', { intervalMs: POLL_MS });
  const [boards, setBoards] = useState(null);
  const [inviteStatus, setInviteStatus] = useState('');
  useEffect(() => {
    let cancelled = false;
    authFetch('/api/circle-layer/boards')
      .then((data) => { if (!cancelled) setBoards(data || { circles: [] }); })
      .catch(() => { if (!cancelled) setBoards({ circles: [] }); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!inviteStatus) return undefined;
    const timer = window.setTimeout(() => setInviteStatus(''), 2500);
    return () => window.clearTimeout(timer);
  }, [inviteStatus]);

  const circle = normalizeCircle(me);
  const members = circle?.members || [];
  const member = inAnyCircle(boards, me);
  // Wait for the board list so a member is never told they have no Circle.
  const known = boards !== null;
  const latest = latestCheckIn(members);

  const invite = async () => {
    if (!member) { onToggle?.(); return; }
    try {
      const data = await authFetch('/api/circle-layer/invite', { method: 'POST' });
      const result = await shareInvite({ title: 'Join my Circle on UpSprint', text: `Sprint with me. Join my Circle: ${data.url}` });
      if (result === 'copied') setInviteStatus('Link copied');
      else if (result === 'failed') setInviteStatus('Couldn’t share. Try again.');
    } catch {
      setInviteStatus('Couldn’t make an invite. Try again.');
    }
  };

  if (!known) return null;
  return (
    <>
      {roomPreview?.enabled && <Suspense fallback={null}><YourPeopleSection onInvite={invite} /></Suspense>}
      <NowSprintingStrip
        circleMembers={members}
        freePlan={!isPro}
        passAvailable={passAvailable}
        alwaysShow
        emptyHeadline={member ? 'Your Circle' : 'Find your Circle'}
        summary={member ? (latest || 'No check-ins yet today') : 'A small group that sprints together.'}
        onOpen={onToggle}
        expanded={expanded}
        controlsId="today-panel-circle"
        testId="today-circle-strip"
        actions={(
          <button type="button" onClick={invite} className="min-h-11 rounded-full border border-[var(--ink)] px-4 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)]" data-testid="today-circle-invite">
            <span role="status">{inviteStatus || (member ? 'Invite' : 'Join')}</span>
          </button>
        )}
      />
      {expanded && (
        <InPlacePanel id="circle" title="Circle" onClose={onToggle}>
          <Suspense fallback={<div className="h-24 animate-pulse rounded-2xl bg-[var(--section-tint)]" />}>
            <MemberCircleBoards />
          </Suspense>
        </InPlacePanel>
      )}
    </>
  );
}
