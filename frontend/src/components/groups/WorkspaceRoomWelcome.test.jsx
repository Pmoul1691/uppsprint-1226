import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import WorkspaceRoomWelcome from './WorkspaceRoomWelcome';
import { getWorkspaceRoom } from '@/lib/workspaceRooms';

const mockOpen = jest.fn();
let mockRoom = {};
jest.mock('@/contexts/SprintRoomContext', () => ({
  useSprintRoom: () => ({ ...mockRoom, openLiveRoom: mockOpen }),
}));

let root;
let container;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  sessionStorage.clear();
  mockOpen.mockClear();
  mockRoom = { active: null, externalSession: null };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const render = (userId, configuration = getWorkspaceRoom('oneday')) => act(async () => root.render(<WorkspaceRoomWelcome user={{ user_id: userId }} configuration={configuration} />));

test('each account gets its own entry without reopening after switching back', async () => {
  await render('first');
  await render('second');
  await render('first');
  expect(mockOpen).toHaveBeenCalledTimes(2);
  expect(mockOpen).toHaveBeenNthCalledWith(1, { key: 'oneday-lounge', name: 'OneDay Founders', mode: 'freeform' });
  expect(sessionStorage.getItem('oneday-founders-opened:first')).toBe('true');
  expect(sessionStorage.getItem('oneday-founders-opened:second')).toBe('true');
});

test.each(['active', 'externalSession'])('does not replace an existing %s Room', async (field) => {
  mockRoom[field] = { roomKey: 'existing-room' };
  await render('first');
  expect(mockOpen).not.toHaveBeenCalled();
  expect(container.querySelector('button').disabled).toBe(true);
});

test('a dismissed entry stays closed across reloads, with a manual reopen action', async () => {
  sessionStorage.setItem('oneday-founders-opened:first', 'true');
  await render('first');
  expect(mockOpen).not.toHaveBeenCalled();
  await act(async () => container.querySelector('button').click());
  expect(mockOpen).toHaveBeenCalledTimes(1);
});
