import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import PresencePanel from './PresencePanel';
jest.mock('../CreateRoomNowButton', () => () => null);
jest.mock('@/lib/toast', () => ({ toast: Object.assign(jest.fn(), { error: jest.fn() }) }));

test('partner choice waits for presence and sends an explicit Boolean', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('ultradia-token', 'test');
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host);
  const original = global.fetch;
  let resolveFirst;
  let looking = false;
  global.fetch = jest.fn((url, options) => {
    if (options.method === 'POST') looking = JSON.parse(options.body).looking;
    const result = { ok: true, json: async () => ({ me_looking: looking, online: [], lookers: [] }) };
    return global.fetch.mock.calls.length === 1 ? new Promise(resolve => { resolveFirst = () => resolve(result); }) : Promise.resolve(result);
  });
  try {
    await act(async () => root.render(<PresencePanel />));
    expect(host.querySelector('[data-testid="presence-looking-toggle"]').disabled).toBe(true);
    await act(async () => resolveFirst());
    expect(host.querySelector('[data-testid="presence-looking-toggle"]').disabled).toBe(false);
    await act(async () => host.querySelector('[data-testid="presence-looking-toggle"]').click());
    expect(looking).toBe(true);
    expect(global.fetch.mock.calls.find(([, options]) => options.method === 'POST')[1].body).toBe('{"looking":true}');
  } finally { act(() => root.unmount()); host.remove(); global.fetch = original; localStorage.removeItem('ultradia-token'); }
});
