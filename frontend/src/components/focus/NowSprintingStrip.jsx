import React from 'react';
import {
  busiestJoinableRoom,
  focusingCircleMembers,
  normalizeRooms,
  stripFaces,
  totalSprinting,
  usePolledJson,
} from './todayPublic';

const POLL_MS = 60 * 1000;
const MAX_CIRCLE_LINES = 2;

const defaultGo = (path) => window.location.assign(path);

function Face({ name, picture }) {
  return (
    <span
      title={name}
      className="-ml-2 inline-flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border-2 border-[var(--surface)] bg-[var(--border-light)] text-xs font-semibold text-[var(--ink)] first:ml-0"
    >
      {picture
        ? <img src={picture} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
        : name.charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * "Sprinting now" strip for Today: who is in a live Room right now, which
 * Circle members are focusing (and on what, when they share it), and one
 * button to join the busiest open Room. Renders nothing when nobody is in.
 *
 * Props:
 *  - circleMembers: members from /api/circle-layer/me (already normalized), or [].
 *  - freePlan: member is on the Free plan.
 *  - passAvailable: Free plan member still has this week's free Room pass.
 *  - go: navigation function (defaults to window.location.assign).
 */
/*
 * Optional (one-screen Today Circle strip; defaults keep the original strip):
 *  - alwaysShow + emptyHeadline: keep the strip with a quiet headline when nobody is in.
 *  - summary: one extra line, e.g. the latest Circle check-in.
 *  - actions: extra buttons (e.g. Invite) beside Join.
 *  - onOpen/expanded/controlsId: the text area becomes a disclosure button.
 *  - hideJoin, testId.
 */
export default function NowSprintingStrip({
  circleMembers = [], freePlan = false, passAvailable = false, go = defaultGo,
  alwaysShow = false, emptyHeadline = '', summary = null, actions = null,
  onOpen = null, expanded = false, controlsId, hideJoin = false, testId = 'now-sprinting-strip',
}) {
  const { data } = usePolledJson('/api/live-rooms', { intervalMs: POLL_MS });
  const rooms = normalizeRooms(data);
  const total = totalSprinting(rooms);
  const circleFocusing = focusingCircleMembers(Array.isArray(circleMembers) ? circleMembers : []);
  const faces = stripFaces(rooms, circleFocusing);
  const room = busiestJoinableRoom(rooms);

  const nobody = total <= 0 && circleFocusing.length === 0;
  if (nobody && !alwaysShow) return null;

  const lines = circleFocusing.filter((member) => member.intention).slice(0, MAX_CIRCLE_LINES);
  const headline = nobody ? emptyHeadline : total > 0
    ? `${total} ${total === 1 ? 'person' : 'people'} sprinting now`
    : `${circleFocusing.length} from your Circle sprinting now`;
  const canUseRoom = !freePlan || passAvailable;

  const join = () => {
    if (!room) return;
    go(canUseRoom ? `/coworking?room=${encodeURIComponent(room.key)}` : '/pick-plan');
  };

  const body = (
    <>
      {faces.length > 0 && (
        <div className="flex shrink-0 items-center" aria-hidden="true">
          {faces.map((face) => <Face key={face.key} name={face.name} picture={face.picture} />)}
        </div>
      )}
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
          {!nobody && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-app-action" aria-hidden="true" />}
          <span data-testid="now-sprinting-total">{headline}</span>
        </p>
        {faces.length > 0 && (
          <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
            {faces.map((face) => face.name).join(', ')}
          </p>
        )}
        {lines.map((member) => (
          <p key={member.id} className="mt-0.5 truncate text-xs text-[var(--text-secondary)]" data-testid="now-sprinting-circle-line">
            {member.name} · {member.intention}
          </p>
        ))}
        {summary && <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]" data-testid="now-sprinting-summary">{summary}</p>}
      </div>
    </>
  );

  return (
    <div
      className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3"
      data-testid={testId}
      aria-live="polite"
    >
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-expanded={expanded} aria-controls={controlsId}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action"
          data-testid={`${testId}-open`}>
          {body}
        </button>
      ) : <div className="flex min-w-0 items-center gap-3">{body}</div>}
      {(actions || (room && !hideJoin)) && (
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {room && !hideJoin && (
            <button
              type="button"
              onClick={join}
              data-testid="now-sprinting-join"
              className={`shrink-0 rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action ${onOpen ? 'min-h-11' : ''}`}
            >
              {canUseRoom ? 'Join them' : 'Join them · Pro'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
