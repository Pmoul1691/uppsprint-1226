import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TimerProvider, useTimer, useTimerTick } from './TimerContext';
jest.mock('./sprintPersistence', () => ({
  ...jest.requireActual('./sprintPersistence'),
  withSprintLock: (_, action) => action(),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;
let timer;
let tick;
function Probe() {
  timer = useTimer();
  tick = useTimerTick();
  return null;
}

beforeEach(async () => {
  jest.useFakeTimers();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  container = document.createElement('div');
  root = createRoot(container);
  await act(async () => root.render(<TimerProvider><Probe /></TimerProvider>));
  await act(async () => timer.startTask({ id: 'local', title: 'Draft the outline' }, 20, 1));
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
});

test('a pending completion preserves the task and prevents resume, replacement or discard', async () => {
  await act(async () => jest.advanceTimersByTime(180000));
  expect(timer.getActiveTaskMinutes()).toBe(3);
  const task = timer.activeTask;
  await act(async () => {
    timer.pauseTimer();
    timer.setSprintCompletion({ saving: false, error: 'retry', ownerId: 'member-local' });
  });
  const remaining = tick.timeRemaining;
  await act(async () => {
    timer.resumeTimer();
    timer.abandonSprint();
    timer.startTask({ id: 'other' }, 45);
    timer.switchTask({ id: 'other' });
    expect(timer.completeTask()).toBeNull();
    jest.advanceTimersByTime(10000);
  });
  expect(timer.activeTask).toBe(task);
  expect(timer.isTimerRunning).toBe(false);
  expect(tick.timeRemaining).toBe(remaining);
  expect(timer.getActiveTaskMinutes()).toBe(3);
});

test('a confirmed save can release the pending transaction and clear the timer', async () => {
  await act(async () => {
    timer.pauseTimer();
    timer.setSprintCompletion({ saving: true });
  });
  await act(async () => {
    timer.setSprintCompletion(null);
    expect(timer.completeTask().task.id).toBe('local');
  });
  expect(timer.activeTask).toBeNull();
  expect(timer.isTimerRunning).toBe(false);
  expect(tick.timeRemaining).toBe(0);
});

test('recovery can end without losing the task that still needs an explicit finish', async () => {
  await act(async () => jest.advanceTimersByTime(75 * 60000));
  await act(async () => jest.advanceTimersByTime(15 * 60000));
  expect(timer.timerPhase).toBe('recovery');
  expect(timer.isTimerRunning).toBe(false);
  expect(timer.activeTask.id).toBe('local');
  expect(timer.getActiveTaskMinutes()).toBe(75);
});

test('switching accounts invalidates an old transaction even without the Focus page mounted', async () => {
  await act(async () => timer.setSprintCompletion({ saving: true, ownerId: 'old-member' }));
  const previousVersion = timer.sprintOwnerVersionRef.current;
  await act(async () => root.render(
    <TimerProvider ownerId="new-member"><Probe /></TimerProvider>,
  ));
  expect(timer.sprintCompletionRef.current).toBeNull();
  expect(timer.activeTask).toBeNull();
  expect(timer.sprintOwnerVersionRef.current).toBe(previousVersion + 1);
  await act(async () => timer.startTask({ id: 'new-task', title: 'New member work' }, 20));
  expect(timer.activeTask.id).toBe('new-task');
});