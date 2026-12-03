import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import TodayRoomsNow, { pickPrimaryRoom } from './TodayRoomsNow';

const mockOpen = jest.fn();
jest.mock('../../contexts/SprintRoomContext', () => ({
  useSprintRoom: () => ({ openLiveRoom: mockOpen, step: 'inactive', liveKey: null }),
}));
let mockFultonGrace = false;
jest.mock('@/lib/fultonGraceHost', () => ({ isFultonGraceHost: () => mockFultonGrace }));
jest.mock('../FultonGraceRooms', () => ({ FOCUS_ROOM: { key: 'fulton-grace', name: 'Fulton Grace Focus', mode: 'freeform' } }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const render = async (rooms) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('ultradia-token', 't');
  const original = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ rooms }) }));
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(<TodayRoomsNow />); await settle(); });
  return { host, restore: () => { act(() => root.unmount()); host.remove(); global.fetch = original; localStorage.clear(); } };
};

afterEach(() => { mockFultonGrace = false; mockOpen.mockReset(); });

test('Fulton Grace host always offers its 24-hour room with Join', async () => {
  mockFultonGrace = true;
  const { host, restore } = await render([{ key: 'deep-work', name: 'Deep Work', occupancy: 3 }]);
  try {
    const row = host.querySelector('[data-testid="today-rooms-now-primary"]');
    expect(row.textContent).toContain('Fulton Grace Focus');
    expect(row.textContent).toContain('Open 24 hours');
    expect(host.textContent).not.toContain('Deep Work');
    await act(async () => host.querySelector('[data-testid="today-rooms-now-primary-join"]').click());
    expect(mockOpen).toHaveBeenCalledWith(expect.objectContaining({ key: 'fulton-grace' }), { enterNow: true, dock: 'today' });
  } finally { restore(); }
});

test('Fulton Grace room shows live count when people are in', async () => {
  mockFultonGrace = true;
  const { host, restore } = await render([{ key: 'fulton-grace', name: 'Fulton Grace Focus', occupancy: 2, occupants: [{ name: 'Ann' }, { name: 'Bo' }] }]);
  try {
    expect(host.querySelector('[data-testid="today-rooms-now-primary"]').textContent).toContain('Open 24 hours · 2 here now');
  } finally { restore(); }
});

test('no room to show renders nothing, not an empty box', async () => {
  const { host, restore } = await render([]);
  try {
    expect(host.innerHTML).toBe('');
  } finally { restore(); }
});

test('upsprint.io picks the busiest open room', () => {
  expect(pickPrimaryRoom([{ key: 'a', occupancy: 1 }, { key: 'b', occupancy: 4 }, { key: 'c', occupancy: 9, locked: true }]).key).toBe('b');
});
