import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('@livekit/components-styles', () => ({}), { virtual: true });
jest.mock('@livekit/components-react', () => ({
  LiveKitRoom: ({ children }) => <div data-testid="lk-room">{children}</div>,
  RoomAudioRenderer: () => null,
  useParticipants: () => [{ identity: 'me', isLocal: true, metadata: '{"name":"Pete"}', isMicrophoneEnabled: false }],
  useTracks: () => [],
  useRoomContext: () => ({ on: jest.fn(), off: jest.fn() }),
  useSpeakingParticipants: () => [],
  useLocalParticipant: () => ({ localParticipant: null }),
  VideoTrack: () => null,
}));
jest.mock('../components/sprintRoom/RoomControlsProvider', () => ({
  RoomControlsProvider: ({ children }) => children,
  useRoomControls: () => ({ micOn: false, camOn: false, sharing: false, canShare: true,
    toggleMic: jest.fn(), toggleCamera: jest.fn(), toggleScreenShare: jest.fn() }),
}));
jest.mock('../components/sprintRoom/RoomRealtimeProvider', () => ({
  RoomRealtimeProvider: ({ children }) => children,
  useRoomRealtime: () => ({ unread: 0 }),
}));
jest.mock('../components/sprintRoom/RoomPipController', () => ({ RoomPipController: ({ children }) => children }));
jest.mock('../components/SprintRoomModal', () => ({
  RoomChrome: () => <div data-testid="full-room-stage" />,
  ChooseStep: () => <div data-testid="choose-step" />,
  ErrorStep: () => <div data-testid="error-step" />,
}));
jest.mock('livekit-client', () => ({ Track: { Source: { Camera: 'camera', ScreenShare: 'screen', Microphone: 'mic' } }, RoomEvent: {}, ParticipantEvent: {} }));
jest.mock('@livekit/track-processors', () => ({ BackgroundBlur: jest.fn(), supportsBackgroundProcessors: () => false }));
jest.mock('../components/sprintRoom/MiniRoomView', () => ({ MiniRoomView: () => null }));
jest.mock('../lib/useSprintRoomChimes', () => ({ useSprintRoomChimes: () => {} }));
jest.mock('../lib/sprintChimes', () => ({ unlockSprintAudio: () => {} }));

// eslint-disable-next-line import/first
import { SprintRoomProvider, useSprintRoom } from './SprintRoomContext';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
let api;
const Probe = ({ withSlot = true }) => {
  api = useSprintRoom();
  const { setDockSlot } = api;
  useEffect(() => () => setDockSlot(null), [setDockSlot]);
  return withSlot ? <div ref={setDockSlot} data-testid="slot" /> : null;
};

const mount = async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('ultradia-token', 't');
  global.fetch = jest.fn(async (url) => ({
    ok: true,
    json: async () => (String(url).includes('/join')
      ? { token: 'lk', server_url: 'wss://x', room_name: 'fg-1', phase: 'focus', focus_ends_at: null, break_ends_at: null }
      : {}),
  }));
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(<SprintRoomProvider userId="u1"><Probe /></SprintRoomProvider>); await settle(); });
  return { host, restore: () => { act(() => root.unmount()); host.remove(); } };
};

const room = { key: 'fulton-grace', name: 'Fulton Grace Focus', mode: 'rhythm' };

test('joining from Today docks the room on Today without the media step', async () => {
  const { host, restore } = await mount();
  try {
    await act(async () => { api.openLiveRoom(room, { enterNow: true, dock: 'today' }); await settle(); await settle(); });
    const slot = host.querySelector('[data-testid="slot"]');
    expect(document.querySelector('[data-testid="choose-step"]')).toBeNull();
    expect(slot.querySelector('[data-testid="today-room-dock"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="full-room-stage"]')).toBeNull();
    const joinCall = global.fetch.mock.calls.find(([url]) => String(url).includes('/api/live-rooms/fulton-grace/join'));
    expect(JSON.parse(joinCall[1].body).media).toBe('audio');
    // Expand opens the full room; Escape comes back to the dock.
    await act(async () => slot.querySelector('[data-testid="today-room-expand"]').click());
    expect(document.querySelector('[data-testid="full-room-stage"]')).not.toBeNull();
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(document.querySelector('[data-testid="full-room-stage"]')).toBeNull();
    expect(slot.querySelector('[data-testid="today-room-dock"]')).not.toBeNull();
  } finally { restore(); }
});

test('Leave is one click and Undo rejoins the same room for five seconds', async () => {
  const { host, restore } = await mount();
  try {
    await act(async () => { api.openLiveRoom(room, { enterNow: true, dock: 'today' }); await settle(); await settle(); });
    const slot = host.querySelector('[data-testid="slot"]');
    await act(async () => slot.querySelector('[data-testid="today-room-leave"]').click());
    expect(api.step).toBe('inactive');
    expect(slot.querySelector('[data-testid="today-room-left"]').textContent).toContain('Left the room');
    await act(async () => { slot.querySelector('[data-testid="today-room-undo"]').click(); await settle(); await settle(); });
    const joins = global.fetch.mock.calls.filter(([url]) => String(url).includes('/fulton-grace/join'));
    expect(joins.length).toBe(2);
    jest.useFakeTimers();
    await act(async () => slot.querySelector('[data-testid="today-room-leave"]').click());
    expect(slot.querySelector('[data-testid="today-room-left"]')).not.toBeNull();
    act(() => { jest.advanceTimersByTime(5100); });
    expect(slot.querySelector('[data-testid="today-room-left"]')).toBeNull();
  } finally { restore(); jest.useRealTimers(); }
});

test('rooms joined elsewhere keep the existing two-step leave and no Today dock', async () => {
  const { host, restore } = await mount();
  try {
    await act(async () => { api.openLiveRoom(room, { enterNow: true }); await settle(); await settle(); });
    expect(api.todayDock).toBe(false);
    expect(host.querySelector('[data-testid="today-room-dock"]')).toBeNull();
  } finally { restore(); }
});
