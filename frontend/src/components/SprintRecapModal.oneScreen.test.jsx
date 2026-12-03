import { act } from 'react';
import { SprintRecapWatcher } from './SprintRecapModal';
import { createRoot } from 'react-dom/client';

const mount = async (element) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => { root.render(element); });
  return { host, unmount: () => { act(() => root.unmount()); host.remove(); } };
};

let mockQueued = false;
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/context/promptQueueSlots', () => ({
  usePromptQueue: () => ({ enabled: mockQueued }),
  usePromptSlot: (_name, wanted) => ({ active: wanted, dismiss: jest.fn() }),
}));

const recap = { last_recap: { just_ended: true, recap_key: 'r1', items: [{ name: 'Ana', intention: 'Call leads' }] } };

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.setItem('ultradia-token', 't');
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => recap }));
});
afterEach(() => { jest.useRealTimers(); localStorage.clear(); delete global.fetch; });

test('one-screen Today never polls for or shows the recap pop-up', async () => {
  mockQueued = true;
  const { host, unmount } = await mount(<SprintRecapWatcher />);
  await act(async () => { jest.advanceTimersByTime(10 * 60 * 1000); });
  expect(global.fetch).not.toHaveBeenCalled();
  expect(host.innerHTML).toBe('');
  unmount();
});

test('flag off still checks for a recap', async () => {
  mockQueued = false;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({}) }));
  const { unmount } = await mount(<SprintRecapWatcher />);
  await act(async () => { jest.advanceTimersByTime(4100); });
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('/api/coworking/overview'), expect.anything());
  unmount();
});
