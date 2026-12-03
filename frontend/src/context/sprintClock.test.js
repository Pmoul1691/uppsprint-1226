import { advanceSprintClock } from './sprintClock';

const start = 100000;
const clock = { phase: 'execution', accountedAt: start, deadline: start + 75 * 60000 };

test('a delayed callback accounts elapsed focus once, not once per callback', () => {
  const result = advanceSprintClock(clock, start + 120000, 900);
  expect(result.remaining).toBe(4380);
  expect(result.executionSeconds).toBe(120);
  expect(advanceSprintClock(result.clock, start + 120000, 900).executionSeconds).toBe(0);
});

test('recovery starts at the original focus deadline, even after suspension', () => {
  const result = advanceSprintClock(clock, start + 80 * 60000, 900);
  expect(result.phase).toBe('recovery');
  expect(result.remaining).toBe(600);
  expect(result.executionSeconds).toBe(4500);
  expect(result.transition.kind).toBe('recovery');
});

test('suspension beyond both deadlines ends the cycle and caps focus at 75 minutes', () => {
  const result = advanceSprintClock(clock, start + 12 * 3600000, 900);
  expect(result.clock).toBeNull();
  expect(result.remaining).toBe(0);
  expect(result.executionSeconds).toBe(4500);
  expect(result.transition.kind).toBe('complete');
});

test('recovery never counts as focus and a stopped clock cannot advance', () => {
  expect(advanceSprintClock({ ...clock, phase: 'recovery' }, start + 30000, 900).executionSeconds).toBe(0);
  expect(advanceSprintClock(null, start + 30000, 900)).toBeNull();
});
