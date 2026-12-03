import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import TodaySprintSavedCard from './TodaySprintSavedCard';

jest.mock('@/components/SprintRecapModal', () => ({
  SprintRecapInline: ({ recap }) => <div data-testid="sprint-recap-inline">{recap.items.length} reactions</div>,
}));

global.IS_REACT_ACT_ENVIRONMENT = true;
let root; let container;
beforeEach(() => {
  jest.useFakeTimers();
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

const saved = { id: 'evt-1', title: 'Call three past clients', minutes: 44.6, recoveryEndsAt: Date.now() + 90_000 };
const q = (id) => container.querySelector(`[data-testid="${id}"]`);
const base = (overrides = {}) => ({
  saved: { ...saved, recoveryEndsAt: Date.now() + 90_000 },
  sprintLength: 45,
  nextTitle: 'Write the listing',
  dailySession: { id: 's1', result: null },
  onRecordResult: jest.fn(),
  onStartNext: jest.fn(),
  recap: null,
  ...overrides,
});

test('shows the summary, recovery countdown, and Start next with the same length', async () => {
  const props = base();
  await act(async () => root.render(<TodaySprintSavedCard {...props} />));
  expect(q('today-sprint-saved-title').textContent).toBe('Call three past clients');
  expect(q('today-sprint-saved-minutes').textContent).toBe('45 minutes focused');
  expect(q('today-recovery-countdown').textContent).toContain('1:30');
  await act(async () => { jest.advanceTimersByTime(30_000); });
  expect(q('today-recovery-countdown').textContent).toContain('1:00');
  expect(q('today-start-next').textContent).toBe('Start next 45-minute Sprint');
  q('today-start-next').click();
  expect(props.onStartNext).toHaveBeenCalledTimes(1);
});

test('Done and Not done record the result and never block starting again', async () => {
  const props = base();
  await act(async () => root.render(<TodaySprintSavedCard {...props} resultSaving />));
  expect(q('today-sprint-saved-done').disabled).toBe(true);
  expect(q('today-start-next').disabled).toBe(false);
  await act(async () => root.render(<TodaySprintSavedCard {...props} />));
  q('today-sprint-saved-done').click();
  q('today-sprint-saved-not-done').click();
  expect(props.onRecordResult.mock.calls).toEqual([['done'], ['not_done']]);
  await act(async () => root.render(<TodaySprintSavedCard {...props} dailySession={{ id: 's1', result: 'done' }} />));
  expect(q('today-sprint-saved-result')).toBeNull();
  expect(q('today-sprint-saved-recorded').textContent).toContain('Marked done');
});

test('hides the countdown once recovery is over and shows teammate reactions', async () => {
  const props = base({ recap: { items: [{ id: 1 }, { id: 2 }] } });
  props.saved.recoveryEndsAt = Date.now() - 1;
  await act(async () => root.render(<TodaySprintSavedCard {...props} />));
  expect(q('today-recovery-countdown')).toBeNull();
  expect(q('sprint-recap-inline').textContent).toBe('2 reactions');
});
