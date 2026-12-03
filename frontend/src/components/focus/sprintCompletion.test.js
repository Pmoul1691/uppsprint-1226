import { createCompletionSnapshot, saveCompletionSnapshot } from './sprintCompletion';

const task = { id: 'commitment-local', title: 'Draft the outline', startedAt: 100 };
const meta = {
  completion_event_id: 'evt-local',
  timezone: 'America/Chicago',
  local_date: '2026-10-01',
  local_hour: 15,
};
const snapshot = () => createCompletionSnapshot(task, 7, true, 'finish', meta, 'member-local');

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('snapshots measured focus minutes, not the selected duration or elapsed time', () => {
  const pending = snapshot();
  expect(pending.task).toEqual(task);
  expect(pending.task).not.toBe(task);
  expect(pending.ownerId).toBe('member-local');
  expect(pending.payload.duration_minutes).toBe(7);
  expect(pending.payload.completion_event_id).toBe('evt-local');
  expect(pending.action).toBe('finish');
});

test('retries reuse the exact saved session identity, date and duration', async () => {
  const pending = snapshot();
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: false, status: 503 })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ log_id: 'saved-local' }) });
  await expect(saveCompletionSnapshot(pending, '', 'local-token')).rejects.toThrow();
  await expect(saveCompletionSnapshot(pending, '', 'local-token')).resolves.toEqual({ log_id: 'saved-local' });
  expect(fetch.mock.calls[0][1].body).toBe(fetch.mock.calls[1][1].body);
});

test('does not accept an unconfirmed or malformed success response', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  await expect(saveCompletionSnapshot(snapshot(), '', 'local-token')).rejects.toThrow('not confirmed');
});

test('propagates network errors so the caller can preserve the timer', async () => {
  global.fetch = jest.fn().mockRejectedValue(new TypeError('offline'));
  await expect(saveCompletionSnapshot(snapshot(), '', 'local-token')).rejects.toThrow('offline');
});

test('does not submit a completion without authentication', async () => {
  global.fetch = jest.fn();
  await expect(saveCompletionSnapshot(snapshot(), '', null)).rejects.toThrow('Sign in again');
  expect(fetch).not.toHaveBeenCalled();
});

test('times out a hung request instead of leaving saving controls stuck', async () => {
  jest.useFakeTimers();
  global.fetch = jest.fn((_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  }));
  const result = saveCompletionSnapshot(snapshot(), '', 'local-token').catch(error => error);
  jest.advanceTimersByTime(15000);
  expect((await result).message).toBe('aborted');
});