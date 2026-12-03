export const ADVANCED_DESTINATIONS = Object.freeze([
  Object.freeze({ key: 'coach', path: '/coach', tab: 'Coach' }),
  Object.freeze({ key: 'projects', path: '/projects', tab: 'Projects' }),
  Object.freeze({ key: 'plans', path: '/plans', tab: 'Plans' }),
]);

export const ADVANCED_DESTINATION_BY_KEY = Object.freeze(
  Object.fromEntries(ADVANCED_DESTINATIONS.map((destination) => [destination.key, destination]))
);

export const advancedDestinationLoginPath = ({ path }) =>
  `/auth?mode=login&redirect=${encodeURIComponent(path)}`;