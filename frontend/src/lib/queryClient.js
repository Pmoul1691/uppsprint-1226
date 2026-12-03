import { QueryClient } from '@tanstack/react-query';

// Single shared QueryClient for the whole app. Sensible defaults tuned to
// preserve existing UX while de-duplicating fetches:
//  - staleTime 60s: components mounting within a minute share cached data
//    instead of re-fetching (kills the App.js <-> DashboardPage duplicate).
//  - refetchOnWindowFocus false: matches the previous behavior for most
//    surfaces; hot data uses an explicit refetchInterval instead.
//  - refetchIntervalInBackground stays false (default) so polling pauses on a
//    hidden tab.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60 * 1000,
      gcTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// Authenticated JSON fetch helper used by all react-query queryFns. Reads the
// token fresh on every call so it survives login/logout within a session.
export async function authFetch(path, options = {}) {
  const API_URL = process.env.REACT_APP_BACKEND_URL || '';
  const token = localStorage.getItem('ultradia-token');
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) {
    const err = new Error(`Request failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  // Some endpoints (rare) may return empty bodies; guard against JSON parse error.
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
