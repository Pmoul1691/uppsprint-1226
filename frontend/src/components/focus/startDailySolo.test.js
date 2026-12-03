import { startDailySolo } from './startDailySolo';

const response = (body, ok = true) => ({ ok, json: async () => body });
afterEach(() => { localStorage.clear(); jest.restoreAllMocks(); });

test('explicit solo launch persists a real daily Sprint before timer handoff', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({ count: 4 }))
    .mockResolvedValueOnce(response({ session: {
      id: 'session-1', commitment_id: 'commitment-1', mode: 'solo', focus_duration_min: 5,
    } }));
  await startDailySolo({ userId: 'u1', scope: 'rg', title: 'Call buyers', operationId: 'retry-1' });
  const body = JSON.parse(global.fetch.mock.calls[1][1].body);
  expect(body).toMatchObject({ scope: 'rg', count: 4, mode: 'solo',
    intention: 'Call buyers', operation_id: 'retry-1' });
  expect(JSON.parse(localStorage.getItem('upsprint-stage1-session'))).toMatchObject({
    id: 'session-1', user_id: 'u1',
  });
  expect(JSON.parse(localStorage.getItem('ultradia-autostart-sprint'))).toMatchObject({
    commitmentId: 'commitment-1', preview_test: true,
  });
});

test('a rejected daily Sprint never starts a local-only timer', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({ count: 2 }))
    .mockResolvedValueOnce(response({ detail: 'Finish the active Sprint first' }, false));
  await expect(startDailySolo({ userId: 'u1', scope: 'public',
    title: 'Call buyers', operationId: 'retry-2' })).rejects.toThrow('Finish the active Sprint first');
  expect(localStorage.getItem('ultradia-autostart-sprint')).toBeNull();
});

test('a response from the previous account cannot start the next account timer', async () => {
  localStorage.setItem('ultradia-token', 'account-a');
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({ count: 2 }))
    .mockImplementationOnce(async () => {
      localStorage.setItem('ultradia-token', 'account-b');
      return response({ session: { id: 's1', commitment_id: 'c1' } });
    });
  await expect(startDailySolo({ userId: 'a', scope: 'public', title: 'Private work',
    operationId: 'retry-3' })).rejects.toThrow('Your account changed');
  expect(localStorage.getItem('ultradia-autostart-sprint')).toBeNull();
});

test('Today can start in place without leaving a delayed autostart behind', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({ count: 3 }))
    .mockResolvedValueOnce(response({ session: {
      id: 'session-in-place', commitment_id: 'commitment-in-place', mode: 'solo', focus_duration_min: 75,
    } }));
  const session = await startDailySolo({
    userId: 'u1', scope: 'public', title: 'Call buyers', operationId: 'retry-in-place', handoff: false,
  });
  expect(session.id).toBe('session-in-place');
  expect(JSON.parse(localStorage.getItem('upsprint-stage1-session'))).toMatchObject({ id: 'session-in-place' });
  expect(localStorage.getItem('ultradia-autostart-sprint')).toBeNull();
});
