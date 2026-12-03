import { useState } from 'react';
import SideSheet from '../SideSheet';
import QuickSettings, { QUICK_TOGGLES } from '../QuickSettings';
import { byTestId, click, fire, mount, waitUntil } from '../testDom';

const mockAuthFetch = jest.fn();
jest.mock('@/lib/queryClient', () => ({ authFetch: (...args) => mockAuthFetch(...args) }));

const media = (matches) => (query) => ({ matches: matches(query), media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
let cleanup = null;
beforeEach(() => { mockAuthFetch.mockReset(); window.matchMedia = media(() => false); });
afterEach(() => { cleanup?.(); cleanup = null; document.body.innerHTML = ''; });

function SettingsSheetFallbackFixture() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-label="Account menu">Account</button>
    {!open && <button type="button" data-testid="settings-menu-item" onClick={() => setOpen(true)}>Settings</button>}
    <SideSheet open={open} onClose={() => setOpen(false)} title="Settings" testId="fallback-sheet">
      <button type="button">A preference</button>
    </SideSheet>
  </>;
}

describe('SideSheet', () => {
  test('is a labelled modal dialog with focus inside, closed by Escape', async () => {
    const onClose = jest.fn();
    ({ unmount: cleanup } = await mount(<SideSheet open onClose={onClose} title="Settings" testId="sheet"><button type="button">inside</button></SideSheet>));
    const dialog = byTestId('sheet');
    expect(dialog.getAttribute('role')).toBe('dialog');
    const titleId = dialog.getAttribute('aria-labelledby');
    expect(document.getElementById(titleId).textContent).toBe('Settings');
    await waitUntil(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await fire(document.activeElement, 'keydown', { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  test('44px close button; a downward swipe closes it on phones', async () => {
    window.matchMedia = media((query) => query.includes('max-width'));
    const onClose = jest.fn();
    ({ unmount: cleanup } = await mount(<SideSheet open onClose={onClose} title="Billing" testId="sheet">body</SideSheet>));
    const close = byTestId('sheet-close');
    expect(close.getAttribute('aria-label')).toBe('Close Billing');
    expect(close.className).toMatch(/h-11 w-11/);
    const sheet = byTestId('sheet');
    await fire(sheet, 'touchstart', { touches: [{ clientX: 100, clientY: 100 }] });
    await fire(sheet, 'touchend', { changedTouches: [{ clientX: 102, clientY: 260 }] });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('a short swipe does not close it', async () => {
    window.matchMedia = media((query) => query.includes('max-width'));
    const onClose = jest.fn();
    ({ unmount: cleanup } = await mount(<SideSheet open onClose={onClose} title="Billing" testId="sheet">body</SideSheet>));
    const sheet = byTestId('sheet');
    await fire(sheet, 'touchstart', { touches: [{ clientX: 100, clientY: 100 }] });
    await fire(sheet, 'touchend', { changedTouches: [{ clientX: 100, clientY: 140 }] });
    expect(onClose).not.toHaveBeenCalled();
  });

  test('renders nothing when closed', async () => {
    ({ unmount: cleanup } = await mount(<SideSheet open={false} onClose={() => {}} title="Profile" testId="sheet">body</SideSheet>));
    expect(byTestId('sheet')).toBeNull();
  });

  test('returns focus to the Account menu if the Settings trigger disappeared', async () => {
    ({ unmount: cleanup } = await mount(<SettingsSheetFallbackFixture />));
    await click(byTestId('settings-menu-item'));
    await waitUntil(() => expect(byTestId('fallback-sheet')).not.toBeNull());
    await click(byTestId('fallback-sheet-close'));
    await waitUntil(() => expect(document.activeElement).toBe(document.querySelector('button[aria-label="Account menu"]')));
  });
});

describe('QuickSettings', () => {
  test('a few toggles that save on change, no Save button', async () => {
    const stored = { daily_digest: true, digest_time: '07:00', sprint_reminders: false, weekly_summary: true, circle_activity: true };
    mockAuthFetch.mockImplementation((path, options) => Promise.resolve(options?.method === 'PUT' ? { success: true } : { preferences: stored }));
    ({ unmount: cleanup } = await mount(<QuickSettings isDarkMode={false} setIsDarkMode={() => {}} />));
    const reminders = byTestId('quick-setting-sprint_reminders');
    await waitUntil(() => expect(reminders.disabled).toBe(false));
    const switches = document.querySelectorAll('[role="switch"]');
    expect(switches.length).toBe(QUICK_TOGGLES.length + 1);
    expect(switches.length).toBeLessThanOrEqual(4);
    expect(Array.from(document.querySelectorAll('button')).some((b) => /save/i.test(b.textContent))).toBe(false);
    expect(reminders.getAttribute('aria-checked')).toBe('false');

    await click(reminders);
    const put = mockAuthFetch.mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(put[0]).toBe('/api/notifications/preferences');
    expect(JSON.parse(put[1].body)).toEqual({ ...stored, sprint_reminders: true });
    await waitUntil(() => expect(byTestId('quick-settings-status').textContent).toBe('Saved'));
    expect(reminders.getAttribute('aria-checked')).toBe('true');
  });

  test('rolls back a toggle that fails to save', async () => {
    mockAuthFetch.mockImplementation((path, options) => (options?.method === 'PUT'
      ? Promise.reject(new Error('offline'))
      : Promise.resolve({ preferences: { daily_digest: true, digest_time: '07:00' } })));
    ({ unmount: cleanup } = await mount(<QuickSettings />));
    const digest = byTestId('quick-setting-daily_digest');
    await waitUntil(() => expect(digest.getAttribute('aria-checked')).toBe('true'));
    await click(digest);
    await waitUntil(() => expect(byTestId('quick-settings-status').textContent).toBe('That didn’t save. Try again.'));
    expect(digest.getAttribute('aria-checked')).toBe('true');
    expect(byTestId('quick-settings-status').getAttribute('role')).toBe('alert');
  });
});

describe('Planning sheets', () => {
  // eslint-disable-next-line global-require
  const TodaySheets = require('../TodaySheets').default;
  test.each(['schedule', 'plans', 'projects'])('%s opens as a wide labelled sheet with the page inside', async (name) => {
    ({ unmount: cleanup } = await mount(
      <TodaySheets sheet={name} onClose={() => {}} user={{ user_id: 'u1' }} pageSheets={{ [name]: <p data-testid="page-body">page</p> }} />,
    ));
    const sheet = byTestId(`today-sheet-${name}`);
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(document.getElementById(sheet.getAttribute('aria-labelledby')).textContent).toBe(name.charAt(0).toUpperCase() + name.slice(1));
    expect(sheet.className).toMatch(/52rem/);
    expect(byTestId(`${name}-sheet`).contains(byTestId('page-body'))).toBe(true);
  });

  test('account sheets stay narrow', async () => {
    mockAuthFetch.mockResolvedValue({ preferences: {} });
    ({ unmount: cleanup } = await mount(<TodaySheets sheet="settings" onClose={() => {}} user={{ user_id: 'u1' }} />));
    expect(byTestId('today-sheet-settings').className).toMatch(/30rem/);
  });
});
