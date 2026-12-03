import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { RoomTaskSelectionProvider, useRoomTaskSelection, useRoomTaskChanges } from './RoomTaskSelectionContext';
let mockEnabled = true, selected;
jest.mock('@/lib/featureFlags', () => ({
  MEET_ROOM_LAYOUT: 'meet_room_layout', usePreviewFeatureFlag: () => mockEnabled,
}));
function Probe() {
  selected = useRoomTaskSelection();
  const [tasks, setTasks] = useState([{ id: 'a', title: 'Call' }]);
  const [google, setGoogle] = useState([{ id: 'g' }]);
  useRoomTaskChanges(setTasks, setGoogle);
  return <output>{JSON.stringify({ tasks, google })}</output>;
}
let root, host;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true; mockEnabled = true;
  host = document.createElement('div'); root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));
const show = owner => act(async () => root.render(<RoomTaskSelectionProvider ownerId={owner}><Probe /></RoomTaskSelectionProvider>));
test('selection, updates and message targets cannot cross accounts, including stale callbacks', async () => {
  await show('a');
  const old = selected;
  await act(async () => { old.choose({ id: 'private-a' }); old.chooseRecipient({ user_id: 'friend-a' }); });
  expect(selected.task.id).toBe('private-a');
  await show('b');
  expect(selected.task).toBeNull(); expect(selected.messageTarget).toBeNull(); expect(selected.changes).toBeNull();
  await act(async () => { old.choose({ id: 'stale' }); old.noteChange({ id: 'stale' }, 'create'); old.chooseRecipient({ user_id: 'stale' }); });
  expect(selected.task).toBeNull(); expect(selected.messageTarget).toBeNull(); expect(selected.changes).toBeNull();
});
test('flag OFF hides selections and does not apply room changes to Today', async () => {
  mockEnabled = false; await show('a');
  await act(async () => { selected.choose({ id: 'hidden' }); selected.noteChange({ id: 'hidden' }, 'create'); });
  expect(selected.task).toBeNull();
  expect(JSON.parse(host.textContent).tasks.map(t => t.id)).toEqual(['a']);
});
test('only Today-originated choices publish through the dock and bindings remain account-scoped', async () => {
  await show('a');
  const send = jest.fn(), old = selected;
  let close;
  await act(async () => { close = selected.registerPublisher(send); selected.choose({ id: 'room' }); });
  expect(send).not.toHaveBeenCalled();
  await act(async () => selected.choose({ id: 'today' }, { publishToRoom: true }));
  expect(send).toHaveBeenCalledWith({ id: 'today' });
  await show('b');
  await act(async () => old.choose({ id: 'stale' }, { publishToRoom: true }));
  expect(send).toHaveBeenCalledTimes(1);
  close();
});
test('confirmed room changes update Today once and remove completed standalone Google rows', async () => {
  await show('a');
  await act(async () => {
    selected.noteChange({ id: 'b', title: 'New' }, 'create');
    selected.noteChange({ id: 'b', title: 'New' }, 'create');
    selected.noteChange({ id: 'a', completed: true }, 'done');
    selected.noteChange({ id: 'gtask_g', googleTaskId: 'g', completed: true }, 'done');
  });
  const state = JSON.parse(host.textContent);
  expect(state.tasks).toEqual([{ id: 'a', title: 'Call', completed: true }, { id: 'b', title: 'New' }]);
  expect(state.google).toEqual([]);
});
