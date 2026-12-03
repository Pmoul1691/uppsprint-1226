// Pure grouping logic for commitment management (sprint-grouped scoreboard).
//
// Invariant: every commitment with a valid slot 1-6 must land in a sprint
// section even when the member's personal day shape has fewer sprints,
// useSprintSchedule() is truncated to the personal sprint count, so grouping
// must iterate the CANONICAL six-sprint schedule, using the personal
// schedule's names where available.
import { SPRINT_SCHEDULE } from '../../utils/constants';

export const slotOf = (c) => c.sprintSlot ?? c.sprint_slot ?? null;

/**
 * @param {Array} commitments - commitments in either legacy or Focus shape
 * @param {Array} personalSchedule - possibly-truncated schedule from useSprintSchedule()
 * @returns {Array<{key, label, items}>} canonical sprint groups + Unassigned last
 */
export function buildLedgerGroups(commitments, personalSchedule = []) {
  const groups = SPRINT_SCHEDULE.map((canonical) => {
    const s = personalSchedule.find((x) => x.id === canonical.id) || canonical;
    return {
      key: `sprint-${canonical.id}`,
      label: `Sprint ${canonical.id} · ${s.name}`,
      items: commitments.filter((c) => slotOf(c) === canonical.id),
    };
  });
  groups.push({
    key: 'unassigned',
    label: 'Unassigned',
    items: commitments.filter((c) => {
      const slot = slotOf(c);
      return !slot || slot < 1 || slot > 6;
    }),
  });
  return groups;
}
