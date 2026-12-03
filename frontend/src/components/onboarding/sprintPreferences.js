const DEFAULTS = { duration: 75, workMode: 'alone' };
const DURATIONS = [20, 45, 75];
const MODES = ['alone', 'community', 'invite'];

const keyFor = (userId) => userId ? `upsprint-sprint-preferences:${userId}` : null;

export function readSprintPreferences(userId) {
  const key = keyFor(userId);
  if (!key) return { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return {
      duration: DURATIONS.includes(saved?.duration) ? saved.duration : DEFAULTS.duration,
      workMode: MODES.includes(saved?.workMode) ? saved.workMode : DEFAULTS.workMode,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSprintPreferences(userId, { duration, workMode }) {
  const key = keyFor(userId);
  if (!key) return;
  try {
    // Remember choices, never a Room, Commitment, invitation, or launch intent.
    localStorage.setItem(key, JSON.stringify({
      duration: DURATIONS.includes(duration) ? duration : DEFAULTS.duration,
      workMode: MODES.includes(workMode) ? workMode : DEFAULTS.workMode,
    }));
  } catch {
    // Preferences are optional. A blocked storage area must not prevent a Sprint.
  }
}
