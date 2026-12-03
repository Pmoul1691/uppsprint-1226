import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { RoomTaskSelectionProvider } from '@/context/RoomTaskSelectionContext';
import { authFetch } from '@/lib/queryClient';
import useRoomCommitments, { cycleRoomCommitments } from './useRoomCommitments';
import { RoomCurrentCommitment } from './RoomCurrentCommitment';
let mockTimer, mockRoomClock, mockPeer, mockRows, mockGoogle, mockConnected, mockFailure;
jest.mock('@livekit/components-react', () => ({ useLocalParticipant: () => ({ localParticipant: mockPeer }) }));
jest.mock('@/context/TimerContext', () => ({ useTimer: () => mockTimer }));
jest.mock('../PersonalRoomTimer', () => ({ usePersonalRoomClock: () => mockRoomClock }));
jest.mock('../roomShared', () => ({ parseMeta: (value) => JSON.parse(value || '{}') }));
jest.mock('@/lib/queryClient', () => ({ authFetch: jest.fn() }));
jest.mock('@/lib/featureFlags', () => ({
  MEET_ROOM_LAYOUT: 'meet_room_layout', usePreviewFeatureFlag: () => true,
}));
const TASKS = ['Call clients', 'Prepare CMA', 'Update contacts'].map((title, i) => ({
  id: String(i), title, priority: 'medium', created_at: `${2000 + i}-01-01T00:00:00Z`,
}));
function Harness() {
  const work = useRoomCommitments('owner');
  return <><RoomCurrentCommitment task={work.task} empty={!work.loading && !work.task}
    label={work.recovery ? 'Up next' : 'Working on'} busy={work.busy || work.loading}
    error={work.error} onNext={work.next} onDone={work.done} onCreate={work.create}
    draftValue={work.draft} onDraftChange={work.setDraft} />
    {work.notice && <p>{work.notice}</p>}</>;
}
let host, root;
const button = (name) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === name);
const title = () => host.querySelector('[data-testid="room-current-commitment-title"]')?.textContent;
const click = async (name) => act(async () => button(name).click());
const mount = async () => act(async () => root.render(
  <RoomTaskSelectionProvider ownerId="owner"><Harness /></RoomTaskSelectionProvider>));
const next = async (expected) => { await click('Next'); expect(title()).toBe(expected); };
const enter = async (value) => {
  const input = host.querySelector('input');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => input.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
};
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
  localStorage.setItem('ultradia-token', 'local-test-token');
  mockTimer = { activeTask: null, timerPhase: 'execution', sprintCompletion: null,
    deadline: 123456789, switchTask: jest.fn((task) => { mockTimer.activeTask = task; }) };
  mockRoomClock = { time: { phase: 'focus' } };
  mockPeer = { metadata: '{}', setMetadata: jest.fn(async (value) => { mockPeer.metadata = value; }) };
  mockRows = [...TASKS]; mockGoogle = []; mockConnected = false; mockFailure = null;
  authFetch.mockReset().mockImplementation(async (path, options = {}) => {
    if (options.method && mockFailure) throw new Error(mockFailure);
    if (options.method === 'POST') return { id: 'new', title: JSON.parse(options.body).title,
      google_save_notice: 'Saved here; Google Tasks unavailable' };
    if (options.method === 'PUT') return {};
    if (path === '/api/commitments') return mockRows;
    if (path === '/api/tasks/sync-settings') return { enabled: mockConnected, list_id: 'list' };
    if (path === '/api/tasks/lists') return { task_lists: mockConnected ? [{ id: 'list' }] : [] };
    return { tasks: mockGoogle };
  });
});
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); });

test('cycling wraps; only genuinely empty candidates have no next', () => {
  expect(cycleRoomCommitments(TASKS, TASKS[2])).toBe(TASKS[0]);
  expect(cycleRoomCommitments([TASKS[0]], TASKS[0])).toBe(TASKS[0]);
  expect(cycleRoomCommitments([TASKS[0]], TASKS[0], true)).toBeNull();
  expect(cycleRoomCommitments([], null)).toBeNull();
});
test('idle Next wraps, publishes the title and does not start a Sprint', async () => {
  await mount(); expect(title()).toBe(TASKS[0].title);
  await next(TASKS[1].title); await next(TASKS[2].title); await next(TASKS[0].title);
  expect(JSON.parse(mockPeer.metadata).commitments[0]).toBe(TASKS[0].title);
  expect(mockTimer.switchTask).not.toHaveBeenCalled();
  expect(mockTimer.activeTask).toBeNull();
});
test('recovery changes Up next without rewriting the saved task or deadline', async () => {
  mockTimer.activeTask = { ...TASKS[0], startedAt: 100 };
  mockTimer.timerPhase = 'recovery'; mockRoomClock.time.phase = 'recovery';
  await mount(); await next(TASKS[1].title);
  expect(host.textContent).toContain('Up next');
  expect(mockTimer.switchTask).not.toHaveBeenCalled();
  expect(mockTimer.activeTask.id).toBe('0');
  expect(mockTimer.deadline).toBe(123456789);
});
test('running Next calls the existing switch without changing the deadline', async () => {
  mockTimer.activeTask = TASKS[0]; await mount(); await next(TASKS[1].title);
  expect(mockTimer.switchTask).toHaveBeenCalledWith(expect.objectContaining({ id: '1', saveCommitment: false }));
  expect(mockTimer.deadline).toBe(123456789);
});
test('a finish race cannot publish a task switch rejected by the timer transaction', async () => {
  mockTimer.activeTask = TASKS[0];
  mockTimer.switchTask.mockResolvedValue(null);
  await mount(); await click('Next');
  expect(title()).toBe(TASKS[0].title);
  expect(host.textContent).toContain('Your Sprint is saving.');
  expect(mockPeer.setMetadata).not.toHaveBeenCalled();
});
test('Done waits for the real save and does not complete silently on failure', async () => {
  await mount(); mockFailure = 'Save unavailable'; await click('Done');
  expect(host.textContent).toContain('Save unavailable');
  expect(title()).toBe(TASKS[0].title);
  expect(mockPeer.setMetadata).not.toHaveBeenCalled();
  mockFailure = null; await click('Done'); expect(title()).toBe(TASKS[1].title);
  expect(authFetch).toHaveBeenCalledWith('/api/commitments/0', expect.objectContaining({ method: 'PUT' }));
});
test('Google-only candidates complete through their real list and task IDs', async () => {
  mockRows = []; mockConnected = true;
  mockGoogle = [{ id: 'google-1', title: 'Google call', status: 'needsAction' }];
  await mount(); expect(title()).toBe('Google call'); await click('Done');
  expect(host.querySelector('input').placeholder).toBe("What's next? Type a task and press Enter");
  expect(authFetch).toHaveBeenCalledWith('/api/tasks/lists/list/tasks/google-1',
    expect.objectContaining({ method: 'PUT', body: JSON.stringify({ status: 'completed' }) }));
});
test('empty Enter defaults to connected Google and shows the real fallback notice', async () => {
  mockRows = []; mockConnected = true; await mount(); await enter('New call');
  expect(title()).toBe('New call');
  expect(authFetch).toHaveBeenCalledWith('/api/commitments', expect.objectContaining({
    method: 'POST', body: expect.stringContaining('"save_destination":"google"'),
  }));
  expect(host.textContent).toContain('Saved here; Google Tasks unavailable');
});
test('failed empty-input save retains the typed Commitment for retry', async () => {
  mockRows = []; await mount(); mockFailure = 'Save unavailable'; await enter('Do not lose this');
  expect(host.textContent).toContain('Save unavailable');
  expect(host.querySelector('input').value).toBe('Do not lose this');
});
