import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { authFetch } from '@/lib/queryClient';
import OneDayEntryPage from './OneDayEntryPage';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  Link: ({ to, children, ...props }) => <a href={to} {...props}>{children}</a>,
}));
jest.mock('@/lib/queryClient', () => ({ authFetch: jest.fn() }));
jest.mock('@/components/shared/PublicEntryTemplate', () => ({
  __esModule: true,
  default: ({
    onAction, onRetry, actionError, actionBusy, actionTestId, retryTestId,
    retryLabel, actionLabel, busyLabel, signInDestination, signInTestId, heroCopy,
  }) => (
    <main>
      {heroCopy && <><h1>{heroCopy.headline}</h1><p data-testid="public-entry-description">{heroCopy.description}</p></>}
      {signInDestination && <a href={signInDestination} data-testid={signInTestId}>Sign in</a>}
      {actionError && <p role="alert">{actionError}</p>}
      {actionBusy && <p role="status">{busyLabel}</p>}
      <button
        data-testid={actionError && onRetry && retryTestId ? retryTestId : actionTestId}
        onClick={actionError && onRetry ? onRetry : onAction}
        disabled={actionBusy}
      >
        {actionError ? retryLabel : actionLabel || 'Join OneDay free'}
      </button>
    </main>
  ),
}));

let container;
let root;
beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

test('joining is explicit, errors are honest, and a successful retry refreshes membership', async () => {
  const refresh = jest.fn().mockResolvedValue({ oneday_cohort_member: true });
  const user = { user_id: 'oneday-entry-test', oneday_cohort_member: false };
  authFetch.mockRejectedValueOnce(new Error('503')).mockResolvedValueOnce({});
  const render = (member) => root.render(
    <OneDayEntryPage user={member} onUserRefresh={refresh} />
  );
  await act(async () => render(user));
  expect(authFetch).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')).toBeNull();

  await act(async () => container.querySelector('[data-testid="oneday-join"]').click());
  expect(authFetch).toHaveBeenCalledTimes(1);
  expect(authFetch).toHaveBeenCalledWith('/api/oneday/join', { method: 'POST' });
  expect(container.querySelector('[role="alert"]').textContent).toContain("couldn't open OneDay");
  expect(refresh).not.toHaveBeenCalled();
  expect(mockNavigate).not.toHaveBeenCalled();

  await act(async () => container.querySelector('[data-testid="oneday-join-retry"]').click());
  expect(authFetch).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[role="alert"]')).toBeNull();

  await act(async () => render({ ...user, oneday_cohort_member: true }));
  expect(mockNavigate).toHaveBeenCalledWith('/oneday', { replace: true });
  expect(authFetch).toHaveBeenCalledTimes(2);
});

test('a successful POST without confirmed membership remains retryable', async () => {
  authFetch.mockResolvedValue({});
  await act(async () => root.render(
    <OneDayEntryPage
      user={{ user_id: 'oneday-entry-test' }}
      onUserRefresh={jest.fn().mockResolvedValue({ oneday_cohort_member: false })}
    />
  ));
  await act(async () => container.querySelector('[data-testid="oneday-join"]').click());
  expect(container.querySelector('[role="alert"]').textContent).toContain("couldn't open OneDay");
  expect(container.querySelector('[data-testid="oneday-join-retry"]')).not.toBeNull();
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('signed-out visitors go to signup without writing a membership', async () => {
  await act(async () => root.render(<OneDayEntryPage user={null} />));
  expect(container.querySelectorAll('h1')).toHaveLength(1);
  expect(container.querySelector('h1').textContent).toBe('Disconnection and underperformance quietly cost businesses more than almost anything else.');
  expect(container.querySelector('[data-testid="public-entry-description"]').textContent).toBe("That's why we built one place for virtual coworking, collaborative accountability, transparent execution and results tracking.");
  await act(async () => container.querySelector('[data-testid="oneday-access-create-account"]').click());
  expect(mockNavigate).toHaveBeenCalledWith('/auth?mode=signup&redirect=%2Foneday');
  expect(authFetch).not.toHaveBeenCalled();
});
