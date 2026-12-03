import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import useWalkthrough from './useWalkthrough';

global.IS_REACT_ACT_ENVIRONMENT = true;

const HookProbe = ({ userId }) => {
  const state = useWalkthrough(userId);
  return (
    <div>
      <output data-testid="walkthrough-state">{state.record ? `${state.record.role}:${state.record.status}:${state.record.eligible}` : 'empty'}</output>
      <output data-testid="walkthrough-error">{state.loadError ? 'error' : 'ok'}</output>
      <output data-testid="walkthrough-save-error">{state.saveError || 'none'}</output>
      <button type="button" onClick={() => state.saveStatus('skipped')}>Skip</button>
      <button type="button" onClick={() => state.refresh()}>Refresh</button>
    </div>
  );
};

const renderHook = async () => {
  localStorage.setItem('ultradia-token', 'session-token');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<HookProbe userId="member-7" />); });
  return { container, root };
};

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  jest.restoreAllMocks();
});

test('loads server-derived role and sends authenticated status updates', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ role: 'leader', status: 'new', eligible: true, version: 1 }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ status: 'skipped', version: 1 }),
    });
  const { container, root } = await renderHook();
  expect(container.querySelector('[data-testid="walkthrough-state"]').textContent).toBe('leader:new:true');
  await act(async () => { container.querySelector('button').click(); });
  expect(global.fetch).toHaveBeenNthCalledWith(1, expect.stringContaining('/api/walkthrough'), expect.objectContaining({
    credentials: 'include',
    headers: expect.objectContaining({ Authorization: 'Bearer session-token' }),
  }));
  expect(global.fetch).toHaveBeenNthCalledWith(2, expect.stringContaining('/api/walkthrough'), expect.objectContaining({
    method: 'PUT',
    body: JSON.stringify({ status: 'skipped' }),
    credentials: 'include',
  }));
  expect(container.querySelector('[data-testid="walkthrough-state"]').textContent).toBe('leader:skipped:false');
  await act(async () => { root.unmount(); });
});

test('failed status writes remain visibly retryable instead of claiming persistence', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  global.fetch = jest.fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ role: 'member', status: 'new', eligible: true, version: 1 }),
    })
    .mockResolvedValueOnce({ ok: false, status: 503 });
  const { container, root } = await renderHook();
  await act(async () => { container.querySelector('button').click(); });
  expect(container.querySelector('[data-testid="walkthrough-state"]').textContent).toBe('member:new:true');
  expect(container.querySelector('[data-testid="walkthrough-save-error"]').textContent).toBe('skipped');
  await act(async () => { root.unmount(); });
});

test('failed status lookup is exposed for manual replay retry', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  global.fetch = jest.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ role: 'coach', status: 'completed', eligible: false, version: 1 }),
    });
  const { container, root } = await renderHook();
  expect(container.querySelector('[data-testid="walkthrough-error"]').textContent).toBe('error');
  await act(async () => { container.querySelectorAll('button')[1].click(); });
  expect(container.querySelector('[data-testid="walkthrough-state"]').textContent).toBe('coach:completed:false');
  expect(container.querySelector('[data-testid="walkthrough-error"]').textContent).toBe('ok');
  await act(async () => { root.unmount(); });
});

test('completed is saved as server-confirmed and a stale skip cannot downgrade completion', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ role: 'member', status: 'completed', eligible: false, version: 1 }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ status: 'completed', version: 1 }),
    });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<HookProbe userId="member-7" />); });
  await act(async () => { container.querySelector('button').click(); });
  expect(container.querySelector('[data-testid="walkthrough-state"]').textContent).toBe('member:completed:false');
  expect(container.querySelector('[data-testid="walkthrough-save-error"]').textContent).toBe('none');
  await act(async () => { root.unmount(); });
});
