import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import MentorSchedule from './MentorSchedule';

jest.mock('@/lib/undoableAction', () => ({ deferWithUndo: jest.fn() }));
global.IS_REACT_ACT_ENVIRONMENT = true;

async function render(schedule, role = 'member') {
  const api = jest.fn(async () => schedule);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => root.render(<MentorSchedule api={api} context={{ role }} />));
  return { api, container, root };
}
afterEach(() => { document.body.innerHTML = ''; });

test('members distinguish requested and all verified appointment states', async () => {
  const { container, root, api } = await render({
    mentors: [{ mentor_id: 'mentor-1', name: 'Mentor', booking_available: true,
      requested: true, sync_enabled: true, checked_at: '2026-11-29T12:00:00Z',
      appointments: ['booked', 'canceled', 'rescheduled'].map((state) => ({
        state, starts_at: '2026-12-01T12:00:00Z',
      })) }],
  });
  for (const state of ['booked', 'canceled', 'rescheduled']) {
    expect(container.querySelector(`[data-testid="mentor-appointment-${state}"]`)).toBeTruthy();
  }
  expect(container.textContent).toContain('Requested');
  expect(container.textContent).toContain('last verified state');
  await act(async () => container.querySelector('[data-testid="check-mentor-booking-mentor-1"]').click());
  expect(api).toHaveBeenCalledWith('/mentors/mentor-1/sync', { method: 'POST' });
  expect(api.mock.calls.filter(([path]) => path === '/mentors/schedule').length).toBe(2);
  await act(async () => root.unmount());
});

test('mentors explicitly authorize and can turn verification off', async () => {
  const schedule = { can_manage: true, own_settings: { calendly_url: 'https://calendly.com/mentor/event' } };
  const { container, root, api } = await render(schedule, 'coach');
  await act(async () => container.querySelector('[data-testid="mentor-calendly-authorize"]').click());
  expect(api).toHaveBeenCalledWith('/mentors/calendly/authorize', { method: 'POST' });
  schedule.own_settings.sync_enabled = true;
  await act(async () => container.querySelector('[data-testid="refresh-mentor-schedule"]').click());
  await act(async () => container.querySelector('[data-testid="mentor-calendly-authorize"]').click());
  expect(api).toHaveBeenCalledWith('/mentors/calendly/authorize', { method: 'DELETE' });
  await act(async () => root.unmount());
});

test('leaders see aggregate verified states, never individual appointments', async () => {
  const { container, root } = await render({
    participation: { booking_requests: 3, verified_bookings: { booked: 2, canceled: 1, rescheduled: 0 } },
    mentors: [{ name: 'PRIVATE MENTOR', appointments: [{ state: 'booked', starts_at: 'PRIVATE TIME' }] }],
  }, 'leader');
  expect(container.textContent).toContain('Verified booked');
  expect(container.textContent).toContain('Neither confirms attendance');
  expect(container.textContent).not.toContain('PRIVATE');
  expect(container.querySelector('[data-testid="mentor-appointment-booked"]')).toBeNull();
  await act(async () => root.unmount());
});

test('members without authorization get an honest fallback', async () => {
  const { container, root } = await render({ mentors: [{ mentor_id: 'm', requested: true }] });
  expect(container.textContent).toContain('Verification is not authorized');
  expect(container.textContent).toContain('This does not confirm a booking');
  expect(container.querySelector('[data-testid="check-mentor-booking-m"]')).toBeNull();
  await act(async () => root.unmount());
});
