// react-router-dom's DOM entry doesn't resolve under Jest; it re-exports react-router.
jest.mock('react-router-dom', () => {
  const { TextEncoder: Encoder, TextDecoder: Decoder } = require('util');
  global.TextEncoder = global.TextEncoder || Encoder;
  global.TextDecoder = global.TextDecoder || Decoder;
  return jest.requireActual('react-router');
});
import { MemoryRouter } from 'react-router-dom';
import Header from '../../dashboard/Header';
import { byTestId, click, mount } from '../testDom';

let mockUnread = 0;
jest.mock('@/hooks/useMemberMessageUnread', () => () => mockUnread);
jest.mock('@/components/DashboardSwitcher', () => () => null);
jest.mock('../../TrialPill', () => () => null);
jest.mock('@/lib/queryClient', () => ({ authFetch: () => Promise.resolve({}) }));
jest.mock('@/lib/appInstall', () => ({ useAppInstall: () => null }));

let cleanup = null;
const renderHeader = async (props = {}) => {
  ({ unmount: cleanup } = await mount(
    <MemoryRouter initialEntries={['/home']}>
      <Header activeTab="Focus" setActiveTab={jest.fn()} setIsDarkMode={jest.fn()} user={{ user_id: 'u1', name: 'Pat Lee' }} onLogout={jest.fn()} {...props} />
    </MemoryRouter>,
  ));
};

beforeEach(() => { mockUnread = 0; });
afterEach(() => { cleanup?.(); cleanup = null; });

describe('Header with one-screen Today', () => {
  test('Today keeps header utilities below the work without adding menu levels', async () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    try {
      await renderHeader({ oneScreen: true, timerFirst: true, todayControlsTarget: target });
      const header = byTestId('header');
      expect(header.contains(byTestId('header-share'))).toBe(false);
      expect(header.contains(byTestId('header-help'))).toBe(false);
      expect(header.contains(byTestId('settings-menu-btn'))).toBe(true);
      expect(target.contains(byTestId('header-share'))).toBe(true);
      expect(byTestId('dnd-toggle').className).not.toContain('hidden');
      expect(byTestId('dnd-toggle').className).toContain('min-h-11');
      await click(byTestId('header-help'));
      expect(target.contains(byTestId('header-help-menu'))).toBe(true);
      expect(byTestId('header-help-menu').textContent).toContain('Replay');
    } finally {
      cleanup(); cleanup = null;
      target.remove();
    }
  });
  test('wide header applies only to one-screen Today and keeps the phone cap', async () => {
    await renderHeader({ oneScreen: true, wideToday: true });
    expect(byTestId('header-column').className).toContain('max-w-[640px]');
    expect(byTestId('header-column').className).toContain('lg:max-w-[1120px]');
    cleanup(); cleanup = null;
    await renderHeader({ oneScreen: true });
    expect(byTestId('header-column').className).not.toContain('lg:max-w-[1120px]');
  });
  test('flag off keeps the tabs, bottom nav and overflow items', async () => {
    await renderHeader();
    expect(byTestId('main-nav')).not.toBeNull();
    expect(byTestId('mobile-nav')).not.toBeNull();
    await click(byTestId('settings-menu-btn'));
    expect(byTestId('mobile-more-commitments')).not.toBeNull();
  });

  test('flag on: only Today plus the avatar account menu', async () => {
    const onOpenSheet = jest.fn();
    await renderHeader({ oneScreen: true, onOpenSheet });
    expect(byTestId('main-nav')).toBeNull();
    expect(byTestId('mobile-nav')).toBeNull();
    expect(byTestId('nav-rooms')).toBeNull();
    expect(byTestId('nav-circle')).toBeNull();
    expect(byTestId('nav-progress')).toBeNull();
    const avatar = byTestId('settings-menu-btn');
    expect(avatar.getAttribute('aria-label')).toBe('Account menu');
    expect(avatar.className).toMatch(/h-11 min-w-11/);
    await click(avatar);
    expect(byTestId('mobile-more-commitments')).toBeNull();
    expect(byTestId('mobile-more-schedule')).toBeNull();
    expect(byTestId('account-menu-leadership')).toBeNull();
    ['schedule', 'plans', 'projects', 'settings', 'profile', 'messages', 'billing'].forEach((name) => expect(byTestId(`account-menu-${name}`)).not.toBeNull());
    await click(byTestId('account-menu-billing'));
    expect(onOpenSheet).toHaveBeenCalledWith('billing');
    await click(byTestId('settings-menu-btn'));
    await click(byTestId('account-menu-schedule'));
    expect(onOpenSheet).toHaveBeenCalledWith('schedule');
  });

  test('leaders get Leadership, which opens the Team panel on Today', async () => {
    const onOpenPanel = jest.fn();
    await renderHeader({ oneScreen: true, leader: true, onOpenPanel, fultonGraceMembershipRole: 'admin' });
    await click(byTestId('settings-menu-btn'));
    expect(byTestId('account-menu-leadership').textContent).toBe('Leadership');
    await click(byTestId('account-menu-leadership'));
    expect(onOpenPanel).toHaveBeenCalledWith('team');
  });

  test('an unread badge in the header opens the Messages sheet', async () => {
    mockUnread = 3;
    const onOpenSheet = jest.fn();
    await renderHeader({ oneScreen: true, onOpenSheet });
    const badge = byTestId('header-messages-badge');
    expect(badge.getAttribute('aria-label')).toBe('Messages, 3 unread');
    await click(badge);
    expect(onOpenSheet).toHaveBeenCalledWith('messages');
  });

  test('no badge without unread messages, and never when the flag is off', async () => {
    await renderHeader({ oneScreen: true });
    expect(byTestId('header-messages-badge')).toBeNull();
    cleanup(); cleanup = null;
    mockUnread = 2;
    await renderHeader();
    expect(byTestId('header-messages-badge')).toBeNull();
  });
});
