import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import FreeToProFunnelPanel from './FreeToProFunnelPanel';

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

const response = (body, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => body,
});

const report = {
  days: 30,
  period_start: '2025-01-01',
  period_end: '2025-01-31',
  cohort: {
    definition: 'Free accounts created in the selected period.',
    free_signups: 2,
    unknown_signup_plan: 3,
    excluded: { oneday: 1, complimentary: 2, team: 3, founder: 4, test: 5, other_signup_plan: 6 },
  },
  stages: [
    { key: 'signed_up', label: 'Signed up', count: 2, rate: 100 },
    { key: 'first_completed_sprint', label: 'First completed Sprint', count: 1, rate: 50 },
    { key: 'upgrade_intent', label: 'Upgrade intent', count: 1, rate: 50 },
    { key: 'first_positive_invoice', label: 'First positive invoice', count: 0, rate: 0 },
  ],
  sources: [{ source: 'direct', signups: 2, first_sprint: 1, upgrade_intent: 1, paid: 0 }],
  upgrade_features: [{ feature_key: 'rooms', members: 1, paid_members: 0 }],
  notes: ['Paid means a positive Stripe invoice.'],
};

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  global.fetch = jest.fn();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  jest.restoreAllMocks();
});

test('requests the selected cohort window with the session Bearer token and renders cohort breakdowns', async () => {
  global.fetch.mockResolvedValue(response(report));
  await act(async () => {
    root.render(<FreeToProFunnelPanel API_URL="https://api.test" token="admin-session" />);
  });

  expect(global.fetch).toHaveBeenCalledWith(
    'https://api.test/api/admin/analytics/free-to-pro-funnel?days=30',
    expect.objectContaining({ headers: { Authorization: 'Bearer admin-session' } }),
  );
  expect(container.querySelector('[data-testid="free-pro-funnel"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="free-pro-funnel-period"]').value).toBe('30');
  expect(container.textContent).toContain('2 eligible Free signups');
  expect(container.textContent).toContain('First completed Sprint');
  expect(container.textContent).toContain('50%');
  expect(container.textContent).toContain('OneDay access 1');
  expect(container.textContent).toContain('Paid means a positive Stripe invoice');

  await act(async () => {
    const selector = container.querySelector('[data-testid="free-pro-funnel-period"]');
    selector.value = '7';
    selector.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(global.fetch).toHaveBeenLastCalledWith(
    'https://api.test/api/admin/analytics/free-to-pro-funnel?days=7',
    expect.objectContaining({ headers: { Authorization: 'Bearer admin-session' } }),
  );
  await act(async () => {
    const selector = container.querySelector('[data-testid="free-pro-funnel-period"]');
    selector.value = '90';
    selector.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(global.fetch).toHaveBeenLastCalledWith(
    'https://api.test/api/admin/analytics/free-to-pro-funnel?days=90',
    expect.objectContaining({ headers: { Authorization: 'Bearer admin-session' } }),
  );
});

test('shows an honest error and retries the selected range', async () => {
  global.fetch
    .mockResolvedValueOnce(response({ detail: 'Admin access required.' }, false, 403))
    .mockResolvedValueOnce(response(report));
  await act(async () => {
    root.render(<FreeToProFunnelPanel API_URL="/backend" token="admin-session" />);
  });

  expect(container.querySelector('[data-testid="free-to-pro-error"]').textContent).toContain('Admin access required.');
  expect(container.querySelector('[data-testid="free-to-pro-retry"]').textContent).toContain('Retry');
  await act(async () => container.querySelector('[data-testid="free-to-pro-retry"]').click());
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[data-testid="free-to-pro-report"]')).not.toBeNull();
});

test('ignores an older range response after the selector changes', async () => {
  let resolveOldResponse;
  global.fetch
    .mockImplementationOnce(() => new Promise((resolve) => { resolveOldResponse = resolve; }))
    .mockResolvedValueOnce(response({
      ...report,
      cohort: { ...report.cohort, free_signups: 7 },
    }));

  await act(async () => {
    root.render(<FreeToProFunnelPanel API_URL="" token="admin-session" />);
  });
  await act(async () => {
    const selector = container.querySelector('[data-testid="free-pro-funnel-period"]');
    selector.value = '7';
    selector.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(container.textContent).toContain('7 eligible Free signups');

  await act(async () => {
    resolveOldResponse(response({
      ...report,
      cohort: { ...report.cohort, free_signups: 30 },
    }));
  });
  expect(container.textContent).toContain('7 eligible Free signups');
  expect(container.textContent).not.toContain('30 eligible Free signups');
});

test('shows empty cohort and unknown older access history without implying zero paid history', async () => {
  global.fetch.mockResolvedValue(response({
    ...report,
    cohort: { definition: 'Selected period Free signup cohort.', free_signups: 0, excluded: {} },
    stages: [],
    sources: [],
    upgrade_features: [],
    notes: [],
  }));
  await act(async () => {
    root.render(<FreeToProFunnelPanel API_URL="" token="admin-session" />);
  });

  expect(container.querySelector('[data-testid="free-to-pro-empty"]').textContent).toContain('No eligible Free signups');
  expect(container.textContent).toContain('Older signups with unknown access plan: Unknown');
  expect(container.textContent).toContain('payment status without reliable history is unknown');
  expect(container.textContent).toContain('No milestone data is available');
  expect(container.textContent).toContain('No acquisition source data');
  expect(container.textContent).toContain('No upgrade feature clicks');
});