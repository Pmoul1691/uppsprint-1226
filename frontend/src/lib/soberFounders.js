// Keep the existing identifier so invitations, memberships and shared work survive.
export const SOBER_FOUNDERS_HOST = 'soberfounders.upsprint.io';
export const SOBER_FOUNDERS_PATH = '/group-spaces/group_space_sober-productivity-group';
export const isSoberFoundersHost = () =>
  typeof window !== 'undefined' && window.location.hostname === SOBER_FOUNDERS_HOST;
