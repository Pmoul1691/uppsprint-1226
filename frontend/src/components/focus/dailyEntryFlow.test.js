import {
  canShowDailyEntry,
  bindPendingDailyEntryToRoom,
  clearPendingDailyEntry,
  DAILY_ENTRY_COUNT_OPTIONS,
  dailyEntrySeenKey,
  dailyEntrySkippedKey,
  markDailyEntrySeen,
  markDailyEntrySkipped,
  readPendingDailyEntry,
  savePendingDailyEntry,
} from './dailyEntryFlow';

const memoryStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
};

test('daily entry offers only one through four and is account-local-day scoped', () => {
  const storage = memoryStorage();
  expect(DAILY_ENTRY_COUNT_OPTIONS).toEqual([1, 2, 3, 4]);
  expect(canShowDailyEntry({ userId: 'a', day: '2026-04-08', storage })).toBe(true);
  markDailyEntrySeen('a', '2026-04-08', storage);
  expect(canShowDailyEntry({ userId: 'a', day: '2026-04-08', storage })).toBe(false);
  expect(canShowDailyEntry({ userId: 'a', day: '2026-04-09', storage })).toBe(true);
  expect(canShowDailyEntry({ userId: 'b', day: '2026-04-08', storage })).toBe(true);
  expect(storage.getItem(dailyEntrySeenKey('a', '2026-04-08'))).toBe('1');
});

test('skip is remembered without creating a count or plan value', () => {
  const storage = memoryStorage();
  markDailyEntrySkipped('member', '2026-04-08', storage);
  expect(canShowDailyEntry({ userId: 'member', day: '2026-04-08', storage })).toBe(false);
  expect(storage.getItem(dailyEntrySkippedKey('member', '2026-04-08'))).toBe('1');
  expect([...['ultradia-sprints-per-day', 'upsprint-daily-entry-plan']].every((key) => storage.getItem(key) === null)).toBe(true);
});

test.each([
  [{ active: true }, false],
  [{ hasUnresolvedSession: true }, false],
  [{ complete: true }, false],
  [{ blocked: true }, false],
])('active restoration or a blocking surface suppresses the popup', (state, expected) => {
  expect(canShowDailyEntry({ userId: 'member', storage: memoryStorage(), ...state })).toBe(expected);
});

test('pending room intention is account, local-day, room and time scoped, then consumed', () => {
  const storage = memoryStorage();
  savePendingDailyEntry({
    userId: 'member-a',
    localDay: '2026-04-08',
    serverDay: '2026-04-08',
    roomId: 'sober-founders',
    scope: 'sober-founders',
    count: 3,
    intention: 'Finish the proposal',
    commitmentId: 'commitment-1',
  }, storage);
  expect(readPendingDailyEntry({ userId: 'member-b', roomId: 'sober-founders', day: '2026-04-08', storage })).toBeNull();
  expect(readPendingDailyEntry({ userId: 'member-a', roomId: 'sober-founders', day: '2026-04-08', storage })).toMatchObject({
    commitmentId: 'commitment-1',
    intention: 'Finish the proposal',
  });
  const unbound = savePendingDailyEntry({ userId: 'member-c', localDay: '2026-04-08', intention: 'Room work' }, storage);
  expect(unbound).toBe(true);
  const pending = readPendingDailyEntry({ userId: 'member-c', roomId: 'authorized-room', day: '2026-04-08', storage });
  expect(bindPendingDailyEntryToRoom(pending, 'authorized-room', storage)).toMatchObject({ roomId: 'authorized-room' });
  expect(readPendingDailyEntry({ userId: 'member-c', roomId: 'other-room', day: '2026-04-08', storage })).toBeNull();
  expect(readPendingDailyEntry({ userId: 'member-a', roomId: 'other-room', day: '2026-04-08', storage })).toBeNull();
  clearPendingDailyEntry(storage);
  expect(readPendingDailyEntry({ userId: 'member-a', roomId: 'sober-founders', day: '2026-04-08', storage })).toBeNull();
});
