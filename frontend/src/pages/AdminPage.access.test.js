import { hasCoachingClientAccess } from './adminAccessPredicates';

describe('Admin coaching access switch', () => {
  test.each([
    [{ coaching_status: 'active' }],
    [{ coaching_client_active: true }],
    [{ coach_id: 'coach_123' }],
  ])('shows every supported active coaching record as enabled', (user) => {
    expect(hasCoachingClientAccess(user)).toBe(true);
  });

  test('shows a member without coaching access as disabled', () => {
    expect(hasCoachingClientAccess({
      coaching_status: 'inactive',
      coaching_client_active: false,
      coach_id: null,
    })).toBe(false);
  });
});