// One-screen Today navigation. Today is the whole app: every other place is a
// panel that expands in place on Today, or a side sheet over it. These helpers
// translate the old tab names and routes into Today deep links.

export const TODAY_PANELS = Object.freeze(['rooms', 'circle', 'progress', 'team']);
export const TODAY_SHEETS = Object.freeze(['settings', 'messages', 'profile', 'billing', 'schedule', 'plans', 'projects']);

// Tab key (as used by AppShell) -> where it lives on Today.
export const TAB_TO_TODAY = Object.freeze({
  Focus: {},
  Home: {},
  Commitments: {},
  'Sprint Rooms': { panel: 'rooms' },
  Circle: { panel: 'circle' },
  Dashboard: { panel: 'progress' },
  Settings: { sheet: 'settings' },
  Integrations: { sheet: 'settings' },
  Messages: { sheet: 'messages' },
  Profile: { sheet: 'profile' },
  Billing: { sheet: 'billing' },
  Schedule: { sheet: 'schedule' },
  Plans: { sheet: 'plans' },
  'My Plan': { sheet: 'plans' },
  'Sprint Plans': { sheet: 'plans' },
  Projects: { sheet: 'projects' },
});

// Sheets that hold a full planning page get the wider sheet on desktop.
export const WIDE_SHEETS = Object.freeze(['schedule', 'plans', 'projects']);
// Which old tab's access rule guards each sheet.
export const SHEET_TABS = Object.freeze({ schedule: 'Schedule', plans: 'Plans', projects: 'Projects' });

export const todayTargetForTab = (tab) => TAB_TO_TODAY[tab] || null;

export const TODAY_PATH = '/home';
const TODAY_PATHS = new Set(['/', '/home', '/focus', '/app', '/login', '/oneday']);
export const isTodayPath = (pathname) => TODAY_PATHS.has(pathname || '/');

export const validPanel = (value) => (TODAY_PANELS.includes(value) ? value : null);
export const validSheet = (value) => (TODAY_SHEETS.includes(value) ? value : null);

/**
 * Build the Today URL for a target. Keeps unrelated query params (e.g. ?room=)
 * so a docked Room survives opening a panel or a sheet.
 */
export function todayHref({ panel = null, sheet = null, room = null } = {}, currentSearch = '', pathname = TODAY_PATH) {
  const params = new URLSearchParams(currentSearch || '');
  ['panel', 'sheet'].forEach((key) => params.delete(key));
  if (validPanel(panel)) params.set('panel', panel);
  if (validSheet(sheet)) params.set('sheet', sheet);
  if (room) params.set('room', room);
  const query = params.toString();
  return `${isTodayPath(pathname) ? pathname : TODAY_PATH}${query ? `?${query}` : ''}`;
}
