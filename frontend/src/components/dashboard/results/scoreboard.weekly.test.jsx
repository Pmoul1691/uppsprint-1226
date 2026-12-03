import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AccountabilityHero, CoachNarrationSection } from './scoreboard';
import { authFetch } from '../../../lib/queryClient';
jest.mock('../../../lib/queryClient', () => ({ authFetch: jest.fn(() => new Promise(() => {})) }));
jest.mock('@/lib/toast', () => ({ toast: { success: jest.fn() } }));

test('lifetime activity cannot produce a weekly score without weekly Sprints', () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(<AccountabilityHero profile={{ total_sprints_completed: 999, completion_rate: 100 }} weekly={{ sprints_done: 0, score: null }} />));
  expect(host.textContent).toContain('No data yet');
  act(() => root.unmount());
});

test('a stalled Coach note is hidden after ten seconds', async () => {
  authFetch.mockImplementation(() => new Promise(() => {}));
  jest.useFakeTimers();
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<CoachNarrationSection />));
    expect(host.textContent).toContain('Coach is writing...');
    await act(async () => jest.advanceTimersByTime(10000));
    expect(host.textContent).toBe('');
  } finally { act(() => root.unmount()); jest.useRealTimers(); }
});

test('weekly values, not a lifetime profile, supply the visible score', () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(<AccountabilityHero profile={{ total_sprints_completed: 999, completion_rate: 100 }}
    weekly={{ sprints_done: 1, sprints_chosen: 2, commitments_done: 0, commitments_total: 2, score: 25 }} />));
  expect(host.textContent).toContain('25');
  expect(host.textContent).toContain('1 of 2 chosen Sprints');
  expect(host.textContent).not.toContain('999');
  act(() => root.unmount());
});
