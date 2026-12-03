import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import WhiteLabelSpaces from './WhiteLabelSpaces';

jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}));
const space = {
  id: 'partner_org_fulton_grace', slug: 'fulton-grace', name: 'Fulton Grace',
  type: 'Partner Program', branding: 'White label', public_url: 'https://fultongrace.upsprint.io',
  active_members: 0, recent_active_members: 0, complimentary_pro: true, status: 'Active',
  manage_url: '/admin/partner-programs?organization=partner_org_fulton_grace',
};
const originalFetch = global.fetch;
let host, root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.fetch = jest.fn();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  global.fetch = originalFetch;
});
const show = async () => {
  await act(async () => {
    root.render(<WhiteLabelSpaces token="test-admin" />);
  });
};

test('shows fields, zero counts and management links with no editing controls', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ spaces: [space] }) });
  await show();
  for (const text of ['Fulton Grace', 'Partner Program', 'White label', 'Yes', 'Active']) {
    expect(host.textContent).toContain(text);
  }
  expect([...host.querySelectorAll('dd')].filter(el => el.textContent === '0')).toHaveLength(2);
  expect(host.querySelector('[aria-label="Manage Fulton Grace"]').getAttribute('href')).toBe(space.manage_url);
  expect(host.querySelector('input,select,textarea')).toBeNull();
  expect(fetch).toHaveBeenCalledWith('/api/admin/white-label-spaces', expect.objectContaining({
    headers: { Authorization: 'Bearer test-admin' }, cache: 'no-store',
  }));
});

test('forbidden responses show no protected rows and can be retried', async () => {
  global.fetch.mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ spaces: [] }) });
  await show();
  expect(host.querySelector('[role="alert"]').textContent).toContain('Spaces could not be loaded.');
  expect(host.textContent).not.toContain('Fulton Grace');
  await act(async () => { host.querySelector('button').click(); });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain('No branded spaces yet.');
});

test('shows Fulton Grace Agent-seat overage without adding editing controls', async () => {
  global.fetch.mockResolvedValue({ok: true, json: async () => ({spaces: [{
    ...space, active_members: 54,
    seats: {active_agents: 51, contracted_agents: 50, over_limit: true, label: '51 of 50 seats'},
  }]})});
  await show();
  expect(host.textContent).toContain('51 of 50 seats');
  expect(host.querySelector('input,select,textarea')).toBeNull();
});
