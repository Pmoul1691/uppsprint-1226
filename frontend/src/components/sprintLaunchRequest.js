export const getSprintLaunchRequestOutcome = ({ requested, activeTask }) => {
  if (!requested) return { openGuide: false, returnToFocus: false };
  if (activeTask) return { openGuide: false, returnToFocus: true };
  return { openGuide: true, returnToFocus: false };
};

export const requestSprintLaunch = (onStartSprint, title = '') => {
  if (typeof onStartSprint !== 'function') return false;
  onStartSprint(String(title || '').trim());
  return true;
};