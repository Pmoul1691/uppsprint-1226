import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { authFetch } from '@/lib/queryClient';
import OneDayFirstLoginSetup from './OneDayFirstLoginSetup';
jest.mock('@/lib/queryClient', () => ({ authFetch: jest.fn() }));

let root;
let container;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  authFetch.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const render = (id) => act(async () => root.render(<OneDayFirstLoginSetup user={{ user_id: id }} />));

test('a delayed setup response cannot overwrite the next account', async () => {
  let resolveFirst;
  authFetch.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
    .mockResolvedValueOnce({ eligible: true, setup_completed: false });
  await render('first');
  await render('second');
  expect(container.querySelector('[data-testid="oneday-first-login-setup"]')).not.toBeNull();
  await act(async () => resolveFirst({ eligible: false, setup_completed: true }));
  expect(container.querySelector('[data-testid="oneday-first-login-setup"]')).not.toBeNull();
});

test('dismissing one account does not dismiss setup for another', async () => {
  authFetch.mockResolvedValue({ eligible: true, setup_completed: false });
  await render('first');
  await act(async () => container.querySelector('[data-testid="button-dismiss-oneday-setup"]').click());
  expect(container.querySelector('[data-testid="oneday-first-login-setup"]')).toBeNull();
  await render('second');
  expect(container.querySelector('[data-testid="oneday-first-login-setup"]')).not.toBeNull();
  expect(localStorage.getItem('upsprint-oneday-setup-dismissed-first')).toBe('true');
  expect(localStorage.getItem('upsprint-oneday-setup-dismissed-second')).toBeNull();
});
