import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import LiveRoomsSection from './LiveRoomsSection';

jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  useSearchParams: () => [new URLSearchParams(), jest.fn()],
}), { virtual: true });

const mockOpenLiveRoom = jest.fn();
jest.mock('../../contexts/SprintRoomContext', () => ({
  useSprintRoom: () => ({ openLiveRoom: mockOpenLiveRoom, openRoom: jest.fn() }),
}));

test('room cards show the vibe and the Free plan weekly Room pass', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.setItem('ultradia-token', 'test');
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host);
  const original = global.fetch;
  global.fetch = jest.fn((url) => {
    if (String(url).endsWith('/api/room-pass')) {
      return Promise.resolve({ ok: true, json: async () => ({ pro: false, available: false, resets_at: '2026-11-16T00:00:00+00:00' }) });
    }
    return Promise.resolve({ ok: true, json: async () => ({ rooms: [{
      key: 'open-focus', name: 'Open Focus', description: 'Always on.', theme: 'focus',
      vibe: 'quiet', vibe_description: 'Cameras optional. No talking during focus.',
      occupancy: 1, occupants: [{ name: 'Ada', picture: null }], scheduled: [],
    }] }) });
  });
  try {
    await act(async () => root.render(<LiveRoomsSection />));
    const vibe = host.querySelector('[data-testid="live-room-vibe-open-focus"]');
    expect(vibe.textContent).toBe('Quiet');
    expect(vibe.getAttribute('title')).toBe('Cameras optional. No talking during focus.');
    expect(host.querySelector('[data-testid="live-rooms-room-pass"]').textContent)
      .toBe('Your free Room Sprint this week is used. It renews Monday.');
    // 2-click rule: Join enters directly instead of opening a choice screen.
    await act(async () => host.querySelector('[data-testid="live-room-join-open-focus"]').click());
    expect(mockOpenLiveRoom).toHaveBeenCalledWith(expect.objectContaining({ key: 'open-focus' }), { enterNow: true });
  } finally { act(() => root.unmount()); host.remove(); global.fetch = original; localStorage.removeItem('ultradia-token'); }
});

test('Private rooms section collapses all its rows without hiding a separate organization', async () => {
  localStorage.setItem('ultradia-token', 'private-layout-test');
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host);
  const original = global.fetch;
  global.fetch = jest.fn(async (url) => ({
    ok: true, json: async () => String(url).endsWith('/api/live-rooms') ? { rooms: [
      { key: 'oneday-lounge', name: 'OneDay Founders', cohort_only: true, theme: 'oneday' },
      { key: 'private-a', name: 'Private A', occupancy: 1 },
      { key: 'private-b', name: 'Private B', occupancy: 2 },
      { key: 'sober-founders', name: 'Sober Founders', cohort_only: true },
    ] } : { states: {} },
  }));
  try {
    await act(async () => root.render(<LiveRoomsSection />));
    const section = host.querySelector('[data-card-key="group:private-rooms"]');
    await act(async () => section.querySelector('[aria-label="Collapse Private Rooms"]').click());
    expect(section.dataset.collapsed).toBe('true');
    expect(section.textContent).toContain('3 active now');
    expect(section.querySelector('[data-testid="live-room-card-private-a"]')).not.toBeNull();
    expect(section.querySelector('[data-testid="live-room-card-private-b"]')).not.toBeNull();
    expect(section.querySelector('[inert]')).not.toBeNull();
    expect(host.querySelector('[data-card-key="group:live-sober-founders"]').dataset.collapsed).toBe('false');
  } finally {
    await act(async () => root.unmount());
    host.remove(); global.fetch = original; localStorage.removeItem('ultradia-token');
  }
});
