import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CoachingClients from './CoachingClients';
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const draft = {
  draft_id: 7, user_id: 22, brand: 'fulton_grace', status: 'ready',
  content: {
    session_overview: 'Original overview', key_wins: ['Win one'], pull_quote: '',
    pipeline: '', strategies: [], action_items: [
      { n: 1, action: 'Send proposal', owner: 'Client', due: 'Friday' },
      { n: 2, action: 'Review invoice', owner: 'Peter' },
    ], open_items: ['Open question'], key_insights: ['Insight'], closing_quote: '',
    agenda_items: ['Check in'], agenda_closing_quote: '', needs_review: true,
  },
};

const setup = async (documentResponse = { ok: true, blob: async () => new Blob(['doc']) }) => {
  global.fetch = jest.fn((url, options = {}) => {
    if (url.endsWith('/api/admin/coaching-clients')) return Promise.resolve({ ok: true, json: async () => ({ pending_requests: [{ request_id: 4, email: 'new@example.com' }], active_clients: [{ user_id: 22, email: 'client@example.com' }] }) });
    if (url.includes('/transcripts')) return Promise.resolve({ ok: true, json: async () => ({ draft_id: 7 }) });
    if (url.endsWith('/drafts')) return Promise.resolve({ ok: true, json: async () => ({ drafts: [{ draft_id: 7 }] }) });
    if (url.includes('/drafts/7/document')) return Promise.resolve(documentResponse);
    if (url.includes('/drafts/7/approve')) return Promise.resolve({ ok: true, json: async () => draft });
    if (url.includes('/drafts/7') && options.method === 'PUT') return Promise.resolve({ ok: true, json: async () => draft });
    if (url.includes('/drafts/7')) return Promise.resolve({ ok: true, json: async () => draft });
    return Promise.resolve({ ok: true, json: async () => ({}) });
  });
  const container = document.createElement('div'); document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(<CoachingClients API_URL="https://api.test" token="token" />); });
  await act(async () => {});
  return { container, root };
};

afterEach(() => { document.body.innerHTML = ''; jest.restoreAllMocks(); });
jest.mock('@/lib/undoableAction', () => ({ deferWithUndo: jest.fn() }));
const { deferWithUndo } = require('@/lib/undoableAction');
beforeEach(() => { deferWithUndo.mockResolvedValue(true); });

test('uses the pending_requests and active_clients list contract', async () => {
  const { container, root } = await setup();
  expect(container.querySelector('[data-testid="coaching-request-4"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="select-coaching-client-22"]')).not.toBeNull();
  await act(async () => root.unmount());
});

test('uses approve and decline request URLs', async () => {
  const { container, root } = await setup();
  await act(async () => container.querySelector('[data-testid="approve-request-4"]').click());
  await act(async () => container.querySelector('[data-testid="decline-request-4"]').click());
  expect(fetch).toHaveBeenCalledWith('https://api.test/api/admin/coaching-clients/requests/4/approve', expect.objectContaining({ method: 'POST' }));
  expect(fetch).toHaveBeenCalledWith('https://api.test/api/admin/coaching-clients/requests/4/decline', expect.objectContaining({ method: 'POST' }));
  await act(async () => root.unmount());
});

test('uploads multipart transcript with snake_case brand', async () => {
  const { container, root } = await setup();
  await act(async () => container.querySelector('[data-testid="select-coaching-client-22"]').click());
  const file = new File(['notes'], 'session.md', { type: 'text/markdown' });
  await act(async () => {
    const input = container.querySelector('[data-testid="input-transcript"]');
    Object.defineProperty(input, 'files', { value: [file] }); input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => container.querySelector('[data-testid="upload-transcript"]').click());
  const call = fetch.mock.calls.find(([url]) => url.includes('/transcripts'));
  expect(call[1].body).toBeInstanceOf(FormData);
  expect(call[1].body.get('transcript').name).toBe('session.md');
  expect(call[1].body.get('brand')).toBe('fulton_grace');
  await act(async () => root.unmount());
});

test('saves structured content and approves only selected eligible action items', async () => {
  const { container, root } = await setup();
  await act(async () => container.querySelector('[data-testid="select-coaching-client-22"]').click());
  await act(async () => container.querySelector('[data-testid="open-draft-7"]').click());
  await act(async () => {});
  const overview = container.querySelector('[data-testid="draft-session-overview"]');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(overview, 'Edited overview');
    overview.dispatchEvent(new Event('input', { bubbles: true }));
    overview.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => container.querySelector('[data-testid="save-draft"]').click());
  const saveCall = fetch.mock.calls.find(([url, options]) => url.includes('/drafts/7') && options.method === 'PUT');
  expect(JSON.parse(saveCall[1].body).content.session_overview).toBe('Edited overview');
  await act(async () => container.querySelector('[data-testid="action-item-1"]').click());
  await act(async () => container.querySelector('[data-testid="approve-selected-commitments"]').click());
  const approveCall = fetch.mock.calls.find(([url]) => url.includes('/approve'));
  expect(JSON.parse(approveCall[1].body)).toEqual({ selected_action_numbers: [1] });
  await act(async () => root.unmount());
});

test('shows a useful error when the document is unavailable', async () => {
  const { container, root } = await setup({ ok: false, blob: async () => new Blob() });
  await act(async () => container.querySelector('[data-testid="select-coaching-client-22"]').click());
  await act(async () => container.querySelector('[data-testid="open-draft-7"]').click());
  await act(async () => container.querySelector('[data-testid="download-draft"]').click());
  expect(container.querySelector('[data-testid="coaching-error"]').textContent).toContain('Document is not available');
  await act(async () => root.unmount());
});