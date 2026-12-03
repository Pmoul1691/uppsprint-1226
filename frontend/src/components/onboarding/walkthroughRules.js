export const getWalkthroughAudience = (role) => {
  if (role === 'member') return 'member';
  if (role === 'coach' || role === 'leader') return 'coach';
  return null;
};

export const shouldLaunchMemberFirstRun = ({ role, status, eligible, requiresCheckout, requested }) => (
  Boolean(requested) &&
  role === 'member' && status === 'new' && Boolean(eligible) && !requiresCheckout
);

export const shouldShowMemberStartWalkthrough = ({
  role, status, eligible, dismissed, profileReady, activeTab, blocked, requiresCheckout, requested,
}) => (
  Boolean(requested) &&
  role === 'member' &&
  status === 'new' &&
  Boolean(eligible) &&
  !dismissed &&
  Boolean(profileReady) &&
  (activeTab === 'Focus' || activeTab === 'Home') &&
  !blocked &&
  !requiresCheckout
);

export const isWalkthroughBlocked = ({ activeTask, isTimerRunning, isRoomSurface }) => (
  Boolean(activeTask || isTimerRunning || isRoomSurface)
);

export const shouldShowCoachWalkthrough = ({
  role, status, eligible, requested, dismissed, blocked,
}) => (
  getWalkthroughAudience(role) === 'coach' &&
  Boolean(requested) &&
  !blocked
);

export const shouldShowMemberWalkthrough = ({ requested, role, blocked }) => (
  Boolean(requested) && getWalkthroughAudience(role) === 'member' && !blocked
);
