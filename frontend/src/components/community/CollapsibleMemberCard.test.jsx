import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CollapsibleMemberCard, { MemberCardTitle } from './CollapsibleMemberCard';

global.IS_REACT_ACT_ENVIRONMENT = true;
let root, node, states;
beforeEach(() => {
  localStorage.setItem('ultradia-token', `layout-test-${Math.random()}`);
  states = {};
  global.fetch = jest.fn(async (_url, options) => {
    if (options.method === 'PATCH') Object.assign(states, JSON.parse(options.body).states);
    return { ok: true, json: async () => ({ states: { ...states } }) };
  });
  node = document.createElement('div');
  document.body.appendChild(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  localStorage.removeItem('ultradia-token');
  jest.restoreAllMocks();
});
const Cards = ({ count = 1 }) => <>
  <CollapsibleMemberCard cardKey="circle:first" title="First Circle" activeCount={count} weeklySprints={3}>
    <h2><MemberCardTitle>First Circle</MemberCardTitle></h2><input aria-label="Inside first" defaultValue="Keep me" />
  </CollapsibleMemberCard>
  <CollapsibleMemberCard cardKey="circle:second" title="Second Circle"><h2><MemberCardTitle>Second Circle</MemberCardTitle></h2></CollapsibleMemberCard>
</>;

test('independent persisted states, live collapsed summary, mounted forms, accessible controls', async () => {
  await act(async () => root.render(<Cards />));
  const first = node.querySelector('[data-card-key="circle:first"]');
  await act(async () => first.querySelector('[aria-label="Collapse First Circle"]').click());
  expect(first.dataset.collapsed).toBe('true');
  expect(first.textContent).toContain('1 active now');
  expect(first.textContent).toContain('3 Sprints this week');
  expect(first.querySelector('[aria-label="Expand First Circle"]').getAttribute('aria-expanded')).toBe('false');
  expect(first.querySelector('[aria-hidden="true"][inert]')).not.toBeNull();
  expect(node.querySelector('[data-card-key="circle:second"]').dataset.collapsed).toBe('false');
  expect(states['circle:first']).toBe(true);
  await act(async () => root.render(<Cards count={0} />));
  expect(first.dataset.collapsed).toBe('true');
  expect(first.textContent).not.toContain('active now');
  expect(first.querySelector('input').value).toBe('Keep me');
  await act(async () => first.querySelector('button').click());
  expect(first.dataset.collapsed).toBe('false');
});

test('loads a collapsed account preference on a fresh mount', async () => {
  states = { 'circle:first': true };
  await act(async () => root.render(<Cards />));
  expect(node.querySelector('[data-card-key="circle:first"]').dataset.collapsed).toBe('true');
});

test('save failure rolls back and reports the error', async () => {
  await act(async () => root.render(<Cards />));
  global.fetch.mockResolvedValueOnce({ ok: false });
  await act(async () => node.querySelector('[aria-label="Collapse First Circle"]').click());
  expect(node.querySelector('[data-card-key="circle:first"]').dataset.collapsed).toBe('false');
  expect(node.querySelector('[role="alert"]').textContent).toContain("Couldn't save");
});
