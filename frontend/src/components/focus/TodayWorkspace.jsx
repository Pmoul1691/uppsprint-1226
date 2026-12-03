import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTimerTick } from '@/context/TimerContext';
import { useRoomTaskSelection } from '@/context/RoomTaskSelectionContext';
import UltradianDial from '../UltradianDial';
import TodayCommitments, { orderOpenCommitments } from './TodayCommitments';
import { todayCandidates } from './whatsNext';
import TodaySprintSavedCard from './TodaySprintSavedCard';
import { CircleAlert, Repeat2 } from 'lucide-react';
import { useSiteBrand } from '@/context/SiteBrandContext';
import { SPRINT_LENGTHS, readSprintLength, saveSprintLength, TODAY_LOAD_EVENT, takeTodayLoad } from '@/lib/featureFlags';
import { DayStrip, InlineError, Stage1Button, Stage1Input, StatusPill } from '@/components/shared/Stage1Components';
import OutreachToday from '@/components/outreach/OutreachToday';
import PersonalProgress from '@/components/today/PersonalProgress';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const todayKey = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const nextWeekdayDate = (weekday) => {
  const date = new Date();
  const days = (weekday - date.getDay() + 7) % 7 || 7;
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export const parseRepeatSuffix = (input, chosen = 'none') => {
  const text = String(input || '').trim();
  const patterns = [
    [/\s+(?:every\s+day|daily)$/i, 'daily'],
    [/\s+(?:weekdays|every\s+weekday)$/i, 'weekdays'],
    [/\s+weekly$/i, 'weekly'],
    [/\s+(?:monthly|every\s+month)$/i, 'monthly'],
  ];
  for (const [pattern, recurrence] of patterns) {
    if (pattern.test(text)) return { title: text.replace(pattern, '').trim(), recurrence, scheduledDate: todayKey() };
  }
  const weekday = text.match(/\s+every\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i);
  if (weekday) {
    const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(weekday[1].toLowerCase());
    return { title: text.replace(weekday[0], '').trim(), recurrence: 'weekly', scheduledDate: nextWeekdayDate(day) };
  }
  return { title: text, recurrence: chosen, scheduledDate: todayKey() };
};

const statusName = (activeTask, timerPhase, isTimerRunning) => {
  if (!activeTask) return 'Ready';
  if (!isTimerRunning) return 'Paused';
  return timerPhase === 'recovery' ? 'Recovering' : 'Focusing';
};

// Browsers report a dropped connection as a TypeError with their own wording.
export const isNetworkError = (error) => Boolean(error) && (
  error.name === 'TypeError' || /failed to fetch|networkerror|load failed|network request failed/i.test(String(error.message || ''))
);

export default function TodayWorkspace({
  user,
  commitments = [],
  googleTasks = [],
  activeTask,
  timerPhase,
  isTimerRunning,
  selectedDuration = 75,
  selectedBreak = 15,
  dailySprintCount = 0,
  dailyPlan: dailyPlanProp,
  dailySession = null,
  dailyFlowLoading = false,
  dailyFlowError = '',
  dailyResultSaving = false,
  onRecordDailyResult,
  onSaveDailyPlan,
  dailyScope = 'public',
  onStartSprint,
  onPause,
  onResume,
  onFinish,
  onSkipBreak,
  onDiscard,
  onMarkCommitmentDone,
  onSwitchCommitment,
  onAddCommitment,
  onCommitmentsChange,
  onOpenDetailedAdd,
  allowance,
  allowanceLoading,
  allowanceError,
  onOpenGoogleTasks,
  googleSync = {},
  onSyncGoogleTasks,
  onReconnectGoogle,
  isPro,
  onOpenRooms,
  onOpenProfile,
  isDarkMode = false,
  // One-screen Today (feature flag one_screen_today). Off keeps today's card.
  oneScreen = false,
  roomsNow = null,
  withOthersAvailable = false,
  // One-screen Today Phase 2: inline "Sprint saved" card.
  savedSprint = null,
  onCloseSavedSprint,
  sprintSaveError = null,
  isSavingSprint = false,
  sprintSaveConfirmed = false,
  onRetrySprintSave,
  // One-screen Today Phase 3: one-line Progress row under the plan bar.
  progressRow = null,
  progressPanel = null,
  // A partner workspace's own colour for the focus arc (Fulton Grace blue).
  workspaceColor = null,
  outreachNotesOpen = false,
  onCloseOutreachNotes,
  onOpenOutreachNotes,
}) {
  const { timeRemaining } = useTimerTick();
  const siteBrand = useSiteBrand();
  const labels = useMemo(() => ({
    saveTo: `Save to ${siteBrand.displayName}`,
    chip: 'This workspace',
    tasks: `${siteBrand.displayName} Commitments`,
  }), [siteBrand.displayName]);
  const [planned, setPlanned] = useState(2);
  const [loadedDailyPlan, setLoadedDailyPlan] = useState(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [planError, setPlanError] = useState('');
  const [quickValue, setQuickValue] = useState('');
  const [repeatChoice, setRepeatChoice] = useState('none');
  const [repeatMenuOpen, setRepeatMenuOpen] = useState(false);
  const roomSelection = useRoomTaskSelection();
  const [localSelectedId, setLocalSelectedId] = useState(activeTask?.id || '');
  const selectedId = roomSelection?.enabled && roomSelection.task?.id
    ? String(roomSelection.task.id) : localSelectedId;
  const setSelectedId = (value) => {
    const id = typeof value === 'function' ? value(selectedId) : value;
    setLocalSelectedId(id);
    if (roomSelection?.enabled) {
      roomSelection.choose(todayCandidates(commitments, googleTasks)
        .find((item) => String(item.id) === String(id))
        || (String(activeTask?.id) === String(id) ? activeTask : null), { publishToRoom: true });
    }
  };
  const [filter, setFilter] = useState('all');
  const googleAvailable = Boolean((googleSync.connected ?? googleSync.enabled) && !googleSync.needsReconnect);
  const defaultDestination = googleAvailable ? 'google' : 'upsprint';
  const [destinationOverride, setDestinationOverride] = useState(null);
  const destination = destinationOverride || defaultDestination;
  const [saveNotice, setSaveNotice] = useState('');
  const [nextSaveNotice, setNextSaveNotice] = useState('');
  const [adding, setAdding] = useState(false);
  const addingRef = useRef(false);
  const [quickError, setQuickError] = useState('');
  const [profileNudge, setProfileNudge] = useState(false);
  const dailyPlan = dailyPlanProp ?? loadedDailyPlan;
  const completedSprints = Number(dailyPlan?.completed_count ?? dailySprintCount) || 0;
  const currentOrdinal = Number(dailySession?.ordinal) || completedSprints + 1;
  const quickInputRef = useRef(null);
  const userKey = String(user?.user_id || user?.id || '');
  useEffect(() => { setDestinationOverride(null); setSaveNotice(''); setNextSaveNotice(''); }, [userKey, googleAvailable]);
  const [sprintLength, setSprintLength] = useState(() => readSprintLength(userKey));
  const [nextInputOpen, setNextInputOpen] = useState(false);
  const [nextValue, setNextValue] = useState('');
  const [nextError, setNextError] = useState('');
  const [withOthers, setWithOthers] = useState(false);
  const [outreachCommitmentNoteCounts, setOutreachCommitmentNoteCounts] = useState({});
  const [outreachEnabled, setOutreachEnabled] = useState(false);
  const [outreachCallContact, setOutreachCallContact] = useState(null);
  const [outreachCallStarting, setOutreachCallStarting] = useState(false);
  const callBlockNextRef = useRef(null);
  const registerCallBlockNext = useCallback((callback) => {
    callBlockNextRef.current = callback;
  }, []);
  const nextInputRef = useRef(null);
  useEffect(() => { setSprintLength(readSprintLength(userKey)); }, [userKey]);
  const chooseLength = (minutes) => {
    setSprintLength(minutes);
    saveSprintLength(userKey, minutes);
  };

  useEffect(() => {
    if (dailyPlanProp !== undefined) return undefined;
    const token = localStorage.getItem('ultradia-token');
    if (!token) return undefined;
    let cancelled = false;
    fetch(`${API_URL}/api/sprint-days/today?scope=${encodeURIComponent(dailyScope)}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (!cancelled && data) {
          setLoadedDailyPlan(data);
          if (data.count) setPlanned(Math.min(4, Number(data.count) || 2));
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [dailyPlanProp, dailyScope, user?.user_id, user?.id]);

  useEffect(() => {
    if (activeTask?.id) setSelectedId(String(activeTask.id));
  }, [activeTask?.id]);

  useEffect(() => {
    if (dailyPlanProp?.count) setPlanned(Math.min(4, Number(dailyPlanProp.count) || 2));
  }, [dailyPlanProp?.count]);

  useEffect(() => {
    const token = localStorage.getItem('ultradia-token');
    const userId = String(user?.user_id || user?.id || '');
    if (!token || !userId || completedSprints < 1) return undefined;
    const dismissedKey = `upsprint-profile-nudge-dismissed:${userId}`;
    if (localStorage.getItem(dismissedKey)) return undefined;
    let cancelled = false;
    fetch(`${API_URL}/api/profile/completion`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        const fields = data?.fields || {};
        if (!cancelled && data && data.complete === false) setProfileNudge(true);
        else if (!cancelled && data && !data.complete) {
          setProfileNudge(!fields.first_name || !fields.last_name || !fields.occupation || !fields.timezone);
        }
      }).catch(() => {});
    return () => { cancelled = true; };
  }, [completedSprints, user?.user_id, user?.id]);

  // When the chosen Commitment is finished, the next open one moves up. During
  // a Sprint on that Commitment, the Sprint carries on with the next one.
  const nextOpenCommitment = useMemo(() => orderOpenCommitments(commitments)[0] || null, [commitments]);
  const switchRef = useRef(onSwitchCommitment);
  switchRef.current = onSwitchCommitment;
  useEffect(() => {
    if (!selectedId || isSavingSprint || sprintSaveError) return;
    const current = commitments.find((item) => String(item.id) === String(selectedId));
    if (!current?.completed) return;
    const next = nextOpenCommitment;
    setSelectedId(next ? String(next.id) : '');
    if (next && activeTask && String(activeTask.id) === String(current.id)) switchRef.current?.(next);
  }, [activeTask, commitments, nextOpenCommitment, selectedId, isSavingSprint, sprintSaveError]);

  const candidates = useMemo(() => todayCandidates(commitments, oneScreen ? googleTasks : []), [commitments, googleTasks, oneScreen]);
  const selectedCommitment = useMemo(() => candidates.find((item) => String(item.id) === String(selectedId)), [candidates, selectedId]);
  const idleMinutes = oneScreen ? sprintLength : Number(selectedDuration || 75);
  const remaining = activeTask ? Number(timeRemaining) : idleMinutes * 60;
  const status = statusName(activeTask, timerPhase, isTimerRunning);
  const isRecovery = activeTask && timerPhase === 'recovery';
  // An upcoming choice is presentation only. Never switch the active/frozen
  // Sprint while choosing what to start after recovery.
  const title = (oneScreen && (!activeTask || isRecovery) ? selectedCommitment?.title : null)
    || activeTask?.title || selectedCommitment?.title;
  const isCallBlockTask = Boolean(activeTask?.title?.startsWith('Call block · '));
  const outreachCallBlockActive = outreachEnabled && (isCallBlockTask || outreachCallStarting);
  const workDisplayTitle = outreachCallBlockActive && outreachCallContact?.name
    ? `${outreachCallContact.name}${outreachCallContact.company ? ` · ${outreachCallContact.company}` : ''}`
    : title;
  useEffect(() => {
    if (isCallBlockTask) setOutreachCallStarting(false);
    if (!activeTask && !outreachCallStarting) setOutreachCallContact(null);
  }, [activeTask, isCallBlockTask, outreachCallStarting]);
  const openCommitments = commitments.filter((item) => !item.completed);
  const upNext = oneScreen && isRecovery && selectedCommitment && String(selectedCommitment.id) !== String(activeTask?.id)
    ? selectedCommitment : null;
  // "Just ended" lasts from the moment a Sprint ends in this tab until the
  // member picks what's next. A Sprint finished earlier today doesn't count,
  // so an idle card always leads with Start.
  const [justEnded, setJustEnded] = useState(false);
  const hadTaskRef = useRef(Boolean(activeTask));
  useEffect(() => {
    if (activeTask) setJustEnded(false);
    else if (hadTaskRef.current) setJustEnded(true);
    hadTaskRef.current = Boolean(activeTask);
  }, [activeTask]);
  const completionPending = isSavingSprint || Boolean(sprintSaveError);
  const finishLabel = isSavingSprint
    ? (sprintSaveConfirmed ? 'Saving Commitment…' : 'Saving Sprint…')
    : sprintSaveError ? (sprintSaveConfirmed ? 'Retry Commitment done' : 'Retry saving') : 'Finish Sprint';
  const finishAction = sprintSaveError ? onRetrySprintSave : onFinish;
  const showSaved = Boolean(oneScreen && savedSprint && !activeTask);
  const nextIsPrimary = !showSaved && Boolean(isRecovery || (!activeTask && justEnded));

  // Requests from elsewhere ("Start a Sprint on this") load into the timer.
  useEffect(() => {
    if (!oneScreen) return undefined;
    const load = (payload) => {
      if (!payload || activeTask) return;
      const match = commitments.find((item) => !item.completed && (
        (payload.id && String(item.id) === String(payload.id)) || (payload.title && item.title === payload.title)));
      if (match) setSelectedId(String(match.id));
      else if (payload.title) setQuickValue(payload.title);
    };
    load(takeTodayLoad());
    const onLoad = (event) => { takeTodayLoad(); load(event.detail); };
    window.addEventListener(TODAY_LOAD_EVENT, onLoad);
    return () => window.removeEventListener(TODAY_LOAD_EVENT, onLoad);
  }, [oneScreen, activeTask, commitments]);

  // What's next: walk the ranked open Commitments one tap at a time. When none
  // are left, the button turns into a one-line input.
  const showNext = () => {
    setNextError('');
    if (outreachCallBlockActive && callBlockNextRef.current) {
      setNextInputOpen(false);
      callBlockNextRef.current?.();
      return;
    }
    const ranked = orderOpenCommitments(candidates).filter((item) =>
      String(item.id) !== String(activeTask?.id || '')
      && !(item.googleTaskId && activeTask?.googleTaskId
        && String(item.googleTaskId) === String(activeTask.googleTaskId)));
    const index = ranked.findIndex((item) => String(item.id) === String(selectedId));
    const next = ranked.length ? ranked[(index + 1) % ranked.length] : null;
    if (next) {
      setSelectedId(String(next.id));
      setNextInputOpen(false);
      if (!activeTask) setJustEnded(false);
      return;
    }
    setNextInputOpen(true);
    requestAnimationFrame(() => nextInputRef.current?.focus());
  };
  const addNext = async (event) => {
    event.preventDefault();
    const text = nextValue.trim();
    if (!text || addingRef.current) return;
    if (limitReached) {
      setNextError('You’ve reached today’s Commitment limit. Upgrade to add more.');
      return;
    }
    addingRef.current = true;
    setAdding(true);
    setNextSaveNotice('');
    setNextError('');
    try {
      const created = await onAddCommitment?.(text, 'none', todayKey(), defaultDestination);
      setNextSaveNotice(created?.googleSaveNotice || (!googleAvailable ? 'Saved here; Google Tasks unavailable' : ''));
      if (created?.id) setSelectedId(String(created.id));
      if (!activeTask) setJustEnded(false);
      setNextValue('');
      setNextInputOpen(false);
    } catch (error) {
      setNextError(error?.message || 'Could not add that Commitment. Try again.');
    } finally {
      addingRef.current = false;
      setAdding(false);
    }
  };

  const savePlan = async (value) => {
    const previous = planned;
    setPlanned(value);
    setPlanError('');
    setSavingPlan(true);
    try {
      let data;
      if (onSaveDailyPlan) {
        data = await onSaveDailyPlan(value);
      } else {
        const token = localStorage.getItem('ultradia-token');
        const response = await fetch(`${API_URL}/api/sprint-days/plan`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ count: value }),
        });
        data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.detail || 'Your Sprint plan could not be saved. Try again.');
      }
      if (data) setLoadedDailyPlan((current) => ({ ...(current || {}), ...data }));
    } catch (error) {
      setPlanned(previous);
      setPlanError(error.message || 'Your Sprint plan could not be saved. Try again.');
    } finally {
      setSavingPlan(false);
    }
  };

  const limitReached = Boolean(allowance)
    && allowance.is_pro !== true
    && allowance.limit !== null
    && typeof allowance.remaining === 'number'
    && allowance.remaining <= 0;

  const addLines = async (raw, chosen = repeatChoice) => {
    const lines = String(raw || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length || addingRef.current) return;
    if (limitReached) {
      setQuickError('You’ve reached today’s Commitment limit. Upgrade to add more.');
      return;
    }
    setQuickError('');
    setSaveNotice('');
    addingRef.current = true;
    setAdding(true);
    let firstCreated = null;
    let savedCount = 0;
    for (const line of lines) {
      const parsed = parseRepeatSuffix(line, chosen);
      if (!parsed.title) continue;
      try {
        const created = await onAddCommitment?.(parsed.title, parsed.recurrence, parsed.scheduledDate, savedCount ? defaultDestination : destination);
        savedCount += 1;
        if (created?.googleSaveNotice || (!googleAvailable && !destinationOverride)) {
          setSaveNotice(created?.googleSaveNotice || 'Saved here; Google Tasks unavailable');
        }
        if (created && !firstCreated) firstCreated = created;
      } catch (error) {
        setQuickError(error?.message || 'Could not add that Commitment. Try again.');
        break;
      }
    }
    setQuickValue((current) => current === raw ? lines.slice(savedCount).join('\n') : current);
    addingRef.current = false;
    setAdding(false);
    if (savedCount) setDestinationOverride(null);
    setRepeatChoice('none');
    setRepeatMenuOpen(false);
    if (oneScreen ? (!activeTask && firstCreated?.id) : (!selectedId && firstCreated?.id)) setSelectedId(String(firstCreated.id));
    requestAnimationFrame(() => quickInputRef.current?.focus());
  };

  // 2-click rule: with a task typed, picking a repeat option adds it right away.
  const chooseRepeat = async (value) => {
    setRepeatChoice(value);
    setRepeatMenuOpen(false);
    if (quickValue.trim() && !allowanceLoading) await addLines(quickValue, value);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    await addLines(quickValue);
  };

  const handlePaste = async (event) => {
    const pasted = event.clipboardData?.getData('text') || '';
    if (!pasted.includes('\n')) return;
    event.preventDefault();
    await addLines(pasted);
  };

  const [startOffline, setStartOffline] = useState(false);
  const beginSprint = async () => {
    if (activeTask || dailyFlowLoading) return;
    setStartOffline(false);
    try {
      if (oneScreen) await onStartSprint?.(selectedCommitment || null, { focusMinutes: sprintLength, withOthers: withOthersAvailable && withOthers });
      else await onStartSprint?.(selectedCommitment || null);
    } catch (startError) {
      // The parent keeps the daily-session error visible on Today. One-screen
      // Today swaps the browser's raw network error for plain words.
      if (oneScreen && isNetworkError(startError)) setStartOffline(true);
    }
  };

  const startOutreachCallBlock = useCallback(async ({ contact, count, minutes }) => {
    if (!onStartSprint) return;
    setNextInputOpen(false);
    setOutreachCallContact(contact);
    setOutreachCallStarting(true);
    try {
      await onStartSprint({ title: `Call block · ${count} contacts` }, { focusMinutes: minutes });
    } catch (error) {
      setOutreachCallStarting(false);
      setOutreachCallContact(null);
      throw error;
    }
  }, [onStartSprint]);

  const statusTone = status === 'Focusing' ? 'action' : status === 'Recovering' ? 'recovery' : 'neutral';
  const recurrenceNames = { none: 'Once', daily: 'Every day', weekdays: 'Weekdays', weekly: 'Weekly', monthly: 'Monthly' };

  const whatsNextControl = nextInputOpen ? (
                <form onSubmit={addNext} data-testid="today-whats-next-form">
                  <label className="sr-only" htmlFor="today-whats-next-input">What's next?</label>
                  <Stage1Input
                    ref={nextInputRef}
                    id="today-whats-next-input"
                    value={nextValue}
                    onChange={(event) => setNextValue(event.target.value)}
                    onKeyDown={(event) => { if (event.key === 'Escape') setNextInputOpen(false); }}
                    placeholder="What's next? Type a task and press Enter"
                    className="min-h-12 rounded-full px-5 text-sm"
                    data-testid="today-whats-next-input"
                  />
                  {nextError && <InlineError className="mt-2">{nextError}</InlineError>}
                </form>
              ) : (
                <>
                <button type="button" onClick={showNext}
                  style={oneScreen ? {
                    // Intentional host-brand exception, scoped to this button.
                    '--app-action': '#AE4F56',
                    '--app-action-rgb': '174 79 86',
                    '--app-action-hover': '#8F4148',
                    '--app-action-hover-rgb': '143 65 72',
                    '--app-on-action': '#FFFFFF',
                  } : undefined}
                  className={`min-h-12 w-full rounded-full px-5 py-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action ${oneScreen || nextIsPrimary ? 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover' : 'border border-[var(--border-light)] text-[var(--ink)] hover:border-[var(--ink)]'} ${oneScreen ? 'active:bg-[#78373D]' : ''}`} data-testid="today-whats-next">
                  What's next
                </button>
                {nextSaveNotice && <p role="status" aria-live="polite" className="mt-2 text-sm text-[var(--ink-2)]" data-testid="today-next-save-notice">{nextSaveNotice}</p>}
                </>
              );

  return (
    <div className={`grid min-w-0 grid-cols-1 gap-5 ${oneScreen ? 'lg:grid-cols-[minmax(0,43fr)_minmax(0,57fr)] lg:items-start' : ''}`} data-testid="today-workspace">
      <div className={oneScreen ? 'lg:col-span-2' : ''}>
        <PersonalProgress user={user} onViewResults={(period) => {
          window.dispatchEvent(new CustomEvent('upsprint-open-personal-results', { detail: { period } }));
        }} />
      </div>
      <aside className="min-w-0" aria-label="Sprint timer">
        <section className={`min-w-0 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4 sm:p-5 ${activeTask ? 'shadow-md' : ''}`} data-testid="today-timer-panel">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">Today</p>
              <h1 className="mt-1 font-display text-[28px] font-semibold leading-[34px] tracking-[-0.03em] text-[var(--ink)]" data-testid="today-sprint-count">
                Sprint {Math.min(planned, currentOrdinal)} of {planned}
              </h1>
            </div>
            <StatusPill tone={statusTone} data-testid="today-timer-status">{status}</StatusPill>
          </div>

          <div className="mt-2">
          <div className="flex items-center justify-center">
            <UltradianDial
              remaining={remaining}
              phase={isRecovery ? 'recovery' : 'execution'}
              executeMin={activeTask ? (selectedDuration || 75) : idleMinutes}
              recoverMin={selectedBreak || 15}
              dialClassName="h-[144px] w-[144px] max-w-full sm:h-[184px] sm:w-[184px]"
              label={(oneScreen || outreachCallBlockActive) && workDisplayTitle
                ? (workDisplayTitle.length > 48 ? `${workDisplayTitle.slice(0, 47)}…` : workDisplayTitle)
                : !activeTask ? 'Ready when you are' : isRecovery ? 'Recovery' : 'Focus'}
              showLegend={false}
              dark={isDarkMode}
              countdownTestId="today-timer-countdown"
              {...(workspaceColor ? { execColor: workspaceColor } : {})}
            />
          </div>
          </div>

          <div className="mt-5">
            <DayStrip count={planned} completed={completedSprints} active={activeTask ? currentOrdinal : 0} testIdPrefix="today-day-sprint" />
            <details className="mt-2">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm text-[var(--ink-2)]">
                Plan {planned} {planned === 1 ? 'Sprint' : 'Sprints'} today
              </summary>
              <div className="grid grid-cols-4 gap-2" role="group" aria-label="Plan Sprints today">
                {[1, 2, 3, 4].map((number) => <button key={number} type="button"
                  data-testid={`today-plan-sprint-${number}`}
                  aria-label={`Plan ${number} ${number === 1 ? 'Sprint' : 'Sprints'} today`}
                  aria-pressed={planned === number} disabled={savingPlan}
                  onClick={() => savePlan(number)}
                  className="min-h-11 rounded-full border border-[var(--line)] text-sm font-medium text-[var(--ink)] aria-pressed:border-[var(--ink)] disabled:opacity-50">
                  {number}
                </button>)}
              </div>
            </details>
          </div>
          {planError && <InlineError className="mt-2">{planError}</InlineError>}
          {oneScreen && (startOffline || isNetworkError(dailyFlowError ? { message: dailyFlowError } : null)) && !activeTask ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--section-tint)] px-3 py-2" role="alert" data-testid="today-start-offline">
              <CircleAlert size={16} strokeWidth={1.5} className="shrink-0 text-[var(--error)]" aria-hidden="true" />
              <p className="min-w-0 flex-1 text-sm text-[var(--status-error)]">Couldn't start the Sprint. Check your connection and try again.</p>
              <button type="button" onClick={beginSprint} disabled={dailyFlowLoading} className="min-h-11 rounded-full border border-[var(--ink)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-50" data-testid="today-start-retry">Try again</button>
            </div>
          ) : dailyFlowError && <InlineError className="mt-2" data-testid="daily-sprint-error">{dailyFlowError}</InlineError>}

          <p aria-live="polite" aria-atomic="true" className="mt-2 min-h-6 text-base text-[var(--text-secondary)]" data-testid="today-working-on">
            Working on: <span className="font-medium text-[var(--ink)]">{workDisplayTitle || 'Pick a Commitment, or just start'}</span>
          </p>
          {roomSelection?.enabled && roomSelection.metadataError && (
            <p className="mt-2 text-sm text-[var(--ink-2)]" role="alert" data-testid="today-room-task-sync-error">{roomSelection.metadataError}</p>
          )}
          {upNext && (
            <p className="mt-1 text-sm text-[var(--text-secondary)]" data-testid="today-up-next">
              Up next: <span className="font-medium text-[var(--ink)]">{upNext.title}</span>
            </p>
          )}

          {oneScreen ? (
            <div className="mt-3 space-y-3" data-testid="today-one-screen-controls">
              {showSaved && (
                <TodaySprintSavedCard
                  saved={savedSprint}
                  sprintLength={sprintLength}
                  dailySession={dailySession}
                  resultSaving={dailyResultSaving}
                  onRecordResult={onRecordDailyResult}
                  onStartNext={beginSprint}
                  startDisabled={dailyFlowLoading}
                  whatsNext={whatsNextControl}
                  onClose={onCloseSavedSprint}
                />
              )}
              {activeTask && sprintSaveError && (
                <div className="rounded-xl border border-[var(--status-error)]/30 p-3" role="alert" data-testid="today-sprint-save-error">
                  <CircleAlert size={16} strokeWidth={1.5} className="mb-2 text-[var(--error)]" aria-hidden="true" />
                  <p className="text-sm text-[var(--status-error)]">{sprintSaveError}</p>
                  <button type="button" onClick={onRetrySprintSave} disabled={isSavingSprint} className="mt-2 min-h-11 rounded-full border border-[var(--line)] px-4 py-2 text-sm font-semibold text-[var(--ink)]" data-testid="today-sprint-save-retry">Try again</button>
                </div>
              )}
              {activeTask && isSavingSprint && <p role="status" className="text-sm text-[var(--ink-2)]">Your timer is paused while the save finishes.</p>}
              {!activeTask && !showSaved && (
                <div className="flex gap-2" role="group" aria-label="Sprint length">
                  {SPRINT_LENGTHS.map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      aria-pressed={sprintLength === minutes}
                      aria-label={`${minutes} minute Sprint, then 15 minutes of recovery`}
                      onClick={() => chooseLength(minutes)}
                      className={`min-h-11 flex-1 rounded-full border text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action ${sprintLength === minutes ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]' : 'border-[var(--border-light)] text-[var(--ink)] hover:border-[var(--ink)]'}`}
                      data-testid={`today-length-${minutes}`}
                    >
                      {minutes}m
                    </button>
                  ))}
                </div>
              )}
              {showSaved ? null : !activeTask ? (
                <>
                  <Stage1Button type="button" variant={nextIsPrimary ? 'secondary' : 'primary'} onClick={beginSprint} disabled={dailyFlowLoading} className="min-h-12 w-full px-5 py-3" data-testid="today-start-sprint">
                    {dailyFlowLoading ? 'Loading Today…' : `Start ${sprintLength}-minute Sprint`}
                  </Stage1Button>
                  {withOthersAvailable && (
                    <label className="flex min-h-11 items-center justify-center gap-2 text-sm text-[var(--text-secondary)]" data-testid="today-with-others">
                      <input type="checkbox" checked={withOthers} onChange={(event) => setWithOthers(event.target.checked)} className="h-4 w-4 accent-[var(--app-action)]" data-testid="today-with-others-toggle" />
                      With others
                    </label>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={isTimerRunning ? onPause : onResume} disabled={completionPending} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-50" data-testid="today-pause-resume">
                    {isTimerRunning ? 'Pause' : 'Resume'}
                  </button>
                  {isRecovery ? (
                    <button type="button" onClick={onSkipBreak} disabled={completionPending} className="min-h-11 flex-1 rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)]" data-testid="today-skip-break">Skip break</button>
                  ) : (
                    <button type="button" onClick={finishAction} disabled={isSavingSprint} aria-busy={isSavingSprint} aria-describedby="today-finish-description" className="min-h-11 flex-1 rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50" data-testid="today-finish-sprint">{finishLabel}</button>
                  )}
                </div>
              )}
              {activeTask && !isRecovery && <p id="today-finish-description" className="text-sm text-[var(--ink-3)]">{sprintSaveConfirmed ? 'Your focused time is saved. Retry marking this Commitment complete.' : 'Save your focused time without changing your Commitments.'}</p>}
              {!showSaved && (!activeTask || isRecovery || outreachCallBlockActive) && whatsNextControl}
            </div>
          ) : (
          <div className="mt-5 flex flex-wrap gap-2">
            {!activeTask ? (
              <button type="button" onClick={beginSprint} disabled={dailyFlowLoading} className="min-h-12 flex-1 rounded-full bg-app-action px-5 py-3 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:cursor-not-allowed disabled:opacity-50" data-testid="today-start-sprint">
                {dailyFlowLoading ? 'Loading Today…' : 'Start Sprint'}
              </button>
            ) : (
              <>
                <button type="button" onClick={isTimerRunning ? onPause : onResume} disabled={completionPending} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)]" data-testid="today-pause-resume">
                  {isTimerRunning ? 'Pause' : 'Resume'}
                </button>
                {isRecovery ? (
                  <button type="button" onClick={onSkipBreak} disabled={completionPending} className="min-h-11 flex-1 rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)]" data-testid="today-skip-break">Skip break</button>
                ) : (
                  <button type="button" onClick={finishAction} disabled={isSavingSprint} aria-busy={isSavingSprint} className="min-h-11 flex-1 rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)]" data-testid="today-finish-sprint">{finishLabel}</button>
                )}
              </>
            )}
            <button type="button" onClick={onOpenRooms} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)]" data-testid="today-join-room">Join a Room</button>
          </div>
          )}
          {!oneScreen && outreachCallBlockActive && whatsNextControl}

          {!activeTask && !showSaved && dailySession?.focus_completed_at && !dailySession.result && (
            <div className="mt-4 rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)] p-3" data-testid="daily-sprint-result">
              <p className="text-sm font-semibold text-[var(--ink)]">How did that go?</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">{dailySession.intention}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={dailyResultSaving} onClick={() => onRecordDailyResult?.('done')} className="min-h-10 rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50" data-testid="daily-sprint-result-done">Done</button>
                <button type="button" disabled={dailyResultSaving} onClick={() => onRecordDailyResult?.('not_done')} className="min-h-10 rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-50" data-testid="daily-sprint-result-not-done">Not done</button>
              </div>
            </div>
          )}

          {activeTask && (
            <details className="mt-4 border-t border-[var(--border-light)] pt-3" data-testid="today-sprint-options">
              <summary className="cursor-pointer text-sm font-medium text-[var(--text-secondary)]">Sprint options</summary>
              <div className="mt-3 flex flex-wrap gap-2">
                <select aria-label="Switch Commitment" disabled={completionPending} value={selectedId || ''} onChange={(event) => {
                  const next = openCommitments.find((item) => String(item.id) === event.target.value);
                  if (next) { setSelectedId(String(next.id)); onSwitchCommitment?.(next); }
                }} className="max-w-full rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)]">
                  <option value="">Switch Commitment</option>
                  {openCommitments.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
                {activeTask.id && <div><button type="button" disabled={completionPending} onClick={() => onMarkCommitmentDone?.(activeTask)} className="min-h-11 rounded-full border border-[var(--border-light)] px-3 py-2 text-sm text-[var(--ink)] disabled:opacity-50">Commitment done</button><p className="mt-1 text-sm text-[var(--ink-3)]">Complete this Commitment. Keep the Sprint running.</p></div>}
                <button type="button" onClick={onDiscard} disabled={completionPending} className="min-h-11 rounded-full border border-[var(--border-light)] px-3 py-2 text-sm text-[var(--text-secondary)] disabled:opacity-50">Discard Sprint</button>
              </div>
            </details>
          )}
        </section>
      </aside>

      <section className="min-w-0 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4 sm:p-6" aria-label="Today's Commitments" data-testid="today-commitments-panel">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-light)] pb-3">
          <h2 className="font-display text-xl font-semibold text-[var(--ink)]">Commitments</h2>
          <div className="flex shrink-0 gap-1 rounded-full border border-[var(--border-light)] p-1" role="group" aria-label="Filter Commitments">
            {[['all', 'All'], ['upsprint', labels.chip], ['google', 'Google Tasks']].map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`min-h-11 min-w-11 rounded-full px-2.5 py-1 text-xs font-medium ${filter === value ? 'bg-[var(--ink)] text-[var(--surface)]' : 'text-[var(--text-secondary)]'}`}>{label}</button>)}
          </div>
        </div>

        <form onSubmit={handleSubmit} className={`flex flex-col gap-2 sm:flex-row ${googleAvailable ? 'sm:flex-wrap' : ''}`} data-testid="today-quick-add-form">
          <label className="sr-only" htmlFor="today-quick-add">Add a Commitment</label>
          <textarea
            ref={quickInputRef}
            id="today-quick-add"
            rows={1}
            value={quickValue}
            onChange={(event) => setQuickValue(event.target.value)}
            onPaste={handlePaste}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); handleSubmit(event); } }}
            placeholder="Add a Commitment and press Enter"
            className={`min-h-12 min-w-0 flex-1 resize-y rounded-md border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--ink)] outline-none placeholder:text-[var(--text-light)] focus:border-app-action focus:ring-2 focus:ring-[var(--app-action-dim)] ${googleAvailable ? 'sm:basis-full' : ''}`}
            data-testid="today-quick-add-input"
          />
          {googleAvailable && (
            <select value={destination} onChange={(event) => setDestinationOverride(event.target.value)} aria-label="Save new Commitment to" className="min-h-12 min-w-0 max-w-full rounded-md border border-[var(--border-light)] bg-[var(--surface)] px-3 text-base text-[var(--ink)] sm:flex-1" data-testid="today-save-destination">
              <option value="upsprint">{labels.saveTo}</option>
              <option value="google">Google Tasks · {googleSync.listNames?.[0] || 'My Tasks'}</option>
            </select>
          )}
          <div className="relative">
            <button type="button" aria-expanded={repeatMenuOpen} onClick={() => setRepeatMenuOpen((open) => !open)} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--ink)] sm:w-auto" data-testid="today-repeat-choice"><Repeat2 size={16} strokeWidth={1.5} aria-hidden="true" />{recurrenceNames[repeatChoice] || 'Once'}</button>
            {repeatMenuOpen && <div className="absolute right-0 top-14 z-10 min-w-44 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-1 shadow-lg">
              {Object.entries(recurrenceNames).map(([value, label]) => <button key={value} type="button" aria-pressed={repeatChoice === value} onClick={() => chooseRepeat(value)} className="block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm text-[var(--ink)] hover:bg-[var(--section-tint)]">{value === 'none' ? 'Doesn’t repeat' : label}</button>)}
            </div>}
          </div>
          <Stage1Button variant="secondary" type="submit" disabled={adding || !quickValue.trim() || limitReached || allowanceLoading} className="min-h-12 px-5" data-testid="today-quick-add-submit">{adding ? 'Saving…' : 'Add'}</Stage1Button>
        </form>
        {allowanceError && <InlineError className="mt-2">Your Commitment limit could not be checked. Try again before adding.</InlineError>}
        {limitReached && <p className="mt-2 text-sm text-[var(--text-secondary)]" data-testid="today-allowance-message">You’ve reached today’s Commitment limit. Upgrade to add more.</p>}
        {quickError && <InlineError className="mt-2">{quickError}</InlineError>}
        {saveNotice && <p role="status" aria-live="polite" className="text-sm text-[var(--ink-2)]" data-testid="today-save-notice">{saveNotice}</p>}
        <button type="button" onClick={onOpenDetailedAdd} className="mt-2 inline-flex min-h-11 items-center text-xs font-medium text-[var(--text-secondary)] underline underline-offset-4" data-testid="today-detailed-add">Add Commitment details</button>

        <TodayCommitments
          commitments={commitments}
          initialVisibleCount={100}
          activeTask={activeTask}
          apiUrl={API_URL}
          token={localStorage.getItem('ultradia-token') || ''}
          setCommitments={onCommitmentsChange}
          onAddCommitment={onOpenDetailedAdd}
          selectedCommitmentId={selectedId}
          onFocusOnThis={(commitment) => setSelectedId(String(commitment.id))}
          onSelectRow={oneScreen && !activeTask ? (commitment) => { setSelectedId(String(commitment.id)); setJustEnded(false); } : undefined}
          filter={filter}
          googleListNames={googleSync.listById || {}}
          showHeader={false}
          showAddButton={false}
          allowance={allowance}
          noteCounts={outreachCommitmentNoteCounts}
        />
        {profileNudge && <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-light)] px-3 py-3 text-sm" data-testid="today-profile-nudge">
          <p className="text-[var(--text-secondary)]">Add a little more about yourself when you’re ready.</p>
          <div className="flex shrink-0 items-center gap-3"><button type="button" onClick={onOpenProfile} className="font-semibold text-app-action underline underline-offset-2">Profile</button><button type="button" aria-label="Dismiss profile reminder" onClick={() => { setProfileNudge(false); localStorage.setItem(`upsprint-profile-nudge-dismissed:${user?.user_id || user?.id}`, '1'); }} className="text-[var(--text-secondary)]">Dismiss</button></div>
        </div>}
      </section>
      <div className="col-span-full min-w-0 space-y-5 empty:hidden" data-testid="today-secondary-content">
        {oneScreen && roomsNow}
        {oneScreen && progressRow}
        {oneScreen && progressPanel}
        <div>
          {googleSync.enabled || googleAvailable ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] px-4 py-3 text-sm" data-testid="google-tasks-connected">
              <p className="min-w-0 text-[var(--text-secondary)]"><span className="font-semibold text-[var(--ink)]">{googleSync.needsReconnect ? 'Google Tasks' : 'Google Tasks connected'}</span>{googleSync.listNames?.length ? ` · ${googleSync.listNames.join(', ')}` : ''}{!googleSync.enabled ? '' : googleSync.lastSyncedLabel === 'not yet' ? ' · not synced yet' : ` · synced ${googleSync.lastSyncedLabel || 'just now'}`}</p>
              {googleSync.needsReconnect ? (
                <button type="button" onClick={onReconnectGoogle || onOpenGoogleTasks} className="min-h-11 shrink-0 font-semibold text-app-action underline underline-offset-2" data-testid="google-tasks-reconnect">Reconnect Google</button>
              ) : (
                googleSync.enabled ? <button type="button" onClick={onSyncGoogleTasks} disabled={googleSync.syncing} className="min-h-11 shrink-0 font-semibold text-app-action underline underline-offset-2 disabled:opacity-60" data-testid="google-tasks-sync-now">{googleSync.syncing ? 'Syncing…' : 'Sync now'}</button> : <span className="text-sm text-[var(--ink-2)]">New Commitments save to Google Tasks.</span>
              )}
              {(googleSync.notice || googleSync.needsReconnect) && (
                <p role="status" aria-live="polite" className={`basis-full text-sm ${googleSync.notice?.tone === 'ok' ? 'text-[#28784a]' : 'text-[var(--status-error)]'}`} data-testid="google-tasks-sync-notice">
                  {googleSync.notice?.text || 'Your Google sign-in expired.'}
                  {(googleSync.notice?.reconnect || (!googleSync.notice && googleSync.needsReconnect)) && ' Reconnect Google to keep your tasks in sync.'}
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] px-4 py-4 sm:flex-row sm:items-center sm:justify-between" data-testid="google-tasks-card">
              <div>
                <h2 className="font-semibold text-[var(--ink)]">Bring in your Google Tasks</h2>
                <p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">They show up next to your {labels.tasks} and stay in sync both ways.</p>
                {!isPro && <p className="mt-1 text-xs text-[var(--text-secondary)]">Google Tasks sync is included with Pro.</p>}
              </div>
              <Stage1Button variant="secondary" type="button" onClick={isPro ? onOpenGoogleTasks : () => { window.location.assign('/pick-plan'); }} className="shrink-0 px-4 py-2">
                {isPro ? 'Connect Google Tasks' : 'Upgrade to connect'}
              </Stage1Button>
            </div>
          )}
        </div>
        <OutreachToday
          user={user}
          commitments={commitments}
          activeTask={activeTask}
          onStartCallBlock={startOutreachCallBlock}
          callBlockActive={outreachCallBlockActive}
          onContactSelected={setOutreachCallContact}
          onRegisterCallBlockNext={registerCallBlockNext}
          notesOpen={outreachNotesOpen}
          onCloseNotes={onCloseOutreachNotes}
          onOpenNotes={onOpenOutreachNotes}
          onCountsChange={setOutreachCommitmentNoteCounts}
          onFeatureDecision={setOutreachEnabled}
        />
      </div>
    </div>
  );
}

