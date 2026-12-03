import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TeamToday, { pickLeadership } from '../TeamToday';
import ProgressRow from '../ProgressRow';
import { latestCheckIn, inAnyCircle } from '../CircleStrip';
import DashboardPage from '../../DashboardPage';
import PersonalProgress from '../PersonalProgress';
import { progressSummary, localDateLabel } from '@/hooks/useTodayProgress';
import { byTestId, mount, waitUntil } from '../testDom';

const mockAuthFetch = jest.fn();
jest.mock('@/lib/queryClient', () => ({ authFetch: (...args) => mockAuthFetch(...args) }));
jest.mock('../../../lib/queryClient', () => ({ authFetch: (...args) => mockAuthFetch(...args) }));
jest.mock('@/pages/PartnerAdminWorkspace', () => () => <div data-testid="leadership-view" />);
jest.mock('@/components/FultonGraceRooms', () => () => null);
jest.mock('@/pages/PartnerProgramPage', () => ({ HelpRequests: () => null, ContractMentorHome: () => <div data-testid="mentor-view" /> }));
// DashboardPage's heavy children are stubbed; the tiles under test are its own.
jest.mock('../../dashboard/results/sections', () => {
  const stub = () => null;
  return {
    CompletedTodaySection: stub, AverageMetricsSection: stub, BottomSection: stub, MotivationalFooter: stub,
    WeeklyRhythmSection: stub, SprintCheckinsSection: stub,
    ResultsHeadlineHero: ({ streak, tasksShipped, tasksScope }) => <p data-testid="hero">{`${streak}|${tasksShipped}|${tasksScope}`}</p>,
  };
});
jest.mock('../../dashboard/results/alphaSections', () => ({ ComparisonSection: () => null, StatsGridSection: () => null, ChartsSection: () => null, AssessmentSection: () => null }));
jest.mock('../../dashboard/results/scoreboard', () => ({ AccountabilityHero: () => null, CoachNarrationSection: ({ scope }) => <p data-testid="coach-scope">{scope || 'week'}</p>, VisualizationsSection: () => null }));
jest.mock('../../ExecutionComparison', () => () => null);
jest.mock('../../AssessmentQuiz', () => () => null);
jest.mock('../../SprintProgramWidget', () => () => null);
jest.mock('../../SprintProgramEnrollModal', () => () => null);
jest.mock('../../CognitiveDashboard', () => () => null);
jest.mock('../../../context/SprintProgramContext', () => ({ useSprintProgram: () => ({ showEnrollModal: false, setShowEnrollModal: () => {}, enrollInProgram: () => {} }) }));
jest.mock('../../../hooks/useDailySprintTarget', () => () => ({ count: 4 }));
jest.mock('../../ui/skeleton-loaders', () => ({ DashboardSkeleton: () => <p>loading</p>, StatsCardSkeleton: () => null }));
jest.mock('../../ui/empty-states', () => ({ WelcomeState: () => null }));

let cleanup = null;
beforeEach(() => { mockAuthFetch.mockReset(); localStorage.setItem('ultradia-token', 't'); });
afterEach(() => { cleanup?.(); cleanup = null; localStorage.clear(); });
const withClient = (element) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{element}</QueryClientProvider>
);

const fg = { organization_id: 'org-fg', slug: 'fulton-grace', name: 'Fulton Grace', program_style: 'brokerage' };

describe('Team today is for leaders only', () => {
  test('admins and mentors lead; members do not', () => {
    expect(pickLeadership([{ organization: fg, membership: { role: 'member' } }])).toBeNull();
    expect(pickLeadership([{ organization: fg, membership: { role: 'admin' } }])).toEqual({ org: fg, role: 'admin' });
    const other = { organization_id: 'org-2', slug: 'x' };
    expect(pickLeadership([
      { organization: other, membership: { role: 'mentor' } },
      { organization: fg, membership: { role: 'admin' } },
    ], 'org-fg').org).toBe(fg);
    expect(pickLeadership(undefined)).toBeNull();
  });

  test('renders nothing without a leadership role', async () => {
    let host;
    ({ host, unmount: cleanup } = await mount(<TeamToday leadership={null} />));
    expect(host.innerHTML).toBe('');
    expect(mockAuthFetch).not.toHaveBeenCalled();
  });

  test('shows who is sprinting, office hours and help requests', async () => {
    const soon = new Date(Date.now() + 3600e3).toISOString();
    mockAuthFetch.mockImplementation((path) => {
      if (path.includes('execution-summary')) return Promise.resolve({ agents: [
        { user_id: 'a', name: 'Ana Ruiz', sprinting_now: true },
        { user_id: 'b', name: 'Ben Ko', sprinting_now: false },
      ] });
      if (path.includes('help-requests')) return Promise.resolve({ requests: [{ request_id: 'r1' }] });
      if (path.includes('/api/fulton-grace/rooms')) return Promise.resolve({ rooms: [{ kind: 'office_hours', name: 'Office hours', next_occurrences: [soon] }] });
      return Promise.resolve({});
    });
    ({ unmount: cleanup } = await mount(<TeamToday leadership={{ org: fg, role: 'admin' }} />));
    await waitUntil(() => expect(byTestId('today-team-sprinting').textContent).toBe('1 sprinting now: Ana'));
    await waitUntil(() => expect(byTestId('today-team-details').textContent).toMatch(/^Office hours .* · 1 help request$/));
    expect(byTestId('today-team-open').getAttribute('aria-expanded')).toBe('false');
    expect(byTestId('today-panel-team')).toBeNull();
  });

  test('no agents: friendly line, and the full Leadership view expands in place', async () => {
    mockAuthFetch.mockImplementation((path) => Promise.resolve(path.includes('help') ? { requests: [] } : { agents: [] }));
    ({ unmount: cleanup } = await mount(<TeamToday leadership={{ org: fg, role: 'admin' }} expanded onToggle={() => {}} />));
    await waitUntil(() => expect(byTestId('today-team-sprinting').textContent).toBe('No agents yet. Invite your first.'));
    await waitUntil(() => expect(byTestId('leadership-view')).not.toBeNull());
    expect(byTestId('today-panel-team').getAttribute('aria-label')).toBe('Leadership');
  });

  test('mentors see their agents view', async () => {
    mockAuthFetch.mockResolvedValue({ agents: [], requests: [] });
    ({ unmount: cleanup } = await mount(<TeamToday leadership={{ org: fg, role: 'mentor' }} expanded onToggle={() => {}} />));
    await waitUntil(() => expect(byTestId('mentor-view')).not.toBeNull());
    expect(byTestId('leadership-view')).toBeNull();
  });
});

describe('Progress numbers share one source', () => {
  const progress = {
    local_date: '2026-11-28', week_start: '2026-11-23', sprints_today: 2, focus_minutes_today: 150,
    sprints_week: 5, commitments_today: 3, commitments_week: 7, streak_days: 4, days_active_week: 3,
  };

  test('the row summary never contradicts a streak after Sprints today', () => {
    expect(progressSummary(progress)).toBe('2 Sprints today · 2h 30m focus · 4-day streak');
    expect(progressSummary({ ...progress, sprints_today: 1, focus_minutes_today: 45, streak_days: 1 })).toBe('1 Sprint today · 45m focus · 1-day streak');
    expect(progressSummary({ ...progress, sprints_today: 0, streak_days: 0 })).toMatch(/Start a streak today$/);
    expect(progressSummary(progress)).not.toMatch(/paused|0-day/);
    expect(localDateLabel('2026-11-28')).toBe('Saturday, Nov 28');
  });

  test('Today summary and personal Results show the same authoritative numbers', async () => {
    // The legacy sources disagree on purpose: the shared endpoint must win.
    mockAuthFetch.mockImplementation((path) => {
      if (path.startsWith('/api/stats/personal-results')) return Promise.resolve({
        sprints_completed: 5, commitments_completed: 7, focus_minutes: 150,
        history: [], daily: [], period: 'week', start_date: '2026-11-23',
        end_date: '2026-11-30', timezone: 'America/Chicago', weekly_goal: null,
      });
      if (path === '/api/stats/today-progress') return Promise.resolve(progress);
      if (path === '/api/profile/me') return Promise.resolve({ current_streak: 0, total_sprints_completed: 9 });
      if (path.startsWith('/api/sprints/stats')) return Promise.resolve({ daily_breakdown: [{ sprints: 9, focusHours: 1, commitments: 11 }] });
      if (path === '/api/commitments') return Promise.resolve([]);
      return Promise.resolve({});
    });
    ({ unmount: cleanup } = await mount(withClient(
      <>
        <PersonalProgress user={{ user_id: 'u1' }} />
        <DashboardPage user={{ user_id: 'u1' }} setActiveTab={() => {}} embedded />
      </>,
    )));
    await waitUntil(() => expect(document.querySelectorAll('[data-testid="personal-progress-sprints"]')).toHaveLength(2));
    for (const node of document.querySelectorAll('[data-testid="personal-progress-sprints"]')) expect(node.textContent).toBe('5');
    for (const node of document.querySelectorAll('[data-testid="personal-progress-commitments"]')) expect(node.textContent).toBe('7');
  });
});

describe('Circle strip', () => {
  test('a member in any Circle is never told they have no Circle', () => {
    expect(inAnyCircle({ circles: [{ circle_id: 'c1' }] }, null)).toBe(true);
    expect(inAnyCircle({ circles: [] }, { circle: { circle_id: 'c1' } })).toBe(true);
    expect(inAnyCircle({ circles: [] }, { circle: null })).toBe(false);
  });

  test('latest check-in is the newest shared session', () => {
    const members = [
      { name: 'Ana Ruiz', intentions: [{ started_at: '2026-11-28T14:00:00Z', ordinal: 1, result: 'done', intention: 'Call leads', intention_shared: true }] },
      { name: 'Ben Ko', intentions: [{ started_at: '2026-11-28T15:00:00Z', ordinal: 2, intention: null, intention_shared: false }] },
    ];
    expect(latestCheckIn(members)).toBe('Latest: Ben started Sprint 2');
    expect(latestCheckIn([members[0]])).toBe('Latest: Ana finished “Call leads”');
    expect(latestCheckIn([])).toBe('');
  });
});
