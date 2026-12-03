import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TimerProvider, useTimer } from '../../context/TimerContext';
import { useFocusState } from './useFocusState';
jest.mock('../../context/sprintPersistence', () => ({
  ...jest.requireActual('../../context/sprintPersistence'),
  withSprintLock: (_, action) => action(),
}));

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('@/lib/queryClient', () => ({ queryClient: { invalidateQueries: jest.fn() } }));
jest.mock('@/lib/toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@/lib/planAccess', () => ({
  hasProAccess: () => false,
  useCommitmentAllowance: () => ({ data: {} }),
  invalidateCommitmentAllowance: jest.fn(),
  readApiError: jest.fn(),
}));
jest.mock('../../context/SprintProgramContext', () => ({
  __esModule: true, default: require('react').createContext(null),
}));
jest.mock('../../utils/analytics', () => ({
  __esModule: true,
  default: { sprintCompleted: jest.fn(), taskCompleted: jest.fn(), sprintAbandoned: jest.fn() },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
const first = { id: 'first', title: 'Write the outline', completed: false };
const next = { id: 'next', title: 'Review the outline', completed: false };
let root, container, timer, focus, resolveSave, resolveCommitment;
const setCommitments = jest.fn();
const ok = body => ({ ok: true, json: async () => body });
function Probe({ userId }) {
  timer = useTimer();
  focus = useFocusState({
    commitments: [first, next], setCommitments, user: { user_id: userId },
  });
  return null;
}
const view = userId => (
  <TimerProvider ownerId={userId}><Probe userId={userId} /></TimerProvider>
);
beforeEach(async () => {
  jest.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('ultradia-token', 'local-unit-token');
  resolveSave = null;
  resolveCommitment = null;
  global.fetch = jest.fn((url, options = {}) => {
    if (url.endsWith('/sprints/quick-complete')) return new Promise(resolve => { resolveSave = resolve; });
    if (url.endsWith('/commitments/first') && options.method === 'PUT') {
      return new Promise((resolve, reject) => {
        resolveCommitment = resolve;
        options.signal?.addEventListener('abort', () => reject(new Error('timeout')));
      });
    }
    return Promise.resolve(ok({ count: 0, sprint: null, rooms: [] }));
  });
  container = document.createElement('div');
  root = createRoot(container);
  await act(async () => root.render(view('member-a')));
  await act(async () => timer.startTask(first, 20, 1));
});
afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  jest.clearAllMocks();
});

test('Commitment done saves and closes the Sprint without starting another Commitment', async () => {
  let attempt;
  await act(async () => { attempt = focus.completeAndContinue(); });
  await act(async () => resolveSave(ok({ log_id: 'saved-a', total_sprints_completed: 1 })));
  await act(async () => { resolveCommitment(ok({})); await attempt; });
  expect(timer.activeTask).toBeNull();
  expect(timer.isTimerRunning).toBe(false);
  expect(focus.showBrainHealthPopup).toBe(true);
  expect(focus.lastSprintMeta.commitment_id).toBe('first');
});

test('discard requires confirmation and cancellation keeps the Sprint', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  await act(async () => focus.stopTask());
  expect(timer.activeTask.id).toBe('first');
  confirm.mockReturnValue(true);
  await act(async () => focus.stopTask());
  expect(timer.activeTask).toBeNull();
  confirm.mockRestore();
});

test('a late Commitment response cannot replace a new account’s timer', async () => {
  let attempt;
  await act(async () => { attempt = focus.completeAndContinue(); });
  await act(async () => resolveSave(ok({ log_id: 'saved-a', total_sprints_completed: 1 })));
  expect(resolveCommitment).not.toBeNull();
  await act(async () => root.render(view('member-b')));
  await act(async () => timer.startTask({ id: 'member-b-task', title: 'Member B work' }, 20));
  await act(async () => { resolveCommitment(ok({})); await attempt; });
  expect(timer.activeTask.id).toBe('member-b-task');
  expect(timer.sprintCompletionRef.current).toBeNull();
  expect(setCommitments).not.toHaveBeenCalled();
});

test('a hung Commitment update becomes retryable without repeating the saved Sprint', async () => {
  let attempt;
  await act(async () => { attempt = focus.completeAndContinue(); });
  await act(async () => resolveSave(ok({ log_id: 'saved-a', total_sprints_completed: 1 })));
  expect(focus.showBrainHealthPopup).toBe(false);
  await act(async () => { jest.advanceTimersByTime(15000); await attempt; });
  expect(focus.sprintCompletionError).toContain('Your Sprint is saved');
  expect(focus.showBrainHealthPopup).toBe(false);
  expect(timer.activeTask.id).toBe('first');
  expect(timer.isTimerRunning).toBe(false);
  let retry;
  await act(async () => { retry = focus.retrySprintCompletion(); });
  await act(async () => { resolveCommitment(ok({})); await retry; });
  expect(timer.activeTask).toBeNull();
  expect(focus.showBrainHealthPopup).toBe(true);
  expect(focus.lastSprintMeta).toMatchObject({ commitment_done: true, commitment_status: 'completed' });
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/sprints/quick-complete'))).toHaveLength(1);
});

async function reload() {
  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(view('member-a')));
}

test('a lost save response survives reload and retries the original measured request exactly', async () => {
  await act(async () => jest.advanceTimersByTime(180000));
  let abandoned;
  await act(async () => { abandoned = focus.finishSprint(); });
  const original = fetch.mock.calls.find(([url]) => url.endsWith('/sprints/quick-complete'))[1].body;
  const oldSave = resolveSave;
  await reload();
  expect(timer.getActiveTaskMinutes()).toBe(3);
  expect(timer.isTimerRunning).toBe(false);
  expect(focus.sprintCompletionError).toContain('Retry');
  // A late response from the unmounted page cannot clear the new checkpoint.
  await act(async () => { oldSave(ok({ log_id: 'already-saved' })); await abandoned; });
  expect(timer.activeTask.id).toBe('first');
  let retry;
  await act(async () => { retry = focus.retrySprintCompletion(); });
  const bodies = fetch.mock.calls.filter(([url]) => url.endsWith('/sprints/quick-complete')).map(([, options]) => options.body);
  expect(bodies).toEqual([original, original]);
  expect(JSON.parse(original).duration_minutes).toBe(3);
  await act(async () => { resolveSave(ok({ log_id: 'already-saved' })); await retry; });
  expect(timer.activeTask).toBeNull();
});

test('a confirmed save plus failed Commitment update restores without posting another Sprint or auto-resuming', async () => {
  let attempt;
  await act(async () => { attempt = focus.completeAndContinue(); });
  await act(async () => resolveSave(ok({ log_id: 'saved-a' })));
  await act(async () => { resolveCommitment({ ok: false }); await attempt; });
  await reload();
  expect(timer.sprintCompletion.saved.log_id).toBe('saved-a');
  let retry;
  await act(async () => { retry = focus.retrySprintCompletion(); });
  await act(async () => { resolveCommitment(ok({})); await retry; });
  expect(timer.activeTask).toBeNull();
  expect(timer.isTimerRunning).toBe(false);
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/sprints/quick-complete'))).toHaveLength(1);
});

test('a historical server live record is never adopted or completed by a restored timer', async () => {
  localStorage.setItem('ultradia-unified-sprint-id:member-a', JSON.stringify({
    id: 'historical', sprintStartTime: 100,
  }));
  const previousFetch = fetch;
  global.fetch = jest.fn((url, options) => url.endsWith('/sprints/active')
    ? Promise.resolve(ok({ sprint: { sprint_id: 'historical' } }))
    : previousFetch(url, options));
  await reload();
  let attempt;
  await act(async () => { attempt = focus.finishSprint(); });
  await act(async () => { resolveSave(ok({ log_id: 'saved' })); await attempt; });
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/sprints/historical/end'))).toBe(false);
});

test('finishing a timer without a saved Commitment does not claim one remains open', async () => {
  await act(async () => timer.startTask({ title: 'Personal focused work' }, 20));
  let attempt;
  await act(async () => { attempt = focus.finishSprint(); });
  await act(async () => { resolveSave(ok({ log_id: 'personal-timer-log' })); await attempt; });
  expect(timer.activeTask).toBeNull();
  expect(focus.lastSprintMeta).toMatchObject({ commitment_done: false, commitment_open: false, commitment_status: null });
  expect(focus.showBrainHealthPopup).toBe(true);
});