import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { CircleBoard } from './CircleLayer';

global.IS_REACT_ACT_ENVIRONMENT = true;

let root;
let node;
const boardResponse = (overrides = {}) => ({
  circle: null,
  members: [{ user_id: 'member-7', name: 'Sam Lee', presence: 'offline', streak: 2, intentions: [{ session_id: 's-1', ordinal: 1, intention: 'Draft the outline', result: 'done', mode: 'solo', started_at: '2025-04-12T10:00:00Z' }] }],
  can_match: true,
  first_done: true,
  recap_enabled: false,
  notifications: [{ id: 'notice-1', text: 'A member started a Sprint.', created_at: '2025-04-12T10:00:00Z' }],
  waiting: false,
  ...overrides,
});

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

test('loads only the account Circle board and acknowledges visible notices inline', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => boardResponse() })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ acknowledged: ['notice-1'] }) });
  await act(async () => { root.render(<CircleBoard />); });
  expect(global.fetch).toHaveBeenNthCalledWith(1, '/api/circle-layer/me', expect.objectContaining({ credentials: 'include' }));
  expect(global.fetch).toHaveBeenNthCalledWith(2, '/api/circle-layer/notifications/read', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ ids: ['notice-1'] }),
  }));
  expect(node.textContent).toContain('Draft the outline');
  expect(node.textContent).toContain('A member started a Sprint.');
  expect(node.textContent).toContain('Want people expecting you tomorrow?');
  expect(node.textContent).toContain('Match me with one partner');
  expect(node.querySelector('[role="alert"]')).toBeNull();
});

test('the first-result prompt stays hidden until a real result exists', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce({
    ok: true,
    json: async () => boardResponse({
      first_done: false,
      members: [{ user_id: 'member-7', name: 'Sam Lee', intentions: [{ session_id: 's-1', ordinal: 1, intention: 'Draft', result: null }] }],
      notifications: [],
    }),
  });
  await act(async () => { root.render(<CircleBoard />); });
  expect(node.querySelector('[data-testid="circle-first-result-match"]')).toBeNull();
});

test('first Done offers matching even before a Circle roster exists', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, json: async () => boardResponse({ members: [], notifications: [] }),
  });
  await act(async () => { root.render(<CircleBoard compactEmpty />); });
  expect(node.querySelector('[data-testid="circle-first-result-match"]')).not.toBeNull();
});

test('workspace board reads and matches inside the same organization scope', async () => {
  global.fetch = jest.fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => boardResponse(),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => boardResponse({ circle: { circle_id: 'circle-rg', name: 'RG Circle', member_count: 2 }, notifications: [] }),
    });
  await act(async () => { root.render(<CircleBoard organizationId="org-rg" />); });
  expect(global.fetch).toHaveBeenNthCalledWith(1, '/api/circle-layer/me?organization_id=org-rg', expect.objectContaining({
    credentials: 'include',
  }));
  await act(async () => {
    Array.from(node.querySelectorAll('button')).find((button) => button.textContent.includes('Match me with one partner'))?.click();
  });
  expect(global.fetch).toHaveBeenCalledWith('/api/circle-layer/match', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ kind: 'partner', organization_id: 'org-rg' }),
  }));
});
