import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocalParticipant } from '@livekit/components-react';
import { useTimer } from '@/context/TimerContext';
import { useRoomTaskSelection } from '@/context/RoomTaskSelectionContext';
import { authFetch } from '@/lib/queryClient';
import { rankCommitments, todayCandidates } from '../../focus/whatsNext';
import { publishRoomTask } from '@/lib/roomTaskMetadata';
import { usePersonalRoomClock } from '../PersonalRoomTimer';

const rows = (data, key) => Array.isArray(data) ? data : data?.[key] || [];
export function cycleRoomCommitments(candidates, current, done = false) {
  const index = candidates.findIndex((row) => String(row.id) === String(current?.id));
  for (let step = 1; step <= candidates.length; step += 1) {
    const next = candidates[(Math.max(-1, index) + step) % candidates.length];
    if (!done || String(next.id) !== String(current?.id)) return next;
  }
  return null;
}

export default function useRoomCommitments(userId) {
  const timer = useTimer();
  const roomClock = usePersonalRoomClock();
  const recovery = ['recovery', 'ended'].includes(roomClock?.time?.phase) || timer.timerPhase === 'recovery';
  const selection = useRoomTaskSelection();
  const { localParticipant } = useLocalParticipant();
  const [commitments, setCommitments] = useState([]);
  const [google, setGoogle] = useState([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const generation = useRef(0);
  const busyRef = useRef(false);
  const completedIds = useRef(new Set());
  const mounted = useRef(false);
  const token = localStorage.getItem('ultradia-token');
  const observedTimerTask = useRef(`${timer.activeTask?.id || ''}:${timer.activeTask?.title || ''}`);
  useEffect(() => {
    const key = `${timer.activeTask?.id || ''}:${timer.activeTask?.title || ''}`;
    const changed = observedTimerTask.current !== key;
    observedTimerTask.current = key;
    if (!changed || !timer.activeTask || recovery || timer.sprintCompletion) return;
    publishRoomTask(localParticipant, timer.activeTask).catch(() => {
      if (mounted.current && localStorage.getItem('ultradia-token') === token) {
        setError("Your timer changed, but the room couldn't update. Choose the Commitment again to retry.");
      }
    });
  }, [timer.activeTask, timer.sprintCompletion, recovery, localParticipant, token]);
  const reload = useCallback(async (signal) => {
    const seq = ++generation.current;
    setLoading(true);
    try {
      const data = await authFetch('/api/commitments', { signal });
      if (signal.aborted || seq !== generation.current) return;
      setCommitments(rows(data, 'commitments'));
      const [settings, lists] = await Promise.all([
        authFetch('/api/tasks/sync-settings', { signal }).catch(() => null),
        authFetch('/api/tasks/lists', { signal }).catch(() => null),
      ]);
      if (signal.aborted || seq !== generation.current) return;
      const available = rows(lists, 'task_lists');
      setConnected(available.length > 0);
      const list = available.find((item) => item.id === settings?.list_id) || available[0];
      if (list) {
        const tasks = await authFetch(`/api/tasks/lists/${encodeURIComponent(list.id)}/tasks`, { signal });
        if (!signal.aborted && seq === generation.current) {
          setGoogle(rows(tasks, 'tasks').map((task) => ({ ...task, listId: list.id })));
        }
      } else setGoogle([]);
      if (!signal.aborted && seq === generation.current) setError('');
    } catch (err) {
      if (!signal.aborted && seq === generation.current) setError(err.message || 'Could not load your Commitments.');
    } finally {
      if (!signal.aborted && seq === generation.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    setCommitments([]); setGoogle([]); setError('');
    setBusy(false); busyRef.current = false; setDraft(''); setNotice(''); setConnected(false);
    completedIds.current = new Set();
    reload(controller.signal);
    return () => { mounted.current = false; generation.current += 1; controller.abort(); };
  }, [userId, token, reload]);
  const candidates = useMemo(() => rankCommitments(todayCandidates(commitments, google)), [commitments, google]);
  const active = !recovery && !timer.sprintCompletion && timer.activeTask
    && !completedIds.current.has(String(timer.activeTask.id))
    && !commitments.some((row) => String(row.id) === String(timer.activeTask.id)
      && (row.completed || row.status === 'completed'))
    ? candidates.find((row) => String(row.id) === String(timer.activeTask.id)
      || (row.googleTaskId && row.googleTaskId === timer.activeTask.googleTaskId)) || timer.activeTask : null;
  const task = active || candidates.find((row) => String(row.id) === String(selection?.task?.id))
    || candidates[0] || null;
  const publish = (next, completedTitle) => publishRoomTask(localParticipant, next, completedTitle);
  const load = async (next, completedTitle) => {
    if (!mounted.current || localStorage.getItem('ultradia-token') !== token) return;
    selection?.choose(next);
    // No task-switch transaction during recovery or after Finish. That segment
    // and its saved stats remain immutable; this is just the next Start choice.
    if (next && timer.activeTask && !recovery && !timer.sprintCompletion) {
      const switched = await timer.switchTask({ ...next, saveCommitment: false });
      if (switched === null) throw new Error('Your Sprint is saving. Choose the next Commitment again once it is saved.');
    }
    if (!mounted.current || localStorage.getItem('ultradia-token') !== token) return;
    try { await publish(next, completedTitle); }
    catch { if (mounted.current && localStorage.getItem('ultradia-token') === token) setError('Selected here, but the room could not update. Choose it again to retry.'); }
  };
  const act = async (fn) => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError('');
    const seq = generation.current;
    const current = () => mounted.current && generation.current === seq && localStorage.getItem('ultradia-token') === token;
    try { await fn(current); }
    catch (err) { if (current()) setError(err.message || 'Could not save. Try again.'); }
    finally {
      if (generation.current === seq) busyRef.current = false;
      if (current()) setBusy(false);
    }
  };
  const next = () => act(async () => load(cycleRoomCommitments(candidates, task)));
  const select = (chosen) => act(async () => {
    const match = candidates.find((row) => row.id === chosen?.id || row.title === chosen);
    if (!match) throw new Error('That Commitment is no longer open.');
    await load(match);
  });
  const done = () => act(async (current) => {
    if (!task?.id) throw new Error('Choose a saved Commitment before marking it done.');
    if (timer.sprintCompletion) throw new Error('Your Sprint is saving. Try Done again once it is saved.');
    const body = { completed: true, status: 'completed', completed_at: new Date().toISOString() };
    const path = task.isGoogleTask
      ? `/api/tasks/lists/${encodeURIComponent(task.listId)}/tasks/${encodeURIComponent(task.googleTaskId)}`
      : `/api/commitments/${encodeURIComponent(task.id)}`;
    await authFetch(path, { method: 'PUT', body: JSON.stringify(task.isGoogleTask ? { status: 'completed' } : body) });
    if (!current()) return;
    const completed = { ...task, ...body };
    completedIds.current.add(String(task.id));
    setCommitments((items) => items.map((row) => row.id === task.id ? completed : row));
    setGoogle((items) => items.filter((row) => row.id !== task.googleTaskId));
    selection?.noteChange(completed, 'done');
    await load(cycleRoomCommitments(candidates, task, true), task.title);
  });
  const create = (title) => act(async (current) => {
    const clean = String(title || '').trim();
    if (!clean) return;
    const saved = await authFetch('/api/commitments', { method: 'POST', body: JSON.stringify({
      title: clean, description: '', priority: 'medium', category: 'admin',
      estimated_minutes: 45, sprint_slot: 4, google_sync_excluded: !connected,
      ...(connected ? { save_destination: 'google' } : {}),
    }) });
    if (!current()) return;
    if (!saved?.id) throw new Error('Saved, but the Commitment could not be loaded. Refresh before adding it again.');
    const created = { ...saved, completed: false, googleSaveNotice: saved.google_save_notice || '' };
    setCommitments((items) => [...items, created]);
    selection?.noteChange(created, 'create');
    setNotice(saved.google_save_notice || (!connected ? 'Saved here; Google Tasks unavailable' : ''));
    setDraft('');
    await load(created);
  });
  return { task, candidates, loading, busy, error, notice, next, done, create, select, draft, setDraft, recovery };
}
