import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TimerProvider, useTimer, useTimerTick } from './TimerContext';
import { createCompletionSnapshot } from '../components/focus/sprintCompletion';
import { sprintCheckpointKey, SPRINT_MAX_AGE_MS, COMPLETION_MAX_AGE_MS } from './sprintPersistence';
import { unlockSprintAudio, playSprintChime } from '../lib/sprintChimes';
import { setDndActive } from '../lib/dnd';

jest.mock('../lib/sprintChimes', () => ({
  unlockSprintAudio: jest.fn(), playSprintChime: jest.fn(),
}));
jest.mock('./sprintPersistence', () => ({
  ...jest.requireActual('./sprintPersistence'),
  withSprintLock: (_, action) => action(),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
const SPRINT_CHECKPOINT_KEY = sprintCheckpointKey('member-a');
let root, timer, tick;
const task = { id: 'work', title: 'Write the outline' };
const view = owner => <TimerProvider ownerId={owner}><Probe /></TimerProvider>;
function Probe() {
  timer = useTimer();
  tick = useTimerTick();
  return null;
}
async function mount(owner = 'member-a') {
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(view(owner)));
}
async function reopen(delay = 0, owner = 'member-a') {
  await act(async () => {
    window.dispatchEvent(new Event('pagehide'));
    root.unmount();
  });
  jest.advanceTimersByTime(delay);
  await mount(owner);
}
beforeEach(async () => {
  jest.useFakeTimers();
  localStorage.clear();
  jest.clearAllMocks();
  setDndActive(false);
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  await mount();
  await act(async () => timer.startTask(task, 20, 1));
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

test('reload resumes a running deadline without resetting the Sprint', async () => {
  await act(async () => jest.advanceTimersByTime(180000));
  const remaining = tick.timeRemaining;
  const startedAt = timer.activeTask.startedAt;
  await reopen(60000);
  expect(timer.activeTask).toMatchObject({ ...task, startedAt });
  expect(timer.isTimerRunning).toBe(true);
  expect(tick.timeRemaining).toBe(remaining - 60);
  expect(timer.getActiveTaskMinutes()).toBe(4);
  await act(async () => jest.advanceTimersByTime(60000));
  expect(timer.getActiveTaskMinutes()).toBe(5);
});

test.each([30, 45, 60, 75])('Today’s %s-minute choice survives coordinated Start and reload', async minutes => {
  await act(async () => timer.startTask({ ...task, sprintLengthMin: minutes }));
  expect(timer.selectedDuration).toBe(minutes);
  expect(tick.timeRemaining).toBe(minutes * 60);
  await reopen(60000);
  expect(timer.selectedDuration).toBe(minutes);
  expect(tick.timeRemaining).toBe((minutes - 1) * 60);
  expect(timer.getActiveTaskMinutes()).toBe(1);
});

test.each(['development', 'production'])('short rehearsal duration is guarded in %s', async environment => {
  const original = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = environment;
    await act(async () => timer.startTask({ ...task, preview_test: true }, 5, 15));
    expect(tick.timeRemaining).toBe(environment === 'development' ? 300 : 4500);
    await reopen(60000);
    expect(tick.timeRemaining).toBe(environment === 'development' ? 240 : 4440);
  } finally {
    process.env.NODE_ENV = original;
  }
});

test('manual pause excludes away time and survives reopening', async () => {
  await act(async () => jest.advanceTimersByTime(120000));
  await act(async () => timer.pauseTimer());
  const remaining = tick.timeRemaining;
  await reopen(3600000);
  expect(timer.isTimerRunning).toBe(false);
  expect(tick.timeRemaining).toBe(remaining);
  expect(timer.getActiveTaskMinutes()).toBe(2);
  await act(async () => timer.resumeTimer());
  await act(async () => jest.advanceTimersByTime(60000));
  expect(timer.getActiveTaskMinutes()).toBe(3);
});

test('a suspended browser catches up immediately on return, without adding recovery to focus', async () => {
  const started = Date.now();
  await act(async () => {
    jest.setSystemTime(started + 80 * 60000);
    window.dispatchEvent(new Event('focus'));
  });
  expect(timer.timerPhase).toBe('recovery');
  expect(tick.timeRemaining).toBe(600);
  expect(timer.getActiveTaskMinutes()).toBe(75);
  expect(playSprintChime).not.toHaveBeenCalled(); // no stale recovery alarm
  await act(async () => {
    jest.setSystemTime(started + 95 * 60000);
    window.dispatchEvent(new Event('pageshow'));
  });
  expect(timer.isTimerRunning).toBe(false);
  expect(tick.timeRemaining).toBe(0);
  expect(timer.activeTask.id).toBe('work');
});

test('distinct quiet phase cues fire once, even under DND or repeated visibility events', async () => {
  setDndActive(true);
  expect(unlockSprintAudio).toHaveBeenCalled();
  await act(async () => jest.advanceTimersByTime(75 * 60000));
  expect(playSprintChime.mock.calls).toEqual([['recovery']]);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  expect(playSprintChime).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTime(15 * 60000));
  expect(playSprintChime.mock.calls).toEqual([['recovery'], ['complete']]);
});

test('legacy checkpoints without running deadlines still restore paused', async () => {
  await act(async () => window.dispatchEvent(new Event('pagehide')));
  const legacy = JSON.parse(localStorage.getItem(SPRINT_CHECKPOINT_KEY));
  delete legacy.runningClock;
  await act(async () => root.unmount());
  localStorage.setItem(SPRINT_CHECKPOINT_KEY, JSON.stringify(legacy));
  await mount();
  expect(timer.isTimerRunning).toBe(false);
  expect(tick.timeRemaining).toBe(4500);
});

test('hidden time advances through both phases without automatically recording a completion', async () => {
  await act(async () => jest.advanceTimersByTime(120000));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    jest.advanceTimersByTime(2 * 60 * 60 * 1000);
  });
  expect(tick.timeRemaining).toBe(0);
  expect(timer.timerPhase).toBe('recovery');
  expect(timer.isTimerRunning).toBe(false);
  expect(timer.activeTask.id).toBe(task.id);
  await reopen();
  expect(timer.getActiveTaskMinutes()).toBe(75);
});

test('recovery keeps its deadline across reload and never adds focus minutes', async () => {
  await act(async () => jest.advanceTimersByTime(75 * 60000));
  await reopen();
  expect(timer.timerPhase).toBe('recovery');
  expect(tick.timeRemaining).toBe(900);
  expect(timer.isTimerRunning).toBe(true);
  expect(timer.getActiveTaskMinutes()).toBe(75);
  await act(async () => jest.advanceTimersByTime(15 * 60000));
  await reopen();
  expect(timer.activeTask.id).toBe(task.id);
  expect(tick.timeRemaining).toBe(0);
  expect(timer.getActiveTaskMinutes()).toBe(75);
});

test('per-Commitment accumulator baseline survives reopening', async () => {
  await act(async () => jest.advanceTimersByTime(180000));
  await act(async () => timer.switchTask({ id: 'next', title: 'Review it' }));
  await act(async () => jest.advanceTimersByTime(120000));
  await act(async () => timer.pauseTimer());
  await reopen(600000);
  expect(timer.getActiveTaskMinutes()).toBe(2);
});

test('pending request is written synchronously and its exact payload and confirmed result survive reopening', async () => {
  await act(async () => jest.advanceTimersByTime(180000));
  const snapshot = createCompletionSnapshot(timer.activeTask, 3, true, 'continue', {
    completion_event_id: 'original-event', timezone: 'America/Chicago',
    local_date: '2026-10-02', local_hour: 10,
  }, 'member-a');
  await act(async () => {
    timer.pauseTimer();
    timer.setSprintCompletion(snapshot);
    expect(JSON.parse(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).sprintCompletion.payload).toEqual(snapshot.payload);
  });
  await reopen(600000);
  expect(timer.sprintCompletion).toMatchObject({
    saving: false, wasRunning: false, action: 'continue', payload: snapshot.payload,
  });
  await act(async () => {
    timer.resumeTimer();
    timer.setSprintCompletion({ ...timer.sprintCompletion, saved: { log_id: 'confirmed' } });
  });
  expect(timer.isTimerRunning).toBe(false);
  await reopen();
  expect(timer.sprintCompletion.saved.log_id).toBe('confirmed');
});

test('logout and account changes clear memory and storage, including pending saves', async () => {
  await act(async () => root.render(view('member-b')));
  expect(timer.activeTask).toBeNull();
  expect(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).toBeNull();
  await act(async () => timer.startTask({ id: 'b', title: 'B work' }, 20));
  await act(async () => root.render(view(null)));
  expect(timer.activeTask).toBeNull();
  expect(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).toBeNull();
  await reopen(0, 'member-a');
  expect(timer.activeTask).toBeNull();
});

test('another account opening the browser cannot restore the previous owner', async () => {
  await reopen(0, 'member-b');
  expect(timer.activeTask).toBeNull();
  expect(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).not.toBeNull();
  await reopen(0, 'member-a');
  expect(timer.activeTask.id).toBe(task.id);
});

test.each(['json', 'version', 'duration', 'baseline', 'owner', 'payload'])('corrupted %s is discarded safely', async kind => {
  const s = JSON.parse(localStorage.getItem(SPRINT_CHECKPOINT_KEY));
  if (kind === 'version') s.version = 99;
  if (kind === 'duration') s.timeRemaining = -1;
  if (kind === 'baseline') s.taskBaseline = 100;
  if (kind === 'owner') s.ownerId = 'someone-else';
  if (kind === 'payload') s.sprintCompletion = { ownerId: 'member-a', payload: {} };
  await act(async () => root.unmount());
  localStorage.setItem(SPRINT_CHECKPOINT_KEY, kind === 'json' ? '{broken' : JSON.stringify(s));
  await mount();
  expect(timer.activeTask).toBeNull();
  expect(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).toBeNull();
});

test('stale active checkpoints expire without completing anything', async () => {
  await reopen(SPRINT_MAX_AGE_MS + 1);
  expect(timer.activeTask).toBeNull();
});

test('pending retries have a bounded longer retention window', async () => {
  await act(async () => timer.setSprintCompletion(createCompletionSnapshot(timer.activeTask, 1, true, 'finish', {
    completion_event_id: 'pending', timezone: 'UTC', local_date: '2026-10-02', local_hour: 10,
  }, 'member-a')));
  await reopen(COMPLETION_MAX_AGE_MS + 1);
  expect(timer.activeTask).toBeNull();
  expect(timer.sprintCompletion).toBeNull();
});

test('abandon and confirmed finish remove the durable checkpoint', async () => {
  await act(async () => timer.abandonSprint());
  expect(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).toBeNull();
  await act(async () => timer.startTask(task, 20));
  await act(async () => timer.completeTask());
  expect(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).toBeNull();
});

test('development StrictMode preserves hydration and leaves pending retries usable', async () => {
  await act(async () => timer.setSprintCompletion(createCompletionSnapshot(timer.activeTask, 1, true, 'finish', {
    completion_event_id: 'strict-pending', timezone: 'UTC', local_date: '2026-10-02', local_hour: 10,
  }, 'member-a')));
  await act(async () => root.unmount());
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<React.StrictMode>{view('member-a')}</React.StrictMode>));
  expect(timer.activeTask.id).toBe('work');
  expect(timer.sprintCompletion.saving).toBe(false);
  expect(timer.sprintCompletion.ownerVersion).toBe(timer.sprintOwnerVersionRef.current);
  expect(JSON.parse(localStorage.getItem(SPRINT_CHECKPOINT_KEY)).activeTask.id).toBe('work');
});