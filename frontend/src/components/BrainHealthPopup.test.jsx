import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import BrainHealthPopup from './BrainHealthPopup';

jest.mock('../context/TimerContext', () => ({
  useTimerTick: () => ({ timeRemaining: 0 }),
  useTimer: () => ({ setSelectedBreak: jest.fn() }),
}));
jest.mock('../lib/queryClient', () => ({
  queryClient: { invalidateQueries: jest.fn() },
}));
jest.mock('framer-motion', () => ({
  AnimatePresence: ({ children }) => children,
  motion: {
    div: jest.requireActual('react').forwardRef(({ children, initial, animate, exit, transition, ...props }, ref) => <div ref={ref} {...props}>{children}</div>),
  },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
const status = {
  sprints_today: 1, total_focus_minutes: 20, breaks_taken: 0,
  readiness: { score: 75, label: 'Ready after recovery' },
  recovery: { minutes: 5 },
  next_sprint: { category: 'demanding_ok' },
};
const json = (data, ok = true) => Promise.resolve({ ok, json: async () => data });
let root, container, originalFetch;
const meta = { completion_event_id: 'saved-event', task_title: 'Call the lender', commitment_status: 'open' };

beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
  originalFetch = global.fetch;
  localStorage.setItem('ultradia-token', 'local-unit-test');
  global.fetch = jest.fn((url) => json(String(url).includes('post-sprint-status') ? status : {}));
});
afterEach(async () => {
  await act(async () => root.unmount());
  global.fetch = originalFetch;
  localStorage.clear();
});
const render = async (extra = {}) => {
  await act(async () => root.render(<BrainHealthPopup isOpen onClose={jest.fn()} sprintMeta={meta} {...extra} />));
};
const button = (label) => [...container.querySelectorAll('button')].find(el => el.textContent.includes(label));

test('saving the optional note carries the originating Commitment id', async () => {
  await render({ sprintMeta: { ...meta, commitment_id: 'owned-commitment' } });
  const input = container.querySelector('[data-testid="sprint-checkin-input"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'Sent the offer');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await act(async () => button('Log it').click());
  const call = global.fetch.mock.calls.find(([url]) => String(url).endsWith('/api/sprints/reflection'));
  expect(JSON.parse(call[1].body)).toMatchObject({
    text: 'Sent the offer', task_title: 'Call the lender',
    completion_event_id: 'saved-event', commitment_id: 'owned-commitment',
  });
});

test('a linked Commitment never prevents one-click dismissal without a note', async () => {
  const onClose = jest.fn();
  await render({ onClose, sprintMeta: { ...meta, commitment_id: 'owned-commitment' } });
  await act(async () => container.querySelector('[aria-label="Close Sprint summary"]').click());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(global.fetch.mock.calls.some(([url]) => String(url).endsWith('/api/sprints/reflection'))).toBe(false);
});

test('a confirmed Sprint stays visibly saved while recovery details load', async () => {
  global.fetch = jest.fn(() => new Promise(() => {}));
  const onClose = jest.fn();
  await render({ onClose });
  expect(container.querySelector('#sprint-saved-title').textContent).toBe('Sprint saved');
  expect(container.querySelector('[data-testid="sprint-saved-confirmation"]').textContent)
    .toBe('You focused on Call the lender.');
  expect(container.textContent).toContain('Your focus time is recorded');
  await act(async () => container.querySelector('[aria-label="Close Sprint summary"]').click());
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('recovery failure cannot turn a saved Sprint into an apparent failed save', async () => {
  global.fetch = jest.fn(() => json({}, false));
  await render();
  expect(container.querySelector('#sprint-saved-title').textContent).toBe('Sprint saved');
  expect(container.textContent).toContain('Recovery details couldn’t load');
});

test('notes and scores are optional and recovery can lead directly to another Sprint', async () => {
  const onNextSprint = jest.fn();
  await render({ onNextSprint });
  expect(container.querySelector('[data-testid="sprint-commitment-status"]').textContent).toContain('still open');
  expect(container.querySelector('[data-testid="sprint-checkin-card"]').open).toBe(false);
  expect(container.querySelector('[data-testid="sprint-recovery-details"]').open).toBe(false);
  expect(button('Start next Sprint')).toBeUndefined();
  expect(button('Finish for now')).toBeDefined();
  await act(async () => button('Recovery done').click());
  await act(async () => button('Start next Sprint').click());
  expect(onNextSprint).toHaveBeenCalledTimes(1);
  expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/reflection'))).toBe(false);
});

test('Commitment completion is reported separately from the recorded Sprint', async () => {
  await render({ sprintMeta: { ...meta, commitment_status: 'completed' } });
  expect(container.querySelector('[data-testid="sprint-commitment-status"]').textContent).toContain('marked done');
  expect(container.querySelector('[data-testid="sprint-commitment-status"]').textContent).not.toContain('still open');
});

test('a failed recovery log keeps the Sprint saved and offers a working retry', async () => {
  let attempts = 0;
  global.fetch = jest.fn((url) => {
    if (String(url).includes('record-break')) return json({}, ++attempts > 1);
    return json(String(url).includes('post-sprint-status') ? status : {});
  });
  await render();
  await act(async () => button('Recovery done').click());
  expect(container.querySelector('[role="alert"]').textContent).toContain('Your Sprint is saved');
  expect(button('Start next Sprint')).toBeUndefined();
  await act(async () => button('Recovery done').click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(button('Start next Sprint')).toBeDefined();
  expect(attempts).toBe(2);
});
