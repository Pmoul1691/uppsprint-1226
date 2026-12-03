// Upsprint sprint-schedule math, ported from frontend/src/utils/constants.js.
// NOTE: this is another hand-synced copy of the canonical six-sprint schedule
// (see also backend sprint_windows + frontend constants). If the schedule
// architecture ever changes, update this file in lockstep.
//
// Windows are focus + integrated 15-min recovery: S1 75+15=90, S2 75+15=90,
// S3 45+15=60, lunch 30 (12:00-12:30), S4 75+15=90 (transactional exception),
// S5 45+15=60, S6 45+15=60. Day = 480 min, 8:00am-4:00pm.
// All detection is done in day-start-RELATIVE minutes so a late day-start
// that pushes the schedule across midnight still resolves correctly.

export const SPRINT_SCHEDULE = [
  { id: 1, name: "Revenue Generation", start: "08:00", end: "09:30", focus: 75 },
  { id: 2, name: "Creative & Strategic", start: "09:30", end: "11:00", focus: 75 },
  { id: 3, name: "Revenue Rhythm", start: "11:00", end: "12:00", focus: 45 },
  { id: 4, name: "Administrative", start: "12:30", end: "14:00", focus: 75 },
  { id: 5, name: "Field & Development", start: "14:00", end: "15:00", focus: 45 },
  { id: 6, name: "Close Loops", start: "15:00", end: "16:00", focus: 45 },
];

export const DEFAULT_DAY_START = "08:00";

export const hhmmToMinutes = (hhmm) => {
  if (typeof hhmm !== "string") return null;
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
};

const CANONICAL_START_MIN = hhmmToMinutes(SPRINT_SCHEDULE[0].start);
const DAY_SECONDS = 1440 * 60;

const normSec = (s) => ((s % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;

// Focus length for a sprint, honoring a per-sprint custom duration when it is
// sane (>= 15 min and leaves the window intact), else the canonical default.
const focusMinutesFor = (sprint, sprintDurations) => {
  const windowLen =
    hhmmToMinutes(sprint.end) - hhmmToMinutes(sprint.start);
  const custom = Number(
    sprintDurations && (sprintDurations[String(sprint.id)] ?? sprintDurations[sprint.id])
  );
  if (Number.isFinite(custom) && custom >= 15 && custom <= windowLen) {
    return custom;
  }
  return sprint.focus;
};

// The current phase of the user's personal sprint day.
//
// Returns one of:
//   { state: "focus",    sprint, secondsLeft, secondsTotal }
//   { state: "recovery", sprint, secondsLeft, secondsTotal }
//   { state: "break",    nextSprint, secondsUntil }   (gap between windows)
//   { state: "off",      nextSprint }                 (day's sprints done / not started plan)
export const phaseNow = (
  now,
  { dayStartMin, sprintsPerDay = 6, sprintDurations = {} } = {}
) => {
  const base =
    typeof dayStartMin === "number" && Number.isFinite(dayStartMin)
      ? dayStartMin
      : CANONICAL_START_MIN;
  const n = Math.max(1, Math.min(6, Number(sprintsPerDay) || 6));

  const nowSec =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const relNow = normSec(nowSec - base * 60);

  const active = SPRINT_SCHEDULE.slice(0, n);

  for (const s of active) {
    const relStart =
      (hhmmToMinutes(s.start) - CANONICAL_START_MIN) * 60;
    const relEnd = (hhmmToMinutes(s.end) - CANONICAL_START_MIN) * 60;
    const focusSec = focusMinutesFor(s, sprintDurations) * 60;
    const focusEnd = relStart + focusSec;

    if (relNow >= relStart && relNow < focusEnd) {
      return {
        state: "focus",
        sprint: { id: s.id, name: s.name },
        secondsLeft: focusEnd - relNow,
        secondsTotal: focusSec,
      };
    }
    if (relNow >= focusEnd && relNow < relEnd) {
      return {
        state: "recovery",
        sprint: { id: s.id, name: s.name },
        secondsLeft: relEnd - relNow,
        secondsTotal: relEnd - focusEnd,
      };
    }
  }

  // Between windows (before the last active window ends): break.
  for (const s of active) {
    const relStart =
      (hhmmToMinutes(s.start) - CANONICAL_START_MIN) * 60;
    if (relStart > relNow) {
      return {
        state: "break",
        nextSprint: { id: s.id, name: s.name },
        secondsUntil: relStart - relNow,
      };
    }
  }

  // Past the last active window: day complete. Next sprint is tomorrow's #1.
  return {
    state: "off",
    nextSprint: { id: active[0].id, name: active[0].name },
  };
};
