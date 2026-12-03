import { formatProgramPeriod } from './CustomerProgramOverview';

describe('customer program overview period labels', () => {
  test('formats the API boundaries as UTC dates', () => {
    expect(formatProgramPeriod('2026-04-02T23:00:00Z', '2026-04-09T00:00:00Z')).toBe('Apr 2 to Apr 9 UTC');
  });

  test('uses a clear fallback when dates are absent or invalid', () => {
    expect(formatProgramPeriod(null, null)).toBe('Rolling 7 day window, UTC');
    expect(formatProgramPeriod('not-a-date', null)).toBe('Rolling 7 day window, UTC');
  });
});