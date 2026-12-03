import React, { act, StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { TimerProvider, useTimer } from '../../context/TimerContext';
import { useFocusState } from './useFocusState';
import { toast } from '@/lib/toast';
jest.mock('../../context/sprintPersistence', () => ({
  ...jest.requireActual('../../context/sprintPersistence'),
  withSprintLock: (_, action) => action(),
}));

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('@/lib/queryClient', () => ({ queryClient: { invalidateQueries: jest.fn() } }));
jest.mock('@/lib/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@/lib/planAccess', () => ({
  ...jest.requireActual('@/lib/planAccess'),
  hasProAccess: () => false,
  useCommitmentAllowance: () => ({ data: { remaining: 0 } }),
  invalidateCommitmentAllowance: jest.fn(),
}));
jest.mock('../../context/SprintProgramContext', () => ({
  __esModule: true, default: require('react').createContext(null),
}));
jest.mock('../../utils/analytics', () => ({
  __esModule: true,
  default: {
    sprintStarted: jest.fn(), onboardingSprintStarted: jest.fn(),
    sprintCompleted: jest.fn(), taskCompleted: jest.fn(),
  },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
const title = 'Write the first brief';
const key = 'first-intent-stable-key';
let root, timer, focus, rows, serverRows, failCreate, pendingCreate;
const ok = body => ({ ok: true, json: async () => body });
const posts = () => fetch.mock.calls.filter(([url, opts]) => url.endsWith('/api/commitments') && opts?.method === 'POST');
function Probe() {
  const [commitments, setCommitments] = useState([]);
  rows = commitments;
  timer = useTimer();
  focus = useFocusState({ commitments, setCommitments, user: { user_id: 'new-free-member' } });
  return null;
}
async function mount() {
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(
    <StrictMode><TimerProvider ownerId="new-free-member"><Probe /></TimerProvider></StrictMode>,
  ));
  await act(async () => { jest.advanceTimersByTime(600); });
}
beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('ultradia-token', 'unit-token');
  localStorage.setItem('ultradia-autostart-sprint', JSON.stringify({
    title, duration: 45, commitmentKey: key, ts: Date.now(),
  }));
  serverRows = [];
  failCreate = null;
  pendingCreate = null;
  global.fetch = jest.fn(async (url, opts = {}) => {
    if (url.endsWith('/api/commitments') && opts.method === 'POST') {
      if (pendingCreate) return pendingCreate;
      if (failCreate) return { ok: false, status: failCreate.status, json: async () => ({ detail: failCreate.detail }) };
      const saved = { id: 'saved-first-id', title, completed: false, ...JSON.parse(opts.body) };
      serverRows.push(saved);
      return ok(saved);
    }
    if (url.endsWith('/api/commitments')) return ok(serverRows);
    if (url.endsWith('/api/sprints/quick-complete')) return ok({ log_id: 'first-log', total_sprints_completed: 1 });
    return ok({ sprint: null, rooms: [] });
  });
});
afterEach(async () => {
  await act(async () => root?.unmount());
  jest.useRealTimers();
  jest.clearAllMocks();
});

test('Strict Mode saves the new first action once and keeps its ID through finish', async () => {
  await mount();
  expect(posts()).toHaveLength(1);
  expect(JSON.parse(posts()[0][1].body).idempotency_key).toBe(key);
  expect(timer.activeTask.id).toBe('saved-first-id');
  expect(rows).toHaveLength(1);
  expect(localStorage.getItem('ultradia-autostart-sprint')).toBeNull();
  await act(async () => { await focus.finishSprint(); });
  expect(timer.activeTask).toBeNull();
  expect(rows[0].id).toBe('saved-first-id');
  expect(rows[0].completed).toBe(false);
  expect(fetch.mock.calls.filter(([, opts]) => opts?.method === 'PUT'
    && JSON.parse(opts.body).completed === true)).toHaveLength(0);
});

test('reuses an open server match even when the app list has not loaded', async () => {
  serverRows = [{ id: 'existing-first-id', title: ` ${title} `, completed: false }];
  await mount();
  expect(posts()).toHaveLength(0);
  expect(timer.activeTask.id).toBe('existing-first-id');
  expect(rows[0].id).toBe('existing-first-id');
});

test('a completed title is not reused as the new action', async () => {
  serverRows = [{ id: 'old-completed', title, completed: true }];
  await mount();
  expect(posts()).toHaveLength(1);
  expect(timer.activeTask.id).toBe('saved-first-id');
});

test.each([
  { status: 503, detail: 'Could not save your Commitment.' },
  { status: 402, detail: { code: 'commitment_daily_limit', message: 'You have used today’s three new Commitments.' } },
])('failed save ($status) is honest and personal timer use stays unlimited', async error => {
  failCreate = error;
  await mount();
  expect(timer.activeTask).toBeNull();
  expect(rows).toEqual([]);
  expect(focus.showSprintSetup).toBe(true);
  const [, options] = toast.error.mock.calls.at(-1);
  expect(options.description).toContain('not confirmed saved');
  expect(options.action.label).toBe('Start timer only');
  await act(async () => { options.action.onClick(); });
  expect(timer.activeTask.title).toBe(title);
  expect(timer.activeTask.id).toBeNull();
  expect(posts()).toHaveLength(1);
});

test('rapid retries share one pending create and preserve the failed operation key', async () => {
  failCreate = { status: 503, detail: 'Try again.' };
  await mount();
  const task = focus.pendingTask;
  expect(task.commitmentKey).toBe(key);
  failCreate = null;
  let resolveCreate;
  pendingCreate = new Promise(resolve => { resolveCreate = resolve; });
  let attempt;
  await act(async () => {
    attempt = focus.handleSprintStart(task, 45, 15, [title]);
    focus.handleSprintStart(task, 45, 15, [title]);
  });
  expect(posts()).toHaveLength(2);
  expect(posts().map(([, opts]) => JSON.parse(opts.body).idempotency_key)).toEqual([key, key]);
  await act(async () => {
    resolveCreate(ok({ id: 'retried-first-id', title, completed: false }));
    await attempt;
  });
  expect(timer.activeTask.id).toBe('retried-first-id');
  expect(rows).toHaveLength(1);
});