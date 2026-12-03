jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }) => require('react').createElement('a', { ...props, href: to }, children),
}));
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

jest.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }) => <>{children}</>,
}));

import SprintSetupModal from './SprintSetupModal';

global.IS_REACT_ACT_ENVIRONMENT = true;

test('keeps the Sprint at 75 minutes without shorter choices or advanced durations', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      <SprintSetupModal
        isOpen
        onClose={jest.fn()}
        onStart={jest.fn()}
        task={{ title: 'Prepare outreach' }}
      />
    );
  });

  expect(container.querySelector('[data-testid="sprint-setup-duration-75"]')).toBeTruthy();
  expect(container.querySelector('[data-testid="sprint-setup-duration-75"]').getAttribute('aria-pressed')).toBe('true');
  for (const minutes of [20, 30, 45, 60, 90]) {
    expect(container.querySelector(`[data-testid="sprint-setup-duration-${minutes}"]`)).toBeNull();
  }
  expect(container.querySelector('[data-testid="sprint-setup-advanced-toggle"]')).toBeNull();
  expect(container.querySelector('[data-testid="sprint-setup-advanced-durations"]')).toBeNull();

  await act(async () => {
    root.unmount();
  });
  container.remove();
});