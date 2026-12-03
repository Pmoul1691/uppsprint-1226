import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TimerProvider, useTimer, useTimerTick } from './TimerContext';
import { sprintCheckpointKey, SPRINT_CHECKPOINT_KEY } from './sprintPersistence';
import { createCompletionSnapshot } from '../components/focus/sprintCompletion';
import { playSprintChime } from '../lib/sprintChimes';
import { toast } from '../lib/toast';

jest.mock('../lib/sprintChimes', () => ({
  unlockSprintAudio: jest.fn(), playSprintChime: jest.fn(),
}));
jest.mock('../lib/toast', () => ({ toast: { error: jest.fn() } }));
global.IS_REACT_ACT_ENVIRONMENT = true;
const task = { id: 'first', title: 'Write the outline' };
let tabs;
function Probe({ tab }) {
  tab.timer = useTimer();
  tab.tick = useTimerTick();
  return null;
}
async function open(owner = 'member-a') {
  const tab = { root: createRoot(document.createElement('div')) };
  tabs.push(tab);
  await act(async () => tab.root.render(
    <TimerProvider ownerId={owner}><Probe tab={tab} /></TimerProvider>,
  ));
  return tab;
}
async function change(action) {
  let result;
  await act(async () => { result = await action(); });
  return result;
}
function checkpoint(owner = 'member-a') {
  return JSON.parse(localStorage.getItem(sprintCheckpointKey(owner)));
}
beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  jest.clearAllMocks();
  tabs = [];
  // Model the browser's exclusive Web Locks queue. Every provider shares it,
  // while each still has completely separate React state and timer refs.
  let queue = Promise.resolve();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
    request: jest.fn((name, action) => {
      const next = queue.then(action);
      queue = next.catch(() => {});
      return next;
    }),
  } });
});
afterEach(async () => {
  await act(async () => tabs.forEach(tab => tab.root.unmount()));
  delete navigator.locks;
  jest.useRealTimers();
});

test('a stale running tab cannot undo a pause, even before storage events arrive', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  const b = await open();
  await change(() => a.timer.pauseTimer());
  const paused = checkpoint();
  // b has not received a storage event and still thinks it is running.
  expect(b.timer.isTimerRunning).toBe(true);
  await change(() => b.timer.resumeTimer());
  expect(b.timer.isTimerRunning).toBe(false);
  expect(checkpoint()).toEqual(paused);
  await act(async () => jest.advanceTimersByTime(120000));
  expect(a.tick.timeRemaining).toBe(b.tick.timeRemaining);
  expect(checkpoint().runningClock).toBeNull();
  await change(() => b.timer.resumeTimer()); // fresh, explicit Resume
  await change(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: sprintCheckpointKey('member-a') }));
  });
  expect(a.timer.isTimerRunning).toBe(true);
  expect(b.timer.isTimerRunning).toBe(true);
  expect(a.tick.timeRemaining).toBe(b.tick.timeRemaining);
});

test('simultaneous phase ticks claim each cue only once and never save a Sprint', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  const b = await open();
  await change(() => jest.advanceTimersByTime(75 * 60000));
  expect(playSprintChime.mock.calls).toEqual([['recovery']]);
  await change(() => jest.advanceTimersByTime(15 * 60000));
  expect(playSprintChime.mock.calls).toEqual([['recovery'], ['complete']]);
  expect(a.timer.activeTask.id).toBe(task.id);
  expect(b.timer.activeTask.id).toBe(task.id);
  expect(checkpoint().sprintCompletion).toBeNull();
});

test('task baselines synchronize without double counting after a switch', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  const b = await open();
  await change(() => jest.advanceTimersByTime(180000));
  await change(() => a.timer.switchTask({ id: 'second', title: 'Review the outline' }));
  await change(() => jest.advanceTimersByTime(120000));
  await change(() => a.timer.pauseTimer());
  await change(() => window.dispatchEvent(new Event('focus')));
  expect(b.timer.activeTask.id).toBe('second');
  expect(a.timer.getActiveTaskMinutes()).toBe(2);
  expect(b.timer.getActiveTaskMinutes()).toBe(2);
  expect(checkpoint().taskBaseline).toBe(180);
});

test('pending payloads stay frozen and stale responses cannot replace a confirmed result', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  const b = await open();
  const snapshot = createCompletionSnapshot(a.timer.activeTask, 3, true, 'finish', {
    completion_event_id: a.timer.activeTask.completionEventId,
    timezone: 'UTC', local_date: '2026-11-27', local_hour: 10,
  }, 'member-a');
  const results = await change(() => Promise.all([
    a.timer.setSprintCompletion(snapshot), b.timer.setSprintCompletion({ ...snapshot, durationMinutes: 99 }),
  ]));
  expect(results).toEqual([true, false]);
  expect(b.timer.sprintCompletion.payload).toEqual(snapshot.payload);
  await change(() => b.timer.setSprintCompletion({
    ...b.timer.sprintCompletion, saved: { log_id: 'confirmed' },
  }));
  // Even with an undelivered storage event, A cannot downgrade B's success.
  await change(() => a.timer.setSprintCompletion({ ...snapshot, error: 'late failure' }));
  expect(checkpoint().sprintCompletion.saved.log_id).toBe('confirmed');
  await change(() => a.timer.setSprintCompletion({
    ...a.timer.sprintCompletion, payload: { invalid: true }, saved: null,
  }));
  expect(checkpoint().sprintCompletion.payload).toEqual(snapshot.payload);
  expect(checkpoint().sprintCompletion.saved.log_id).toBe('confirmed');
  await change(() => a.timer.setSprintCompletion(null));
  expect(checkpoint()).toBeNull();
  await change(() => b.timer.resumeTimer());
  await change(() => b.timer.setSprintCompletion(snapshot));
  expect(b.timer.activeTask).toBeNull();
  expect(checkpoint()).toBeNull();
});

test('queued work is invalidated by account switching and foreign tabs stay isolated', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  const b = await open('member-b');
  await change(() => b.timer.startTask({ id: 'b', title: 'Other member work' }));
  const other = checkpoint('member-b');
  await change(() => a.timer.pauseTimer());
  expect(checkpoint('member-b')).toEqual(other);
  let release;
  const held = navigator.locks.request('held', () => new Promise(resolve => { release = resolve; }));
  await Promise.resolve();
  const queued = a.timer.resumeTimer();
  await act(async () => {
    a.root.render(<TimerProvider ownerId={null}><Probe tab={a} /></TimerProvider>);
  });
  await change(async () => { release(); await held; await queued; });
  expect(a.timer.activeTask).toBeNull();
  expect(checkpoint('member-b')).toEqual(other);
});

test('unavailable browser coordination fails safely without changing the checkpoint', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  const saved = checkpoint();
  delete navigator.locks;
  expect(await change(() => a.timer.pauseTimer())).toBe(false);
  expect(checkpoint()).toEqual(saved);
  expect(toast.error).toHaveBeenCalled();
});

test('a failed shared Pause write restores the running state instead of claiming success', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  const b = await open();
  const saved = checkpoint();
  const write = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  try {
    expect(await change(() => a.timer.pauseTimer())).toBe(false);
    expect(a.timer.isTimerRunning).toBe(true);
    expect(b.timer.isTimerRunning).toBe(true);
    expect(checkpoint()).toEqual(saved);
    expect(toast.error).toHaveBeenCalled();
  } finally { write.mockRestore(); }
});

test('pending checkpoint flushes do not invalidate the same completion response', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  const b = await open();
  const snapshot = createCompletionSnapshot(a.timer.activeTask, 3, true, 'finish', {
    completion_event_id: a.timer.activeTask.completionEventId,
    timezone: 'UTC', local_date: '2026-11-27', local_hour: 10,
  }, 'member-a');
  snapshot.ownerVersion = a.timer.sprintOwnerVersionRef.current;
  await change(() => a.timer.setSprintCompletion(snapshot));
  // B adopts the pending checkpoint, then flushes its restored copy.
  await change(() => window.dispatchEvent(new Event('focus')));
  await change(() => window.dispatchEvent(new Event('pagehide')));
  await change(() => window.dispatchEvent(new Event('focus')));
  expect(a.timer.sprintOwnerVersionRef.current).toBe(snapshot.ownerVersion);
  expect(await change(() => a.timer.setSprintCompletion({
    ...snapshot, saved: { log_id: 'confirmed-after-flush' },
  }))).toBe(true);
  expect(checkpoint().sprintCompletion.saved.log_id).toBe('confirmed-after-flush');
  await change(() => a.timer.setSprintCompletion(null));
  await change(() => window.dispatchEvent(new Event('focus')));
  expect(b.timer.activeTask).toBeNull();
});

test('legacy checkpoints migrate on the first change without starting paused work', async () => {
  const a = await open();
  await change(() => a.timer.startTask(task));
  await change(() => a.timer.pauseTimer());
  const saved = checkpoint();
  localStorage.setItem(SPRINT_CHECKPOINT_KEY, JSON.stringify(saved));
  localStorage.removeItem(sprintCheckpointKey('member-a'));
  const signedOut = await open(null);
  await change(() => signedOut.timer.pauseTimer());
  expect(signedOut.timer.activeTask).toBeNull();
  expect(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).not.toBeNull();
  const b = await open();
  expect(b.timer.isTimerRunning).toBe(false);
  await change(() => b.timer.resumeTimer());
  expect(checkpoint().activeTask.completionEventId).toBe(saved.activeTask.completionEventId);
  expect(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).toBeNull();
});
