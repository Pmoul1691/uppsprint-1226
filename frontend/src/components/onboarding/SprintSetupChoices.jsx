import { useEffect, useRef, useState } from 'react';
import { stableIdempotencyKey } from '@/lib/idempotency';
import { readSprintPreferences, saveSprintPreferences } from './sprintPreferences';
import { rankCommitments } from '../focus/whatsNext';
import { FOCUS_MINUTES } from '@/utils/constants';
import { unlockSprintAudio } from '@/lib/sprintChimes';

const API_URL = process.env.REACT_APP_BACKEND_URL;
const ACTION = 'var(--app-action)';
const DURATIONS = [FOCUS_MINUTES];

const SprintSetupChoices = ({
  userId,
  initialTaskName = '',
  initialCommitmentId = null,
  initialRoomChoice = null,
  commitments = [],
  isFirstSprint = false,
  onLaunch,
  onStartSolo,
  onCreateInviteRoom,
  onJoinRoom,
  setupHeading,
  setupBefore,
  setupFooter,
  testIds,
}) => {
  const resolvedSetupHeading = setupHeading || (isFirstSprint ? 'Choose your first Commitment' : 'Pick a Commitment');
  const openCommitments = rankCommitments(commitments.filter(item => item.id));
  const initialSavedCommitment = openCommitments.find(
    (commitment) => String(commitment.id) === String(initialCommitmentId)
  ) || (!initialCommitmentId && !initialTaskName ? openCommitments[0] : null);
  const suppliedTaskName = String(initialTaskName || '').trim();
  const initialNameIsSaved = initialSavedCommitment
    && (!suppliedTaskName || suppliedTaskName === initialSavedCommitment.title);
  const [taskName, setTaskName] = useState(() => (
    suppliedTaskName || (initialNameIsSaved ? initialSavedCommitment.title : '')
  ).trim());
  const [commitmentId, setCommitmentId] = useState(initialSavedCommitment?.id || initialCommitmentId);
  const [showNewCommitment, setShowNewCommitment] = useState(() => (
    openCommitments.length === 0 || (!!suppliedTaskName && !initialNameIsSaved) || (!!initialCommitmentId && !initialSavedCommitment)
  ));
  const [preferences] = useState(() => readSprintPreferences(userId));
  const [duration, setDuration] = useState(FOCUS_MINUTES);
  const [workMode, setWorkMode] = useState(
    ['alone', 'invite', 'community'].includes(initialRoomChoice) ? initialRoomChoice : preferences.workMode
  );
  const [liveRoom, setLiveRoom] = useState(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const launchOperationRef = useRef(null);
  const privateLaunchRef = useRef(false);
  const selectedSavedCommitment = openCommitments.find(
    (commitment) => String(commitment.id) === String(commitmentId) && commitment.title === taskName
  );

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/live-rooms/peek`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const rooms = Array.isArray(data.rooms) ? data.rooms : [];
        const busiest = rooms
          .filter((room) => Number(room.occupancy) > 0)
          .sort((a, b) => Number(b.occupancy || 0) - Number(a.occupancy || 0))[0];
        if (busiest && Number(data.total_live) > 0) {
          setLiveRoom({ count: Number(data.total_live), key: busiest.key || null });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const launchPrivate = async () => {
    if (privateLaunchRef.current) return;
    privateLaunchRef.current = true;
    setInviteBusy(true);
    setInviteError('');
    try {
      if (onStartSolo) {
        await onStartSolo({ title: taskName.trim(), commitmentId,
          operationId: stableIdempotencyKey(launchOperationRef, { title: taskName.trim() }) });
      } else localStorage.setItem('ultradia-autostart-sprint', JSON.stringify({
        title: taskName.trim(),
        ...(commitmentId ? { commitmentId } : {}),
        duration,
        commitmentKey: stableIdempotencyKey(launchOperationRef, { title: taskName.trim() }),
        ts: Date.now(),
      }));
    } catch (error) {
      privateLaunchRef.current = false;
      setInviteBusy(false);
      setInviteError(error?.message || 'We could not carry your Commitment into the Sprint. Please try again.');
      return;
    }
    saveSprintPreferences(userId, { duration, workMode: 'alone' });
    onLaunch();
  };

  const createInviteRoom = async () => {
    if (inviteBusy || !onCreateInviteRoom) return;
    setInviteBusy(true);
    setInviteError('');
    try {
      await onCreateInviteRoom({ title: taskName.trim(), duration, ...(commitmentId ? { commitmentId } : {}) });
      saveSprintPreferences(userId, { duration, workMode: 'invite' });
    } catch (error) {
      setInviteError(error?.message || 'We could not create the shared Sprint yet. Please try again.');
      setInviteBusy(false);
    }
  };

  const joinCommunity = () => {
    try {
      localStorage.setItem('upsprint-room-commitment-intent', JSON.stringify({
        title: taskName.trim(),
        ...(commitmentId ? { commitmentId } : {}),
        ts: Date.now(),
      }));
    } catch { /* The room remains joinable if storage is unavailable. */ }
    saveSprintPreferences(userId, { duration, workMode: 'community' });
    onJoinRoom(liveRoom?.key || null);
  };

  const startSelectedSprint = () => {
    if (!taskName.trim() || inviteBusy) return;
    unlockSprintAudio();
    if (workMode === 'invite') return createInviteRoom();
    if (workMode === 'community') return joinCommunity();
    launchPrivate();
  };

  const option = (mode, label, description, testId) => (
    <button
      type="button"
      data-testid={testId}
      onClick={() => setWorkMode(mode)}
      disabled={inviteBusy}
      aria-pressed={workMode === mode}
      className="flex w-full items-start gap-3 rounded-2xl border px-4 py-4 text-left transition-colors hover:bg-[var(--section-tint)] disabled:cursor-wait disabled:opacity-60"
      style={workMode === mode
        ? { borderColor: ACTION, backgroundColor: 'var(--app-action-dim)' }
        : { borderColor: 'var(--border-light)', backgroundColor: 'var(--surface)' }}
    >
      <span aria-hidden="true" className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border" style={{ borderColor: workMode === mode ? ACTION : 'var(--border-light)' }}>
        {workMode === mode && <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: ACTION }} />}
      </span>
      <span
        className="block font-semibold text-[var(--ink)]"
        data-testid={testId === testIds.alone ? testIds.aloneLabel : testId === testIds.community && liveRoom ? testIds.joinRoom : undefined}
      >
        {label}
        <span className="mt-1 block text-sm font-normal leading-5 text-[var(--text-secondary)]">{description}</span>
      </span>
    </button>
  );

  return (
    <>
        {setupBefore}
        <p className="mb-3 text-center text-xs font-semibold uppercase tracking-[.12em] text-app-action">Start a Sprint</p>
        <h1 className="mb-3 text-center text-3xl font-bold text-[var(--ink)]">{resolvedSetupHeading}</h1>
        <p className="mb-2 text-center leading-6 text-[var(--text-secondary)]">What will you work on?</p>
        <p className="mb-6 text-center text-sm text-[var(--text-secondary)]">A Sprint is time set aside to focus.</p>
        {openCommitments.length > 0 && (
          <fieldset className="mb-5">
            <legend className="mb-2 text-sm font-semibold text-[var(--ink)]">Your open Commitments</legend>
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-[var(--border-light)] p-2" data-testid="sprint-commitment-picker">
              {openCommitments.map((commitment) => (
                <label key={commitment.id} className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-3 text-sm text-[var(--ink)] hover:bg-[var(--section-tint)]">
                  <input
                    type="radio"
                    name={`${testIds.input}-saved`}
                    checked={String(commitmentId) === String(commitment.id)}
                    onChange={() => {
                      setCommitmentId(commitment.id);
                      setTaskName(commitment.title || '');
                      setShowNewCommitment(false);
                    }}
                    className="mt-0.5 accent-[var(--app-action)]"
                  />
                  <span className="break-words">{commitment.title}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {openCommitments.length > 0 && !showNewCommitment && !selectedSavedCommitment && (
          <p className="mb-4 rounded-xl bg-[var(--section-tint)] px-4 py-3 text-sm text-[var(--text-secondary)]">
            Choose an open Commitment or add a new one.
          </p>
        )}
        {openCommitments.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setShowNewCommitment((visible) => !visible);
              setCommitmentId(null);
              setTaskName('');
            }}
            aria-expanded={showNewCommitment}
            data-testid="sprint-add-new-commitment"
            className="mb-4 rounded-lg text-sm font-semibold text-app-action underline decoration-app-action/40 underline-offset-4 hover:decoration-app-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4"
          >
            {showNewCommitment ? 'Choose an open Commitment' : 'Add a new Commitment'}
          </button>
        )}
        {showNewCommitment && (
          <>
            <label htmlFor={testIds.input} className="mb-2 block text-sm font-semibold text-[var(--ink)]">
              {openCommitments.length ? 'New Commitment' : 'Name a Commitment'}
            </label>
            <input
              id={testIds.input}
              autoFocus
              value={taskName}
              onChange={(event) => { setTaskName(event.target.value); setCommitmentId(null); }}
              maxLength={140}
              placeholder="Write the next concrete Commitment"
              data-testid={testIds.input}
              className="w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 text-[var(--ink)] outline-none focus:border-[var(--app-action)] focus:ring-4 focus:ring-[var(--app-action-dim)]"
            />
          </>
        )}
        {selectedSavedCommitment && (
          <p className="mb-4 rounded-xl bg-[var(--section-tint)] px-4 py-3 text-sm font-medium text-[var(--ink)]" data-testid="sprint-selected-commitment">
            Selected: {selectedSavedCommitment.title}
          </p>
        )}
        {!selectedSavedCommitment && (taskName.trim() ? (
          <div data-testid="sprint-setup-next-step" className="mb-6 mt-3 rounded-xl bg-[var(--section-tint)] px-4 py-3">
            <p className="text-sm font-semibold text-[var(--ink)]">Commitment for this Sprint</p>
            <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">“{taskName.trim()}” will carry into your Sprint.</p>
          </div>
        ) : <p className="mb-6 mt-2 text-xs leading-5 text-[var(--text-secondary)]">
          {isFirstSprint
            ? 'Your Commitment will follow you into your first Sprint.'
            : 'Your Commitment will be ready when you start a Sprint.'}
        </p>)}
        <details className="mb-6" data-testid="sprint-length-options">
          <summary className="w-fit cursor-pointer rounded-lg py-2 text-sm font-semibold text-[var(--text-secondary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
            Change length · {duration} min
          </summary>
          <p className="mb-2 mt-3 text-sm font-semibold text-[var(--ink)]">Choose a length</p>
          <div className="grid grid-cols-3 gap-2">
          {DURATIONS.map((minutes) => (
            <button
              type="button"
              key={minutes}
              onClick={() => setDuration(minutes)}
              aria-pressed={duration === minutes}
              data-testid={testIds.duration(minutes)}
              className="rounded-xl border px-2 py-2.5 text-sm font-medium"
              style={duration === minutes
                ? { backgroundColor: 'var(--app-action-dim)', borderColor: ACTION, color: ACTION }
                : { borderColor: 'var(--border-light)', color: 'var(--text-secondary)' }}
            >
              {minutes} min
            </button>
          ))}
          </div>
        </details>
        <fieldset className="mb-5">
          <legend className="mb-2 text-sm font-semibold text-[var(--ink)]">How would you like to work?</legend>
          <div className="grid gap-2">
        {option('alone', 'On my own', 'A private Sprint, just for you.', testIds.alone)}
        {option(
          'community',
          'Join a Room',
          liveRoom
            ? `${liveRoom.count} live ${liveRoom.count === 1 ? 'room' : 'rooms'} available. Join a Room Sprint.`
            : 'Work alongside others. Choose a Room when you start.',
          testIds.community
        )}
        {option(
          'invite',
          'Invite others',
          inviteBusy ? 'Creating your shared Sprint room…' : 'Create a shared Sprint room, then invite people to join.',
          testIds.invite
        )}
          </div>
        </fieldset>
        {inviteError && <p className="mb-4 rounded-xl bg-[var(--section-tint)] p-3 text-sm text-[var(--status-error)]" role="alert" data-testid={testIds.inviteError}>{inviteError}</p>}
        <button
          type="button"
          disabled={!taskName.trim() || inviteBusy}
          onClick={startSelectedSprint}
          data-testid={testIds.start}
          aria-busy={inviteBusy ? 'true' : undefined}
          className="w-full rounded-xl py-3.5 font-semibold text-white disabled:cursor-not-allowed disabled:bg-[var(--border-light)]"
          style={taskName.trim() && !inviteBusy ? { backgroundColor: ACTION } : undefined}
        >
          {inviteBusy ? 'Creating your shared Sprint…' : 'Start a Sprint'}
        </button>
        {setupFooter}
    </>
  );
};

export default SprintSetupChoices;