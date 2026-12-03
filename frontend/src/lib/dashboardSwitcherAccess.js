// Only the owner account sees the dashboard switcher pill.
const MASTER_ACCOUNT_EMAIL = 'peter@1691inc.com';

export const showsDashboardSwitcher = (user) =>
  user?.email?.trim().toLowerCase() === MASTER_ACCOUNT_EMAIL;
