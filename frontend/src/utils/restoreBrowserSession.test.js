import { restoreBrowserSession } from './restoreBrowserSession';

const reply = (status, body = {}) => ({ status, ok: status === 200, json: async () => body });
beforeEach(() => { localStorage.clear(); global.fetch = jest.fn(); });
afterEach(() => jest.restoreAllMocks());

test.each([500, 502, 503, 429])('does not delete a saved token on %s', async status => {
  localStorage.setItem('ultradia-token', 'existing');
  fetch.mockResolvedValue(reply(status));
  expect(await restoreBrowserSession('')).toBeNull();
  expect(localStorage.getItem('ultradia-token')).toBe('existing');
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each([null, 'expired'])('recovers cookie session after rejected bearer %s', async token => {
  if (token) localStorage.setItem('ultradia-token', token);
  fetch.mockResolvedValueOnce(reply(401))
    .mockResolvedValueOnce(reply(200, { token: 'recovered' }))
    .mockResolvedValueOnce(reply(200, { user_id: 'agent' }));
  expect(await restoreBrowserSession('', { fultonGrace: true })).toEqual({ user_id: 'agent' });
  expect(localStorage.getItem('ultradia-token')).toBe('recovered');
  expect(fetch.mock.calls[1]).toEqual(['/api/auth/recover', { method: 'POST', credentials: 'include' }]);
  expect(fetch.mock.calls[2][1].headers.Authorization).toBe('Bearer recovered');
});

test('successful bearer is not replaced by a different cookie identity', async () => {
  localStorage.setItem('ultradia-token', 'member-a');
  fetch.mockResolvedValue(reply(200, { user_id: 'a' }));
  expect(await restoreBrowserSession('', { fultonGrace: true })).toEqual({ user_id: 'a' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('existing database-cookie authentication needs no recovery', async () => {
  fetch.mockResolvedValue(reply(200, { user_id: 'cookie-member' }));
  expect(await restoreBrowserSession('')).toEqual({ user_id: 'cookie-member' });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('a successful JWT-cookie check bootstraps Bearer before returning the user', async () => {
  fetch.mockResolvedValueOnce({ ...reply(200, { user_id: 'cookie' }),
    headers: { get: name => name === 'X-Session-Recovery' ? 'required' : null } })
    .mockResolvedValueOnce(reply(200, { token: 'original-jwt' }))
    .mockResolvedValueOnce(reply(200, { user_id: 'cookie' }));
  expect(await restoreBrowserSession('')).toEqual({ user_id: 'cookie' });
  expect(localStorage.getItem('ultradia-token')).toBe('original-jwt');
  expect(fetch.mock.calls[2][1].headers.Authorization).toBe('Bearer original-jwt');
});

test('temporary recovery error preserves the saved bearer', async () => {
  localStorage.setItem('ultradia-token', 'keep');
  fetch.mockResolvedValueOnce(reply(401)).mockResolvedValueOnce(reply(503));
  expect(await restoreBrowserSession('')).toBeNull();
  expect(localStorage.getItem('ultradia-token')).toBe('keep');
});

test('expired cookie and bearer require sign-in', async () => {
  localStorage.setItem('ultradia-token', 'expired');
  fetch.mockResolvedValue(reply(401));
  expect(await restoreBrowserSession('', { fultonGrace: true })).toBeNull();
  expect(localStorage.getItem('ultradia-token')).toBeNull();
});

test('network errors preserve the token', async () => {
  localStorage.setItem('ultradia-token', 'existing');
  fetch.mockRejectedValue(new Error('network'));
  await expect(restoreBrowserSession('')).rejects.toThrow('network');
  expect(localStorage.getItem('ultradia-token')).toBe('existing');
});
