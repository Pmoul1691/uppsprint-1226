import {
  isDismissedToday, isQueueBlocked, localDateKey, markDismissedToday, pickActivePrompt, PROMPT_PRIORITY,
} from './promptQueue';

const req = (ids) => Object.fromEntries(ids.map((id, seq) => [id, { priority: PROMPT_PRIORITY[id], seq }]));

describe('prompt queue rules', () => {
  beforeEach(() => localStorage.clear());

  test('shows only one prompt at a time, highest priority first', () => {
    expect(pickActivePrompt({ requests: req(['price-interest', 'sms-opt-in', 'first-sprint']) })).toBe('first-sprint');
  });

  test('keeps the prompt on screen when a higher priority prompt arrives', () => {
    expect(pickActivePrompt({ requests: req(['sms-opt-in', 'first-run']), current: 'sms-opt-in' })).toBe('sms-opt-in');
  });

  test('is silent during a Sprint, a Room, or Do Not Disturb', () => {
    const requests = req(['first-sprint']);
    for (const state of [{ sprintActive: true }, { roomOpen: true }, { dnd: true }]) {
      expect(isQueueBlocked(state)).toBe(true);
      expect(pickActivePrompt({ requests, blocked: isQueueBlocked(state) })).toBeNull();
    }
    expect(isQueueBlocked({})).toBe(false);
  });

  test('a dismissed prompt stays away for the rest of the day only', () => {
    const today = new Date(2026, 10, 28, 9).getTime();
    const tomorrow = new Date(2026, 10, 29, 9).getTime();
    markDismissedToday('u1', 'sms-opt-in', today);
    expect(isDismissedToday('u1', 'sms-opt-in', today + 3600e3)).toBe(true);
    expect(isDismissedToday('u2', 'sms-opt-in', today)).toBe(false);
    expect(isDismissedToday('u1', 'sms-opt-in', tomorrow)).toBe(false);
    const next = pickActivePrompt({
      requests: req(['sms-opt-in', 'price-interest']),
      isDismissed: (id) => isDismissedToday('u1', id, today),
    });
    expect(next).toBe('price-interest');
    expect(localDateKey(today)).toBe('2026-11-28');
  });
});
