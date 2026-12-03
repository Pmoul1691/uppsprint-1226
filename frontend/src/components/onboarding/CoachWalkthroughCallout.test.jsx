import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import CoachWalkthroughCallout from './CoachWalkthroughCallout';

global.IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = '';
});

test('coach starts with Rooms as the only step and can skip', async () => {
  const onContinue = jest.fn();
  const onSkip = jest.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <CoachWalkthroughCallout
        step="entry"
        onContinue={onContinue}
        onSkip={onSkip}
      />
    );
  });
  expect(container.textContent).toContain('Choose a workspace to see its shared weekly view.');
  expect(container.querySelector('[data-testid="walkthrough-continue"]').textContent).toBe('Open Rooms');
  expect(container.querySelector('[data-testid="walkthrough-complete"]')).toBeNull();
  await act(async () => { container.querySelector('[data-testid="walkthrough-continue"]').click(); });
  await act(async () => { container.querySelector('[data-testid="walkthrough-skip"]').click(); });
  expect(onContinue).toHaveBeenCalledTimes(1);
  expect(onSkip).toHaveBeenCalledTimes(1);
  await act(async () => { root.unmount(); });
});

test('workspace admin is a later separate step, never platform Admin', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<CoachWalkthroughCallout step="admin" onContinue={() => {}} onComplete={() => {}} onSkip={() => {}} />);
  });
  expect(container.textContent).toContain('room managers below');
  expect(container.textContent).not.toContain('Admin dashboard');
  await act(async () => { root.unmount(); });
});
