// react-router-dom's DOM entry doesn't resolve under Jest; it re-exports react-router.
jest.mock('react-router-dom', () => {
  const { TextEncoder: Encoder, TextDecoder: Decoder } = require('util');
  global.TextEncoder = global.TextEncoder || Encoder;
  global.TextDecoder = global.TextDecoder || Decoder;
  return jest.requireActual('react-router');
});
import { MemoryRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { TAB_TO_TODAY, todayHref, todayTargetForTab } from '@/lib/todayNav';
import useTodayOverlay from '@/hooks/useTodayOverlay';
import { byTestId, byText, click, mount } from '../testDom';

describe('tab to Today mapping', () => {
  test('OneDay panels and sheets retain the member route and Room context', () => {
    expect(todayHref({ panel: 'progress' }, '?room=oneday-lounge', '/oneday')).toBe('/oneday?room=oneday-lounge&panel=progress');
    expect(todayHref({ sheet: 'settings' }, '?panel=progress', '/oneday')).toBe('/oneday?sheet=settings');
    expect(todayHref({}, '?sheet=settings', '/oneday')).toBe('/oneday');
  });
  test('old tabs open the matching panel or sheet', () => {
    expect(todayTargetForTab('Sprint Rooms')).toEqual({ panel: 'rooms' });
    expect(todayTargetForTab('Circle')).toEqual({ panel: 'circle' });
    expect(todayTargetForTab('Dashboard')).toEqual({ panel: 'progress' });
    expect(todayTargetForTab('Settings')).toEqual({ sheet: 'settings' });
    expect(todayTargetForTab('Integrations')).toEqual({ sheet: 'settings' });
    expect(todayTargetForTab('Messages')).toEqual({ sheet: 'messages' });
    expect(todayTargetForTab('Profile')).toEqual({ sheet: 'profile' });
    expect(todayTargetForTab('Billing')).toEqual({ sheet: 'billing' });
    expect(todayTargetForTab('Commitments')).toEqual({});
  });

  test('Schedule, Plans and Projects open as sheets over Today', () => {
    expect(todayTargetForTab('Schedule')).toEqual({ sheet: 'schedule' });
    expect(todayTargetForTab('Plans')).toEqual({ sheet: 'plans' });
    expect(todayTargetForTab('My Plan')).toEqual({ sheet: 'plans' });
    expect(todayTargetForTab('Sprint Plans')).toEqual({ sheet: 'plans' });
    expect(todayTargetForTab('Projects')).toEqual({ sheet: 'projects' });
  });

  test('tabs without a Today home keep their own route', () => {
    ['Admin', 'Coach', 'People', 'OneDay Community'].forEach((tab) => expect(todayTargetForTab(tab)).toBeNull());
    expect(Object.keys(TAB_TO_TODAY)).not.toContain('Admin');
  });

  test('links keep a docked Room and drop unknown panels', () => {
    expect(todayHref({ panel: 'circle' }, '?room=deep-work', '/coworking')).toBe('/home?room=deep-work&panel=circle');
    expect(todayHref({ sheet: 'billing' }, '?panel=rooms', '/home')).toBe('/home?sheet=billing');
    expect(todayHref({ panel: 'rooms', sheet: 'billing' }, '', '/home')).toBe('/home?panel=rooms&sheet=billing');
    expect(todayHref({ panel: 'nope', sheet: 'nope' }, '', '/app')).toBe('/app');
  });
});

function Harness() {
  const overlay = useTodayOverlay();
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <p data-testid="where">{location.pathname}{location.search}</p>
      <p data-testid="panel">{overlay.panel || 'none'}</p>
      <p data-testid="sheet">{overlay.sheet || 'none'}</p>
      <p data-testid="room">{overlay.room || 'none'}</p>
      <button type="button" onClick={() => overlay.openPanel('progress')}>progress</button>
      <button type="button" onClick={() => overlay.togglePanel('progress')}>toggle progress</button>
      <button type="button" onClick={() => overlay.openSheet('settings')}>settings</button>
      <button type="button" onClick={overlay.closeSheet}>close sheet</button>
      <button type="button" onClick={() => overlay.show({ sheet: 'plans' })}>swap to plans</button>
      <button type="button" onClick={() => overlay.setRoom('deep-work')}>dock</button>
      <button type="button" onClick={() => navigate(-1)}>back</button>
    </div>
  );
}

let cleanup = null;
afterEach(() => { cleanup?.(); cleanup = null; });
const renderAt = async (entry, extraRoutes = null) => {
  ({ unmount: cleanup } = await mount(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>{extraRoutes}<Route path="*" element={<Harness />} /></Routes>
    </MemoryRouter>,
  ));
};
const text = (id) => byTestId(id).textContent;

describe('Today deep links', () => {
  test.each([
    ['/home?panel=rooms', 'rooms', 'none'],
    ['/home?panel=circle', 'circle', 'none'],
    ['/home?panel=progress', 'progress', 'none'],
    ['/home?panel=team', 'team', 'none'],
    ['/home?sheet=settings', 'none', 'settings'],
    ['/home?sheet=messages', 'none', 'messages'],
    ['/home?sheet=profile', 'none', 'profile'],
    ['/home?sheet=billing', 'none', 'billing'],
    ['/home?sheet=schedule', 'none', 'schedule'],
    ['/home?sheet=plans', 'none', 'plans'],
    ['/home?sheet=projects', 'none', 'projects'],
    ['/home?panel=bogus&sheet=bogus', 'none', 'none'],
  ])('%s opens on load (refresh-safe)', async (entry, panel, sheet) => {
    await renderAt(entry);
    expect(text('panel')).toBe(panel);
    expect(text('sheet')).toBe(sheet);
  });

  test('?room= is read and kept when panels open', async () => {
    await renderAt('/home?room=deep-work');
    expect(text('room')).toBe('deep-work');
    await click(byText('progress'));
    expect(text('where')).toBe('/home?room=deep-work&panel=progress');
  });

  test('opening pushes history so Back closes it', async () => {
    await renderAt('/home');
    await click(byText('settings'));
    expect(text('sheet')).toBe('settings');
    await click(byText('back'));
    expect(text('sheet')).toBe('none');
    expect(text('where')).toBe('/home');
  });

  test('closing a sheet opened from a deep link replaces instead of leaving Today', async () => {
    await renderAt('/home?sheet=settings');
    await click(byText('close sheet'));
    expect(text('sheet')).toBe('none');
    expect(text('where')).toBe('/home');
  });

  test('a link inside a sheet swaps it without stacking history', async () => {
    await renderAt('/home');
    await click(byText('settings'));
    await click(byText('swap to plans'));
    expect(text('sheet')).toBe('plans');
    await click(byText('back'));
    expect(text('sheet')).toBe('none');
    expect(text('where')).toBe('/home');
  });

  test('toggle closes an open panel', async () => {
    await renderAt('/home');
    await click(byText('toggle progress'));
    expect(text('panel')).toBe('progress');
    await click(byText('toggle progress'));
    expect(text('panel')).toBe('none');
  });

  test('docking a Room writes ?room without adding history', async () => {
    await renderAt('/home?panel=rooms');
    await click(byText('dock'));
    expect(text('where')).toBe('/home?panel=rooms&room=deep-work');
  });
});

describe('old routes redirect into Today', () => {
  // Mirrors the App.js routes used for flagged, signed-in members.
  const redirects = (
    <>
      <Route path="/program/fulton-grace" element={<Navigate to="/home?panel=team" replace />} />
      <Route path="/fulton-grace" element={<Navigate to="/home?panel=team" replace />} />
    </>
  );
  test.each(['/program/fulton-grace', '/fulton-grace'])('%s opens the Team panel on Today', async (entry) => {
    await renderAt(entry, redirects);
    expect(text('where')).toBe('/home?panel=team');
    expect(text('panel')).toBe('team');
  });

  test.each([
    ['Sprint Rooms', '?room=r1', '/home?room=r1&panel=rooms'],
    ['Circle', '', '/home?panel=circle'],
    ['Dashboard', '', '/home?panel=progress'],
    ['Profile', '', '/home?sheet=profile'],
    ['Messages', '', '/home?sheet=messages'],
    ['Billing', '', '/home?sheet=billing'],
    ['Settings', '', '/home?sheet=settings'],
    ['Schedule', '', '/home?sheet=schedule'],
    ['Plans', '', '/home?sheet=plans'],
    ['Projects', '', '/home?sheet=projects'],
  ])('old %s tab lands on Today', (tab, search, href) => {
    expect(todayHref(todayTargetForTab(tab), search, '/coworking')).toBe(href);
  });
});
