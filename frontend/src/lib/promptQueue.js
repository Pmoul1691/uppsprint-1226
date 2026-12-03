// One-screen Today prompt queue rules (feature flag one_screen_today).
//
// Pure functions so the rules can be tested without React:
//   - at most one prompt is shown at a time
//   - nothing is shown while a Sprint is active, a Room is open, or
//     Do Not Disturb is on
//   - a prompt dismissed today stays away until tomorrow (local date)

export const PROMPT_PRIORITY = {
  'first-run': 10,
  walkthrough: 20,
  'first-sprint': 30,
  'tenth-sprint': 31,
  'sprint-recap': 40,
  'sprint-suggestion': 50,
  // Same order as before: the price question, then text reminders.
  'price-interest': 60,
  'sms-opt-in': 70,
};

export const localDateKey = (now = Date.now()) => {
  const date = new Date(now);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const storageKey = (userId, id) => `upsprint-prompt-dismissed:${userId || 'anon'}:${id}`;

export function isDismissedToday(userId, id, now = Date.now(), storage = globalThis.localStorage) {
  try {
    return storage?.getItem(storageKey(userId, id)) === localDateKey(now);
  } catch (_) {
    return false;
  }
}

export function markDismissedToday(userId, id, now = Date.now(), storage = globalThis.localStorage) {
  try {
    storage?.setItem(storageKey(userId, id), localDateKey(now));
  } catch (_) { /* private mode: the in-memory dismissal still holds */ }
}

export const isQueueBlocked = ({ sprintActive, roomOpen, dnd }) => Boolean(sprintActive || roomOpen || dnd);

// requests: { [id]: { priority, seq } }. The prompt already on screen keeps
// its place while it is still wanted, so a higher priority arrival waits.
export function pickActivePrompt({ requests = {}, blocked = false, current = null, isDismissed = () => false }) {
  if (blocked) return null;
  const eligible = Object.entries(requests).filter(([id]) => !isDismissed(id));
  if (current && eligible.some(([id]) => id === current)) return current;
  if (!eligible.length) return null;
  eligible.sort(([, a], [, b]) => (a.priority - b.priority) || (a.seq - b.seq));
  return eligible[0][0];
}
