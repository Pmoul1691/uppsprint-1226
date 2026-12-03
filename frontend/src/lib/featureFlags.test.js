import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useFeatureFlag, usePreviewFeatureFlag, resetFeatureFlagCache, ONE_SCREEN_TODAY, MEET_ROOM_LAYOUT } from './featureFlags';
import * as flagsModule from './featureFlags';

function Probe({ userKey }) {
  const on = useFeatureFlag(ONE_SCREEN_TODAY, userKey);
  return <p data-testid="flag">{on ? 'on' : 'off'}</p>;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
let root;
let host;
const render = async (userKey) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  let first;
  await act(async () => {
    root.render(<Probe userKey={userKey} />);
    first = host.textContent;
    await settle(); await settle();
  });
  return first;
};

beforeEach(() => { resetFeatureFlagCache(); localStorage.clear(); localStorage.setItem('ultradia-token', 't'); });
afterEach(() => { if (root) act(() => root.unmount()); host?.remove(); root = null; host = null; delete global.fetch; });

const serve = (features) => { global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ features }) })); };

test('there is no Fulton Grace hold any more', () => {
  expect('flagHeldOnHost' in flagsModule).toBe(false);
  expect('ONE_SCREEN_TODAY_FULTON_GRACE_HOLD_UNTIL' in flagsModule).toBe(false);
});

test('the server turns the flag on, and the answer is remembered for the next load', async () => {
  serve({ one_screen_today: true });
  await render('u1');
  expect(host.textContent).toBe('on');
  expect(localStorage.getItem('upsprint-flag:one_screen_today:u1')).toBe('1');
});

test('a remembered member starts on the new layout with no flash', async () => {
  localStorage.setItem('upsprint-flag:one_screen_today:u1', '1');
  global.fetch = jest.fn(() => new Promise(() => {})); // server never answers
  await render('u1');
  expect(host.textContent).toBe('on');
});

test('the kill switch wins over a remembered on', async () => {
  localStorage.setItem('upsprint-flag:one_screen_today:u1', '1');
  serve({ one_screen_today: false });
  await render('u1');
  expect(host.textContent).toBe('off');
  expect(localStorage.getItem('upsprint-flag:one_screen_today:u1')).toBe('0');
});

test('a failed request leaves a new member off', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => ({}) }));
  await render('u2');
  expect(host.textContent).toBe('off');
});

function PreviewProbe({ userKey }) {
  const on = usePreviewFeatureFlag(MEET_ROOM_LAYOUT, userKey);
  return <p>{on ? 'on' : 'off'}</p>;
}

const mountPreview = async (userKey) => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root.render(<PreviewProbe userKey={userKey} />); await settle(); });
};

test('restricted preview ignores remembered true and ordinary cached flags while loading', async () => {
  localStorage.setItem('upsprint-flag:meet_room_layout:owner', '1');
  serve({ meet_room_layout: true });
  await flagsModule.fetchFeatureFlags('t');
  global.fetch = jest.fn(() => new Promise(() => {}));
  await mountPreview('owner');
  expect(host.textContent).toBe('off');
});

test('restricted preview uses a fresh exact server decision and clears on account switch', async () => {
  serve({ meet_room_layout: true });
  await mountPreview('owner');
  expect(host.textContent).toBe('on');
  localStorage.setItem('ultradia-token', 'other-token');
  global.fetch = jest.fn(() => new Promise(() => {}));
  await act(async () => { root.render(<PreviewProbe userKey="other" />); await settle(); });
  expect(host.textContent).toBe('off');
});

test('restricted preview fails closed on server error and on a later revocation', async () => {
  serve({ meet_room_layout: true });
  await mountPreview('owner');
  expect(host.textContent).toBe('on');
  serve({ meet_room_layout: false });
  await act(async () => { window.dispatchEvent(new Event('focus')); await settle(); });
  expect(host.textContent).toBe('off');
  global.fetch = jest.fn(async () => { throw new Error('offline'); });
  await act(async () => { window.dispatchEvent(new Event('focus')); await settle(); });
  expect(host.textContent).toBe('off');
});

test('restricted preview drops authorization when a refresh fails', async () => {
  serve({ meet_room_layout: true });
  await mountPreview('owner');
  expect(host.textContent).toBe('on');
  global.fetch = jest.fn(async () => { throw new Error('offline'); });
  await act(async () => { window.dispatchEvent(new Event('focus')); await settle(); });
  expect(host.textContent).toBe('off');
});

test('restricted preview times out a hanging refresh instead of keeping stale access', async () => {
  serve({ meet_room_layout: true });
  await mountPreview('owner');
  expect(host.textContent).toBe('on');
  jest.useFakeTimers();
  try {
    global.fetch = jest.fn(() => new Promise(() => {}));
    act(() => window.dispatchEvent(new Event('focus')));
    act(() => jest.advanceTimersByTime(5001));
    expect(host.textContent).toBe('off');
  } finally { jest.useRealTimers(); }
});
