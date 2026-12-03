import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

global.IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  useLocation: () => ({ pathname: '/app', search: '', hash: '' }),
}));
jest.mock('../../TrialPill', () => () => null);
jest.mock('../../Logo', () => ({
  LogoMark: () => <span />,
  BrandWord: ({ children }) => <span>{children}</span>,
}));
jest.mock('@/components/DashboardSwitcher', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../hooks/useMemberMessageUnread', () => () => 0);

import Header from '../Header';

test.each([['Focus', false], ['Home', false], ['Commitments', true], ['Results', true]])(
  'the header avoids a duplicate Sprint action on %s',
  async (activeTab, visible) => {
    const container = document.createElement('div');
    const root = createRoot(container);
    await act(async () => root.render(<Header activeTab={activeTab} user={{ name: 'Mina' }} />));
    expect(Boolean(container.querySelector('[data-testid="nav-start-sprint"]'))).toBe(visible);
    await act(async () => root.unmount());
  },
);

test('Help offers a walkthrough replay and a retry when status did not persist', async () => {
  const onReplayWalkthrough = jest.fn();
  const onRetryWalkthroughSave = jest.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <Header
        activeTab="Focus"
        setActiveTab={() => {}}
        isDarkMode={false}
        setIsDarkMode={() => {}}
        isDoNotDisturb={false}
        setIsDoNotDisturb={() => {}}
        user={{ name: 'Mina' }}
        onLogout={() => {}}
        onReplayWalkthrough={onReplayWalkthrough}
        walkthroughMessage="Could not check status."
        walkthroughSaveError="skipped"
        onRetryWalkthroughSave={onRetryWalkthroughSave}
      />
    );
  });
  await act(async () => { container.querySelector('[data-testid="header-help"]').click(); });
  expect(container.querySelector('[data-testid="help-replay-walkthrough"]').textContent).toBe('Replay walkthrough');
  expect(container.querySelector('[data-testid="walkthrough-help-message"]').textContent).toContain('Could not check status');
  await act(async () => { container.querySelector('[data-testid="walkthrough-retry-save"]').click(); });
  expect(onRetryWalkthroughSave).toHaveBeenCalledTimes(1);
  await act(async () => { container.querySelector('[data-testid="help-replay-walkthrough"]').click(); });
  expect(onReplayWalkthrough).toHaveBeenCalledTimes(1);
  await act(async () => { root.unmount(); });
  document.body.innerHTML = '';
});
