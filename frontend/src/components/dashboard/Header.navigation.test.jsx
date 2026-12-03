import { MAIN_TAB_KEYS, OVERFLOW_TAB_KEYS, TAB_LABELS } from './Header';
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }));
jest.mock('@/hooks/useMemberMessageUnread', () => () => 0);
jest.mock('@/components/DashboardSwitcher', () => () => null);
jest.mock('../TrialPill', () => () => null);

test('desktop and mobile share exactly the four main destinations', () => {
  expect(MAIN_TAB_KEYS.map(key => TAB_LABELS[key])).toEqual(['Today', 'Rooms', 'Circle', 'Progress']);
});
test('secondary destinations exclude coaching, invitations, cancellation and shortcuts', () => {
  expect(OVERFLOW_TAB_KEYS).toEqual(['Commitments', 'Profile', 'Settings', 'Integrations', 'Billing', 'Schedule', 'Messages', 'Projects', 'Plans']);
  expect(OVERFLOW_TAB_KEYS).not.toContain('Coach');
});
