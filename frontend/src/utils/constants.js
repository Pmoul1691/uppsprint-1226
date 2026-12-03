// Sprint Schedule, the canonical six-sprint daily architecture from
// "The Ultradian Method". Every sprint is focus + 15 min recovery inside one
// contiguous window: S1 75+15=90, S2 75+15=90, S3 45+15=60, LUNCH 30,
// S4 75+15=90 (the transactional exception, admin survives depleted
// attention), S5 45+15=60, S6 45+15=60. Total day = 480 min, 8:00am–4:00pm.
// Focus totals 360 min (6h); generative sprints (1, 2, 3, 5) total 240 min,
// Ericsson's expert-performance ceiling. `tasks` are the book's prescribed
// activities for that block, surfaced in the Focus page and Sprint Rooms.
import SPRINT_MODEL from '../config/sprintModel.json';
export { SPRINT_MODEL };
export const FOCUS_MINUTES = SPRINT_MODEL.focus_minutes;
export const RECOVERY_MINUTES = SPRINT_MODEL.recovery_minutes;
const clock = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const cycleMinutes = FOCUS_MINUTES + RECOVERY_MINUTES;
export const SPRINT_SCHEDULE = Array.from({ length: SPRINT_MODEL.max_daily_sprints }, (_, i) => {
  const start = 8 * 60 + i * cycleMinutes + (i >= 3 ? SPRINT_MODEL.lunch_minutes : 0);
  return { id: i + 1, name: `Sprint ${i + 1}`, start: clock(start), end: clock(start + cycleMinutes),
    type: 'FLEXIBLE', cognitiveLevel: 'moderate', workType: 'focus',
    defaultDuration: FOCUS_MINUTES, focus: FOCUS_MINUTES, recovery: RECOVERY_MINUTES,
    description: 'One Commitment, uninterrupted focus.', coaching: 'Choose one Commitment. Protect the time.',
    tasks: ['Work on your chosen Commitment'] };
});

// Lunch is a first-class object between Sprint 3 and Sprint 4, not a gap.
export const LUNCH_BREAK = {
  start: clock(8 * 60 + 3 * cycleMinutes),
  end: clock(8 * 60 + 3 * cycleMinutes + SPRINT_MODEL.lunch_minutes),
  minutes: SPRINT_MODEL.lunch_minutes,
  label: "LUNCH · 30 min",
  coaching: "Longer than a break because the body needs longer to take in food and re-settle. Eat away from the desk.",
};

// Every 15-minute recovery is a first-class row with its own coaching copy.
export const RECOVERY_COPY = "Move. No input. Phone in the drawer.";

// Per-sprint coaching one-liners (shared so Ledger / Commitments / cards reuse).
export const SPRINT_COACHING = Object.fromEntries(SPRINT_SCHEDULE.map((s) => [s.id, s.coaching]));

// "75 focus · 15 recovery · 90 total"
export const formatSprintRhythm = (sprint) =>
  `${sprint.focus} focus · ${sprint.recovery} recovery · ${sprint.focus + sprint.recovery} total`;
// "90 min (75+15)"
export const formatSprintRhythmShort = (sprint) =>
  `${sprint.focus + sprint.recovery} min (${sprint.focus}+${sprint.recovery})`;

// ---------------------------------------------------------------------------
// Personal day-start ("What time do you start your day?")
//
// SPRINT_SCHEDULE above is the CANONICAL schedule, anchored to an 08:00 start.
// A user can shift their *personal* schedule to begin at any time; every
// sprint keeps its exact offset from that start (so the 75/15 + 45/15 rhythm
// and the lunch are preserved), just translated in the clock.
//
// This ONLY affects the user's personal Focus timer, day plan and
// current-sprint detection. Shared coworking rooms stay on the community
// clock (backend SPRINT_WINDOWS), because people join those together.
// ---------------------------------------------------------------------------
export const DAY_START_STORAGE_KEY = 'ultradia-day-start';
export const DEFAULT_DAY_START = SPRINT_SCHEDULE[0].start; // "08:00"
export const DAY_START_CHANGED_EVENT = 'ultradia:day-start-changed';

export const hhmmToMinutes = (hhmm) => {
  if (typeof hhmm !== 'string') return null;
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
};

export const minutesToHHMM = (mins) => {
  const norm = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const CANONICAL_START_MIN = hhmmToMinutes(SPRINT_SCHEDULE[0].start);

export const getDayStartTime = () => {
  try {
    const saved = localStorage.getItem(DAY_START_STORAGE_KEY);
    if (saved && hhmmToMinutes(saved) != null) return saved;
  } catch (e) {
    // localStorage unavailable, fall through to the default
  }
  return DEFAULT_DAY_START;
};

export const getDayStartMinutes = () => {
  const mins = hhmmToMinutes(getDayStartTime());
  return mins == null ? CANONICAL_START_MIN : mins;
};

// Persist a new personal day-start and notify listeners so the schedule
// re-derives live (settings save, onboarding). Returns false on bad input.
export const setDayStartTime = (hhmm) => {
  if (hhmmToMinutes(hhmm) == null) return false;
  try {
    localStorage.setItem(DAY_START_STORAGE_KEY, hhmm);
  } catch (e) {
    // ignore, worst case the value doesn't persist across reloads
  }
  try {
    window.dispatchEvent(new CustomEvent(DAY_START_CHANGED_EVENT, { detail: { dayStart: hhmm } }));
  } catch (e) {
    // ignore, non-browser / SSR context
  }
  return true;
};

// The canonical schedule translated so sprint 1 begins at `dayStartMin`.
// All other fields (name, duration, cognitive level, tasks) are unchanged.
export const buildSprintSchedule = (dayStartMin) => {
  const base = (typeof dayStartMin === 'number' && !Number.isNaN(dayStartMin))
    ? dayStartMin
    : CANONICAL_START_MIN;
  return SPRINT_SCHEDULE.map((s) => ({
    ...s,
    start: minutesToHHMM(base + (hhmmToMinutes(s.start) - CANONICAL_START_MIN)),
    end: minutesToHHMM(base + (hhmmToMinutes(s.end) - CANONICAL_START_MIN)),
  }));
};

// The schedule shifted to the current user's saved personal day-start.
export const getSprintSchedule = () => buildSprintSchedule(getDayStartMinutes());

// Current-sprint detection done in day-start-RELATIVE minutes so it stays
// correct even when a late day-start pushes the shifted schedule across
// midnight (a naive wall-clock `now >= start && now < end` never matches a
// wrapped window). Each sprint's offset from the day-start equals its canonical
// offset from 08:00, which buildSprintSchedule preserves, so we compare those.
const normMin = (m) => (((m % 1440) + 1440) % 1440);
const relativeNowMinutes = () => {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  return normMin(nowMin - getDayStartMinutes());
};

// The sprint the user is currently inside, as a SHIFTED sprint object. During
// the recovery gap after a sprint, returns that sprint flagged { isRecovery }
// when `includeRecovery` is set; otherwise null outside any window.
export const getCurrentSprintInSchedule = ({ includeRecovery = false } = {}) => {
  const relNow = relativeNowMinutes();
  const shifted = getSprintSchedule();
  for (let i = 0; i < SPRINT_SCHEDULE.length; i++) {
    const relStart = hhmmToMinutes(SPRINT_SCHEDULE[i].start) - CANONICAL_START_MIN;
    const relEnd = hhmmToMinutes(SPRINT_SCHEDULE[i].end) - CANONICAL_START_MIN;
    if (relNow >= relStart && relNow < relEnd) {
      // Recovery is the last 15 minutes INSIDE each window (focus + recovery).
      if (includeRecovery && relNow >= relStart + SPRINT_SCHEDULE[i].focus) {
        return { ...shifted[i], isRecovery: true };
      }
      return shifted[i];
    }
  }
  return null;
};

// The id of the next sprint that hasn't started yet (in day-start-relative
// terms), or null if the day's sprints are all behind us.
export const getNextSprintId = () => {
  const relNow = relativeNowMinutes();
  for (let i = 0; i < SPRINT_SCHEDULE.length; i++) {
    const relStart = hhmmToMinutes(SPRINT_SCHEDULE[i].start) - CANONICAL_START_MIN;
    if (relStart > relNow) return SPRINT_SCHEDULE[i].id;
  }
  return null;
};

// Progress [0..100] through the currently-active sprint (or its recovery gap),
// in day-start-relative minutes so it never goes negative when a late day-start
// pushes the active window across midnight. Uses each sprint's own focus /
// recovery lengths (recovery is the final 15 min INSIDE the window).
export const getSprintProgressPercent = (sprint) => {
  if (!sprint) return 0;
  const relNow = relativeNowMinutes();
  const focusMin = sprint.focus || 75;
  const recoveryMin = sprint.recovery || RECOVERY_MINUTES;
  const startRel = normMin(hhmmToMinutes(sprint.start) - getDayStartMinutes());
  if (sprint.isRecovery) {
    const recStartRel = normMin(startRel + focusMin);
    return Math.max(0, Math.min((normMin(relNow - recStartRel) / recoveryMin) * 100, 100));
  }
  return Math.max(0, Math.min((normMin(relNow - startRel) / focusMin) * 100, 100));
};

// Whether a shifted sprint's window has fully elapsed, in day-start-relative
// terms (wraparound-safe). During off-hours, after the last sprint ends and
// before the next day-start, nothing reads as "past", so upcoming sprints
// aren't dimmed on the rhythm bar.
export const isSprintPast = (sprint) => {
  if (!sprint) return false;
  const relNow = relativeNowMinutes();
  const endRel = normMin(hhmmToMinutes(sprint.end) - getDayStartMinutes());
  const dayEndRel = hhmmToMinutes(SPRINT_SCHEDULE[SPRINT_SCHEDULE.length - 1].end) - CANONICAL_START_MIN;
  if (relNow > dayEndRel) return false;
  return relNow >= endRel;
};

// Sprints-per-day tiers, the user picks how many of the six sprints they'll
// run today. 1–2 is the beginner norm; six represents operational and
// biological mastery. The first N sprints (in canonical order) form the plan.
export const SPRINTS_PER_DAY_DEFAULT = SPRINT_MODEL.default_daily_sprints;
export const SPRINTS_PER_DAY_TIERS = {
  1: "Building the habit",
  2: "Finding your rhythm",
  3: "The non-negotiables",
  4: "Extending capacity",
  5: "Deep operator",
  6: "Operational & biological mastery",
};

// Available sprint duration options (in minutes) - Ultradian-aligned
export const SPRINT_DURATION_OPTIONS = [
  { value: FOCUS_MINUTES, label: `${FOCUS_MINUTES} min`, description: 'Focused work', isDefault: true },
];

// Available break duration options (in minutes)
export const BREAK_DURATION_OPTIONS = [
  { value: RECOVERY_MINUTES, label: `${RECOVERY_MINUTES} min`, description: 'Recovery', isDefault: true },
];

export const REVENUE_RHYTHM_PHASES = [
  { name: "CRM Activation", duration: 15, description: "Review database, plan contacts" },
  { name: "Direct Contact", duration: 30, description: "Calls, video messages, meetings" },
  { name: "Relationship Nurturing", duration: 10, description: "Thank you notes, introductions" },
  { name: "Brand Reinforcement", duration: 5, description: "Strategic social media" },
];

export const statusColors = {
  Executing: "bg-[var(--status-executing)] text-white",
  Planning: "bg-[var(--section-tint)] text-[var(--text-secondary)]",
  Learning: "bg-[var(--g-green-tile)] text-[var(--status-success)]",
  Reviewing: "bg-[var(--status-reviewing)] text-white",
  Recovery: "bg-[var(--status-recovery)] text-white",
};

export const cognitiveColors = {
  peak: "bg-[var(--app-action-dim)] text-[var(--app-action)] border-[var(--app-action)]",
  high: "bg-[var(--app-action-dim)] text-[var(--app-action)] border-[var(--app-action)]",
  moderate: "bg-[var(--section-tint)] text-[var(--text-secondary)] border-[var(--border-light)]",
  low: "bg-[var(--g-green-tile)] text-[var(--status-success)] border-[var(--status-success)]",
};

export const statusOptions = ["Executing", "Planning", "Learning", "Reviewing", "Recovery"];

export const defaultCircleBenchmarks = { sprintCompletion: 0, commitmentCompletion: 0 };
export const defaultCommunityBenchmarks = { sprintCompletion: 0, commitmentCompletion: 0 };

export const LOGO_URL = "/upsprint-logo-red-dots.svg";
