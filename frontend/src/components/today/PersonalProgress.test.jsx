import { act } from 'react';
import { createRoot } from 'react-dom/client';
import PersonalProgress from './PersonalProgress';
import usePersonalProgress from '@/hooks/usePersonalProgress';
import { byTestId, click, mount, waitUntil } from './testDom';

jest.mock('@/hooks/usePersonalProgress', () => jest.fn());

let cleanup = null;
const payload = {
  period: 'week',
  start_date: '2026-11-23',
  end_date: '2026-11-29',
  timezone: 'UTC',
  sprints_completed: 0,
  commitments_completed: 0,
  focus_minutes: 0,
  weekly_goal: null,
  history: [],
  daily: [],
};

beforeEach(() => {
  usePersonalProgress.mockReset();
  usePersonalProgress.mockReturnValue({ data: payload, isLoading: false, isError: false, refetch: jest.fn() });
});

afterEach(() => {
  cleanup?.();
  cleanup = null;
});

describe('PersonalProgress', () => {
  test('shows an accessible loading state without displaying stale values', async () => {
    usePersonalProgress.mockReturnValue({ data: payload, isLoading: true, isError: false, refetch: jest.fn() });
    ({ unmount: cleanup } = await mount(<PersonalProgress user={{ id: 'u1' }} />));
    expect(byTestId('personal-progress-loading')).not.toBeNull();
    expect(byTestId('personal-progress-sprints')).toBeNull();
  });

  test('shows a clear unavailable state and retries without stale metrics', async () => {
    const refetch = jest.fn();
    usePersonalProgress.mockReturnValue({ data: { ...payload, sprints_completed: 8 }, isLoading: false, isError: true, refetch });
    ({ unmount: cleanup } = await mount(<PersonalProgress user={{ id: 'u1' }} />));
    expect(byTestId('personal-progress-error').textContent).toContain('Progress is unavailable right now.');
    expect(byTestId('personal-progress-sprints')).toBeNull();
    await click(byTestId('personal-progress-retry'));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  test('renders true zeroes and the selected period', async () => {
    ({ unmount: cleanup } = await mount(<PersonalProgress user={{ id: 'u1' }} />));
    expect(byTestId('personal-progress-sprints').textContent).toBe('0');
    expect(byTestId('personal-progress-commitments').textContent).toBe('0');
    expect(byTestId('personal-progress-focus').textContent).toBe('0 min');
    expect(byTestId('progress-period-week').getAttribute('aria-pressed')).toBe('true');
  });

  test('switches to Today with one click and sends the new period to the hook', async () => {
    ({ unmount: cleanup } = await mount(<PersonalProgress user={{ id: 'u1' }} />));
    await click(byTestId('progress-period-today'));
    await waitUntil(() => expect(usePersonalProgress).toHaveBeenLastCalledWith({ id: 'u1' }, 'today'));
    expect(byTestId('progress-period-today').getAttribute('aria-pressed')).toBe('true');
  });

  test('honors later initialPeriod changes', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(<PersonalProgress user={{ id: 'u1' }} initialPeriod="today" />); });
    cleanup = () => { act(() => root.unmount()); host.remove(); };
    expect(byTestId('progress-period-today').getAttribute('aria-pressed')).toBe('true');
    await act(async () => { root.render(<PersonalProgress user={{ id: 'u1' }} initialPeriod="week" />); });
    await waitUntil(() => expect(byTestId('progress-period-week').getAttribute('aria-pressed')).toBe('true'));
  });

  test('shows an actual weekly goal and passes the active period to results', async () => {
    usePersonalProgress.mockReturnValue({ data: { ...payload, weekly_goal: 4 }, isLoading: false, isError: false, refetch: jest.fn() });
    const onViewResults = jest.fn();
    ({ unmount: cleanup } = await mount(<PersonalProgress user={{ id: 'u1' }} onViewResults={onViewResults} />));
    expect(byTestId('personal-progress-goal').textContent).toBe('0 of 4 planned Sprints complete');
    await click(byTestId('progress-period-today'));
    await click(byTestId('personal-progress-results'));
    expect(onViewResults).toHaveBeenCalledWith('today');
  });

  test('renders chronological Sprint history and daily totals from the payload', async () => {
    usePersonalProgress.mockReturnValue({
      data: {
        ...payload,
        history: [
          { id: 's2', completed_at: '2026-11-25T10:00:00Z', duration_minutes: 25, title: 'Write proposal' },
          { id: 's1', completed_at: '2026-11-24T10:00:00Z', duration_minutes: 40, title: 'Plan launch' },
        ],
        daily: [{ date: '2026-11-24', sprints_completed: 1, commitments_completed: 2, focus_minutes: 40 }],
      },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });
    ({ unmount: cleanup } = await mount(<PersonalProgress user={{ id: 'u1' }} details />));
    expect(byTestId('personal-progress-title').textContent).toBe('Your results');
    expect(byTestId('personal-progress-history').textContent.indexOf('Plan launch')).toBeLessThan(byTestId('personal-progress-history').textContent.indexOf('Write proposal'));
    expect(byTestId('personal-progress-daily').textContent).toContain('1 Sprint');
    expect(byTestId('personal-progress-daily').textContent).toContain('2 Commitments');
    expect(byTestId('personal-progress-daily').textContent).toContain('40 min');
  });
});
