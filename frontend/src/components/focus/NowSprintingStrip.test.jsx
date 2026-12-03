import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import NowSprintingStrip from './NowSprintingStrip';
import { buildRoomIcs, busiestJoinableRoom, firstName, normalizeRoomPass } from './todayPublic';

const response = (payload, ok = true, status = 200) => ({ ok, status, json: async () => payload });

const ROOMS = {
  rooms: [
    { key: 'locked-big', name: 'Team', occupancy: 9, occupants: [], locked: true },
    { key: 'open-busy', name: 'Busy', occupancy: 3, occupants: [{ name: 'Ana Park' }], locked: false },
    { key: 'open-quiet', name: 'Quiet', occupancy: 1, occupants: [{ name: 'Sam Rivera' }], locked: false },
  ],
};

const renderStrip = async (props, payload = ROOMS) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async () => response(payload));
  await act(async () => {
    root.render(<NowSprintingStrip {...props} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return {
    host,
    restore: () => { act(() => root.unmount()); host.remove(); global.fetch = originalFetch; },
  };
};

test('Join them opens the busiest unlocked room for Pro members', async () => {
  const go = jest.fn();
  const { host, restore } = await renderStrip({ go });
  try {
    expect(host.textContent).toContain('13 people sprinting now');
    await act(async () => host.querySelector('[data-testid="now-sprinting-join"]').click());
    expect(go).toHaveBeenCalledWith('/coworking?room=open-busy');
  } finally { restore(); }
});

test('Free plan members use the weekly pass when it is available', async () => {
  const go = jest.fn();
  const { host, restore } = await renderStrip({ go, freePlan: true, passAvailable: true });
  try {
    await act(async () => host.querySelector('[data-testid="now-sprinting-join"]').click());
    expect(go).toHaveBeenCalledWith('/coworking?room=open-busy');
  } finally { restore(); }
});

test('Free plan members without a pass are sent to pick a plan', async () => {
  const go = jest.fn();
  const { host, restore } = await renderStrip({ go, freePlan: true, passAvailable: false });
  try {
    await act(async () => host.querySelector('[data-testid="now-sprinting-join"]').click());
    expect(go).toHaveBeenCalledWith('/pick-plan');
  } finally { restore(); }
});

test('the strip renders nothing for an unexpected payload', async () => {
  const { host, restore } = await renderStrip({ go: jest.fn() }, { date: '2026-07-08', sessions: [] });
  try {
    expect(host.querySelector('[data-testid="now-sprinting-strip"]')).toBeNull();
  } finally { restore(); }
});

test('helpers keep names short, skip locked rooms and build a 75-minute event', () => {
  expect(firstName('Maya Lopez')).toBe('Maya');
  expect(firstName('')).toBe('');
  expect(busiestJoinableRoom(ROOMS.rooms).key).toBe('open-busy');
  expect(normalizeRoomPass({ date: 'x' })).toBeNull();
  expect(normalizeRoomPass({ pro: false, available: true, resets_at: null })).toEqual({ pro: false, available: true, resetsAt: null });
  const ics = buildRoomIcs({ name: 'Deep, Work; Room', startAt: '2026-07-08T15:00:00Z', url: 'https://example.test/coworking' });
  expect(ics).toContain('SUMMARY:Deep\\, Work\\; Room');
  expect(ics).toContain('DTSTART:20260708T150000Z');
  expect(ics).toContain('DTEND:20260708T161500Z');
  expect(buildRoomIcs({ name: 'x', startAt: null })).toBeNull();
});
