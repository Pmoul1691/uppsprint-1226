import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import GroupSpaceLinkJoin, { SOBER_SPACE_ID } from './GroupSpaceLinkJoin';

global.IS_REACT_ACT_ENVIRONMENT = true;
let root;
let container;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const button = () => container.querySelector('button');
const success = { spaces: [{ space_id: SOBER_SPACE_ID, is_member: true }] };

test('joining is explicit, explains sharing, and uses the authenticated API', async () => {
  const api = jest.fn().mockResolvedValue({ ok: true });
  const onJoined = jest.fn().mockResolvedValue(success);
  await act(async () => root.render(<GroupSpaceLinkJoin api={api} onJoined={onJoined} />));
  expect(api).not.toHaveBeenCalled();
  expect(container.textContent).toContain('Anyone with this link can join');
  expect(container.textContent).toContain('only the Commitments you choose to share');
  expect(container.textContent).toContain('Any existing paid subscription stays unchanged');
  await act(async () => button().click());
  expect(api).toHaveBeenCalledWith(`/api/group-spaces/${SOBER_SPACE_ID}/join`, {
    method: 'POST', body: '{}',
  });
  expect(onJoined).toHaveBeenCalledTimes(1);
});

test('failed joins stay retryable and never load protected work', async () => {
  const api = jest.fn().mockRejectedValueOnce(new Error('Could not join. Please try again.')).mockResolvedValue({ ok: true });
  const onJoined = jest.fn().mockResolvedValue(success);
  await act(async () => root.render(<GroupSpaceLinkJoin api={api} onJoined={onJoined} />));
  await act(async () => button().click());
  expect(container.querySelector('[role="alert"]').textContent).toContain('Could not join');
  expect(onJoined).not.toHaveBeenCalled();
  expect(button().disabled).toBe(false);
  await act(async () => button().click());
  expect(onJoined).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

test('a failed membership refresh is not presented as a completed join', async () => {
  const api = jest.fn().mockResolvedValue({ ok: true });
  await act(async () => root.render(<GroupSpaceLinkJoin api={api} onJoined={async () => null} />));
  await act(async () => button().click());
  expect(container.querySelector('[role="alert"]').textContent).toContain('space could not be loaded');
});
