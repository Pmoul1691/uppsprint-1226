import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import WorkspaceRoomWelcome from './WorkspaceRoomWelcome';
import { getWorkspaceRoom } from '@/lib/workspaceRooms';

const configuration = getWorkspaceRoom('group_space_sober-productivity-group');
const SoberFoundersRoomWelcome = ({ user }) => <WorkspaceRoomWelcome user={user} configuration={configuration} />;

const mockOpen = jest.fn();
let mockActive = false;
let mockExternalSession = null;
jest.mock('@/contexts/SprintRoomContext', () => ({
  useSprintRoom: () => ({ active: mockActive, externalSession: mockExternalSession, openLiveRoom: mockOpen }),
}));
global.IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { sessionStorage.clear(); mockOpen.mockClear(); mockActive = false; mockExternalSession = null; });

test('opens once per account, preserves dismissal, and opens for a different account', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => root.render(<SoberFoundersRoomWelcome user={{ user_id: 'first' }} />));
  expect(mockOpen).toHaveBeenCalledWith({ key: 'sober-founders', name: 'Sober Founders', mode: 'freeform' });
  await act(async () => root.render(<SoberFoundersRoomWelcome user={{ user_id: 'first' }} />));
  expect(mockOpen).toHaveBeenCalledTimes(1);
  await act(async () => root.render(<SoberFoundersRoomWelcome user={{ user_id: 'second' }} />));
  expect(mockOpen).toHaveBeenCalledTimes(2);
  await act(async () => root.unmount());
  const next = createRoot(node);
  await act(async () => next.render(<SoberFoundersRoomWelcome user={{ user_id: 'first' }} />));
  expect(mockOpen).toHaveBeenCalledTimes(2);
  await act(async () => next.unmount());
});

test('never replaces another active room or reopens after leaving it', async () => {
  mockActive = true;
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<SoberFoundersRoomWelcome user={{ user_id: 'first' }} />));
  mockActive = false;
  await act(async () => root.render(<SoberFoundersRoomWelcome user={{ user_id: 'first' }} />));
  expect(mockOpen).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});

test('does not invent Room access for a workspace with no configured Room', async () => {
  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => root.render(<WorkspaceRoomWelcome user={{ user_id: 'first' }} configuration={getWorkspaceRoom('other-space')} />));
  expect(node.textContent).toBe('');
  expect(mockOpen).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});

test('keeps another tab’s active Room and disables the manual open button', async () => {
  mockExternalSession = { room_key: 'other-room' };
  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => root.render(<SoberFoundersRoomWelcome user={{ user_id: 'first' }} />));
  expect(mockOpen).not.toHaveBeenCalled();
  expect(node.querySelector('button').disabled).toBe(true);
  await act(async () => root.unmount());
});
