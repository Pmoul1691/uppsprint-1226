import { useSyncExternalStore } from 'react';

const query = '(min-width: 1024px)';
const snapshot = () => Boolean(window.matchMedia?.(query).matches);
const subscribe = (notify) => {
  const media = window.matchMedia?.(query);
  media?.addEventListener?.('change', notify);
  return () => media?.removeEventListener?.('change', notify);
};

// Only the page-wide Progress row changes parent at this breakpoint. Timer,
// Commitment and Room state remain mounted in their existing components.
export default function useWideTodayLayout() {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
