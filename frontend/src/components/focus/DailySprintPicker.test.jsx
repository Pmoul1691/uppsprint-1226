import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DailySprintPicker from './DailySprintPicker';
import { SPRINT_SCHEDULE, FOCUS_MINUTES, RECOVERY_MINUTES } from '@/utils/constants';

test('all schedule entries use the canonical focus and recovery durations', () => {
  expect(SPRINT_SCHEDULE.every(s => s.focus === FOCUS_MINUTES && s.recovery === RECOVERY_MINUTES)).toBe(true);
  expect(FOCUS_MINUTES).toBe(75);
  expect(RECOVERY_MINUTES).toBe(15);
});

test('daily picker offers new plans through four and one tap saves then closes', async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async (url, options = {}) => ({
    ok: true, json: async () => url.endsWith('/model')
      ? { focus_minutes: 75, recovery_minutes: 15 }
      : options.method === 'PUT'
        ? { date: '2026-10-27', chosen: true, count: 4, focus_minutes_goal: 300 }
        : { date: '2026-10-27', chosen: false, count: 3 },
  }));
  try {
    await act(async () => {
      root.render(<QueryClientProvider client={client}><DailySprintPicker user={{ user_id: 'u' }} isToday /></QueryClientProvider>);
      await new Promise(resolve => setTimeout(resolve, 30));
    });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(host.querySelector('[aria-pressed="true"]').textContent).toBe('3');
    expect([...host.querySelectorAll('[aria-pressed]')].map((button) => button.textContent)).toEqual(['1', '2', '3', '4']);
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === '4').click());
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(host.textContent).toContain('300 focus minutes');
    expect(host.textContent).not.toContain('Most people stop at 4.');
    expect(host.textContent).not.toContain('How many sprints today?');
    expect(global.fetch.mock.calls.find(([, options]) => options?.method === 'PUT')[1].body).toBe('{"count":4}');
  } finally {
    act(() => root.unmount());
    client.clear(); host.remove(); global.fetch = originalFetch;
  }
});
