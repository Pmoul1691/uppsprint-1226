import React, { useCallback, useEffect, useRef, useState } from 'react';
import analytics from '@/utils/analytics';
import { useTimer } from '@/context/TimerContext';
import UltradianDial from '../UltradianDial';
import { InlineError, Stage1Button } from '@/components/shared/Stage1Components';
import PopupCloseButton from '../PopupCloseButton';
import { getSprintsPerDay, setSprintsPerDay } from './sprintConstants';
import { queryClient } from '@/lib/queryClient';
import {
  DAILY_ENTRY_COUNT_OPTIONS,
  bindPendingDailyEntryToRoom,
  canShowDailyEntry,
  clearPendingDailyEntry,
  markDailyEntrySeen,
  markDailyEntrySkipped,
  readPendingDailyEntry,
  savePendingDailyEntry,
} from './dailyEntryFlow';
import {
  buildRoomIcs,
  hasChosenShare,
  icsFileName,
  icsHref,
  normalizeCircle,
  recordShareChoice,
  saveSharePreference,
  usePolledJson,
} from './todayPublic';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const SESSION_KEY = 'upsprint-stage1-session';
const OPERATION_KEY = 'upsprint-stage1-operation';
const LEGACY_COUNT_OPTIONS = [1, 2, 3, 4, 5, 6];
const JOIN_GRACE_MS = 5 * 60 * 1000;

const tokenHeaders = (json = false) => {
  const token = localStorage.getItem('ultradia-token');
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
};

const errorMessage = async (response) => {
  const body = await response.json().catch(() => ({}));
  return body.detail || `Request failed (${response.status}). Try again.`;
};

const localSession = () => {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
};

const saveLocalSession = (session) => {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* API remains authoritative. */ }
};

const joinPath = (path) => {
  if (!path) return null;
  try {
    const url = new URL(path, window.location.origin);
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return path; }
};

export const buildSoloAutostartHandoff = (session, title) => ({
  title,
  ...(session?.commitment_id ? { commitmentId: String(session.commitment_id) } : {}),
  commitmentKey: String(session?.id || ''),
  duration: 75,
  ...(session?.focus_duration_min === 5 ? { preview_test: true } : {}),
  ts: Date.now(),
});

const countdown = (value, now) => {
  if (!value) return null;
  const seconds = Math.max(0, Math.ceil((new Date(value).getTime() - now) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
};

export function Stage1Today({
  user,
  commitments = [],
  workspace = null,
  onOpenCommitments,
  onWorkChanged,
  onResultPromptChange,
  roomActions = null,
  navigate = () => {},
  activeRoom = false,
  dailyFlowAllowed = true,
  dailyRoomTarget = null,
  onOpenDailyRoom = null,
}) {
  const { activeTask, timerPhase, isTimerRunning, timeRemainingRef } = useTimer();
  const userId = String(user?.user_id || user?.id || '');
  // Free plan (trial ended, no subscription): solo Sprints are free, Rooms are Pro.
  const freePlan = Boolean(user?.requires_checkout) && user?.oneday_cohort_member !== true;
  // Circle is Pro: Free plan members get 402 here, so skip the call entirely.
  const circleQuery = usePolledJson('/api/circle-layer/me', { enabled: !freePlan && Boolean(userId), intervalMs: 5000 });
  const circle = normalizeCircle(circleQuery.data);
  const [shareOverride, setShareOverride] = useState(null);
  const [shareSaving, setShareSaving] = useState(false);
  const [shareError, setShareError] = useState('');
  const [shareChosen, setShareChosen] = useState(() => hasChosenShare(userId));
  useEffect(() => {
    setShareOverride(null);
    setShareError('');
    setShareChosen(hasChosenShare(userId));
  }, [userId]);
  const shareOn = shareOverride ?? Boolean(circle?.shareIntentions);
  const showShareSwitch = !freePlan && Boolean(circle);
  const toggleShare = () => {
    if (shareSaving) return;
    const next = !shareOn;
    setShareOverride(next);
    setShareError('');
    setShareSaving(true);
    recordShareChoice(userId, next);
    setShareChosen(true);
    // Fire-and-forget: never blocks starting a Sprint.
    saveSharePreference(next)
      .then(() => { circleQuery.reload(); })
      .catch((err) => {
        setShareOverride(!next);
        setShareError(err?.message || 'Your Circle setting was not saved. Try again.');
      })
      .finally(() => setShareSaving(false));
  };
  const scope = workspace?.scope === 'oneday' || workspace?.slug === 'oneday'
    ? 'oneday'
    : workspace?.scope || workspace?.space_id || workspace?.organization_id || 'public';
  const [today, setToday] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [count, setCount] = useState(2);
  const [entryCount, setEntryCount] = useState(2);
  const [intention, setIntention] = useState('');
  const [commitmentId, setCommitmentId] = useState('');
  const [showCommitmentPicker, setShowCommitmentPicker] = useState(false);
  const [starting, setStarting] = useState(false);
  const [dailyEntryOpen, setDailyEntryOpen] = useState(false);
  const [dailyEntryStep, setDailyEntryStep] = useState('commitment');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [schedule, setSchedule] = useState(null);
  const [scheduleText, setScheduleText] = useState('');
  const [scheduleHost, setScheduleHost] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [loadedIdentity, setLoadedIdentity] = useState('');
  const [showFirstSprintGuide, setShowFirstSprintGuide] = useState(() => {
    try {
      return sessionStorage.getItem('upsprint-stage1-new-member') === '1'
        && sessionStorage.getItem('upsprint-stage1-guide-seen') !== '1';
    } catch { return false; }
  });
  const operationRef = useRef(null);
  const dailyEntryDialogRef = useRef(null);
  const dailyEntryContinueRef = useRef(null);
  const dailyEntryRoomRef = useRef(null);
  const returnFocusRef = useRef(null);
  const todayDateRef = useRef(null);
  const identity = `${userId}:${scope}`;
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const priorIdentityRef = useRef(identity);
  const [resultSavingId, setResultSavingId] = useState(null);
  const soloStateLastSent = useRef('');
  const dailyDay = today?.date || null;

  const refresh = useCallback(async () => {
    if (!userId) return;
    const requestIdentity = identity;
    setLoadError('');
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/today?scope=${encodeURIComponent(scope)}`, {
        headers: tokenHeaders(),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      if (identityRef.current !== requestIdentity) return;
      if (todayDateRef.current !== data.date) {
        if (todayDateRef.current) {
          setIntention('');
          setCommitmentId('');
          setError('');
        }
        setCount(data.count || 2);
        setEntryCount(Math.min(4, Number(data.count) || 2));
        todayDateRef.current = data.date;
      } else if (data.chosen) {
        setCount(data.count || 2);
        setEntryCount(Math.min(4, Number(data.count) || 2));
      }
      setToday(data);
      if (data.chosen && getSprintsPerDay() !== Number(data.count)) {
        setSprintsPerDay(Number(data.count) || 2);
        queryClient.invalidateQueries({ queryKey: ['execution-snapshot'] });
        queryClient.invalidateQueries({ queryKey: ['daily-sprint-choice'] });
      }
      const serverSolo = (data.sessions || []).find((item) => item.mode === 'solo' && !item.result);
      if (serverSolo) saveLocalSession({ ...serverSolo, user_id: userId });
      setLoadedIdentity(requestIdentity);
      const session = localSession();
      if (session?.user_id && String(session.user_id) !== userId) {
        localStorage.removeItem(SESSION_KEY);
      } else if (session?.id && !(data.sessions || []).some((item) => String(item.id) === String(session.id))) {
        // The local handoff is only a bridge through the hard navigation.
        if (session.status === 'finished' || session.result) localStorage.removeItem(SESSION_KEY);
      }
    } catch (err) {
      if (identityRef.current !== requestIdentity) return;
      setLoadError(err.message || 'Today could not be loaded.');
    } finally {
      if (identityRef.current === requestIdentity) setLoading(false);
    }
  }, [identity, scope, userId]);

  useEffect(() => {
    setLoading(true);
    setLoadError('');
    setToday(null);
    setLoadedIdentity('');
    setCount(2);
    setEntryCount(2);
    setIntention('');
    setCommitmentId('');
    setShowCommitmentPicker(false);
    setStarting(false);
    setResultSavingId(null);
    setSchedule(null);
    setScheduleText('');
    setScheduleHost('');
    setScheduleSaving(false);
    todayDateRef.current = null;
    if (priorIdentityRef.current !== identity) {
      operationRef.current = null;
      try {
        const storedOperation = JSON.parse(localStorage.getItem(OPERATION_KEY) || 'null');
        if (storedOperation?.userId !== userId || storedOperation?.scope !== scope) {
          localStorage.removeItem(OPERATION_KEY);
        }
      } catch { localStorage.removeItem(OPERATION_KEY); }
    }
    priorIdentityRef.current = identity;
    refresh();
  }, [identity, refresh, scope, userId]);
  useEffect(() => {
    const onCommitment = (event) => {
      const item = event.detail;
      if (!item) return;
      setCommitmentId(item.id ? String(item.id) : '');
      setIntention(String(item.title || '').trim());
      window.setTimeout(() => {
        const input = document.querySelector('[data-testid="daily-entry-intention"]')
          || document.querySelector('[data-testid="stage1-intention"]');
        input?.scrollIntoView?.({ block: 'center' });
        input?.focus();
      }, 0);
    };
    window.addEventListener('upsprint:stage1-commitment', onCommitment);
    return () => window.removeEventListener('upsprint:stage1-commitment', onCommitment);
  }, []);
  useEffect(() => {
    const onSavedSprint = () => {
      setShowFirstSprintGuide(false);
      try { sessionStorage.removeItem('upsprint-stage1-new-member'); } catch (_) {}
    };
    window.addEventListener('ultradia-sprint-completed', onSavedSprint);
    return () => window.removeEventListener('ultradia-sprint-completed', onSavedSprint);
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    let polls = 0;
    const poll = () => {
      if (document.hidden || polls >= 960) return;
      polls += 1;
      refresh();
    };
    const interval = window.setInterval(poll, 30000);
    const onVisible = () => { if (!document.hidden) refresh(); };
    const onSprintDayUpdated = () => refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('upsprint:sprint-day-updated', onSprintDayUpdated);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('upsprint:sprint-day-updated', onSprintDayUpdated);
    };
  }, [refresh]);

  // Server state is authoritative across devices. The local timer is only the
  // source of the live phase/remaining values sent to the backend.
  const serverSoloSession = (today?.sessions || []).find((item) => item.mode === 'solo' && !item.result);
  useEffect(() => {
    if (!activeTask) return undefined;
    const solo = serverSoloSession || localSession();
    if (!solo?.id || solo.mode !== 'solo' || String(solo.user_id || userId) !== userId) return undefined;
    const sendState = async (force = false) => {
      const latestSession = localSession() || solo;
      const remaining = Math.max(0, Math.floor(Number(timeRemainingRef?.current) || 0));
      const phase = timerPhase === 'recovery'
        ? (latestSession.focus_completed_at && !isTimerRunning && remaining === 0 ? 'ended' : 'recovery')
        : 'focus';
      const payload = {
        phase,
        paused: !isTimerRunning,
        remaining_seconds: remaining,
      };
      const signature = `${solo.id}:${JSON.stringify(payload)}`;
      if (signature === soloStateLastSent.current && !force) return;
      soloStateLastSent.current = signature;
      try {
        const response = await fetch(`${API_URL}/api/sprint-days/${encodeURIComponent(solo.id)}/solo-state`, {
          method: 'POST', headers: tokenHeaders(true), credentials: 'include', body: JSON.stringify(payload),
        });
        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          const serverSession = data.session || (data.id ? data : null);
          if (serverSession?.id) saveLocalSession({ ...latestSession, ...serverSession, user_id: userId });
        }
      } catch (_) { /* Best effort; GET remains authoritative on refresh. */ }
    };
    sendState();
    const interval = window.setInterval(() => sendState(true), 15000);
    return () => window.clearInterval(interval);
  }, [activeTask, isTimerRunning, serverSoloSession?.id, timerPhase, timeRemainingRef, userId]);

  const sessions = today?.sessions || [];
  const unresolved = sessions.find((session) => !session.result && session.status !== 'finished')
    || sessions.find((session) => !session.result);
  const doneSessions = sessions.filter((session) => session.result);
  const completedCount = new Set(doneSessions.map((session) => Number(session.ordinal)).filter(Number.isFinite)).size;
  const nextOrdinal = unresolved?.ordinal || completedCount + 1;
  const allDone = Boolean(today?.chosen) && !unresolved && completedCount >= count;
  const launchReady = !unresolved && !allDone && nextOrdinal <= count && !activeTask;
  const entryCanStart = !unresolved && !activeTask && completedCount < entryCount;
  const selectedCommitment = commitments.find((item) => String(item.id) === String(commitmentId));
  const actualIntention = (intention || selectedCommitment?.title || '').trim();
  const isRoomSession = (session) => ['community', 'room'].includes(session?.mode);
  const focusEnded = (session) => {
    if (session?.mode === 'solo') return Boolean(session.focus_completed_at);
    const end = session?.focus_ends_at ? new Date(session.focus_ends_at).getTime() : 0;
    return end > 0 && now >= end;
  };
  const resultDue = loadedIdentity === identity && Boolean(unresolved && focusEnded(unresolved));
  useEffect(() => {
    onResultPromptChange?.(resultDue);
    return () => onResultPromptChange?.(false);
  }, [onResultPromptChange, resultDue]);
  const currentRoom = unresolved?.room || (unresolved?.room_id ? today?.next_room : null) || today?.next_room;
  const dismissDailyEntry = useCallback(() => {
    if (dailyDay) markDailyEntrySkipped(userId, dailyDay);
    setDailyEntryOpen(false);
  }, [dailyDay, userId]);

  // The old daily-entry takeover is intentionally no longer automatic. The
  // member's plan is selected inline on Today instead of blocking sign-in.
  useEffect(() => {
    setDailyEntryOpen(false);
  }, [identity]);

  useEffect(() => {
    if (!dailyEntryOpen) return undefined;
    const focusFrame = window.requestAnimationFrame(() => {
      const target = dailyEntryStep === 'room' ? dailyEntryRoomRef.current : dailyEntryDialogRef.current?.querySelector('[data-testid="daily-entry-count-1"]');
      target?.focus?.();
    });
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismissDailyEntry();
        return;
      }
      if (event.key === 'Tab' && dailyEntryDialogRef.current) {
        const focusable = [...dailyEntryDialogRef.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]')]
          .filter((element) => element.getAttribute('aria-hidden') !== 'true');
        if (!focusable.length) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [dailyEntryOpen, dailyEntryStep, dismissDailyEntry]);

  useEffect(() => {
    if (dailyEntryOpen) return;
    const target = returnFocusRef.current;
    if (target && document.contains(target)) target.focus?.();
    returnFocusRef.current = null;
  }, [dailyEntryOpen]);

  useEffect(() => {
    if (activeTask || activeRoom || !dailyFlowAllowed) setDailyEntryOpen(false);
  }, [activeRoom, activeTask, dailyFlowAllowed]);

  const persistDailyPlan = async (selectedCount, requestIdentity) => {
    if (today?.chosen && Number(today.count) === Number(selectedCount)) return today;
    const response = await fetch(`${API_URL}/api/sprint-days/plan`, {
      method: 'PUT',
      headers: tokenHeaders(true),
      body: JSON.stringify({ count: selectedCount, scope }),
    });
    if (!response.ok) throw new Error(await errorMessage(response));
    const planned = await response.json();
    if (identityRef.current !== requestIdentity) return planned;
    setToday((previous) => previous ? { ...previous, ...planned, sessions: previous.sessions || [] } : planned);
    setCount(selectedCount);
    setSprintsPerDay(selectedCount);
    queryClient.invalidateQueries({ queryKey: ['execution-snapshot'] });
    queryClient.invalidateQueries({ queryKey: ['daily-sprint-choice'] });
    return planned;
  };
  const chooseSprintCount = (selectedCount) => {
    persistDailyPlan(selectedCount, identity).catch((error) => setError(error.message || 'Your Sprint plan could not be saved.'));
  };

  const beginSprint = async (mode = 'solo', launchCount = count, planAlreadySaved = false) => {
    if ((starting && !planAlreadySaved) || !actualIntention) return;
    const requestIdentity = identity;
    setStarting(true);
    setError('');
    try {
      const operationPayloadKey = JSON.stringify({
        count: launchCount,
        intention: actualIntention,
        commitment_id: selectedCommitment?.id ? String(selectedCommitment.id) : null,
        mode,
        scope,
      });
      if (!operationRef.current || operationRef.current.payloadKey !== operationPayloadKey) {
        let operationId;
        try {
          const stored = JSON.parse(localStorage.getItem(OPERATION_KEY) || 'null');
          operationId = stored?.userId === userId && stored?.scope === scope && stored?.payloadKey === operationPayloadKey
            ? stored.operationId
            : null;
        } catch { operationId = null; }
        if (!operationId) {
          try { operationId = crypto.randomUUID(); } catch { operationId = `stage1-${userId}-${Date.now()}`; }
          try { localStorage.setItem(OPERATION_KEY, JSON.stringify({ operationId, userId, scope, payloadKey: operationPayloadKey })); } catch { /* keep the in-memory key */ }
        }
        operationRef.current = { operationId, payloadKey: operationPayloadKey };
      }
      const payload = {
        count: launchCount,
        intention: actualIntention,
        ...(selectedCommitment?.id ? { commitment_id: String(selectedCommitment.id) } : {}),
        mode,
        scope,
        operation_id: operationRef.current.operationId,
      };
      if (!planAlreadySaved) await persistDailyPlan(launchCount, requestIdentity);
      const response = await fetch(`${API_URL}/api/sprint-days/start`, {
        method: 'POST',
        headers: tokenHeaders(true),
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      if (identityRef.current !== requestIdentity) return;
      if (!data.session?.commitment_id) throw new Error('Your Commitment was not confirmed. Refresh Today before trying again.');
      markDailyEntrySeen(userId, dailyDay);
      setDailyEntryOpen(false);
      const session = { ...data.session, user_id: userId };
      saveLocalSession(session);
      // The share question is asked once: starting a Sprint with it on screen counts as a choice.
      if (showShareSwitch && !shareChosen) {
        recordShareChoice(userId, shareOn);
        setShareChosen(true);
      }
      onWorkChanged?.();
      setIntention('');
      setCommitmentId('');
      setToday((previous) => previous ? {
        ...previous,
        sessions: [...(previous.sessions || []).filter((item) => String(item.id) !== String(session.id)), session],
        next_room: data.room || previous.next_room,
      } : previous);
      if (session.mode === 'solo') {
        localStorage.setItem('ultradia-autostart-sprint', JSON.stringify(buildSoloAutostartHandoff(data.session, actualIntention)));
        try { localStorage.removeItem(OPERATION_KEY); } catch (_) {}
        operationRef.current = null;
        window.location.assign(workspace && scope !== 'oneday'
          ? `${window.location.pathname}${window.location.search}`
          : '/app');
        return;
      }
      try { localStorage.removeItem(OPERATION_KEY); } catch (_) {}
      operationRef.current = null;
      if (data.room?.join_path && (!data.room.start_at || new Date(data.room.start_at).getTime() <= Date.now() + JOIN_GRACE_MS)) {
        navigate(joinPath(data.room.join_path));
      }
    } catch (err) {
      setError(err.message || 'The Sprint could not start. Retry when ready.');
    } finally { setStarting(false); }
  };

  const beginDailyEntry = async (mode) => {
    if (starting || !actualIntention || !entryCanStart) return;
    const requestIdentity = identity;
    setStarting(true);
    setError('');
    try {
      await persistDailyPlan(entryCount, requestIdentity);
      if (identityRef.current !== requestIdentity) return;
      if (mode === 'solo') {
        await beginSprint('solo', entryCount, true);
        return;
      }
      const pendingSaved = savePendingDailyEntry({
        userId,
        serverDay: today?.date || dailyDay,
        scope,
        roomId: dailyRoomTarget || null,
        count: entryCount,
        intention: actualIntention,
        commitmentId: selectedCommitment?.id ? String(selectedCommitment.id) : null,
      });
      if (!pendingSaved) throw new Error('Your Room invitation could not be saved. Try again.');
      markDailyEntrySeen(userId, dailyDay);
      setDailyEntryOpen(false);
      const target = dailyRoomTarget
        ? { key: dailyRoomTarget, name: dailyRoomTarget === 'fulton-grace' ? 'Fulton Grace Focus' : dailyRoomTarget === 'sober-founders' ? 'Sober Founders' : 'OneDay Lounge', mode: 'freeform' }
        : null;
      if (target && onOpenDailyRoom) onOpenDailyRoom(target);
      else navigate(target ? `/coworking?room=${encodeURIComponent(target.key)}` : '/coworking');
    } catch (err) {
      setError(err.message || 'Your daily plan could not be saved. Try again.');
    } finally {
      setStarting(false);
    }
  };


  const saveResult = async (session, result) => {
    if (resultSavingId) return;
    const requestIdentity = identity;
    setResultSavingId(String(session.id));
    setError('');
    let wasFirstSprint = false;
    try { wasFirstSprint = sessionStorage.getItem('upsprint-stage1-new-member') === '1'; } catch (_) {}
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/${encodeURIComponent(session.id)}/result`, {
        method: 'POST',
        headers: tokenHeaders(true),
        body: JSON.stringify({ result }),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      if (identityRef.current !== requestIdentity) return;
      saveLocalSession({ ...data.session, user_id: userId });
      onWorkChanged?.();
      setToday((previous) => {
        if (!previous) return previous;
        const updatedSessions = (previous.sessions || []).map((item) =>
          String(item.id) === String(session.id) ? data.session : item
        );
        const completed = new Set(updatedSessions.filter((item) => item.result).map((item) => Number(item.ordinal))).size;
        return { ...previous, sessions: updatedSessions, completed_count: completed };
      });
      try { sessionStorage.removeItem('upsprint-stage1-new-member'); } catch (_) {}
      if (wasFirstSprint) {
        try { analytics.firstSprintCompleted({ source: 'today', result, mode: session.mode || '' }); } catch (_) {}
      }
      setError('');
    } catch (err) {
      setError(err.message || 'Your result could not be saved. Try again.');
    } finally {
      setResultSavingId(null);
    }
  };

  const loadSchedule = async () => {
    const requestIdentity = identity;
    setScheduleError('');
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/schedule?scope=${encodeURIComponent(scope)}`, { headers: tokenHeaders() });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      if (identityRef.current !== requestIdentity) return;
      setSchedule(data);
      setScheduleText((data.times || []).join(', '));
      setScheduleHost(data.host_user_id || '');
    } catch (err) {
      if (identityRef.current === requestIdentity) setScheduleError(err.message || 'Schedule could not be loaded.');
    }
  };

  const saveSchedule = async () => {
    const requestIdentity = identity;
    setScheduleSaving(true);
    setScheduleError('');
    try {
      const times = scheduleText.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
      const response = await fetch(`${API_URL}/api/sprint-days/schedule?scope=${encodeURIComponent(scope)}`, {
        method: 'PUT',
        headers: tokenHeaders(true),
        body: JSON.stringify({ scope, times, ...(scheduleHost ? { host_user_id: scheduleHost } : {}) }),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      if (identityRef.current === requestIdentity) setSchedule(data);
    } catch (err) {
      if (identityRef.current === requestIdentity) setScheduleError(err.message || 'Schedule could not be saved.');
    }
    finally { setScheduleSaving(false); }
  };

  if ((loading || loadedIdentity !== identity) && !activeTask) return (
    <section aria-label="Today Sprint plan" className="mx-auto mb-8 max-w-3xl rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6 sm:p-8">
      <div className="h-3 w-24 rounded-full bg-[var(--border-light)]" />
      <div className="mt-4 h-8 w-64 rounded-full bg-[var(--border-light)]" />
      <div className="mt-5 h-12 rounded-[14px] bg-[var(--border-light)]" />
    </section>
  );

  return (
    <>
    {dailyEntryOpen && dailyFlowAllowed && !activeTask && !activeRoom && (
      <div
        className="fixed inset-0 z-[120] flex items-start justify-center overflow-y-auto bg-[#171717]/45 px-3 py-8 backdrop-blur-[2px] sm:justify-end sm:px-8 sm:py-20"
        data-testid="daily-entry-backdrop"
        onMouseDown={(event) => { if (event.target === event.currentTarget) dismissDailyEntry(); }}
      >
        <section
          ref={dailyEntryDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="daily-entry-title"
          className="relative my-auto w-full max-w-[34rem] rounded-[24px] border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-xl sm:mr-[min(4vw,3rem)] sm:p-7"
          data-testid="daily-entry-popup"
        >
          <PopupCloseButton onClose={dismissDailyEntry} label="Close daily plan" data-testid="daily-entry-close" />
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-app-action">Today</p>
          <h2 id="daily-entry-title" className="mt-2 pr-10 text-2xl font-semibold tracking-[-0.025em] text-[var(--ink)]" style={{ fontFamily: 'var(--font-heading)' }}>
            {dailyEntryStep === 'commitment' ? 'How many Sprints today?' : 'Want to join a Room?'}
          </h2>
          {dailyEntryStep === 'commitment' ? (
            <>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">Choose a number and name the Commitment you’ll protect 75 minutes for.</p>
              <div className="mt-5 grid grid-cols-4 gap-2" role="group" aria-label="Sprints today">
                {DAILY_ENTRY_COUNT_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={entryCount === option}
                    data-testid={`daily-entry-count-${option}`}
                    onClick={() => setEntryCount(option)}
                    className={`min-h-12 rounded-xl border text-base font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action ${entryCount === option ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]' : 'border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]'}`}
                  >
                    {option}
                  </button>
                ))}
              </div>
              <label htmlFor="daily-entry-intention" className="mb-2 mt-5 block text-sm font-semibold text-[var(--ink)]">Your first Commitment</label>
              {showCommitmentPicker && commitments.some((item) => !item.completed && item.id) && React.createElement('select', {
                'aria-label': 'Choose an open Commitment',
                'data-testid': 'daily-entry-commitment-select',
                value: commitmentId,
                onChange: (event) => {
                  const selected = commitments.find((item) => String(item.id) === event.target.value);
                  if (!selected) return;
                  setCommitmentId(String(selected.id));
                  setIntention(selected.title || '');
                  setShowCommitmentPicker(false);
                },
                className: 'mb-2 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--ink)]',
              }, [
                React.createElement('option', { key: 'empty', value: '' }, 'Choose an open Commitment'),
                ...commitments.filter((item) => !item.completed && item.id).map((item) =>
                  React.createElement('option', { key: item.id, value: String(item.id) }, item.title)),
              ])}
              <input
                id="daily-entry-intention"
                data-testid="daily-entry-intention"
                value={intention}
                onChange={(event) => {
                  setIntention(event.target.value);
                  if (selectedCommitment && event.target.value !== selectedCommitment.title) setCommitmentId('');
                }}
                maxLength={140}
                placeholder="Name one Commitment"
                className="w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--ink)] outline-none placeholder:text-[var(--text-light)] focus:border-app-action focus:ring-4 focus:ring-[var(--app-action-dim)]"
              />
              {commitments.some((item) => !item.completed && item.id) && (
                <button
                  type="button"
                  aria-expanded={showCommitmentPicker}
                  data-testid="daily-entry-existing-commitment"
                  onClick={() => setShowCommitmentPicker((shown) => !shown)}
                  className="mt-2 rounded text-sm text-[var(--text-secondary)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action"
                >
                  {showCommitmentPicker ? 'Write a new Commitment' : 'Choose an existing Commitment'}
                </button>
              )}
              {error && <p className="mt-3 text-sm text-[var(--status-error)]" role="alert">{error}</p>}
              <div className="mt-5 flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
                <button type="button" onClick={dismissDailyEntry} className="min-h-11 px-2 text-sm font-medium text-[var(--text-secondary)] underline underline-offset-4">
                  Not now
                </button>
                <button
                  type="button"
                  ref={dailyEntryContinueRef}
                  disabled={!actualIntention || starting}
                  onClick={() => setDailyEntryStep('room')}
                  data-testid="daily-entry-continue"
                  className="min-h-12 rounded-full bg-app-action px-6 py-3 text-sm font-semibold text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Continue
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">Bring your Commitment into a Room, or start a Sprint on your own.</p>
              {error && <p className="mt-3 text-sm text-[var(--status-error)]" role="alert">{error}</p>}
              <div className="mt-6 flex flex-col items-stretch gap-3">
                <button
                  type="button"
                  ref={dailyEntryRoomRef}
                  disabled={starting || !entryCanStart}
                  onClick={() => beginDailyEntry('room')}
                  data-testid="daily-entry-submit"
                  className="min-h-12 rounded-full bg-app-action px-6 py-3 text-sm font-semibold text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {starting ? 'Saving your plan…' : dailyRoomTarget === 'fulton-grace' ? 'Join Fulton Grace Focus' : dailyRoomTarget === 'sober-founders' ? 'Join Sober Founders Room' : dailyRoomTarget === 'oneday-lounge' ? 'Join OneDay Room' : 'Join a Room'}
                </button>
                <button
                  type="button"
                  disabled={starting || !entryCanStart}
                  onClick={() => beginDailyEntry('solo')}
                  data-testid="daily-entry-start-solo"
                  className="min-h-10 self-center px-3 text-sm font-medium text-[var(--text-secondary)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action disabled:opacity-50"
                >
                  {starting ? 'Saving…' : 'Start a Sprint solo'}
                </button>
                <button
                  type="button"
                  disabled={starting}
                  onClick={() => {
                    setDailyEntryStep('commitment');
                    requestAnimationFrame(() => dailyEntryContinueRef.current?.focus());
                  }}
                  data-testid="daily-entry-back"
                  className="min-h-10 self-start px-2 text-sm font-medium text-[var(--text-secondary)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action"
                >
                  Back
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    )}
    {activeTask && roomActions}
    {(!activeTask || resultDue) && <section className="mx-auto mb-8 w-full max-w-3xl rounded-[24px] border border-[var(--border-light)] bg-[var(--surface)] p-4 sm:p-8" data-testid="stage1-today">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-app-action">Today · {today?.preview?.enabled ? 'Preview test · 5 / 15 rhythm' : '75 / 15 rhythm'}</p>
          <h2 className="mt-2.5 text-[28px] font-semibold leading-tight text-[var(--ink)]" style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.025em' }}>
            {unresolved ? `Sprint ${unresolved.ordinal}` : allDone ? 'Today’s plan, complete' : launchReady ? `Sprint ${nextOrdinal} is next` : 'Today’s Sprint plan'}
          </h2>
        </div>
        {completedCount > 0 && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#EAF5EE] px-3 py-1.5 text-xs font-semibold text-[#2F7A4A]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#2F7A4A]" aria-hidden="true" />
            {completedCount} / {count} complete
          </span>
        )}
      </div>
      {today?.chosen && !unresolved && !allDone && !activeTask && !activeRoom && (
        <div className="mt-3" data-testid="stage1-daily-count">
          <p className="mb-2 text-sm text-[var(--text-secondary)]">{count} {count === 1 ? 'Sprint' : 'Sprints'} planned today</p>
          <div className="flex max-w-xs gap-2" aria-label="Choose how many Sprints today">
            {[1, 2, 3, 4].map((option) => <button
              key={option}
              type="button"
              aria-pressed={count === option}
              disabled={!dailyFlowAllowed}
              onClick={() => chooseSprintCount(option)}
              data-testid={`stage1-plan-count-${option}`}
              className={`min-h-9 flex-1 rounded-lg border text-sm font-semibold ${count === option ? 'border-app-action bg-[var(--app-action-dim)] text-app-action' : 'border-[var(--border-light)] text-[var(--ink)]'} disabled:opacity-50`}
            >{option}</button>)}
          </div>
        </div>
      )}
      {today && !today.chosen && !unresolved && !activeTask && !activeRoom && <div className="mt-4" data-testid="stage1-daily-plan-inline">
        <p className="mb-2 text-sm font-medium text-[var(--ink)]">How many Sprints today?</p>
        <div className="flex max-w-xs gap-2">
          {[1, 2, 3, 4].map((option) => <button
            key={option}
            type="button"
            disabled={!dailyFlowAllowed}
            onClick={() => chooseSprintCount(option)}
            data-testid={`stage1-plan-count-${option}`}
            className="min-h-10 flex-1 rounded-lg border border-[var(--border-light)] text-sm font-semibold text-[var(--ink)] hover:border-app-action disabled:opacity-50"
          >{option}</button>)}
        </div>
      </div>}
      {today?.chosen && (
        <div className="mt-4">
          <div className="flex items-center gap-2" aria-label={`${completedCount} of ${count} sprints complete`}>
            {LEGACY_COUNT_OPTIONS.slice(0, count).map((item) => (
              <span key={item} className={`h-2 flex-1 rounded-full ${item <= completedCount ? 'bg-app-action' : 'bg-[var(--border-light)]'}`} />
            ))}
          </div>
          {doneSessions.length > 0 && (
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              {doneSessions.map((session) => `Sprint ${session.ordinal}: ${session.result === 'done' ? 'Done' : 'Not done'}`).join(' · ')}
            </p>
          )}
        </div>
      )}

      {(loading || loadError) && <p className="mt-3 text-sm text-[var(--status-error)]" role="alert">{loadError}</p>}
      {loadError && <button type="button" onClick={refresh} className="mt-2 text-sm font-semibold text-app-action underline">Retry loading Today</button>}

      {today && !activeTask && !unresolved && !allDone && nextOrdinal <= count && (
        <div className="mt-3">
          <div className="mb-3 flex flex-col items-center" data-testid="ready-sprint-timer">
            <UltradianDial remaining={(today.preview?.enabled ? 5 : 75) * 60}
              executeMin={today.preview?.enabled ? 5 : 75} recoverMin={15}
              dialClassName="h-40 w-40 sm:h-48 sm:w-48"
              label="Ready when you are" />
          </div>
          <label htmlFor="stage1-intention" className="mb-2 block text-[15px] font-semibold text-[var(--ink)]">What will you finish?</label>
          {/* Native options cannot contain the visual editor's child wrappers. */}
          {showCommitmentPicker && React.createElement('select', {
            'aria-label': 'Choose an open Commitment',
            'data-testid': 'stage1-commitment-select',
            value: commitmentId,
            onChange: (event) => {
              const selected = commitments.find((item) => String(item.id) === event.target.value);
              if (!selected) return;
              setCommitmentId(String(selected.id));
              setIntention(selected.title || '');
              setShowCommitmentPicker(false);
            },
            className: 'mb-2 w-full rounded-[14px] border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--ink)]',
          }, [
            React.createElement('option', { key: 'empty', value: '' }, 'Choose an open one'),
            ...commitments.filter((item) => !item.completed && item.id).map((item) =>
              React.createElement('option', { key: item.id, value: String(item.id) }, item.title)),
          ])}
          <input id="stage1-intention" data-testid="stage1-intention" value={intention} onChange={(event) => { setIntention(event.target.value); if (selectedCommitment && event.target.value !== selectedCommitment.title) setCommitmentId(''); }}
            maxLength={140} placeholder="Name one Commitment" className="w-full rounded-[14px] border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--ink)] outline-none placeholder:text-[var(--text-light)] focus:border-app-action focus:ring-4 focus:ring-[var(--app-action-dim)]" />
          {commitments.some((item) => !item.completed && item.id) && (
            <button type="button" aria-expanded={showCommitmentPicker} onClick={() => setShowCommitmentPicker((shown) => !shown)}
              data-testid="stage1-choose-existing"
              className="mt-2 rounded text-sm text-[var(--text-secondary)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action">
              {showCommitmentPicker ? 'Write a new Commitment instead' : 'Choose an existing Commitment'}
            </button>
          )}
          {showShareSwitch && <p className="mt-2 text-xs text-[var(--text-secondary)]">
            {shareOn ? 'Shared with your Circle.' : 'Private to you.'} Change sharing in Details.
          </p>}
          <div className="mt-5 flex flex-col items-start gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            <button type="button" disabled={!actualIntention || starting || !launchReady} onClick={() => beginSprint('solo')} data-testid="stage1-start-solo" data-walkthrough-target="start-sprint"
              className="w-full rounded-full bg-app-action px-6 py-3.5 text-[15px] font-semibold text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
              {starting ? 'Opening your Sprint…' : `Start sprint ${nextOrdinal}`}
            </button>
            {onOpenCommitments && <button type="button" onClick={onOpenCommitments} className="px-1.5 py-3 text-[15px] font-medium text-[var(--ink)] underline decoration-[var(--border-light)] underline-offset-4 hover:decoration-[var(--ink)]">Browse Commitments</button>}
          </div>
        </div>
      )}

      {today?.next_room && isRoomSession(unresolved) && !allDone && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-light)] pt-5" data-testid="stage1-next-room">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">Next room</p>
            <p className="mt-1.5 text-lg font-semibold tracking-[-0.01em] text-[var(--ink)]">{today.next_room.name}</p>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {today.next_room.start_at ? `${new Date(today.next_room.start_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · in ${countdown(today.next_room.start_at, now)}` : ''}
              {today.next_room.joined_count != null ? ` · ${today.next_room.joined_count} joined` : ''}
              {today.next_room.host_name ? ` · hosted by ${today.next_room.host_name}` : ''}
            </p>
            {(() => {
              const ics = buildRoomIcs({ name: today.next_room.name, startAt: today.next_room.start_at, url: `${window.location.origin}/coworking` });
              return ics ? (
                <a href={icsHref(ics)} download={icsFileName(today.next_room.name)} data-testid="stage1-next-room-ics"
                  className="mt-1 inline-block text-xs font-medium text-[var(--text-secondary)] underline decoration-[var(--border-light)] underline-offset-4 hover:text-[var(--ink)]">
                  Add to calendar
                </a>
              ) : null;
            })()}
          </div>
        </div>
      )}

      {unresolved && (
        <div className="mt-6 border-t border-[var(--border-light)] pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-app-action">
                Sprint {unresolved.ordinal} · {isRoomSession(unresolved) ? 'Room' : 'Solo'}
              </p>
              <p className="mt-2 text-lg font-semibold tracking-[-0.01em] text-[var(--ink)]">{unresolved.intention}</p>
            </div>
            {unresolved.status === 'scheduled' && !focusEnded(unresolved) && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F2F2F6] px-3 py-1.5 text-xs font-semibold text-[#4A4A5A]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#4A4A5A]" aria-hidden="true" />
                Starts in {countdown(unresolved.occurrence_start || currentRoom?.start_at, now) || 'soon'}
              </span>
            )}
          </div>
          {isRoomSession(unresolved) && currentRoom && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-light)] pt-3 text-sm">
              <div>
                <p className="font-semibold text-[var(--ink)]">{currentRoom.name || 'Sprint room'}</p>
                <p className="mt-1 text-[var(--text-secondary)]">
                  {currentRoom.start_at ? `Starts ${new Date(currentRoom.start_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Room is ready'}
                  {currentRoom.joined_count != null ? ` · ${currentRoom.joined_count} joined` : ''}
                </p>
              </div>
              {currentRoom.join_path && (
                <button type="button" disabled={Boolean(currentRoom.start_at && new Date(currentRoom.start_at).getTime() > now + JOIN_GRACE_MS)}
                  onClick={() => navigate(joinPath(currentRoom.join_path))} className="rounded-full bg-[var(--ink)] px-4 py-2.5 font-semibold text-[var(--surface)] transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:cursor-not-allowed disabled:opacity-45">
                  {currentRoom.start_at && new Date(currentRoom.start_at).getTime() > now + JOIN_GRACE_MS ? 'Join opens soon' : 'Join room'}
                </button>
              )}
            </div>
          )}
          {focusEnded(unresolved) ? (
            <div className="mt-4">
              <p className="text-[15px] font-semibold text-[var(--ink)]">How did that go?</p>
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={Boolean(resultSavingId)} onClick={() => saveResult(unresolved, 'done')} className="rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50">{resultSavingId === String(unresolved.id) ? 'Saving…' : 'Done'}</button>
                <button type="button" disabled={Boolean(resultSavingId)} onClick={() => saveResult(unresolved, 'not_done')} className="rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-5 py-2.5 text-sm font-semibold text-[var(--ink)] disabled:opacity-50">{resultSavingId === String(unresolved.id) ? 'Saving…' : 'Not done'}</button>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-xs text-[var(--text-secondary)]">
              {unresolved.status === 'scheduled' ? 'Your Sprint will not start until you join the room.' : 'The result prompt appears when the 75-minute focus ends.'}
            </p>
          )}
        </div>
      )}

      {allDone && (
        <div className="mt-6 border-t border-[var(--border-light)] pt-5">
          <p className="mt-1 text-sm text-[var(--text-secondary)]">Your results are saved to this day’s Sprint log.</p>
        </div>
      )}

      {error && <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-[var(--status-error)]" role="alert"><span>{error}</span><button type="button" onClick={refresh} className="font-semibold underline">Refresh and retry</button></div>}
      <details className="mt-5 border-t border-[var(--border-light)] pt-4" data-testid="stage1-details"
        onToggle={(event) => { if (event.currentTarget.open && !schedule) loadSchedule(); }}>
        <summary className="cursor-pointer text-sm font-semibold text-[var(--text-secondary)]">Details</summary>
        <div className="mt-4 space-y-5">
          {showFirstSprintGuide && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm" data-testid="stage1-first-run-guide">
              <p className="text-[var(--text-secondary)]">Choose one Commitment, start your Sprint, then add a Room if you want company.</p>
              <button type="button" onClick={() => {
                setShowFirstSprintGuide(false);
                try { sessionStorage.setItem('upsprint-stage1-guide-seen', '1'); } catch (_) {}
              }} className="shrink-0 font-semibold text-app-action underline underline-offset-4">Dismiss</button>
            </div>
          )}
          {!today?.chosen && (
            <div className="text-sm text-[var(--text-secondary)]">
              <p className="mb-3">Sprints today · {count}</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Sprints today">
                {DAILY_ENTRY_COUNT_OPTIONS.map((option) => <button key={option} type="button" aria-pressed={count === option} onClick={() => setCount(option)}
                  className={`h-10 w-10 rounded-full border focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action ${count === option ? 'border-app-action bg-app-action text-[var(--app-on-action)]' : 'border-[var(--border-light)] text-[var(--ink)]'}`}>{option}</button>)}
              </div>
            </div>
          )}
          {showShareSwitch && (
            <div data-testid="stage1-share">
              <div className="flex items-center gap-2.5">
                <button type="button" role="switch" aria-checked={shareOn} aria-labelledby="stage1-share-label" onClick={toggleShare} disabled={shareSaving}
                  data-testid="stage1-share-switch"
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:opacity-60 ${shareOn ? 'bg-app-action' : 'bg-[var(--border-light)]'}`}>
                  <span aria-hidden="true" className={`inline-block h-4 w-4 rounded-full bg-[var(--surface)] shadow transition-transform ${shareOn ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
                </button>
                <span id="stage1-share-label" className="text-sm font-medium text-[var(--ink)]">Share with my Circle</span>
              </div>
              <p className="mt-1.5 text-xs text-[var(--text-secondary)]" data-testid="stage1-share-status">
                {shareOn ? 'Your Commitment is shared with your Circle.' : 'Sharing is off. Your Commitment stays private.'}
              </p>
              {shareError && <p className="mt-1.5 text-xs text-[var(--status-error)]" role="alert">{shareError}</p>}
            </div>
          )}
          {scope !== 'oneday' && today?.is_admin && today?.preview?.available && (
            <label className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
              <input type="checkbox" checked={Boolean(today.preview.enabled)} onChange={async (event) => {
                const enabled = event.target.checked;
                try {
                  const response = await fetch(`${API_URL}/api/sprint-days/preview-settings`, {
                    method: 'PUT', headers: tokenHeaders(true), body: JSON.stringify({ enabled }),
                  });
                  if (!response.ok) throw new Error(await errorMessage(response));
                  await refresh();
                } catch (err) { setError(err.message); }
              }} />
              Preview only: new Sprints use 5 minutes of focus and 15 minutes of recovery. Live Sprints stay 75 minutes.
            </label>
          )}
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">Room schedule · {schedule?.timezone || 'America/Chicago'} · {scope}</p>
            {scope !== 'oneday' && schedule?.is_admin ? <>
              <label className="block text-sm font-medium text-[var(--ink)]">Room times, comma separated
                <textarea value={scheduleText} onChange={(event) => setScheduleText(event.target.value)} placeholder="08:00, 09:30, 11:00" rows={2} className="mt-1 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-3 text-sm" />
              </label>
              <label className="block text-sm font-medium text-[var(--ink)]">Host user ID
                <input value={scheduleHost} onChange={(event) => setScheduleHost(event.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-sm" />
              </label>
              <button type="button" disabled={scheduleSaving} onClick={saveSchedule} className="rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-50">{scheduleSaving ? 'Saving…' : 'Save schedule'}</button>
            </> : (
              <p className="text-sm text-[var(--ink)]">{(schedule?.times || []).join(' · ') || 'Room times are not available right now.'}</p>
            )}
            {scheduleError && <p role="alert" className="text-sm text-[var(--status-error)]">{scheduleError} <button type="button" onClick={loadSchedule} className="underline">Retry</button></p>}
          </div>
        </div>
      </details>
    </section>}
    {!freePlan && (circleQuery.data?.circle || circleQuery.data?.first_done) && <div className="mx-auto mb-6 max-w-3xl" data-testid="today-circle-link">
      <button type="button" onClick={() => navigate('/coworking#your-circles')}
        className="rounded text-sm font-medium text-[var(--text-secondary)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--app-action)]">
        Your Circle{circle.members?.filter((member) => ['focusing', 'recovering'].includes(member.presence)).length > 0
          ? ` · ${circle.members.filter((member) => ['focusing', 'recovering'].includes(member.presence)).length} active now`
          : ''} →
      </button>
    </div>}
    </>
  );
}

export function Stage1RoomRitual({ roomId, ritualToken = '', userId = '', inline = false }) {
  const panelClass = `${inline ? 'relative mx-6 my-4 w-auto shrink-0 sm:max-w-[420px]' : 'absolute left-6 top-[126px] max-w-[min(420px,calc(100%-3rem))] shadow-sheet'} z-20 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4 text-[var(--ink)]`;
  const [session, setSession] = useState(localSession);
  const [roomData, setRoomData] = useState(null);
  const [intention, setIntention] = useState('');
  const [sourceSession, setSourceSession] = useState(null);
  const [pendingDraft, setPendingDraft] = useState(null);
  const autoAttachRef = useRef('');
  const prefilledSessionRef = useRef('');
  const [verifiedRoomKey, setVerifiedRoomKey] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const pollsRef = useRef(0);
  const appToken = localStorage.getItem('ultradia-token') || '';
  const authToken = appToken || ritualToken;
  const ritualHeaders = useCallback((json = false) => ({
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  }), [authToken]);
  const load = useCallback(async () => {
    if (!roomId || !authToken) {
      setVerifiedRoomKey('');
      return;
    }
    try {
      const activeResponse = await fetch(`${API_URL}/api/sprint-days/active?room_id=${encodeURIComponent(roomId)}`, {
        headers: ritualHeaders(),
        credentials: 'include',
      });
      if (!activeResponse.ok) throw new Error(await errorMessage(activeResponse));
      const activeData = await activeResponse.json();
      const stored = activeData.session || null;
      if (!stored) {
        setSession(null);
        setRoomData(null);
        let candidate = null;
        if (appToken) {
          const sourceResponse = await fetch(`${API_URL}/api/sprint-days/active`, {
            headers: ritualHeaders(), credentials: 'include',
          });
          if (!sourceResponse.ok) throw new Error(await errorMessage(sourceResponse));
          candidate = (await sourceResponse.json()).session;
          const source = candidate?.mode === 'solo' && !candidate.result ? candidate : null;
          setSourceSession(source);
          if (source && prefilledSessionRef.current !== source.id) {
            prefilledSessionRef.current = source.id;
            setIntention(source.intention || '');
          }
        }
        const hasRunningSolo = candidate?.mode === 'solo' && !candidate.result;
        let serverDay = null;
        const pendingPreview = hasRunningSolo ? null : readPendingDailyEntry({ userId, roomId });
        if (pendingPreview?.scope) {
          try {
            const todayResponse = await fetch(`${API_URL}/api/sprint-days/today?scope=${encodeURIComponent(pendingPreview.scope)}`, {
              headers: ritualHeaders(), credentials: 'include',
            });
            if (todayResponse.ok) serverDay = (await todayResponse.json()).date || null;
          } catch (_) { /* the short-lived draft remains usable if Today is temporarily unavailable */ }
        }
        const queued = pendingPreview
          ? readPendingDailyEntry({ userId, roomId, ...(serverDay ? { day: serverDay } : {}) })
          : null;
        const roomScopedDraft = !queued
          ? null
          : queued.roomId
            ? queued
            : bindPendingDailyEntryToRoom(queued, roomId);
        setPendingDraft(roomScopedDraft);
        if (roomScopedDraft && !hasRunningSolo) setIntention(roomScopedDraft.intention || '');
        setVerifiedRoomKey(`${roomId}:join-proof:${authToken}`);
        setError('');
        return;
      }
      const response = await fetch(`${API_URL}/api/sprint-days/${encodeURIComponent(stored.id)}/room`, {
        headers: ritualHeaders(),
        credentials: 'include',
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      const ownParticipant = (data.participants || []).find((person) => String(person.session_id) === String(stored.id));
      const authoritativeSession = ownParticipant ? { ...stored, result: ownParticipant.result, status: ownParticipant.status } : stored;
      if (ownParticipant?.status === 'active') {
        try { sessionStorage.removeItem('upsprint-stage1-new-member'); } catch (_) {}
      }
      saveLocalSession(authoritativeSession);
      if (readPendingDailyEntry({ userId, roomId })) clearPendingDailyEntry();
      setPendingDraft(null);
      setRoomData(data);
      setSession(authoritativeSession);
      setIntention(authoritativeSession.intention || '');
      setVerifiedRoomKey(`${roomId}:${stored.id}:${authToken}`);
      setError('');
    } catch (err) {
      setVerifiedRoomKey('');
      setError(err.message || 'Room check-in is unavailable.');
    }
  }, [appToken, authToken, roomId, ritualHeaders, userId]);
  const attachSession = async (event) => {
    event.preventDefault();
    if (!intention.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/attach`, {
        method: 'POST', headers: ritualHeaders(true), credentials: 'include',
        body: JSON.stringify({
          room_id: roomId, intention: intention.trim(),
          ...(pendingDraft?.commitmentId ? { commitment_id: String(pendingDraft.commitmentId) } : {}),
          ...(sourceSession ? {
            source_session_id: sourceSession.id, commitment_id: sourceSession.commitment_id,
          } : {}),
        }),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      setSession(data.session);
      saveLocalSession(data.session);
      if (pendingDraft) clearPendingDailyEntry();
      setPendingDraft(null);
      window.dispatchEvent(new CustomEvent('upsprint:sprint-day-updated'));
      await load();
    } catch (err) { setError(err.message || 'Could not attach your Sprint to this room.'); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    // Joining was already chosen in the daily popup. Finish that handoff
    // only after the existing server-side Room join proof succeeds.
    if (!pendingDraft || session?.id || busy || !intention.trim()
      || verifiedRoomKey !== `${roomId}:join-proof:${authToken}`) return;
    const attempt = `${userId}:${roomId}:${pendingDraft.createdAt}`;
    if (autoAttachRef.current === attempt) return;
    autoAttachRef.current = attempt;
    attachSession({ preventDefault() {} });
    // A failed attempt stays on the existing, explicit Retry/Join action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDraft, session?.id, busy, intention, verifiedRoomKey, roomId, authToken, userId]);
  useEffect(() => {
    load();
    const interval = window.setInterval(() => {
      setNow(Date.now());
      pollsRef.current += 1;
      if (pollsRef.current <= 960) load();
      else window.clearInterval(interval);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [load]);
  const submitResult = async (result) => {
    if (!session?.id || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/${encodeURIComponent(session.id)}/result`, {
        method: 'POST', headers: ritualHeaders(true), credentials: 'include', body: JSON.stringify({ result }),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const data = await response.json();
      saveLocalSession(data.session);
      setSession(data.session);
      try { sessionStorage.removeItem('upsprint-stage1-new-member'); } catch (_) {}
      await load();
    } catch (err) { setError(err.message || 'Result could not be saved.'); }
    finally { setBusy(false); }
  };
  const focusEnded = roomData?.focus_ends_at && now >= new Date(roomData.focus_ends_at).getTime();
  if (!roomId) return null;
  if (!session?.id && verifiedRoomKey === `${roomId}:join-proof:${authToken}`) return (
    <section className={panelClass} data-testid="stage1-room-ritual-attach">
      <form onSubmit={attachSession}>
        <label className="text-sm font-medium text-[var(--ink-2)]" htmlFor="room-sprint-intention">Sprint intention</label>
        <input id="room-sprint-intention" value={intention} readOnly={Boolean(sourceSession || pendingDraft)} onChange={(event) => setIntention(event.target.value)} maxLength={140} placeholder="What will you finish?" className="mt-2 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--ink)] placeholder:text-[var(--ink-3)]" data-testid="input-room-sprint-intention" />
        {sourceSession && <p className="mt-2 text-sm text-[var(--ink-2)]">Your timer keeps running. Share this Commitment with the Room.</p>}
        {pendingDraft && <p className="mt-2 text-sm text-[var(--ink-2)]">Your daily plan is ready. Joining creates the confirmed Sprint in this Room.</p>}
        <Stage1Button type="submit" disabled={busy || !intention.trim()} className="mt-2">{busy ? 'Joining…' : sourceSession ? 'Join with this Commitment' : pendingDraft ? 'Join with this Commitment' : 'Start with this room'}</Stage1Button>
      </form>
      {error && <InlineError className="mt-2">{error}</InlineError>}
    </section>
  );
  if (!session?.id || !['community', 'room'].includes(session.mode)) return null;
  const expectedRoomId = session.room_id || session.room?.id;
  if (roomId && expectedRoomId && String(roomId) !== String(expectedRoomId)) return null;
  const currentRoomKey = `${roomId}:${session.id}:${authToken}`;
  if (verifiedRoomKey !== currentRoomKey) {
    if (!error || !authToken) return null;
    return (
      <section className={panelClass} data-testid="stage1-room-ritual-error">
        <InlineError>Sprint room check-in is unavailable.</InlineError>
        <Stage1Button type="button" variant="quiet" onClick={load} className="mt-2 underline">Retry</Stage1Button>
      </section>
    );
  }
  return (
    <section className={panelClass} data-testid="stage1-room-ritual">
      <p className="text-sm font-medium text-[var(--ink-2)]">Sprint intention</p>
      <p className="mt-1 text-base font-medium">{session.intention}</p>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-[var(--ink-2)]">
        {(roomData?.participants || []).map((person) => <span key={person.session_id}>{person.name}: {person.intention}{person.result ? ` · ${person.result === 'done' ? 'Done' : 'Not done'}` : ''}</span>)}
      </div>
      {focusEnded && !session.result && (
        <div className="mt-3 flex gap-2">
          <Stage1Button type="button" disabled={busy} onClick={() => submitResult('done')}>Done</Stage1Button>
          <Stage1Button type="button" disabled={busy} onClick={() => submitResult('not_done')}>Not done</Stage1Button>
        </div>
      )}
      {error && <InlineError className="mt-2">{error} <button type="button" onClick={load} className="min-h-11 underline">Retry</button></InlineError>}
    </section>
  );
}

export default Stage1Today;
