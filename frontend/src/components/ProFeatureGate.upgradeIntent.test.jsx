import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import ProFeatureGate from './ProFeatureGate';

jest.mock('react-router-dom', () => ({
  Link: ({ to, onClick, ...props }) => require('react').createElement('a', {
    href: to,
    ...props,
    onClick: (event) => {
      onClick?.(event);
      event.preventDefault();
    },
  }),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  localStorage.setItem('ultradia-token', 'member-session');
  process.env.REACT_APP_BACKEND_URL = 'https://api.test';
  global.fetch = jest.fn().mockResolvedValue({});
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
  jest.restoreAllMocks();
});

test('records a mapped upgrade intent only when the member clicks the upgrade link', async () => {
  await act(async () => {
    root.render(<ProFeatureGate user={{ plan: 'free' }} feature="shared Sprint Rooms" />);
  });

  expect(global.fetch).not.toHaveBeenCalled();
  await act(async () => {
    container.querySelector('[data-testid="pro-feature-upgrade-link"]').dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    );
  });

  expect(global.fetch).toHaveBeenCalledWith(
    'https://api.test/api/analytics/upgrade-intent',
    expect.objectContaining({ body: JSON.stringify({ feature_key: 'rooms', surface: 'feature_gate' }) }),
  );
});