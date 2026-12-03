/* Pure decision for "Skip" on the running sprint. Kept in its own dependency-
 * free module so the lifecycle rule is honestly unit-testable without importing
 * useFocusState.js (which pulls in timer/audio/router/program contexts).
 *
 * Deliberate lifecycle decision, skip-last is NOT a terminating path. When
 * there IS a next task we switch to it (timer keeps running). When there is NO
 * next task we CONTINUE the SAME task with the timer still running, so the
 * unified sprint (and any attached room) MUST stay live to mirror the local
 * timer, endSprint is false and endUnifiedSprint is intentionally not called.
 */
export function resolveSkipOutcome(nextTask) {
  if (nextTask) {
    return { action: 'switch', nextTask, endSprint: false };
  }
  return { action: 'continue', nextTask: null, endSprint: false };
}
