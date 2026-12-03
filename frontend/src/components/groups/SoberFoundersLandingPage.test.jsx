import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import SoberFoundersLandingPage from './SoberFoundersLandingPage';
import { SOBER_FOUNDERS_PATH } from '@/lib/soberFounders';

jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => require('react').createElement('a', { ...props, href: to }, children),
}));
jest.mock('../ultradia/ProductDemoLoop', () => () => <div data-testid="product-demo-loop" />);
jest.mock('../ultradia/FocusQuizPopup', () => ({ onStartFree }) => <button data-testid="quiz-entry-action" onClick={onStartFree}>Continue</button>);
global.IS_REACT_ACT_ENVIRONMENT = true;

test.each([null, { user_id: 'member' }])('landing keeps the Room destination for user %p', async user => {
  const node = document.createElement('div');
  const root = createRoot(node);
  await act(async () => root.render(<SoberFoundersLandingPage user={user} />));
  const primary = node.querySelector('[data-testid="button-join-sober-founders-room"]');
  expect(primary.getAttribute('href')).toBe(user
    ? SOBER_FOUNDERS_PATH
    : `/auth?mode=signup&redirect=${encodeURIComponent(SOBER_FOUNDERS_PATH)}`);
  primary.click = jest.fn();
  await act(async () => node.querySelector('[data-testid="quiz-entry-action"]').click());
  expect(primary.click).toHaveBeenCalledTimes(1);
  expect(node.querySelector('img').getAttribute('src')).toBe('/brands/sober-founders.png');
  expect(node.querySelector('h1').textContent).toBe(user
    ? 'Sprint alongside other Sober Founders.'
    : 'Disconnection and underperformance quietly cost businesses more than almost anything else.');
  expect(node.textContent).toContain('No card or access code.');
  expect(node.textContent).toContain('Built as a gift for the members of Sober Founders');
  expect(node.querySelector('[data-testid="sober-founders-room-preview"] [data-testid="shared-room-preview"]')).not.toBeNull();
  expect(node.querySelector('.sf-welcome__art')).toBeNull();
  expect(document.title).toContain('Sober Founders');
  expect(node.querySelectorAll('[data-testid="link-sober-founders-sign-in"]')).toHaveLength(user ? 0 : 1);
  await act(async () => root.unmount());
});
