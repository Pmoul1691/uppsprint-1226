import { approximateDailyCount, getNextCallBlockContact, isOutreachEnabled } from './OutreachToday';

describe('approximateDailyCount', () => {
  test('spreads the monthly target across remaining eligible days', () => {
    expect(approximateDailyCount(200, 20)).toBe(10);
    expect(approximateDailyCount(201, 20)).toBe(11);
  });

  test('keeps the estimate defined when there are no eligible dates', () => {
    expect(approximateDailyCount(200, 0)).toBe(200);
  });
});

describe('call-block contact selection', () => {
  const contacts = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  test('cycles forward and wraps without completing a contact', () => {
    expect(getNextCallBlockContact(contacts, 'a')).toBe(contacts[1]);
    expect(getNextCallBlockContact(contacts, 'c')).toBe(contacts[0]);
    expect(getNextCallBlockContact(contacts, 'missing')).toBe(contacts[0]);
    expect(getNextCallBlockContact([], 'a')).toBeNull();
  });
});

describe('outreach feature gate', () => {
  test('enables outreach only for a fresh affirmative decision', () => {
    expect(isOutreachEnabled(true)).toBe(true);
    expect(isOutreachEnabled(false)).toBe(false);
    expect(isOutreachEnabled(null)).toBe(false);
  });
});
