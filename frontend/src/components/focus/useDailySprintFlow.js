import { useCallback, useEffect, useRef, useState } from 'react';
import { createIdempotencyKey } from '@/lib/idempotency';
import { queryClient } from '@/lib/queryClient';
import { startDailySolo } from './startDailySolo';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';

const currentDay = (today) => {
  const sessions = Array.isArray(today?.sessions) ? today.sessions : [];
  return sessions.find((session) => !session.result) || null;
};

export function useDailySprintFlow({
  user,
  scope = 'public',
  activeTask,
  timerPhase,
  isTimerRunning,
  timeRemainingRef,
  setCommitments,
  startTimer,
}) {
  const userId = String(user?.user_id || user?.id || '');
  const token = localStorage.getItem('ultradia-token') || '';
  const [today, setToday] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingResult, setSavingResult] = useState(false);
  const todayRef = useRef(null);
  todayRef.current = today;
  const startTimerRef = useRef(startTimer);
  startTimerRef.current = startTimer;

  const refresh = useCallback(async () => {
    if (!userId || !token) {
      setLoading(false);
      return null;
    }
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/today?scope=${encodeURIComponent(scope)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'Today’s Sprint plan could not be loaded.');
      setToday(data);
      setError('');
      return data;
    } catch (loadError) {
      setError(loadError.message || 'Today’s Sprint plan could not be loaded.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [scope, token, userId]);

  useEffect(() => {
    setToday(null);
    setLoading(true);
    void refresh();
    const onUpdated = () => { void refresh(); };
    window.addEventListener('upsprint:sprint-day-updated', onUpdated);
    return () => window.removeEventListener('upsprint:sprint-day-updated', onUpdated);
  }, [refresh]);

  const dailySession = currentDay(today);
  const dailySessionRef = useRef(dailySession);
  dailySessionRef.current = dailySession;

  const updateSession = useCallback((session) => {
    if (!session?.id) return;
    setToday((previous) => {
      if (!previous) return previous;
      const sessions = previous.sessions || [];
      const found = sessions.some((item) => String(item.id) === String(session.id));
      return {
        ...previous,
        sessions: found
          ? sessions.map((item) => String(item.id) === String(session.id) ? { ...item, ...session } : item)
          : [...sessions, session].sort((a, b) => Number(a.ordinal) - Number(b.ordinal)),
        completed_count: (found ? sessions : [...sessions, session]).filter((item) => item.result).length,
      };
    });
  }, []);

  const startDailySprint = useCallback(async (commitment, options = {}) => {
    // Only the one-screen Today sends a length; everyone else keeps 75.
    const focusMinutes = [30, 45, 60, 75].includes(Number(options.focusMinutes)) ? Number(options.focusMinutes) : null;
    if (!userId || !token) throw new Error('Sign in again before starting a Sprint.');
    // The server closes an earlier Sprint that nothing is still running, and
    // explains plainly when one is still live elsewhere.
    setError('');
    const title = String(commitment?.title || 'Focused work').trim() || 'Focused work';
    const commitmentId = commitment && !commitment.isGoogleTask && commitment.id
      ? String(commitment.id) : null;
    const operationKey = `upsprint-daily-start:${userId}:${scope}`;
    const requestFingerprint = JSON.stringify(focusMinutes ? { title, commitmentId, focusMinutes } : { title, commitmentId });
    let operationId;
    try {
      const stored = JSON.parse(localStorage.getItem(operationKey) || 'null');
      operationId = stored?.fingerprint === requestFingerprint ? stored.operationId : null;
    } catch (_) { operationId = null; }
    if (!operationId) {
      operationId = createIdempotencyKey();
      try { localStorage.setItem(operationKey, JSON.stringify({ operationId, fingerprint: requestFingerprint })); } catch (_) {}
    }

    try {
      const session = await startDailySolo({
        userId,
        scope,
        title,
        commitmentId,
        operationId,
        handoff: false,
        focusMinutes,
      });
      try { localStorage.removeItem(operationKey); } catch (_) {}
      updateSession(session);

      const lengthMark = focusMinutes ? { sprintLengthMin: focusMinutes } : {};
      const timerTask = commitment?.isGoogleTask
        ? { ...commitment, dailySessionId: session.id, ...lengthMark }
        : {
          ...lengthMark,
          ...(commitment || {}),
          id: String(session.commitment_id),
          title: session.intention || title,
          dailySessionId: session.id,
          saveCommitment: false,
          isGoogleTask: false,
        };
      if (!commitment || commitment.isGoogleTask) {
        setCommitments?.((previous) => previous.some((item) => String(item.id) === String(session.commitment_id))
          ? previous
          : [...previous, {
            id: String(session.commitment_id), title: session.intention || title,
            completed: false, priority: 'Med', source: 'sprint',
          }]);
      }
      // Any earlier Sprint the server just closed should leave Today too.
      void refresh();
      const started = await startTimerRef.current?.(timerTask, focusMinutes || 75, 15, [title]);
      if (started === false) {
        throw new Error('Your daily Sprint was saved, but the timer did not start. Refresh Today to continue.');
      }
      window.dispatchEvent(new CustomEvent('upsprint:sprint-day-updated'));
      return session;
    } catch (startError) {
      setError(startError.message || 'Your Sprint could not be started. Try again.');
      throw startError;
    }
  }, [refresh, scope, setCommitments, updateSession, userId, token]);

  const sendSoloState = useCallback(async (session, phase, paused, remainingSeconds) => {
    if (!session?.id || !token) return null;
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/${encodeURIComponent(session.id)}/solo-state`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phase,
          paused,
          remaining_seconds: Math.max(0, Math.min(4500, Math.floor(Number(remainingSeconds) || 0))),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return null;
      if (data.session) updateSession(data.session);
      return data.session || null;
    } catch (_) {
      return null;
    }
  }, [token, updateSession]);

  useEffect(() => {
    if (!dailySession || dailySession.result || activeTask?.dailySessionId !== dailySession.id) return undefined;
    const phase = timerPhase === 'recovery' ? 'recovery' : 'focus';
    const sync = () => sendSoloState(
      dailySession, phase, !isTimerRunning,
      timeRemainingRef?.current,
    );
    void sync();
    const interval = window.setInterval(sync, 15000);
    return () => window.clearInterval(interval);
  }, [activeTask?.dailySessionId, dailySession?.id, dailySession?.result,
    isTimerRunning, sendSoloState, timeRemainingRef, timerPhase]);

  useEffect(() => {
    const onSprintSaved = () => {
      const session = dailySessionRef.current;
      if (!session || session.result) return;
      void sendSoloState(session, 'ended', true, 0);
    };
    window.addEventListener('ultradia-sprint-completed', onSprintSaved);
    return () => window.removeEventListener('ultradia-sprint-completed', onSprintSaved);
  }, [sendSoloState]);

  const recordResult = useCallback(async (result) => {
    const session = dailySessionRef.current;
    if (!session?.id || session.result || savingResult) return null;
    setSavingResult(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/sprint-days/${encodeURIComponent(session.id)}/result`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ result }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || 'Your Sprint result could not be saved. Try again.');
      updateSession(data.session);
      if (result === 'done' && session.commitment_id) {
        setCommitments?.((previous) => previous.map((item) => String(item.id) === String(session.commitment_id)
          ? { ...item, completed: true, status: 'completed', completedAt: data.session?.recorded_at }
          : item));
      }
      queryClient.invalidateQueries({ queryKey: ['commitments'] });
      queryClient.invalidateQueries({ queryKey: ['execution-snapshot'] });
      window.dispatchEvent(new CustomEvent('upsprint:sprint-day-updated'));
      return data.session;
    } catch (resultError) {
      setError(resultError.message || 'Your Sprint result could not be saved. Try again.');
      return null;
    } finally {
      setSavingResult(false);
    }
  }, [savingResult, setCommitments, token, updateSession]);

  const savePlan = useCallback(async (count) => {
    const response = await fetch(`${API_URL}/api/sprint-days/plan`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ count }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'Your Sprint plan could not be saved. Try again.');
    setToday((previous) => ({ ...(previous || {}), ...data }));
    window.dispatchEvent(new CustomEvent('upsprint:sprint-day-updated'));
    return data;
  }, [token]);

  return {
    today,
    dailySession,
    loading,
    error,
    setError,
    refresh,
    startDailySprint,
    recordResult,
    savingResult,
    savePlan,
  };
}

