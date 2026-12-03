/**
 * Current approved navigation contracts, exercised through rendered controls.
 * Today, Commitments, Progress and Rooms are primary on desktop and mobile.
 * Supporting tools share one More menu; authorization stays server-owned.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import fs from 'fs';
import path from 'path';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: '/app' }),
}));
jest.mock('../../TrialPill', () => () => <span data-testid="trial-pill" />);
jest.mock('../../Logo', () => ({
  LogoMark: () => <span data-testid="upsprint-logo-mark" />,
  BrandWord: () => <span data-testid="upsprint-brand-word">UpSprint.io</span>,
}));
jest.mock('../../../hooks/useMemberMessageUnread', () => () => 2);
jest.mock('../../../lib/queryClient', () => ({
  authFetch: jest.fn(async (path) => (path === '/api/referral/me' ? { referral_code: 'REF9' } : { request_id: 'help-1' })),
}));
jest.mock('../../../lib/toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

import Header, { MAIN_TAB_KEYS, TAB_LABELS, OVERFLOW_TAB_KEYS } from '../Header';
import { ADVANCED_DESTINATIONS, advancedDestinationLoginPath } from '../../../utils/advancedDestinations';

global.IS_REACT_ACT_ENVIRONMENT = true;
const roots = [];
const baseProps = {
  activeTab: 'Focus',
  setActiveTab: jest.fn(),
  isDarkMode: false,
  setIsDarkMode: jest.fn(),
  isDoNotDisturb: false,
  setIsDoNotDisturb: jest.fn(),
  user: { name: 'Member', email: 'member@example.test', is_admin: false, entitlements: { pro: true } },
  onLogout: jest.fn(),
  onReplayWalkthrough: jest.fn(),
};
const render = async (props = {}) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(<Header {...baseProps} {...props} />));
  return container;
};
const click = async (node) => {
  expect(node).not.toBeNull();
  await act(async () => node.click());
};
const byId = (container, id) => container.querySelector(`[data-testid="${id}"]`);
const buttonNamed = (container, label) => Array.from(container.querySelectorAll('button'))
  .find(button => button.textContent.trim() === label);
const openMenu = async container => click(byId(container, 'settings-menu-btn'));

afterEach(async () => {
  await act(async () => roots.splice(0).forEach(root => root.unmount()));
  document.body.innerHTML = '';
  jest.clearAllMocks();
});

describe('primary destinations', () => {
  test('desktop and phone expose the same approved destinations', async () => {
    const container = await render();
    expect(MAIN_TAB_KEYS.map(key => TAB_LABELS[key])).toEqual(['Today', 'Rooms', 'Circle', 'Progress']);
    expect(byId(container, 'main-nav').className).toMatch(/\bhidden\b.*\blg:flex\b/);
    expect(byId(container, 'mobile-nav').className).toContain('lg:hidden');
    expect(Array.from(byId(container, 'mobile-nav').querySelectorAll('button')).map(b => b.textContent.trim()))
      .toEqual(['Today', 'Rooms', 'Circle', 'Progress', 'More']);
  });
  test.each(MAIN_TAB_KEYS.flatMap(key => [false, true].map(mobile => [key, mobile])))(
    '%s opens through the correct handler on mobile=%s', async (key, mobile) => {
      const container = await render({ activeTab: key });
      const button = byId(container, `${mobile ? 'mobile-nav' : 'nav'}-${TAB_LABELS[key].toLowerCase()}`);
      expect(button.getAttribute('aria-current')).toBe('page');
      await click(button);
      expect(baseProps.setActiveTab).toHaveBeenCalledWith(key);
      expect(mockNavigate).not.toHaveBeenCalled();
    }
  );
  test('Home alias highlights Today, but not Circle', async () => {
    const container = await render({ activeTab: 'Home' });
    expect(byId(container, 'nav-today').getAttribute('aria-current')).toBe('page');
    expect(byId(container, 'nav-circle').hasAttribute('aria-current')).toBe(false);
  });
  test('logo returns to Today', async () => {
    const container = await render();
    await click(container.querySelector('[aria-label="UpSprint home"]'));
    expect(baseProps.setActiveTab).toHaveBeenCalledWith('Focus');
  });
  test('Free accounts retain navigation; the shell owns paid access checks', async () => {
    const container = await render({ user: { ...baseProps.user, entitlements: { pro: false } } });
    await click(byId(container, 'nav-rooms'));
    expect(baseProps.setActiveTab).toHaveBeenCalledWith('Sprint Rooms');
  });
});

describe('brokerage shell identity', () => {
  test('shows the wide logo with dark-mode backing and scoped navigation without adding a header attribution line', async () => {
    const previousTitle = document.title;
    const container = await render({
      activeTab: 'Sprint Rooms',
      isDarkMode: true,
      activePartnerOrg: {
        organization_id: 44,
        program_style: 'brokerage',
        name: 'Fulton Grace Focus',
        slug: 'fulton-grace',
        logo_url: '/brands/fulton-grace-focus-logo.png',
        primary_color: '#043B87',
        complimentary_pro: true,
      },
    });
    const logo = container.querySelector('header img');
    expect(logo.getAttribute('src')).toBe('/brands/fulton-grace-focus-logo.png');
    expect(logo.className).toContain('w-[92px]');
    expect(logo.className).toContain('bg-white');
    expect(container.textContent).toContain('Fulton Grace Focus');
    expect(container.textContent).not.toContain('Powered by UpSprint.io');
    expect(byId(container, 'nav-rooms').style.backgroundColor).toBe('rgb(4, 59, 135)');
    expect(byId(container, 'trial-pill')).toBeNull();
    expect(document.title).toBe('Fulton Grace Focus');
    await openMenu(container);
    expect(byId(container, 'menu-active-partner-program')).toBeNull();
    await act(async () => roots.splice(0).forEach(root => root.unmount()));
    expect(document.title).toBe(previousTitle);
  });
  test.each([
    ['admin', 'Leadership', 'nav-fulton-grace-dashboard'],
    ['mentor', 'My agents', 'nav-fulton-grace-dashboard'],
  ])('%s can open the Fulton Grace dashboard from desktop navigation', async (role, label, testId) => {
    const container = await render({
      fultonGraceMembershipRole: role,
      activePartnerOrg: {
        organization_id: 44, program_style: 'brokerage', name: 'Fulton Grace',
        slug: 'fulton-grace', primary_color: '#043B87',
      },
    });
    const link = byId(container, testId);
    expect(link.textContent).toBe(label);
    await click(link);
    expect(mockNavigate).toHaveBeenCalledWith('/program/fulton-grace');
  });
  test('Fulton Grace dashboard is in More on mobile and hidden from agents', async () => {
    const org = {
      organization_id: 44, program_style: 'brokerage', name: 'Fulton Grace',
      slug: 'fulton-grace', primary_color: '#043B87',
    };
    const lead = await render({ activePartnerOrg: org, fultonGraceMembershipRole: 'mentor' });
    await openMenu(lead);
    expect(byId(lead, 'mobile-more-fulton-grace-dashboard').textContent).toBe('My agents');
    await click(byId(lead, 'mobile-more-fulton-grace-dashboard'));
    expect(mockNavigate).toHaveBeenCalledWith('/program/fulton-grace');

    const agent = await render({ activePartnerOrg: org, fultonGraceMembershipRole: 'member' });
    expect(byId(agent, 'nav-fulton-grace-dashboard')).toBeNull();
    await openMenu(agent);
    expect(byId(agent, 'mobile-more-fulton-grace-dashboard')).toBeNull();
  });
  test('unfunded partner membership keeps the normal TrialPill behavior', async () => {
    const container = await render({ activePartnerOrg: {
      organization_id: 44, program_style: 'brokerage', name: 'Fulton Grace', complimentary_pro: false,
    } });
    expect(byId(container, 'trial-pill')).not.toBeNull();
  });
});

describe('one shared More menu', () => {
  test.each(OVERFLOW_TAB_KEYS)('%s opens its real tab and closes the menu', async key => {
    const container = await render();
    await openMenu(container);
    await click(byId(container, `mobile-more-${key.toLowerCase()}`));
    expect(baseProps.setActiveTab).toHaveBeenCalledWith(key);
    expect(byId(container, 'mobile-more-sheet')).toBeNull();
  });
  test('mobile More opens the same menu without duplicating primary or retired destinations', async () => {
    const container = await render();
    await click(byId(container, 'mobile-more-btn'));
    const sheet = byId(container, 'mobile-more-sheet');
    expect(Array.from(sheet.querySelectorAll('button:not([aria-label="Close account menu"])')).map(b => b.textContent.trim())).toEqual([
      'Commitments', 'Profile', 'Preferences', 'Integrations', 'Billing', 'Schedule', 'Messages (2)',
      'Projects', 'Plans', 'Your organization’s Rooms', 'Dark mode', 'Sign out',
    ]);
    ['Circle', 'Coach', 'Reports', 'People', 'Experiences', 'Cancel subscription']
      .forEach(label => expect(buttonNamed(sheet, label)).toBeUndefined());
    await click(sheet.querySelector('button[aria-label="Close account menu"]'));
    expect(byId(container, 'mobile-more-sheet')).toBeNull();
    expect(baseProps.setActiveTab).not.toHaveBeenCalled();
  });
  test('Rooms opens the authenticated member workspace', async () => {
    const container = await render();
    await openMenu(container);
    await click(buttonNamed(byId(container, 'mobile-more-sheet'), 'Your organization’s Rooms'));
    expect(mockNavigate).toHaveBeenCalledWith('/group-spaces');
    expect(byId(container, 'mobile-more-sheet')).toBeNull();
  });
  test('theme toggle calls the preference handler', async () => {
    const container = await render();
    await openMenu(container);
    await click(buttonNamed(byId(container, 'mobile-more-sheet'), 'Dark mode'));
    expect(baseProps.setIsDarkMode).toHaveBeenCalledWith(true);
  });
  test('Sign Out calls logout and closes the menu', async () => {
    const container = await render();
    await openMenu(container);
    await click(buttonNamed(byId(container, 'mobile-more-sheet'), 'Sign out'));
    expect(baseProps.onLogout).toHaveBeenCalledTimes(1);
    expect(byId(container, 'mobile-more-sheet')).toBeNull();
  });
  test('menu backdrop closes without navigation', async () => {
    const container = await render();
    await openMenu(container);
    await click(container.querySelector('[data-testid="mobile-more-sheet-overlay"]'));
    expect(byId(container, 'mobile-more-sheet')).toBeNull();
    expect(baseProps.setActiveTab).not.toHaveBeenCalled();
  });
  test('Admin is absent for ordinary and partner-only admins', async () => {
    const container = await render({ user: { ...baseProps.user, oneday_is_admin: true } });
    await openMenu(container);
    expect(byId(container, 'mobile-more-admin')).toBeNull();
  });
  test('verified platform Admin opens the admin route', async () => {
    const container = await render({ user: { ...baseProps.user, is_admin: true } });
    await openMenu(container);
    await click(byId(container, 'mobile-more-admin'));
    expect(mockNavigate).toHaveBeenCalledWith('/admin');
  });
});

test.each(['Focus', 'Commitments', 'Dashboard', 'Schedule'])(
  'partner membership does not replace UpSprint branding on %s', async activeTab => {
    const container = await render({ activeTab, user: { ...baseProps.user, oneday_cohort_member: true } });
    expect(byId(container, 'active-partner-brand').textContent.trim()).toBe('UpSprint');
    expect(container.textContent).not.toContain('OneDay');
  }
);
test('only the master account can switch dashboards in the UpSprint header', async () => {
  const container = await render({ user: { ...baseProps.user, email: 'peter@1691inc.com', is_admin: true } });
  expect(byId(container, 'dashboard-switcher')).not.toBeNull();
  const regular = await render();
  expect(byId(regular, 'dashboard-switcher')).toBeNull();
});
test('notification toggle uses its handler', async () => {
  const container = await render();
  await click(byId(container, 'dnd-toggle'));
  expect(baseProps.setIsDoNotDisturb).toHaveBeenCalledWith(true);
});
test('Help replays the walkthrough', async () => {
  const container = await render();
  await click(byId(container, 'header-help'));
  await click(byId(container, 'help-replay-walkthrough'));
  expect(baseProps.onReplayWalkthrough).toHaveBeenCalledTimes(1);
});

describe('hibernated deep links remain available', () => {
  const appSource = fs.readFileSync(path.resolve(__dirname, '../../../App.js'), 'utf8');
  test('App generates authenticated destinations from shared metadata', () => {
    expect(appSource).toContain('ADVANCED_DESTINATIONS.map((destination)');
    expect(appSource).toContain('renderAppShell({ initialTab: destination.tab })');
  });
  test.each(ADVANCED_DESTINATIONS.map(({ path, tab }) => [path, tab]))(
    '%s preserves %s and its sign-in return path', (route, tab) => {
      expect(ADVANCED_DESTINATIONS.find(item => item.path === route)).toMatchObject({ path: route, tab });
      expect(advancedDestinationLoginPath({ path: route, tab })).toBe(
        `/auth?mode=login&redirect=${encodeURIComponent(route)}`
      );
    }
  );
});

describe('2-click help requests', () => {
  test('a partner member asks for help from the Help menu without leaving Today', async () => {
    const { authFetch } = require('../../../lib/queryClient');
    const container = await render({ activePartnerOrg: { organization_id: 'org-1', slug: 'agency', name: 'Agency' } });
    await click(byId(container, 'header-help'));
    const box = byId(container, 'header-help-message');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(box, 'Can we review my pipeline?');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(byId(container, 'header-help-send'));
    expect(authFetch).toHaveBeenCalledWith('/api/partner-organizations/org-1/help-requests', {
      method: 'POST', body: JSON.stringify({ message: 'Can we review my pipeline?' }),
    });
    expect(byId(container, 'header-help-ask').textContent).toContain('Sent.');
  });

  test('Fulton Grace Leadership and members without a program see no ask box', async () => {
    const leader = await render({ activePartnerOrg: { organization_id: 'fg', slug: 'fulton-grace' }, fultonGraceMembershipRole: 'admin' });
    await click(byId(leader, 'header-help'));
    expect(byId(leader, 'header-help-ask')).toBeNull();
    const plain = await render();
    await click(byId(plain, 'header-help'));
    expect(byId(plain, 'header-help-ask')).toBeNull();
  });
});

describe('Share app', () => {
  const member = { ...baseProps.user, user_id: 'share-user', name: 'Pete Rivera' };
  const original = { share: navigator.share, clipboard: navigator.clipboard };
  beforeEach(() => {
    require('../../../lib/queryClient').authFetch.mockImplementation(async (path) => (
      path === '/api/referral/me' ? { referral_code: 'REF9' } : { request_id: 'help-1' }));
  });
  afterEach(() => {
    sessionStorage.clear();
    Object.defineProperty(navigator, 'share', { value: original.share, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: original.clipboard, configurable: true });
  });

  test('one tap opens the phone share sheet with a tagged Fulton Grace invite', async () => {
    const share = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    const container = await render({ user: member, activePartnerOrg: { organization_id: 'fg', slug: 'fulton-grace', program_style: 'brokerage', name: 'Fulton Grace' } });
    await act(async () => { await Promise.resolve(); });
    await click(byId(container, 'header-share'));
    expect(share).toHaveBeenCalledWith({
      title: 'Fulton Grace Focus',
      text: 'Pete invited you to focus with them on Fulton Grace Focus. Join a Sprint: https://fultongrace.upsprint.io/?ref=REF9\nPowered by UpSprint.io',
    });
  });

  test('without a share sheet it copies the UpSprint link and confirms', async () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const container = await render({ user: member });
    await act(async () => { await Promise.resolve(); });
    await click(byId(container, 'header-share'));
    expect(writeText).toHaveBeenCalledWith('https://upsprint.io/auth?ref=REF9');
    expect(byId(container, 'header-share-label').textContent).toBe('Link copied');
  });
});
