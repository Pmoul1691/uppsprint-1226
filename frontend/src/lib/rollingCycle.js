// Global rolling Ultradian cycle used by always-on "rhythm" Live Rooms.
// Anchored to the Unix epoch so every participant worldwide is in the SAME
// phase at the same wall-clock moment. Mirrors backend routes/live_rooms.py.
export const CYCLE_MS = 90 * 60 * 1000; // 90-minute block
export const FOCUS_MS = 75 * 60 * 1000; // 75 min focus, then 15 min break

export function computeRollingPhase(now = Date.now()) {
  const pos = now % CYCLE_MS;
  const cycleStart = now - pos;
  const phase = pos < FOCUS_MS ? "focus" : "break";
  return {
    phase,
    focusEndsAt: new Date(cycleStart + FOCUS_MS).toISOString(),
    breakEndsAt: new Date(cycleStart + CYCLE_MS).toISOString(),
  };
}
