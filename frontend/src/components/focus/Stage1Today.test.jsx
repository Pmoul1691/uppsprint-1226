import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import Stage1Today, { buildSoloAutostartHandoff, Stage1RoomRitual } from './Stage1Today';
import { DAILY_ENTRY_PENDING_KEY } from './dailyEntryFlow';

let mockActiveTask = null;
jest.mock('@/context/TimerContext', () => ({
  useTimer: () => ({ activeTask: mockActiveTask, timerPhase: 'execution', isTimerRunning: true, timeRemainingRef: { current: 4500 } }),
}));

const response = (payload, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => payload,
});

const renderStage = async (fetchMock, opts = {}) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const originalFetch = global.fetch;
  global.fetch = fetchMock;
  localStorage.clear();
  await act(async () => {
    root.render(<Stage1Today user={{ user_id: 'member-1' }} commitments={[]} {...opts} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return {
    host,
    root,
      restore: () => { act(() => root.unmount()); host.remove(); global.fetch = originalFetch; localStorage.clear(); mockActiveTask = null; },
  };
};

test('first visit lets a member choose and persist a daily sprint count', async () => {
  const requests = [];
  const fetchMock = jest.fn(async (url, options = {}) => {
    requests.push({ url, options });
    if (options.method === 'PUT') return response({ date: '2026-07-08', count: 4, chosen: true, completed_count: 0, sessions: [], is_admin: false });
    if (options.method === 'POST') return response({ session: { id: 's1', commitment_id: 'c1', user_id: 'member-1', ordinal: 1, intention: 'Finish report', mode: 'solo', status: 'active', result: null }, room: null });
    return response({ date: '2026-07-08', count: 2, chosen: false, completed_count: 0, sessions: [], is_admin: false });
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    expect(host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
    expect(host.querySelector('[data-testid="ready-sprint-timer"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="stage1-intention"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="stage1-start-solo"]')).toBeTruthy();
    const details = host.querySelector('[data-testid="stage1-details"]');
    expect(details.open).toBe(false);
    expect(host.querySelector('[aria-label="Sprints today"]').closest('details')).toBe(details);
    await act(async () => details.querySelector('summary').click());
    expect(host.querySelector('[aria-label="Sprints today"]')).toBeTruthy();
    const four = host.querySelector('[data-testid="stage1-plan-count-4"]');
    await act(async () => four.click());
    const field = host.querySelector('#stage1-intention');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(field, 'Finish report');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => host.querySelector('[data-testid="stage1-start-solo"]').click());
    expect(JSON.parse(requests.find(({ options }) => options.method === 'PUT').options.body)).toEqual({ count: 4, scope: 'public' });
    expect(requests.find(({ options }) => options.method === 'POST')).toBeTruthy();
    expect(host.textContent).toContain('Sprint 1');
  } finally { restore(); }
});

test('community is the primary default and a result remains completed after reload', async () => {
  let current = {
    date: '2026-07-08', count: 2, chosen: true, completed_count: 0, is_admin: false,
    sessions: [{ id: 's1', user_id: 'member-1', ordinal: 1, intention: 'Draft outline', mode: 'community', status: 'active', result: null, focus_ends_at: '2020-01-01T00:00:00Z' }],
  };
  const fetchMock = jest.fn(async (url, options = {}) => {
    if (options.method === 'POST' && url.endsWith('/result')) {
      current = { ...current, completed_count: 1, sessions: [{ ...current.sessions[0], result: JSON.parse(options.body).result, status: 'finished' }] };
      return response({ session: current.sessions[0] });
    }
    return response(current);
  });
  const first = await renderStage(fetchMock);
  try {
    expect(first.host.querySelector('[data-testid="stage1-start-community"]')).toBeNull();
    expect(first.host.textContent).toContain('How did that go?');
    await act(async () => [...first.host.querySelectorAll('button')].find((button) => button.textContent === 'Done').click());
    expect(localStorage.getItem('upsprint-stage1-session')).toContain('"result":"done"');
    expect(first.host.textContent).toContain('Sprint 2 is next');
  } finally { first.restore(); }

  const second = await renderStage(fetchMock);
  try {
    expect(second.host.textContent).toContain('Sprint 2 is next');
    expect(second.host.textContent).toContain('1 / 2 complete');
  } finally { second.restore(); }
});

test('start defaults to solo and API errors expose retry guidance without duplicating work', async () => {
  let shouldFail = true;
  const fetchMock = jest.fn(async (url, options = {}) => {
    if (options.method === 'POST') {
      return shouldFail ? response({ detail: 'There is already an unfinished Sprint.' }, false, 409)
        : response({ session: { id: 's-new', commitment_id: 'c-new', user_id: 'member-1', ordinal: 1, intention: 'Send proposal', mode: 'solo', status: 'active', result: null }, room: null });
    }
    return response({ date: '2026-07-08', count: 2, chosen: true, completed_count: 0, sessions: [], is_admin: false });
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    const field = host.querySelector('#stage1-intention');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(field, 'Send proposal');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => host.querySelector('[data-testid="stage1-start-solo"]').click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(host.textContent).toContain('There is already an unfinished Sprint.');
    const firstPayload = JSON.parse(fetchMock.mock.calls.find(([, options]) => options.method === 'POST')[1].body);
    expect(firstPayload.mode).toBe('solo');
    shouldFail = false;
    await act(async () => [...host.querySelectorAll('button')].find((button) => button.textContent.includes('Refresh and retry')).click());
    await act(async () => host.querySelector('[data-testid="stage1-start-solo"]').click());
    const retriedPayload = JSON.parse(fetchMock.mock.calls.filter(([, options]) => options.method === 'POST')[1][1].body);
    expect(retriedPayload.operation_id).toBe(firstPayload.operation_id);
  } finally { restore(); }
});

test('solo autostart carries the server-created commitment and session idempotency key', () => {
  const handoff = buildSoloAutostartHandoff(
    { id: 'stage-session-7', commitment_id: 'server-commitment-9' },
    'Finish proposal',
  );
  expect(handoff).toMatchObject({
    title: 'Finish proposal',
    commitmentId: 'server-commitment-9',
    commitmentKey: 'stage-session-7',
    duration: 75,
  });
  expect(handoff.ts).toEqual(expect.any(Number));
});

test('all selected sprints are terminal after reload and cannot be started again', async () => {
  const fetchMock = jest.fn(async () => response({
    date: '2026-07-08',
    count: 2,
    chosen: true,
    completed_count: 2,
    is_admin: false,
    sessions: [
      { id: 's1', ordinal: 1, intention: 'Write outline', result: 'done', status: 'finished' },
      { id: 's2', ordinal: 2, intention: 'Send draft', result: 'not_done', status: 'finished' },
    ],
  }));
  const { host, restore } = await renderStage(fetchMock);
  try {
    expect(host.textContent).toContain('Today’s plan, complete');
    expect(host.textContent).toContain('Sprint 1: Done');
    expect(host.textContent).toContain('Sprint 2: Not done');
    expect(host.querySelector('[data-testid="stage1-start-community"]')).toBeNull();
    expect(host.querySelector('#stage1-intention')).toBeNull();
  } finally { restore(); }
});

test('a guest room ritual restores from the server and attaches with its room-scoped capability', async () => {
  const originalFetch = global.fetch;
  localStorage.clear();
  const session = { id: 'room-session', mode: 'room', room_id: 'live-room', intention: 'Draft the outline', ordinal: 1, result: null };
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({ session: null }))
    .mockResolvedValueOnce(response({ session }))
    .mockResolvedValueOnce(response({ session }))
    .mockResolvedValueOnce(response({ focus_ends_at: null, participants: [{ session_id: 'room-session', status: 'active', intention: 'Draft the outline' }] }));
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<Stage1RoomRitual roomId="live-room" ritualToken="room-capability" />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[data-testid="stage1-room-ritual-attach"]')).toBeTruthy();
    const input = host.querySelector('[data-testid="input-room-sprint-intention"]');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'Draft the outline');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(global.fetch.mock.calls[0][0]).toBe('/api/sprint-days/active?room_id=live-room');
    expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer room-capability');
    const attach = global.fetch.mock.calls.find(([url, options]) => url.endsWith('/api/sprint-days/attach'));
    expect(attach[1].headers.Authorization).toBe('Bearer room-capability');
    expect(JSON.parse(attach[1].body)).toEqual({ room_id: 'live-room', intention: 'Draft the outline' });
    expect(host.querySelector('[data-testid="stage1-room-ritual"]')).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    global.fetch = originalFetch;
    jest.restoreAllMocks();
    localStorage.clear();
  }
});

test('adding a Room offers the existing Commitment in one tap and passes its Sprint identity', async () => {
  const originalFetch = global.fetch;
  localStorage.clear();
  localStorage.setItem('ultradia-token', 'member-token');
  const source = {
    id: 'running-sprint', commitment_id: 'chosen-action', mode: 'solo',
    intention: 'Finish buyer notes', ordinal: 1, result: null,
  };
  let moved = null;
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/active?room_id=chosen-room')) return response({ session: moved });
    if (url.endsWith('/active')) return response({ session: source });
    if (url.endsWith('/attach')) {
      moved = { ...source, mode: 'room', room_id: 'chosen-room' };
      return response({ session: moved });
    }
    return response({ participants: [{ ...moved, session_id: source.id }], focus_ends_at: null });
  });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<Stage1RoomRitual roomId="chosen-room" />);
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    const input = host.querySelector('[data-testid="input-room-sprint-intention"]');
    expect(input.value).toBe(source.intention);
    expect(input.readOnly).toBe(true);
    expect(host.textContent).toContain('Join with this Commitment');
    await act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    const [, request] = fetch.mock.calls.find(([url]) => url.endsWith('/attach'));
    expect(JSON.parse(request.body)).toEqual({
      room_id: 'chosen-room', intention: source.intention,
      source_session_id: source.id, commitment_id: source.commitment_id,
    });
    expect(host.querySelector('[data-testid="stage1-room-ritual"]')).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    global.fetch = originalFetch;
    localStorage.clear();
  }
});

test('Free plan members start a solo sprint first and see Rooms as Pro', async () => {
  const requests = [];
  const fetchMock = jest.fn(async (url, options = {}) => {
    requests.push({ url, options });
    if (options.method === 'PUT') return response({ date: '2026-07-08', count: 2, chosen: true, completed_count: 0, sessions: [], is_admin: false });
    if (options.method === 'POST') return response({ session: { id: 's1', user_id: 'member-1', ordinal: 1, intention: 'Finish report', mode: 'solo', status: 'active', result: null }, room: null });
    return response({ date: '2026-07-08', count: 2, chosen: true, completed_count: 0, sessions: [], is_admin: false });
  });
  const { host, restore } = await renderStage(fetchMock, { user: { user_id: 'member-1', requires_checkout: true } });
  try {
    expect(host.querySelector('[data-testid="stage1-start-community"]')).toBeNull();
    expect(host.querySelector('[data-testid="stage1-rooms-pro"]')).toBeNull();
    expect(host.querySelector('[data-testid="ready-sprint-timer"]').textContent).toContain('75:00');
    const field = host.querySelector('#stage1-intention');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(field, 'Finish report');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => host.querySelector('[data-testid="stage1-start-solo"]').click());
    const start = requests.find(({ url, options }) => options.method === 'POST' && url.includes('/start'));
    expect(start && JSON.parse(start.options.body).mode).toBe('solo');
  } finally { restore(); }
});

const typeIntention = async (host, text) => {
  const field = host.querySelector('#daily-entry-intention') || host.querySelector('#stage1-intention');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

// The strip and Circle fetches start after Today renders; let them land.
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

const todayPayload = (extra = {}) => ({ date: '2026-07-08', count: 2, chosen: true, completed_count: 0, sessions: [], is_admin: false, ...extra });

test('choosing an existing Commitment starts that action without creating a second Commitment', async () => {
  const fetchMock = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/start')) return response({ session: {
      id: 'existing-action-sprint', commitment_id: 'existing-action', user_id: 'member-1',
      ordinal: 1, mode: 'solo', intention: 'Call three buyers', status: 'active', result: null,
    } });
    return response(todayPayload());
  });
  const { host, restore } = await renderStage(fetchMock, {
    commitments: [{ id: 'existing-action', title: 'Call three buyers', completed: false }],
    roomActions: <div data-testid="early-room-choice">Create a Room</div>,
  });
  try {
    expect(host.querySelector('[data-testid="early-room-choice"]')).toBeNull();
    expect(host.querySelector('[data-testid="stage1-commitment-select"]')).toBeNull();
    await act(async () => host.querySelector('[data-testid="stage1-choose-existing"]').click());
    const select = host.querySelector('[data-testid="stage1-commitment-select"]');
    expect([...select.options].map((option) => option.value)).toContain('existing-action');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
      setter.call(select, 'existing-action');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(host.querySelector('#stage1-intention').value).toBe('Call three buyers');
    await act(async () => {
      window.dispatchEvent(new CustomEvent('upsprint:stage1-commitment', {
        detail: { id: 'existing-action', title: 'Call three buyers' },
      }));
    });
    expect(host.querySelector('#stage1-intention').value).toBe('Call three buyers');
    await act(async () => host.querySelector('[data-testid="stage1-start-solo"]').click());
    const [, request] = fetchMock.mock.calls.find(([url]) => url.endsWith('/start'));
    expect(JSON.parse(request.body)).toMatchObject({ mode: 'solo', commitment_id: 'existing-action' });
    expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/api/commitments'))).toBe(false);
    expect(JSON.parse(localStorage.getItem('ultradia-autostart-sprint'))).toMatchObject({
      duration: 75, commitmentId: 'existing-action', commitmentKey: 'existing-action-sprint',
    });
  } finally { restore(); }
});

test('active solo work hides the duplicate daily plan but keeps room actions and state sync mounted', async () => {
  mockActiveTask = { id: 'running-sprint', title: 'Finish the buyer notes' };
  const fetchMock = jest.fn(async (url) => {
    if (url.endsWith('/api/circle-layer/me')) return response({ circle: {}, share_intentions: false, members: [] });
    return response(todayPayload({
      sessions: [{ id: 'running-sprint', user_id: 'member-1', ordinal: 1, mode: 'solo', intention: 'Finish the buyer notes', status: 'active', result: null }],
    }));
  });
  const { host, restore } = await renderStage(fetchMock, {
    roomActions: <div data-testid="room-actions-after-start">Optional Room</div>,
  });
  try {
    expect(host.querySelector('[data-testid="stage1-today"]')).toBeNull();
    expect(host.querySelector('#stage1-intention')).toBeNull();
    expect(host.querySelector('[data-testid="room-actions-after-start"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="today-circle-link"]').textContent).toContain('Your Circle');
    expect(fetchMock.mock.calls.some(([url, options]) =>
      url.endsWith('/api/sprint-days/running-sprint/solo-state') && options.method === 'POST')).toBe(true);
  } finally { restore(); }
});

test('an active Sprint still offers Done and Not done when its result is due', async () => {
  mockActiveTask = { id: 'completed-focus', title: 'Send the proposal' };
  const fetchMock = jest.fn(async (url, options = {}) => {
    if (url.endsWith('/result')) return response({ session: {
      id: 'completed-focus', ordinal: 1, mode: 'solo', intention: 'Send the proposal', result: JSON.parse(options.body).result, status: 'finished',
    } });
    return response(todayPayload({
      sessions: [{
        id: 'completed-focus', user_id: 'member-1', ordinal: 1, mode: 'solo',
        intention: 'Send the proposal', status: 'active', result: null, focus_completed_at: '2026-07-08T10:00:00Z',
      }],
    }));
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    expect(host.querySelector('#stage1-intention')).toBeNull();
    expect([...host.querySelectorAll('button')].some((button) => button.textContent === 'Done')).toBe(true);
    expect([...host.querySelectorAll('button')].some((button) => button.textContent === 'Not done')).toBe(true);
  } finally { restore(); }
});

test('the Sprinting now strip stays hidden when nobody is sprinting', async () => {
  const fetchMock = jest.fn(async (url) => {
    if (url.includes('/api/live-rooms')) return response({ rooms: [{ key: 'r1', name: 'Morning', occupancy: 0, occupants: [], locked: false }] });
    if (url.includes('/api/circle-layer/me')) return response({ share_intentions: false, members: [{ user_id: 'u2', name: 'Maya Lopez', presence: 'offline', intentions: [] }] });
    return response(todayPayload());
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    expect(fetchMock.mock.calls.some(([url]) => url.includes('/api/live-rooms'))).toBe(false);
    expect(host.querySelector('[data-testid="now-sprinting-strip"]')).toBeNull();
  } finally { restore(); }
});

test('Room and Circle activity do not appear before choosing work and starting the timer', async () => {
  const fetchMock = jest.fn(async (url) => {
    if (url.includes('/api/live-rooms')) {
      return response({ rooms: [
        { key: 'quiet', name: 'Quiet', occupancy: 1, occupants: [{ name: 'Sam Rivera', picture: null }], locked: false },
        { key: 'busy', name: 'Busy', occupancy: 2, occupants: [{ name: 'Ana Park', picture: null }, { name: 'Lee Chen', picture: null }], locked: false },
      ] });
    }
    if (url.includes('/api/circle-layer/me')) {
      return response({ share_intentions: true, members: [
        { user_id: 'u2', name: 'Maya Lopez', avatar_url: null, presence: 'focusing', intentions: [{ intention: 'send the investor update', result: null, mode: 'community', started_at: '2026-07-08T10:00:00Z', intention_shared: true }] },
        { user_id: 'u3', name: 'Jo Private', avatar_url: null, presence: 'focusing', intentions: [{ intention: null, result: null, mode: 'solo', started_at: '2026-07-08T10:00:00Z', intention_shared: false }] },
      ] });
    }
    return response(todayPayload());
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    const strip = host.querySelector('[data-testid="now-sprinting-strip"]');
    expect(strip).toBeNull();
    expect(host.querySelector('[data-testid="ready-sprint-timer"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="stage1-start-solo"]').disabled).toBe(true);
    expect(host.textContent).not.toContain('send the investor update');
  } finally { restore(); }
});

test('Free plan members with a Room pass still choose work before optional Rooms', async () => {
  const requests = [];
  const fetchMock = jest.fn(async (url, options = {}) => {
    requests.push({ url, options });
    if (url.includes('/api/room-pass')) return response({ pro: false, available: true, resets_at: '2026-07-13T00:00:00Z' });
    if (options.method === 'POST') return response({ session: { id: 's1', user_id: 'member-1', ordinal: 1, intention: 'Finish report', mode: 'solo', status: 'active', result: null, commitment_id: 'c1' }, room: null });
    return response(todayPayload());
  });
  const { host, restore } = await renderStage(fetchMock, { user: { user_id: 'member-1', requires_checkout: true } });
  try {
    await settle();
    expect(host.querySelector('[data-testid="stage1-rooms-pro"]')).toBeNull();
    expect(host.querySelector('[data-testid="stage1-rooms-pass"]')).toBeNull();
    // The share switch (a Circle/Pro feature) stays hidden on the Free plan.
    expect(host.querySelector('[data-testid="stage1-share-switch"]')).toBeNull();
    await typeIntention(host, 'Finish report');
    await act(async () => host.querySelector('[data-testid="stage1-start-solo"]').click());
    const start = requests.find(({ url, options }) => options.method === 'POST' && url.includes('/start'));
    expect(start && JSON.parse(start.options.body).mode).toBe('solo');
  } finally { restore(); }
});

test('expired Room passes do not add an upgrade decision before starting work', async () => {
  const resetsAt = '2026-07-13T12:00:00Z';
  const fetchMock = jest.fn(async (url) => {
    if (url.includes('/api/room-pass')) return response({ pro: false, available: false, resets_at: resetsAt });
    return response(todayPayload());
  });
  const { host, restore } = await renderStage(fetchMock, { user: { user_id: 'member-1', requires_checkout: true } });
  try {
    await settle();
    expect(host.querySelector('[data-testid="stage1-rooms-pro"]')).toBeNull();
    expect(host.querySelector('[data-testid="stage1-pass-renews"]')).toBeNull();
    expect(host.querySelector('[data-testid="stage1-start-solo"]')).toBeTruthy();
  } finally { restore(); }
});

test('the Circle share switch asks once and posts the preference', async () => {
  const requests = [];
  const fetchMock = jest.fn(async (url, options = {}) => {
    requests.push({ url, options });
    if (url.includes('/api/circle-layer/preferences')) return response({ share_intentions: JSON.parse(options.body).share_intentions });
    if (url.includes('/api/circle-layer/me')) return response({ share_intentions: false, members: [] });
    if (url.includes('/api/live-rooms')) return response({ rooms: [] });
    return response(todayPayload());
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    const details = host.querySelector('[data-testid="stage1-details"]');
    expect(details.open).toBe(false);
    expect(host.querySelector('[data-testid="stage1-share-switch"]').closest('details')).toBe(details);
    await act(async () => details.querySelector('summary').click());
    const toggle = host.querySelector('[data-testid="stage1-share-switch"]');
    expect(toggle).toBeTruthy();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem('upsprint-share-choice:member-1')).toBeNull();
    expect(requests.some(({ url }) => url.includes('/api/circle-layer/preferences'))).toBe(false);
    expect(host.querySelector('[data-testid="stage1-share-status"]').textContent)
      .toBe('Sharing is off. Your Commitment stays private.');
    await act(async () => toggle.click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    const saved = requests.find(({ url, options }) => options.method === 'POST' && url.includes('/api/circle-layer/preferences'));
    expect(saved).toBeTruthy();
    expect(JSON.parse(saved.options.body)).toEqual({ share_intentions: true });
    expect(host.querySelector('[data-testid="stage1-share-switch"]').getAttribute('aria-checked')).toBe('true');
    expect(host.querySelector('[data-testid="stage1-share-status"]').textContent)
      .toBe('Your Commitment is shared with your Circle.');
    expect(localStorage.getItem('upsprint-share-choice:member-1')).toBe('on');
  } finally { restore(); }
});

test('the share switch is hidden when the Circle is unavailable', async () => {
  const fetchMock = jest.fn(async (url) => {
    if (url.includes('/api/circle-layer/me')) return response({ detail: 'Pro required' }, false, 402);
    return response(todayPayload());
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    expect(host.querySelector('#stage1-intention')).toBeTruthy();
    expect(host.querySelector('[data-testid="stage1-share-switch"]')).toBeNull();
  } finally { restore(); }
});

test('a restored Room sprint still offers its calendar file', async () => {
  const fetchMock = jest.fn(async () => response(todayPayload({
    next_room: { name: 'Founders Room', start_at: '2026-07-08T15:00:00Z', joined_count: 4, host_name: 'Pete' },
    sessions: [{ id: 'room-sprint', ordinal: 1, mode: 'community', intention: 'Finish report', result: null }],
  })));
  const { host, restore } = await renderStage(fetchMock);
  try {
    const link = host.querySelector('[data-testid="stage1-next-room-ics"]');
    expect(link.textContent).toContain('Add to calendar');
    expect(link.getAttribute('download')).toBe('founders-room.ics');
    const ics = decodeURIComponent(link.getAttribute('href').split(',').slice(1).join(','));
    expect(ics).toContain('SUMMARY:Founders Room');
    expect(ics).toContain('DTSTART:20260708T150000Z');
    expect(ics).toContain('DTEND:20260708T161500Z');
    expect(ics).toContain(`URL:${window.location.origin}/coworking`);
  } finally { restore(); }
});

test.each([1, 2, 3, 4])('daily Sprint count %s is chosen inline without a takeover', async (count) => {
  const requests = [];
  const fetchMock = jest.fn(async (url, options = {}) => {
    requests.push({ url, options });
    if (options.method === 'PUT') return response({
      date: '2026-07-08', count: Number(JSON.parse(options.body).count), chosen: true,
      completed_count: 0, sessions: [], is_admin: false,
    });
    if (url.includes('/circle-layer/me')) return response({ detail: 'Unavailable' }, false, 404);
    return response({ date: '2026-07-08', count: 2, chosen: false, completed_count: 0, sessions: [], is_admin: false });
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    expect(host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
    expect(host.querySelector('[data-testid="stage1-daily-plan-inline"]')).toBeTruthy();
    await act(async () => host.querySelector(`[data-testid="stage1-plan-count-${count}"]`).click());
    await settle();
    const plan = requests.find(({ options }) => options.method === 'PUT');
    expect(JSON.parse(plan.options.body)).toEqual({ count, scope: 'public' });
    expect(host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
  } finally { restore(); }
});

test('unplanned Today stays usable without a daily popup or saved plan', async () => {
  const requests = [];
  const fetchMock = jest.fn(async (url, options = {}) => {
    requests.push({ url, options });
    if (url.includes('/circle-layer/me')) return response({ detail: 'Unavailable' }, false, 404);
    return response({ date: '2026-07-08', count: 2, chosen: false, sessions: [], is_admin: false });
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    expect(host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
    expect(requests.some(({ options }) => options.method === 'PUT')).toBe(false);
  } finally { restore(); }
});

test('an existing daily plan can be changed with inline count buttons', async () => {
  const fetchMock = jest.fn(async (url) => {
    if (url.includes('/circle-layer/me')) return response({ detail: 'Unavailable' }, false, 404);
    return response(todayPayload({ chosen: true, count: 3 }));
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    expect(host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
    await act(async () => host.querySelector('[data-testid="stage1-plan-count-4"]').click());
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(true);
  } finally { restore(); }
});

test('inline daily count controls do not open a dialog', async () => {
  const fetchMock = jest.fn(async (url) => {
    if (url.includes('/circle-layer/me')) return response({ detail: 'Unavailable' }, false, 404);
    return response(todayPayload({ chosen: true, count: 2 }));
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    await act(async () => host.querySelector('[data-testid="stage1-plan-count-1"]').click());
    expect(host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
  } finally { restore(); }
});

test('the inline daily plan never starts a Sprint before the member asks', async () => {
  const requests = [];
  const fetchMock = jest.fn(async (url, options = {}) => {
    requests.push({ url, options });
    if (options.method === 'PUT') return response({ date: '2026-07-08', count: 1, chosen: true, sessions: [] });
    if (options.method === 'POST' && url.includes('/start')) {
      return response({ session: { id: 'unconfirmed', intention: 'Write the estimate', mode: 'solo' } });
    }
    if (url.includes('/circle-layer/me')) return response({ detail: 'Unavailable' }, false, 404);
    return response({ date: '2026-07-08', count: 2, chosen: false, sessions: [] });
  });
  const { host, restore } = await renderStage(fetchMock);
  try {
    await settle();
    await act(async () => host.querySelector('[data-testid="stage1-plan-count-1"]').click());
    await settle();
    const start = requests.find(({ url, options }) => url.includes('/start') && options.method === 'POST');
    expect(start).toBeUndefined();
    expect(host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
  } finally { restore(); }
});

test.each([false, true])('pending Room intention requires successful join proof (verified: %s)', async (verified) => {
  const originalFetch = global.fetch;
  localStorage.clear();
  localStorage.setItem('ultradia-token', 'member-token');
  localStorage.setItem(DAILY_ENTRY_PENDING_KEY, JSON.stringify({
    userId: 'member-1',
    serverDay: '2026-04-08',
    roomId: 'sober-founders',
    scope: 'sober-founders',
    intention: 'Complete a sober founders brief',
    commitmentId: 'commitment-42',
    expiresAt: Date.now() + 60_000,
  }));
  global.fetch = jest.fn()
    .mockResolvedValueOnce(response({ session: null }))
    .mockResolvedValueOnce(response({ session: null }))
    .mockResolvedValueOnce(response({ date: '2026-04-08', count: 2, chosen: true, sessions: [] }))
    .mockResolvedValueOnce(response({ session: { id: 'room-sprint', room_id: 'sober-founders', mode: 'room', intention: 'Complete a sober founders brief' } }))
    .mockResolvedValueOnce(response({ session: { id: 'room-sprint', room_id: 'sober-founders', mode: 'room', intention: 'Complete a sober founders brief' } }))
    .mockResolvedValueOnce(response({ participants: [{ session_id: 'room-sprint', status: 'active', intention: 'Complete a sober founders brief' }], focus_ends_at: null }));
  if (!verified) global.fetch = jest.fn(async () => response({ detail: 'Join the Room first.' }, false, 403));
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    await act(async () => {
      root.render(<Stage1RoomRitual roomId="sober-founders" userId="member-1" />);
      await settle();
    });
    if (!verified) {
      expect(global.fetch.mock.calls.some(([url]) => url.endsWith('/api/sprint-days/attach'))).toBe(false);
      expect(localStorage.getItem(DAILY_ENTRY_PENDING_KEY)).not.toBeNull();
      return;
    }
    expect(host.querySelector('[data-testid="stage1-room-ritual"]')).toBeTruthy();
    expect(global.fetch.mock.calls.filter(([url]) => url.endsWith('/api/sprint-days/attach'))).toHaveLength(1);
    const attach = global.fetch.mock.calls.find(([url]) => url.endsWith('/api/sprint-days/attach'));
    expect(JSON.parse(attach[1].body)).toEqual({
      room_id: 'sober-founders',
      intention: 'Complete a sober founders brief',
      commitment_id: 'commitment-42',
    });
    expect(localStorage.getItem(DAILY_ENTRY_PENDING_KEY)).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    global.fetch = originalFetch;
    localStorage.clear();
  }
});

test('active timer or room restoration suppresses the popup', async () => {
  const fetchMock = jest.fn(async () => response({ date: '2026-07-08', count: 2, chosen: false, sessions: [], is_admin: false }));
  mockActiveTask = { id: 'restored-task' };
  const activeTimer = await renderStage(fetchMock);
  try {
    await settle();
    expect(activeTimer.host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
  } finally { activeTimer.restore(); }
  const activeRoom = await renderStage(fetchMock, { activeRoom: true });
  try {
    await settle();
    expect(activeRoom.host.querySelector('[data-testid="daily-entry-popup"]')).toBeNull();
  } finally { activeRoom.restore(); }
});
