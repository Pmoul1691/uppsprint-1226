export const DAILY_ENTRY_COUNT_OPTIONS = [1, 2, 3, 4];
export const DAILY_ENTRY_PENDING_KEY = 'upsprint-daily-entry-pending';
export const DAILY_ENTRY_TTL_MS = 30 * 60 * 1000;

export const localDayKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const dailyEntrySeenKey = (userId, day = localDayKey()) =>
  userId ? `upsprint-daily-entry-seen:${String(userId)}:${day}` : null;

export const dailyEntrySkippedKey = (userId, day = localDayKey()) =>
  userId ? `upsprint-daily-entry-skipped:${String(userId)}:${day}` : null;

export const canShowDailyEntry = ({
  userId,
  day = localDayKey(),
  active = false,
  hasUnresolvedSession = false,
  complete = false,
  blocked = false,
  storage = typeof localStorage === 'undefined' ? null : localStorage,
}) => {
  if (!userId || active || hasUnresolvedSession || complete || blocked || !storage) return false;
  const seenKey = dailyEntrySeenKey(userId, day);
  const skippedKey = dailyEntrySkippedKey(userId, day);
  try {
    return storage.getItem(seenKey) !== '1' && storage.getItem(skippedKey) !== '1';
  } catch (_) {
    return false;
  }
};

export const markDailyEntrySeen = (userId, day = localDayKey(), storage = localStorage) => {
  const key = dailyEntrySeenKey(userId, day);
  if (!key) return;
  try { storage.setItem(key, '1'); } catch (_) { /* best effort */ }
};

export const markDailyEntrySkipped = (userId, day = localDayKey(), storage = localStorage) => {
  const key = dailyEntrySkippedKey(userId, day);
  if (!key) return;
  try {
    storage.setItem(key, '1');
    storage.setItem(dailyEntrySeenKey(userId, day), '1');
  } catch (_) { /* best effort */ }
};

export const savePendingDailyEntry = (draft, storage = localStorage) => {
  try {
    storage.setItem(DAILY_ENTRY_PENDING_KEY, JSON.stringify({
      ...draft,
      createdAt: Date.now(),
      expiresAt: Date.now() + DAILY_ENTRY_TTL_MS,
    }));
    return true;
  } catch (_) {
    return false;
  }
};

export const readPendingDailyEntry = ({
  userId,
  roomId,
  day = null,
  now = Date.now(),
  storage = typeof localStorage === 'undefined' ? null : localStorage,
}) => {
  if (!storage || !userId) return null;
  try {
    const draft = JSON.parse(storage.getItem(DAILY_ENTRY_PENDING_KEY) || 'null');
    if (!draft) return null;
    if (
      (day && String(draft.serverDay || draft.localDay) !== String(day))
      || Number(draft.expiresAt) <= now
    ) {
      storage.removeItem(DAILY_ENTRY_PENDING_KEY);
      return null;
    }
    if (String(draft.userId) !== String(userId)) return null;
    if (draft.roomId && String(draft.roomId) !== String(roomId)) return null;
    return draft;
  } catch (_) {
    try { storage.removeItem(DAILY_ENTRY_PENDING_KEY); } catch (_) { /* ignore */ }
    return null;
  }
};

export const bindPendingDailyEntryToRoom = (draft, roomId, storage = localStorage) => {
  if (!draft || !roomId) return null;
  try {
    const current = JSON.parse(storage.getItem(DAILY_ENTRY_PENDING_KEY) || 'null');
    if (
      !current
      || String(current.userId) !== String(draft.userId)
      || Number(current.createdAt) !== Number(draft.createdAt)
    ) return null;
    if (current.roomId && String(current.roomId) !== String(roomId)) return null;
    const bound = { ...current, roomId: String(roomId) };
    storage.setItem(DAILY_ENTRY_PENDING_KEY, JSON.stringify(bound));
    return bound;
  } catch (_) {
    return null;
  }
};

export const clearPendingDailyEntry = (storage = localStorage) => {
  try { storage.removeItem(DAILY_ENTRY_PENDING_KEY); } catch (_) { /* best effort */ }
};
