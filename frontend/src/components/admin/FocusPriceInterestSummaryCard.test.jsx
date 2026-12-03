import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import FocusPriceInterestSummaryCard from './FocusPriceInterestSummaryCard';

global.IS_REACT_ACT_ENVIRONMENT = true;

let node;
let root;

beforeEach(() => {
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  node.remove();
  jest.restoreAllMocks();
});

test('displays account-backed answer totals and refreshes them', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ total: 4, counts: { yes: 2, no: 1, not_now: 1 } }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ total: 5, counts: { yes: 3, no: 1, not_now: 1 } }) });
  await act(async () => { root.render(<FocusPriceInterestSummaryCard token="admin-token" API_URL="" />); });
  expect(global.fetch).toHaveBeenCalledWith('/api/focus-price-interest/summary', {
    headers: { Authorization: 'Bearer admin-token' },
  });
  expect(node.textContent).toContain('4 responses');
  expect(node.textContent).toContain('Yes2 (50%)');
  expect(node.textContent).toContain('Skipped1 (25%)');

  await act(async () => { node.querySelector('button').click(); });
  expect(node.textContent).toContain('5 responses');
  expect(node.textContent).toContain('Yes3 (60%)');
});

test('shows an error rather than zero responses when loading fails', async () => {
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
  await act(async () => { root.render(<FocusPriceInterestSummaryCard token="admin-token" API_URL="" />); });
  expect(node.querySelector('[role="alert"]').textContent).toContain("Couldn't load answers");
  expect(node.textContent).not.toContain('0 responses');
});