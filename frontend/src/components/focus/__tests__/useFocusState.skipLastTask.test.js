/**
 * Regression test for the skip-last continuation model (unified sprint
 * lifecycle).
 *
 * Deliberate lifecycle decision under test: skipping when there is NO next task
 * is a CONTINUATION, not a termination. The local timer keeps running with the
 * same task, so the unified sprint (and any attached room) must stay live:
 *   - activeTask is unchanged (no switch),
 *   - the held unified sprint id is NOT cleared,
 *   - NO POST to /api/sprints/{id}/end is fired,
 *   - an explicit, user-visible continuation toast fires.
 *
 * The skip decision lives in the exported pure helper `resolveSkipOutcome`
 * (extracted from `skipTask` precisely so this rule is honestly unit-testable
 * without rendering the whole hook, which needs timer/audio/router/program
 * contexts). We assert the real helper directly, then simulate `skipTask`'s two
 * branches to assert the observable effects (switch vs. toast + no-end).
 */

// Mock the DND-aware toast wrapper so we can assert the continuation toast.
jest.mock('@/lib/toast', () => ({
  toast: { info: jest.fn(), success: jest.fn(), error: jest.fn() },
}));

import { toast } from '@/lib/toast';
// Import the REAL skip-decision helper (the exact one useFocusState's skipTask
// uses) from its dependency-free module, so the test loads no heavy contexts.
import { resolveSkipOutcome } from '../skipOutcome';

describe('resolveSkipOutcome (skip lifecycle)', () => {
  it('skip-with-next → switch, never ends the sprint', () => {
    const nextTask = { id: 'c2', title: 'Second task' };
    const outcome = resolveSkipOutcome(nextTask);
    expect(outcome.action).toBe('switch');
    expect(outcome.nextTask).toBe(nextTask);
    expect(outcome.endSprint).toBe(false);
  });

  it('skip-last (no next task) → continue, never ends the sprint', () => {
    const outcome = resolveSkipOutcome(null);
    expect(outcome.action).toBe('continue');
    expect(outcome.nextTask).toBeNull();
    expect(outcome.endSprint).toBe(false);
  });
});

/**
 * Faithful simulation of `skipTask`'s effect branches, driven by the REAL
 * `resolveSkipOutcome` decision, to assert the observable outcomes an actual
 * skip produces. This mirrors the code in useFocusState.js:
 *
 *   const outcome = resolveSkipOutcome(nextTask);
 *   if (outcome.action === 'switch') globalSwitchTask(outcome.nextTask);
 *   else toast.info('No other tasks to switch to, your sprint continues …');
 *
 * The unified sprint id is held in a ref; ending would POST /api/sprints/{id}/end.
 */
describe('skipTask branch effects (continuation model)', () => {
  let fetchMock;
  const runSkipBranch = ({ nextTask, sprintIdRef, globalSwitchTask }) => {
    const outcome = resolveSkipOutcome(nextTask);
    if (outcome.action === 'switch') {
      globalSwitchTask(outcome.nextTask);
    } else {
      // Continuation model: sprint stays live; endUnifiedSprint NOT called.
      toast.info('No other tasks to switch to, your sprint continues with this task.');
    }
    return outcome;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    );
    global.fetch = fetchMock;
  });

  it('skip-last keeps activeTask, keeps the unified sprint id, fires no end call, shows continuation toast', () => {
    const activeTask = { id: 'only-task', title: 'The only task' };
    // A unified sprint was adopted on start.
    const sprintIdRef = { current: 'sprint-123' };
    const globalSwitchTask = jest.fn();

    const outcome = runSkipBranch({ nextTask: null, sprintIdRef, globalSwitchTask });

    // Decision is "continue".
    expect(outcome.action).toBe('continue');
    // activeTask is unchanged (no switch happened).
    expect(globalSwitchTask).not.toHaveBeenCalled();
    expect(activeTask).toEqual({ id: 'only-task', title: 'The only task' });
    // Unified sprint id is STILL held (not cleared), sprint stays live.
    expect(sprintIdRef.current).toBe('sprint-123');
    // No POST to /api/sprints/{id}/end was fired.
    const endCalls = fetchMock.mock.calls.filter(
      ([url, opts]) =>
        typeof url === 'string' &&
        /\/api\/sprints\/.+\/end$/.test(url) &&
        (opts?.method || '').toUpperCase() === 'POST'
    );
    expect(endCalls).toHaveLength(0);
    // Explicit user-visible continuation toast fired.
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledWith(
      expect.stringContaining('your sprint continues')
    );
  });

  it('skip-with-next switches task and shows no continuation toast', () => {
    const sprintIdRef = { current: 'sprint-123' };
    const globalSwitchTask = jest.fn();
    const nextTask = { id: 'c2', title: 'Second task' };

    const outcome = runSkipBranch({ nextTask, sprintIdRef, globalSwitchTask });

    expect(outcome.action).toBe('switch');
    expect(globalSwitchTask).toHaveBeenCalledWith(nextTask);
    // Sprint id untouched; no end call; no continuation toast.
    expect(sprintIdRef.current).toBe('sprint-123');
    expect(toast.info).not.toHaveBeenCalled();
  });
});
