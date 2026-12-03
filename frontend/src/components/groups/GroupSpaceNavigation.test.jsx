import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import GroupSpaceNavigation from './GroupSpaceNavigation';

jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => require('react').createElement('a', { ...props, href: to }, children),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;
const context = { enabled: true, organization: { organization_id: 'rg' } };
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const render = async props => {
  await act(async () => {
    root.render(<GroupSpaceNavigation spaceId="rg" {...props} />);
    await flush();
  });
};
const links = () => [...container.querySelectorAll('a')].map(a => a.getAttribute('href'));
beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
});

test('authorized members get distinct destinations with a return space', async () => {
  await render({ api: jest.fn().mockResolvedValue(context) });
  expect(links()).toEqual([
    '#shared-progress', '/coaching-week?space=rg#classroom', '/coaching-week?space=rg#mentors',
  ]);
});

test.each([
  { enabled: false, organization: { organization_id: 'rg' } },
  { enabled: true, organization: { organization_id: 'another-group' } },
])('disabled or unrelated coaching never appears in this space', async result => {
  await render({ api: jest.fn().mockResolvedValue(result) });
  expect(links()).toEqual(['#shared-progress']);
});

test('a failed refresh removes coaching links and offers a working retry', async () => {
  const api = jest.fn().mockResolvedValueOnce(context)
    .mockRejectedValueOnce(new Error('Access unavailable')).mockResolvedValue(context);
  await render({ api });
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    await flush();
  });
  expect(links()).toEqual(['#shared-progress']);
  expect(container.querySelector('[role="status"]').textContent).toContain('could not be checked');
  await act(async () => {
    container.querySelector('button').click();
    await flush();
  });
  expect(links()).toHaveLength(3);
});

test('switching to a different space never retains RG coaching links', async () => {
  const api = jest.fn().mockResolvedValue(context);
  await render({ api });
  await render({ api, spaceId: 'sober' });
  expect(links()).toEqual(['#shared-progress']);
});
