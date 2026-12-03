import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import RetentionReport from './RetentionReport';

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;

const response = (body, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => body,
  blob: async () => new Blob(['date,count\n2025-04-02,20'], { type: 'text/csv' }),
});

const report = {
  as_of: '2025-04-02',
  total: 20,
  groups: { regular: 4, occasional: 5, slipping: 2, lapsed: 1, never_started: 8 },
  active_people: 9,
  regular_people: 4,
  week4: { eligible: 20, qualifying: 4 },
  excluded_count: 2,
  details: {
    measurements: {
      results_written: 5, completed_sprints: 10, reminder_active_days: 3, own_active_days: 6,
      week4_strict: { eligible: 20, sustained: 4, qualifying: 2 },
    },
    active_days: [{ days: 1, count: 4 }, { days: 2, count: 5 }],
    start_weeks: [{
      week: 'Monday 2025-03-10',
      size: 20,
      weeks: [{ offset: 0, week: '2025-03-10', active: 10, regular: 4, partial: false }],
    }],
    room_vs_solo: [{
      label: 'Room users', total: 20,
      groups: { regular: 4, occasional: 3, slipping: 2, lapsed: 1, never_started: 10 },
      week4: { eligible: 20, qualifying: 4 },
    }],
    teams: [{ team_id: 'team-a', name: 'North office', members: 20, regular: 4, occasional: 3 }],
    team_vs_individual: [{
      label: 'Team members', total: 20,
      groups: { regular: 4, occasional: 3, slipping: 2, lapsed: 1, never_started: 10 },
    }],
  },
  caveats: ['Team members exclude admins.'],
};

async function renderReport(props = {}) {
  await act(async () => {
    root.render(<RetentionReport API_URL="https://api.test" token="session-token" {...props} />);
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return {
    rerender: async (next) => act(async () => {
      root.render(next);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }),
  };
}

function findByTestId(testId) {
  return container.querySelector(`[data-testid="${testId}"]`);
}

function findByText(matcher) {
  const matches = (element) => {
    const text = element.textContent || '';
    return matcher instanceof RegExp ? matcher.test(text) : text === matcher;
  };
  return [...container.querySelectorAll('*')].find((element) => (
    matches(element) && ![...element.children].some((child) => matches(child))
  )) || null;
}

const screen = {
  getByTestId(testId) {
    const element = findByTestId(testId);
    if (!element) throw new Error(`Could not find test id: ${testId}`);
    return element;
  },
  queryByTestId: findByTestId,
  getByText(matcher) {
    const element = findByText(matcher);
    if (!element) throw new Error(`Could not find text: ${matcher}`);
    return element;
  },
  async findByTestId(testId) {
    await waitFor(() => {
      if (!findByTestId(testId)) throw new Error(`Could not find test id: ${testId}`);
    });
    return screen.getByTestId(testId);
  },
  async findByText(matcher) {
    await waitFor(() => {
      if (!findByText(matcher)) throw new Error(`Could not find text: ${matcher}`);
    });
    return screen.getByText(matcher);
  },
};

const fireEvent = {
  click(element) {
    act(() => element.click());
  },
  change(element, event) {
    act(() => {
      const valueSetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')?.set;
      if (valueSetter) valueSetter.call(element, event.target.value);
      else element.value = event.target.value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    });
  },
};

async function waitFor(assertion) {
  let lastError;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      return assertion();
    } catch (error) {
      lastError = error;
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    }
  }
  throw lastError;
}

expect.extend({
  toBeInTheDocument(element) {
    const pass = Boolean(element && document.documentElement.contains(element));
    return { pass, message: () => pass ? 'Expected the element not to be in the document.' : 'Expected the element to be in the document.' };
  },
  toHaveTextContent(element, expected) {
    const text = element?.textContent || '';
    const pass = expected instanceof RegExp ? expected.test(text) : text.includes(String(expected));
    return { pass, message: () => `Expected text "${text}" ${pass ? 'not ' : ''}to contain "${expected}".` };
  },
  toHaveAttribute(element, name, expected) {
    const pass = expected === undefined
      ? element?.hasAttribute(name)
      : element?.getAttribute(name) === String(expected);
    return { pass, message: () => `Expected attribute ${name} ${pass ? 'not ' : ''}to match "${expected}".` };
  },
  toHaveValue(element, expected) {
    const pass = element?.value === expected;
    return { pass, message: () => `Expected value "${element?.value}" ${pass ? 'not ' : ''}to equal "${expected}".` };
  },
});

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  global.fetch = jest.fn().mockResolvedValue(response(report));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  jest.restoreAllMocks();
});

test('starts with five quiet summary numbers and a collapsed Details disclosure', async () => {
  await renderReport();
  await screen.findByTestId('retention-summary');

  expect(global.fetch).toHaveBeenCalledWith(
    'https://api.test/api/admin/analytics/retention-report',
    expect.objectContaining({ headers: { Authorization: 'Bearer session-token' } }),
  );
  expect(container.querySelectorAll('[data-testid^="retention-group-"]')).toHaveLength(5);
  expect(screen.getByTestId('retention-group-regular')).toHaveTextContent('Regular (3+ days this week)');
  expect(screen.getByTestId('retention-group-occasional')).toHaveTextContent('Occasional (1–2 days)');
  expect(screen.getByTestId('retention-group-slipping')).toHaveTextContent('Slipping (none this week)');
  expect(screen.getByTestId('retention-group-lapsed')).toHaveTextContent('Lapsed (none in 2 weeks)');
  expect(screen.getByTestId('retention-group-never_started')).toHaveTextContent('Never started');
  expect(screen.getByTestId('retention-details').open).toBe(false);
  expect(screen.getByTestId('retention-regular-sentence')).toHaveTextContent('4 of 9 active people');
  expect(screen.getByTestId('retention-week4')).toHaveTextContent('4 (20.0%) of 20 people still sprinting 3+ days');
});

test('shows percentages only with a denominator of at least twenty and never for zero', async () => {
  global.fetch.mockResolvedValueOnce(response({
    ...report,
    total: 19,
    active_people: 1,
    regular_people: 1,
    groups: { regular: 1, occasional: 0, slipping: 2, lapsed: 3, never_started: 13 },
  }));
  await renderReport();
  await screen.findByTestId('retention-summary');
  expect(screen.getByTestId('retention-group-regular')).toHaveTextContent('1');
  expect(screen.getByTestId('retention-group-regular')).not.toHaveTextContent('%');
  expect(screen.getByTestId('retention-group-occasional')).toHaveTextContent('0');
  expect(screen.getByTestId('retention-group-occasional')).not.toHaveTextContent('%');
});

test('an incomplete report is an error, not a row of invented zeros', async () => {
  global.fetch.mockResolvedValueOnce(response({ day_7: { retained: 3 } }));
  await renderReport();
  expect(await screen.findByTestId('retention-error')).toHaveTextContent('incomplete data');
  expect(container.querySelector('[data-testid="retention-summary"]')).toBeNull();
});

test('the three new measurements stay inside the existing collapsed Details', async () => {
  await renderReport();
  await screen.findByTestId('retention-summary');
  const measurements = screen.getByTestId('retention-measurements');
  expect(screen.getByTestId('retention-details').open).toBe(false);
  expect(measurements.closest('details')).toBe(screen.getByTestId('retention-details'));
  fireEvent.click(screen.getByText('Details'));
  expect(screen.getByTestId('retention-details').open).toBe(true);
  expect(measurements).toHaveTextContent('Results written: 5 of 10');
  expect(measurements).toHaveTextContent('3 after a reminder; 6 on their own');
  expect(measurements).toHaveTextContent('Week 4 with written results: 2 of 4');
});

test('requests the selected UTC date and refreshes the displayed date', async () => {
  await renderReport();
  await screen.findByTestId('retention-summary');
  fireEvent.click(screen.getByTestId('retention-date-toggle'));
  expect(screen.getByTestId('retention-date-input')).toHaveAttribute('max', new Date().toISOString().slice(0, 10));
  await act(async () => {
    fireEvent.change(screen.getByTestId('retention-date-input'), { target: { value: '2025-04-01' } });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  await waitFor(() => expect(global.fetch).toHaveBeenLastCalledWith(
    'https://api.test/api/admin/analytics/retention-report?as_of=2025-04-01',
    expect.objectContaining({ headers: { Authorization: 'Bearer session-token' } }),
  ));
  expect(await screen.findByText('As of: 2025-04-01')).toBeInTheDocument();
});

test('start-week columns use cohort-relative labels and keep calendar dates on their cells', async () => {
  await renderReport();
  await screen.findByTestId('retention-summary');
  fireEvent.click(screen.getByText('Details'));

  const table = screen.getByTestId('retention-start-weeks');
  expect(table.querySelector('th:last-child')).toHaveTextContent('Week 1');
  expect(table.querySelector('th:last-child')).not.toHaveTextContent('2025-03-10');
  expect(table.querySelector('tbody td[title="2025-03-10"]')).toBeInTheDocument();
});

test('exclusion changes refresh the report and the existing excluded account list', async () => {
  global.fetch.mockImplementation(async (url, options = {}) => {
    if (url.endsWith('/exclusions') && options.method === 'PUT') {
      return response({ matched: 1, modified: 1, not_found: [], admins_unchanged: [] });
    }
    if (url.endsWith('/exclusions')) {
      return response({ count: 1, accounts: [{ name: 'Rae Field', email: 'rae@example.com', reason: 'manual' }] });
    }
    return response(report);
  });
  await renderReport();
  await screen.findByTestId('retention-summary');
  fireEvent.click(screen.getByTestId('retention-exclusions-toggle'));
  expect(await screen.findByText(/rae@example.com/)).toBeInTheDocument();
  fireEvent.change(screen.getByTestId('retention-exclusion-emails'), { target: { value: 'new@example.com' } });
  fireEvent.click(screen.getByTestId('retention-exclude'));

  await screen.findByText('1 excluded.');
  await waitFor(() => {
    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.test/api/admin/analytics/retention-report/exclusions',
      expect.objectContaining({
        method: 'PUT',
        headers: { Authorization: 'Bearer session-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails: ['new@example.com'], exclude: true }),
      }),
    );
    expect(global.fetch.mock.calls.filter(([url]) => url.endsWith('/exclusions'))).toHaveLength(3);
    expect(global.fetch.mock.calls.filter(([url]) => url === 'https://api.test/api/admin/analytics/retention-report').length).toBeGreaterThanOrEqual(2);
  });
});

test('shows report and exclusion mutation failures with retry or an honest message', async () => {
  global.fetch
    .mockResolvedValueOnce(response({ detail: 'Admin access required.' }, false, 403))
    .mockResolvedValueOnce(response(report))
    .mockResolvedValueOnce(response({ count: 0, accounts: [] }))
    .mockResolvedValueOnce(response({ detail: 'The account could not be changed.' }, false, 500));
  await renderReport();

  expect(await screen.findByTestId('retention-error')).toHaveTextContent('Admin access required.');
  fireEvent.click(screen.getByTestId('retention-retry'));
  await screen.findByTestId('retention-summary');
  fireEvent.click(screen.getByTestId('retention-exclusions-toggle'));
  await screen.findByText('No excluded accounts.');
  fireEvent.change(screen.getByTestId('retention-exclusion-emails'), { target: { value: 'unknown@example.com' } });
  fireEvent.click(screen.getByTestId('retention-exclude'));
  expect(await screen.findByTestId('retention-exclusion-outcome')).toHaveTextContent('The account could not be changed.');
});

test('downloads CSV with the Bearer token through a Blob URL', async () => {
  const createObjectURL = jest.fn(() => 'blob:retention-report');
  const revokeObjectURL = jest.fn();
  Object.defineProperty(window.URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(window.URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
  const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await renderReport();
  await screen.findByTestId('retention-summary');

  fireEvent.click(screen.getByTestId('retention-download-csv'));
  await waitFor(() => expect(global.fetch).toHaveBeenLastCalledWith(
    'https://api.test/api/admin/analytics/retention-report.csv',
    expect.objectContaining({ headers: { Authorization: 'Bearer session-token' } }),
  ));
  await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
  expect(click).toHaveBeenCalled();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:retention-report');
});

test('aborts an in-flight CSV when the admin session changes and ignores its response', async () => {
  let resolveCsv;
  global.fetch.mockImplementation((url) => (
    url.endsWith('.csv')
      ? new Promise((resolve) => { resolveCsv = resolve; })
      : Promise.resolve(response(report))
  ));
  const createObjectURL = jest.fn(() => 'blob:stale-retention');
  Object.defineProperty(window.URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  const { rerender } = await renderReport();
  await screen.findByTestId('retention-summary');
  fireEvent.click(screen.getByTestId('retention-download-csv'));
  await waitFor(() => expect(resolveCsv).toBeDefined());
  const csvCall = global.fetch.mock.calls.find(([url]) => url.endsWith('.csv'));
  expect(csvCall[1].signal.aborted).toBe(false);

  await rerender(<RetentionReport API_URL="https://api.test" token="new-session" />);
  await waitFor(() => expect(csvCall[1].signal.aborted).toBe(true));
  await act(async () => resolveCsv(response({})));
  expect(createObjectURL).not.toHaveBeenCalled();
});

test('aborts an in-flight exclusion mutation on session change and clears session-specific inputs and outcomes', async () => {
  let resolveMutation;
  global.fetch.mockImplementation((url, options = {}) => {
    if (url.endsWith('/exclusions') && options.method === 'PUT') {
      return new Promise((resolve) => { resolveMutation = resolve; });
    }
    if (url.endsWith('/exclusions')) {
      return Promise.resolve(response({ count: 1, accounts: [{ name: 'Rae Field', email: 'rae@example.com', reason: 'manual' }] }));
    }
    return Promise.resolve(response(report));
  });
  const { rerender } = await renderReport();
  await screen.findByTestId('retention-summary');
  fireEvent.click(screen.getByTestId('retention-exclusions-toggle'));
  await screen.findByText(/rae@example.com/);
  fireEvent.change(screen.getByTestId('retention-exclusion-emails'), { target: { value: 'new@example.com' } });
  fireEvent.click(screen.getByTestId('retention-exclude'));
  await waitFor(() => expect(resolveMutation).toBeDefined());
  const mutationCall = global.fetch.mock.calls.find(([, options]) => options?.method === 'PUT');

  await rerender(<RetentionReport API_URL="https://api.test" token="new-session" />);
  await waitFor(() => expect(mutationCall[1].signal.aborted).toBe(true));
  await screen.findByTestId('retention-exclusion-emails');
  expect(screen.getByTestId('retention-exclusion-emails')).toHaveValue('');
  await act(async () => resolveMutation(response({ matched: 1, modified: 1, not_found: [], admins_unchanged: [] })));
  expect(screen.queryByTestId('retention-exclusion-outcome')).not.toBeInTheDocument();
});
