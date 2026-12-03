import {
  getWalkthroughAudience,
  isWalkthroughBlocked,
  shouldLaunchMemberFirstRun,
  shouldShowMemberStartWalkthrough,
  shouldShowCoachWalkthrough,
  shouldShowMemberWalkthrough,
} from './walkthroughRules';

test('server roles route members separately from coach and leader guidance', () => {
  expect(getWalkthroughAudience('member')).toBe('member');
  expect(getWalkthroughAudience('coach')).toBe('coach');
  expect(getWalkthroughAudience('leader')).toBe('coach');
  expect(getWalkthroughAudience('unknown')).toBeNull();
  expect(shouldLaunchMemberFirstRun({ role: 'member', status: 'new', eligible: true })).toBe(false);
  expect(shouldLaunchMemberFirstRun({ role: 'member', status: 'new', eligible: true, requested: true })).toBe(true);
  expect(shouldLaunchMemberFirstRun({ role: 'leader', status: 'new', eligible: true })).toBe(false);
  expect(shouldLaunchMemberFirstRun({ role: 'member', status: 'completed', eligible: false })).toBe(false);
  expect(shouldLaunchMemberFirstRun({ role: 'member', status: 'new', eligible: true, requiresCheckout: true })).toBe(false);
  const intro = {
    role: 'member', status: 'new', eligible: true, dismissed: false,
    profileReady: true, activeTab: 'Focus', blocked: false,
  };
  expect(shouldShowMemberStartWalkthrough(intro)).toBe(false);
  expect(shouldShowMemberStartWalkthrough({ ...intro, requested: true })).toBe(true);
  expect(shouldShowMemberStartWalkthrough({ ...intro, profileReady: false })).toBe(false);
  expect(shouldShowMemberStartWalkthrough({ ...intro, blocked: true })).toBe(false);
  expect(shouldShowMemberStartWalkthrough({ ...intro, activeTab: 'Dashboard' })).toBe(false);
  expect(shouldShowMemberWalkthrough({ requested: true, role: 'member', blocked: false })).toBe(true);
  expect(shouldShowMemberWalkthrough({ requested: true, role: 'leader', blocked: false })).toBe(false);
});

test('active focus and Room surfaces suppress all coach guidance', () => {
  expect(isWalkthroughBlocked({ activeTask: { title: 'Draft' }, isTimerRunning: true })).toBe(true);
  expect(isWalkthroughBlocked({ isRoomSurface: true })).toBe(true);
  expect(shouldShowCoachWalkthrough({
    role: 'coach', status: 'new', eligible: true, blocked: true,
  })).toBe(false);
  expect(shouldShowMemberWalkthrough({ requested: true, role: 'member', blocked: true })).toBe(false);
});

test('replay can show for completed or skipped coach walkthroughs without auto-eligibility', () => {
  expect(shouldShowCoachWalkthrough({
    role: 'leader', status: 'completed', eligible: false, requested: true, blocked: false,
  })).toBe(true);
  expect(shouldShowCoachWalkthrough({
    role: 'coach', status: 'skipped', eligible: false, requested: false, blocked: false,
  })).toBe(false);
});
