import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import MemberStartWalkthroughCallout from './MemberStartWalkthroughCallout';

global.IS_REACT_ACT_ENVIRONMENT = true;

test('member intro points to the existing Sprint action and skip is wired', async () => {
  const onFindStartSprint = jest.fn();
  const onSkip = jest.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<MemberStartWalkthroughCallout onFindStartSprint={onFindStartSprint} onSkip={onSkip} />);
  });
  expect(container.textContent).toContain('Choose a Commitment, then start a Sprint');
  expect(container.textContent).toContain('Focus for 75 minutes, then take 15 minutes of recovery.');
  await act(async () => { container.querySelector('[data-testid="walkthrough-find-start-sprint"]').click(); });
  await act(async () => { container.querySelector('[data-testid="walkthrough-skip"]').click(); });
  expect(onFindStartSprint).toHaveBeenCalledTimes(1);
  expect(onSkip).toHaveBeenCalledTimes(1);
  await act(async () => { root.unmount(); });
  document.body.innerHTML = '';
});
