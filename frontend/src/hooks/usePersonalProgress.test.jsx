import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import usePersonalProgress, { validatePersonalProgress } from './usePersonalProgress';
import { authFetch } from '@/lib/queryClient';

jest.mock('@/lib/queryClient', () => ({ authFetch: jest.fn() }));
const payload = { sprints_completed: 0, commitments_completed: 0, focus_minutes: 0, history: [], daily: [] };
let root, host, client;
beforeEach(() => {
  authFetch.mockReset();
  authFetch.mockResolvedValue(payload);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  client.clear();
});
function Probe({ user = { user_id: 'owner' }, period = 'week' }) {
  const query = usePersonalProgress(user, period);
  return <span>{query.data?.sprints_completed ?? 'loading'}</span>;
}
async function render(props = {}) {
  await act(async () => {
    root.render(<QueryClientProvider client={client}><Probe {...props} /></QueryClientProvider>);
    await new Promise(resolve => setTimeout(resolve, 20));
  });
}
test('rejects malformed or missing data instead of presenting invented zeroes', () => {
  expect(() => validatePersonalProgress({})).toThrow();
  expect(() => validatePersonalProgress({ ...payload, focus_minutes: NaN })).toThrow();
  expect(validatePersonalProgress(payload)).toBe(payload);
});
test('uses the same period endpoint and isolates account caches', async () => {
  await render();
  expect(authFetch).toHaveBeenCalledWith('/api/stats/personal-results?period=week');
  await render({ period: 'today' });
  expect(authFetch).toHaveBeenCalledWith('/api/stats/personal-results?period=today');
  await render({ user: { user_id: 'another-owner' } });
  expect(client.getQueryCache().getAll().filter(query => query.queryKey.includes('another-owner'))).toHaveLength(1);
});
test.each(['ultradia-sprint-completed', 'upsprint:sprint-day-updated'])('refreshes immediately after %s', async event => {
  await render();
  authFetch.mockResolvedValue({ ...payload, sprints_completed: 1 });
  await act(async () => {
    window.dispatchEvent(new Event(event));
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  expect(authFetch.mock.calls.length).toBeGreaterThan(1);
  expect(client.getQueryData(['stats', 'personal-results', 'owner', undefined, 'week']).sprints_completed).toBe(1);
});
test('refreshes when a Commitment completion invalidates the shared list', async () => {
  client.setQueryData(['commitments'], []);
  await render();
  authFetch.mockResolvedValue({ ...payload, commitments_completed: 1 });
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['commitments'] });
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  expect(client.getQueryData(['stats', 'personal-results', 'owner', undefined, 'week']).commitments_completed).toBe(1);
});
