import { getHomeNavigationOutcome } from './homeNavigation';

describe('authenticated home navigation', () => {
  test('starts the existing first-run flow only when a new member starts a sprint', () => {
    expect(getHomeNavigationOutcome('Focus', true)).toEqual({
      tab: 'Focus',
      launchFirstRun: true,
      markFirstRunLaunched: false,
    });
  });

  test('lets a new member use another starting point without trapping them in activation', () => {
    expect(getHomeNavigationOutcome('Sprint Rooms', true)).toEqual({
      tab: 'Sprint Rooms',
      launchFirstRun: false,
      markFirstRunLaunched: true,
    });
  });

  test('does not change normal member navigation', () => {
    expect(getHomeNavigationOutcome('Commitments', false)).toEqual({
      tab: 'Commitments',
      launchFirstRun: false,
      markFirstRunLaunched: false,
    });
  });
});