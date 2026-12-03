import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('../utils/analytics', () => ({
  __esModule: true,
  default: { track: jest.fn() },
}));

import analytics from '../utils/analytics';
import AuthenticatedHomePage from './AuthenticatedHomePage';

global.IS_REACT_ACT_ENVIRONMENT = true;

const roots = [];

const defaultPersonalStats = {
  open_commitments: 4,
  sprints_completed_today: 2,
  current_streak_days: 6,
  total_sprints_completed: 18,
  completion_rate: 75,
  total_commitments_completed: 9,
  total_commitments_created: 12,
};

const defaultSiteStats = {
  completed_commitments: 360,
  sprints_completed: 840,
  focus_hours: 630,
};

const render = async (props = {}) => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  const defaults = {
    user: { name: 'Avery Member' },
    onNavigate: jest.fn(),
    onRefreshSiteStats: jest.fn(),
    personalStats: defaultPersonalStats,
    personalStatsLoading: false,
    siteStats: defaultSiteStats,
    siteStatsStatus: 'ready',
  };

  await act(async () => {
    root.render(<AuthenticatedHomePage {...defaults} {...props} />);
  });

  return { container, ...defaults, ...props };
};

afterEach(async () => {
  await act(async () => {
    roots.splice(0).forEach((root) => root.unmount());
  });
  document.body.innerHTML = '';
  jest.clearAllMocks();
});

test('routes a selected action and preserves non-blocking launch analytics', async () => {
  const onNavigate = jest.fn();
  const { container } = await render({ onNavigate });

  await act(async () => {
    container.querySelector('[data-testid="home-action-focus"]').click();
  });

  expect(onNavigate).toHaveBeenCalledWith('Focus');
  expect(analytics.track).toHaveBeenCalledWith('quicklaunch_action_picked', {
    action_key: 'sprint',
    action_title: 'Start a Sprint',
    tab: 'Focus',
    entry_point: 'app_home',
  });
  expect(container.querySelector('[data-testid="quicklaunch-modal"]')).toBeNull();
});

test('starts the next sprint when the home card is clicked', async () => {
  const onStartSprint = jest.fn();
  const { container } = await render({ onStartSprint });

  await act(async () => {
    container.querySelector('[data-testid="home-next-card"]').click();
  });

  expect(onStartSprint).toHaveBeenCalledTimes(1);
  expect(analytics.track).toHaveBeenCalledWith('quicklaunch_action_picked', {
    action_key: 'sprint',
    action_title: 'Start a Sprint',
    tab: 'Focus',
    entry_point: 'app_home',
  });
  expect(container.querySelector('[data-testid="home-next-card"]').textContent).toContain("What’s next");
  expect(container.querySelector('style').textContent).toContain('background:var(--status-error)');
});

test('gives a new member one clear first action while keeping other destinations available', async () => {
  const onStartSprint = jest.fn();
  const onNavigate = jest.fn();
  const { container } = await render({
    isFirstRunEligible: true,
    onStartSprint,
    onNavigate,
    nextCommitment: null,
  });

  const page = container.querySelector('[data-testid="authenticated-home"]');
  const firstStep = container.querySelector('[data-testid="home-next-card"]');

  expect(firstStep.getAttribute('aria-label')).toBe('Your first step. Start your first Sprint.');
  expect(firstStep.textContent).toContain('Start with one focused Sprint.');
  expect(firstStep.textContent).toContain('fastest way to turn your first visit into momentum');
  expect(container.querySelector('[data-testid="home-next-review"]')).toBeNull();
  expect(container.querySelector('.home-action-grid')).toBeNull();
  expect(container.querySelector('.home-secondary-links')).toBeTruthy();
  expect(container.querySelectorAll('.home-secondary-link')).toHaveLength(4);
  expect(page.textContent).toContain('Join a Sprint Room');
  expect(page.textContent).toContain('Start a Project');
  expect(page.textContent).toContain('Ask the coach');
  expect(page.textContent).toContain("Review today's commitments");

  await act(async () => {
    container.querySelector('[data-testid="home-action-focus"]').click();
  });

  expect(onStartSprint).toHaveBeenCalledTimes(1);
  expect(analytics.track).toHaveBeenCalledWith('quicklaunch_action_picked', {
    action_key: 'sprint',
    action_title: 'Start a Sprint',
    tab: 'Focus',
    entry_point: 'app_home',
  });
});

test('explains Community Sprints before opening the community destination', async () => {
  const onNavigate = jest.fn();
  const { container } = await render({ onNavigate, isFirstRunEligible: true });

  expect(container.querySelector('[data-testid="home-community-guide"]')).toBeNull();

  await act(async () => {
    container.querySelector('[data-testid="home-community-guide-link"]').click();
  });

  const guide = container.querySelector('[data-testid="home-community-guide"]');
  expect(guide.getAttribute('role')).toBe('dialog');
  expect(guide.textContent).toContain('Access a Sprint room');
  expect(guide.textContent).toContain('Save your preferred room');
  expect(guide.textContent).toContain('Schedule your Sprint');

  await act(async () => {
    container.querySelector('[data-testid="home-community-guide-action"]').click();
  });

  expect(onNavigate).toHaveBeenCalledWith('Sprint Rooms');
  expect(container.querySelector('[data-testid="home-community-guide"]')).toBeNull();
});

test('shows the account-persistent feature guide and records completion', async () => {
  const onCompleteFeatureGuide = jest.fn().mockResolvedValue(undefined);
  const { container } = await render({
    showFeatureGuide: true,
    onCompleteFeatureGuide,
  });

  const guide = container.querySelector('[data-testid="upsprint-feature-guide"]');
  expect(guide.textContent).toContain('UpSprint Feature Guide');
  expect(guide.textContent).toContain('Commitments are what UpSprint calls tasks');
  expect(guide.textContent).toContain('Sprints protect your attention');
  expect(guide.textContent).toContain('Community adds quiet accountability');
  expect(guide.textContent).toContain('Progress makes momentum visible');

  await act(async () => {
    container.querySelector('[data-testid="upsprint-feature-guide-complete"]').click();
  });

  expect(onCompleteFeatureGuide).toHaveBeenCalledTimes(1);
});

test('keeps gated action choices accurate and works on a responsive grid', async () => {
  const { container, rerender } = await render();

  expect(container.querySelector('[data-testid="home-action-projects"]')).toBeTruthy();
  expect(container.querySelector('[data-testid="home-action-plans"]')).toBeNull();
  expect(container.textContent).not.toContain('Create a project or plan');
  expect(container.querySelector('.home-action-grid')).toBeTruthy();

  // The component's prop gate is deterministic, and the enabled page exposes
  // the new Plans destination while Projects remains available.
  const enabled = await render({ operatingPlansEnabled: true });
  expect(enabled.container.querySelector('[data-testid="home-action-projects"]')).toBeTruthy();
  expect(enabled.container.querySelector('[data-testid="home-action-plans"]')).toBeTruthy();
});

test('routes the split home actions to Projects and Plans', async () => {
  const onNavigate = jest.fn();
  const { container } = await render({ onNavigate, operatingPlansEnabled: true });

  await act(async () => {
    container.querySelector('[data-testid="home-action-projects"]').click();
    container.querySelector('[data-testid="home-action-plans"]').click();
  });

  expect(onNavigate).toHaveBeenNthCalledWith(1, 'Projects');
  expect(onNavigate).toHaveBeenNthCalledWith(2, 'Plans');
});

test('preserves action card and loading skeleton layout stylesheet contracts', async () => {
  const { container } = await render({
    personalStats: null,
    personalStatsLoading: true,
    siteStats: null,
    siteStatsStatus: 'loading',
  });
  const styles = container.querySelector('style').textContent;
  const action = container.querySelector('[data-testid="home-action-sprint-rooms"]');

  expect(action.querySelector('.home-action-icon')).toBeTruthy();
  expect(action.querySelector('.home-action-copy')).toBeTruthy();
  expect(action.querySelector('.home-action-arrow')).toBeTruthy();
  expect(container.querySelector('.home-skeleton-title')).toBeTruthy();
  expect(container.querySelector('.home-skeleton-circle')).toBeTruthy();
  expect(styles).toContain('.home-action-copy{display:flex;flex-direction:column;gap:.3rem;margin-top:1rem}');
  expect(styles).toContain('.home-action-arrow{position:absolute;right:1rem;bottom:1rem');
  expect(styles).toContain('.home-skeleton{display:block;background:var(--app-action-dim);border-radius:5px;animation:home-pulse 1.5s ease-in-out infinite}');
  expect(styles).toContain('@keyframes home-pulse{50%{opacity:.45}}');
  expect(styles).toContain('.home-panel-heading{display:flex;justify-content:space-between;padding:1.1rem 1rem 0}');
  expect(styles).toContain('@media(max-width:767px){.authenticated-home{padding-top:1rem}.home-welcome{padding-bottom:1.75rem}');
});

test('renders every required personal and aggregate metric from live props', async () => {
  const { container } = await render();
  const page = container.querySelector('[data-testid="authenticated-home"]');

  expect(page.textContent).toContain('Open commitments');
  expect(page.textContent).toContain('Sprints today');
  expect(page.textContent).toContain('Day streak');
  expect(page.textContent).toContain('Lifetime sprints');
  expect(page.textContent).toContain('Commitments complete');
  expect(page.textContent).toContain('75%');
   expect(page.textContent).toContain('Commitments completed');
  expect(page.textContent).toContain('Sprints completed');
  expect(page.textContent).toContain('Focus hours');
   expect(page.textContent).toContain('360');
   expect(page.textContent).toContain('630');
});

test('shows honest loading and unavailable aggregate states without hiding launch choices', async () => {
  const retry = jest.fn();
  const { container } = await render({
    personalStats: null,
    personalStatsLoading: true,
    siteStats: null,
    siteStatsStatus: 'loading',
    onRefreshSiteStats: retry,
  });

  expect(container.querySelector('[aria-label="Loading progress"]')).toBeTruthy();
  expect(container.querySelector('[data-testid="home-action-sprint-rooms"]')).toBeTruthy();

  const unavailable = await render({
    siteStats: null,
    siteStatsStatus: 'unavailable',
    onRefreshSiteStats: retry,
  });
  expect(unavailable.container.textContent).toContain('could not load the shared rhythm');

  await act(async () => {
    Array.from(unavailable.container.querySelectorAll('button')).find((button) => button.textContent.includes('Try again')).click();
  });
  expect(retry).toHaveBeenCalledTimes(1);
});

test('makes zero aggregate values explicit rather than treating them as a failed request', async () => {
  const { container } = await render({
    siteStats: { members: 0, sprints_completed: 0, focus_hours: 0 },
    siteStatsStatus: 'ready',
  });

  expect(container.textContent).toContain('The shared rhythm is just beginning.');
   expect(container.textContent).toContain('No commitments yet');
  expect(container.textContent).toContain('No sprints yet');
  expect(container.textContent).toContain('No focus hours yet');
});