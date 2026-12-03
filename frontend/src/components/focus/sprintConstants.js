// ============================================
// ALPHA MODE FEATURE FLAGS
// Set to true to enable features, false to hide for alpha
// ============================================
export const ALPHA_FEATURES = {
  AI_TASK_CLASSIFICATION: false,  // Hide AI classification in task form
  AI_SMART_PLANNER: false,        // Hide AI Planner button
  COGNITIVE_DASHBOARD: false,     // Moved to Dashboard page
  VOICE_INPUT: false,             // Hide Quick Capture button
  CONTEXT_SWITCH_WARNING: false,  // Disable for new users
  ENERGY_INDICATOR: false,        // Hide energy level display
  BULK_IMPORT: false,             // Hide bulk import button
  TIMER_PHASE_INDICATOR: false,   // Hide "Deep Focus" / phase text
  TIMER_DURATION_TEXT: false,     // Hide "90 min execution" text
  NEXT_UP_INDICATOR: false,       // Hide next tasks preview during timer
};

// Single source of truth for the daily sprint architecture, the canonical
// six-sprint schedule from "The Ultradian Method" (Chapter 2). Re-exported from
// utils/constants so the Focus page, Sprint Rooms, timer and dashboard never
// drift apart.
export { SPRINT_SCHEDULE, SPRINTS_PER_DAY_DEFAULT, SPRINTS_PER_DAY_TIERS, getSprintSchedule, buildSprintSchedule, getDayStartTime, getDayStartMinutes, setDayStartTime, DEFAULT_DAY_START, getCurrentSprintInSchedule, getNextSprintId, getSprintProgressPercent, isSprintPast } from '../../utils/constants';
import { SPRINTS_PER_DAY_DEFAULT, getSprintSchedule } from '../../utils/constants';

export const SPRINTS_PER_DAY_KEY = 'ultradia-sprints-per-day';
// Fired (this tab) whenever the user changes their chosen sprints-per-day so
// consumers like the daily-progress badge re-render with the right denominator.
export const SPRINTS_PER_DAY_CHANGED_EVENT = 'ultradia:sprints-per-day-changed';

/* How many sprints the user has committed to today (1–6). Persisted locally and
 * mirrored to /api/user/preferences. Defaults to the beginner norm. */
export const getSprintsPerDay = () => {
  try {
    const v = parseInt(localStorage.getItem(SPRINTS_PER_DAY_KEY), 10);
    if (v >= 1 && v <= 6) return v;
  } catch { /* ignore */ }
  return SPRINTS_PER_DAY_DEFAULT;
};

export const setSprintsPerDay = (n) => {
  const clamped = Math.min(6, Math.max(1, Number(n) || SPRINTS_PER_DAY_DEFAULT));
  try { localStorage.setItem(SPRINTS_PER_DAY_KEY, String(clamped)); } catch { /* ignore */ }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SPRINTS_PER_DAY_CHANGED_EVENT, { detail: { sprintsPerDay: clamped } }));
    }
  } catch { /* ignore */ }
  return clamped;
};

/* The first N sprints (in canonical order) that make up today's plan, shifted
 * to the user's personal day-start so their clock times match the Focus timer. */
export const getPlannedSprints = (count = getSprintsPerDay()) =>
  getSprintSchedule().slice(0, Math.min(6, Math.max(1, count)));

// Category definitions with sprint mapping (used by the Focus page + Add Commitment modal).
// Each maps to one of the six canonical sprints. Colors use the Mist + Coral
// semantic palette. `icon` names a monochrome lucide-react line icon; the design
// system bans emoji category icons.
export const TASK_CATEGORIES = [
  { id: 'revenue', label: 'Revenue', icon: 'DollarSign', color: '#C5221F', description: 'Sales, outreach, follow-ups' },
  { id: 'creative', label: 'Creative & Strategic', icon: 'Lightbulb', color: '#AE4F56', description: 'Proposals, content, strategy' },
  { id: 'relationship', label: 'Relationships', icon: 'Users', color: '#86AEB1', description: 'CRM, calls, nurturing' },
  { id: 'admin', label: 'Admin', icon: 'ClipboardList', color: '#71829A', description: 'Email, scheduling, operations' },
  { id: 'learning', label: 'Field & Development', icon: 'BookOpen', color: '#6F9698', description: 'Skills, learning, research' },
  { id: 'prep', label: 'Close Loops', icon: 'Moon', color: '#24323A', description: 'Review, wrap-up, plan tomorrow' },
];

// Monochrome lucide-react icon component name per category. Consumers import the
// named icon from lucide-react and render it with the semantic action token.
export const CATEGORY_ICON_NAMES = {
  revenue: 'DollarSign',
  creative: 'Lightbulb',
  relationship: 'Users',
  admin: 'ClipboardList',
  learning: 'BookOpen',
  prep: 'Moon',
};

// Per-category coaching questions (mirrors the original Revenue question),
// shown under the category grid in the Add Commitment modal. The methodology
// speaks through the form: every category routes to a sprint for a reason.
export const CATEGORY_QUESTIONS = {
  revenue: { question: 'Are you making money doing this?', hint: 'Revenue tasks get priority in Sprint 1. Full battery, protect it.' },
  creative: { question: 'Does this need clarity and generative thinking?', hint: 'Deep strategic work belongs in Sprint 2, while capacity holds.' },
  relationship: { question: 'Will this strengthen a relationship that moves your business?', hint: 'Sprint 3. Shorter block, battery drawing down.' },
  admin: { question: 'Can this be batched with other admin work?', hint: 'Sprint 4. Admin runs fine on tired attention.' },
  learning: { question: 'Is this a compounding investment or a one-off?', hint: 'Sprint 5. What you have left in the tank goes here.' },
  prep: { question: 'Does this close a loop from earlier this week?', hint: 'Sprint 6. Clarity, not fire.' },
};

// One-time coach milestone after the user's 5th commitment. Returns true
// exactly once per browser (callers show the toast). Kept here so both
// Add-Commitment handler copies (Focus + Ledger) stay in lockstep.
const FIFTH_COMMITMENT_KEY = 'ultradia-fifth-commitment-coach-shown';
export const FIFTH_COMMITMENT_MESSAGE =
  "You've routed 5 commitments across your sprint types. Your day-shape is forming.";
export const claimFifthCommitmentCoach = (totalAfterAdd) => {
  if (!totalAfterAdd || totalAfterAdd < 5) return false;
  try {
    if (localStorage.getItem(FIFTH_COMMITMENT_KEY)) return false;
    localStorage.setItem(FIFTH_COMMITMENT_KEY, 'true');
    return true;
  } catch {
    return false;
  }
};

/* Group incomplete commitments by sprint_slot, in sprint order.
 * Returns: [{id, name, start, end, items}, ..., {id: "unassigned", items}]
 * Only includes groups that actually have items. */
export const groupCommitmentsBySprint = (commitments) => {
  const groups = getSprintSchedule().map((s) => ({ ...s, items: [] }));
  const unassigned = [];
  for (const c of commitments || []) {
    const slot = c.sprintSlot || c.sprint_slot;
    const g = slot ? groups.find((x) => x.id === slot) : null;
    if (g) g.items.push(c);
    else unassigned.push(c);
  }
  const out = groups.filter((g) => g.items.length > 0);
  if (unassigned.length) out.push({ id: "unassigned", name: "Unscheduled", items: unassigned });
  return out;
};
