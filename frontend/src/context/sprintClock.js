// Advance from a deadline, never from the number of browser interval callbacks.
// This also reconciles a suspended tab across both phase boundaries in one step.
export function advanceSprintClock(clock, now, recoverySeconds) {
  if (!clock) return null;
  now = Math.max(now, clock.accountedAt);
  const executionSeconds = clock.phase === 'execution'
    ? Math.max(0, (Math.min(now, clock.deadline) - clock.accountedAt) / 1000)
    : 0;
  let { phase, deadline } = clock;
  let transition = null;
  if (now >= deadline && phase === 'execution') {
    phase = 'recovery';
    transition = { kind: 'recovery', at: deadline };
    deadline += recoverySeconds * 1000;
  }
  if (now >= deadline) {
    return { clock: null, phase, remaining: 0, executionSeconds, transition: { kind: 'complete', at: deadline } };
  }
  return {
    clock: { phase, deadline, accountedAt: Math.max(now, clock.accountedAt) },
    phase,
    remaining: Math.max(0, Math.ceil((deadline - now) / 1000)),
    executionSeconds,
    transition,
  };
}
