import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import WeeklyCoachingPage from './WeeklyCoachingPage';

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/coaching-week', search: '', hash: '' }),
  Link: ({ to, children, ...props }) => require('react').createElement('a', { ...props, href: to }, children),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const memberResponse = {
  member: { user_id: 'member-1', name: 'Maya Chen' },
  weeks: [{
    week_id: 'week-1',
    session_date: '2026-05-18',
    objective_title: 'Build a neighborhood referral practice',
    shared_priority: 'Follow up with recent open house visitors',
    proposals: [{
      proposal_id: 'week-1:0',
      title: 'Original proposal title',
      due: '2026-05-22',
      status: 'accepting',
      acceptance: { title: 'Frozen accepted title', due: '2026-05-25' },
      needs_help: false,
    }],
  }],
  commitments: [],
  account_progress: { commitments: [], sprints: [] },
};

const renderPage = async () => {
  localStorage.setItem('ultradia-token', 'test-token');
  global.fetch = jest.fn((url) => {
    if (url.endsWith('/context')) return Promise.resolve({ ok: true, json: async () => ({
      enabled: true,
      is_platform_admin: false,
      organization: { organization_id: 'rg', name: 'RG Group' },
      role: 'member',
      members: [{ user_id: 'member-1', name: 'Maya Chen' }],
      self_user_id: 'member-1',
    }) });
    if (url.endsWith('/members/member-1')) return Promise.resolve({ ok: true, json: async () => memberResponse });
    if (url.endsWith('/proposals/week-1:0/accept')) return Promise.resolve({ ok: true, json: async () => ({ commitment_id: 'commitment-1' }) });
    return Promise.resolve({ ok: false, status: 404, json: async () => ({ detail: 'Not found' }) });
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<WeeklyCoachingPage />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return { container, root };
};

afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  jest.restoreAllMocks();
});

test('uses the server acceptance snapshot for a locked retry', async () => {
  const { container, root } = await renderPage();
  const title = container.querySelector('[data-testid="edit-proposal-title-week-1:0"]');
  const due = container.querySelector('[data-testid="edit-proposal-due-week-1:0"]');
  expect(title.value).toBe('Frozen accepted title');
  expect(title.disabled).toBe(true);
  expect(due.value).toBe('2026-05-25');
  expect(due.disabled).toBe(true);
  expect(container.textContent).toContain('Your Objective is individual');

  await act(async () => container.querySelector('[data-testid="retry-accept-proposal-week-1:0"]').click());
  const acceptCall = fetch.mock.calls.find(([url]) => url.endsWith('/proposals/week-1:0/accept'));
  expect(JSON.parse(acceptCall[1].body)).toEqual({ title: 'Frozen accepted title', due: '2026-05-25' });
  expect(localStorage.getItem('upsprint-coaching-acceptance-snapshots')).toBeNull();
  await act(async () => root.unmount());
});
