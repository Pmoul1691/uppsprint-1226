import { buildLedgerGroups } from './ledgerGroups';
import { SPRINT_SCHEDULE } from '../../utils/constants';

describe('buildLedgerGroups', () => {
  test('a Sprint 4 commitment stays visible on a two-sprint personal day', () => {
    // Personal schedule truncated to 2 sprints (reduced day shape).
    const personal = SPRINT_SCHEDULE.slice(0, 2);
    const commitments = [
      { id: 'a', sprintSlot: 1 },
      { id: 'b', sprintSlot: 4 }, // outside the personal day shape
      { id: 'c', sprintSlot: null },
    ];
    const groups = buildLedgerGroups(commitments, personal);
    const flat = groups.flatMap((g) => g.items.map((i) => i.id));
    // Nothing disappears.
    expect(flat.sort()).toEqual(['a', 'b', 'c']);
    const sprint4 = groups.find((g) => g.key === 'sprint-4');
    expect(sprint4.items.map((i) => i.id)).toEqual(['b']);
    expect(sprint4.label).toMatch(/^Sprint 4 · /);
  });

  test('accepts both sprintSlot and sprint_slot shapes', () => {
    const groups = buildLedgerGroups(
      [{ id: 'x', sprint_slot: 2 }, { id: 'y', sprintSlot: 2 }],
      SPRINT_SCHEDULE
    );
    expect(groups.find((g) => g.key === 'sprint-2').items).toHaveLength(2);
  });

  test('null and out-of-range slots group under Unassigned', () => {
    const groups = buildLedgerGroups(
      [{ id: 'n', sprintSlot: null }, { id: 'z', sprintSlot: 9 }, { id: 'w', sprintSlot: 0 }],
      SPRINT_SCHEDULE
    );
    const un = groups.find((g) => g.key === 'unassigned');
    expect(un.items.map((i) => i.id).sort()).toEqual(['n', 'w', 'z']);
  });

  test('personal schedule names win where present', () => {
    const personal = [{ ...SPRINT_SCHEDULE[0], name: 'Custom Morning' }];
    const groups = buildLedgerGroups([], personal);
    expect(groups[0].label).toBe('Sprint 1 · Custom Morning');
    // Sprints beyond the personal shape fall back to canonical names.
    expect(groups[3].label).toBe(`Sprint 4 · ${SPRINT_SCHEDULE[3].name}`);
  });
});
