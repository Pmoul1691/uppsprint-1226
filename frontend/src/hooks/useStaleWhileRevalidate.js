import { useEffect, useRef, useState, useCallback } from "react";

/**
 * Stale-while-revalidate cache primitives backed by localStorage.
 *
 * Two layers:
 *   1. Low-level utility functions readSwrSnapshot / writeSwrSnapshot /
 *      clearSwrCache. These are framework-agnostic and the dashboard cache
 *      in App.js uses them directly, because the dashboard hydrates many
 *      independent React state setters from a single snapshot (a shape the
 *      hook below does not model).
 *   2. High-level useStaleWhileRevalidate hook. Use this for any new
 *      single-value fetch where you just want `data` + a `refetch` callback.
 *
 * Cache shape in localStorage:
 *   { v: 1, ts: <epoch_ms>, data: <serializable_value> }
 *
 * The cache is best-effort. Any localStorage failure (Safari private mode,
 * quota exceeded) silently degrades to a no-op fetch path.
 */

const KEY_PREFIX = "ultradia.swr.";

/**
 * Read a snapshot from localStorage. Returns { data, fresh } where `fresh`
 * indicates whether the snapshot age is within ttlMs. Returns null on miss
 * or any parse/storage error.
 *
 * If ttlMs is 0, every read is considered stale (caller will always refetch
 * after the hydrate).
 */
export function readSwrSnapshot(key, ttlMs) {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 1 || typeof parsed.ts !== "number") return null;
    const fresh = Date.now() - parsed.ts < ttlMs;
    return { data: parsed.data, fresh, ts: parsed.ts };
  } catch {
    return null;
  }
}

/** Write a snapshot to localStorage. Silently swallows quota/private-mode errors. */
export function writeSwrSnapshot(key, data) {
  try {
    localStorage.setItem(KEY_PREFIX + key, JSON.stringify({ v: 1, ts: Date.now(), data }));
    return true;
  } catch {
    return false;
  }
}

/** Drop a single SWR cache entry. Useful on logout or explicit refresh. */
export function clearSwrCache(key) {
  try { localStorage.removeItem(KEY_PREFIX + key); } catch { /* swallow */ }
}

/**
 * useStaleWhileRevalidate(key, fetchFn, ttlMs)
 *
 * On mount:
 *   1. Read snapshot via readSwrSnapshot(key, ttlMs).
 *   2. If snapshot is fresh, return it; DON'T refetch.
 *   3. If snapshot is stale or missing, return what we have (possibly null)
 *      AND fire fetchFn in the background, updating state + writing a new
 *      snapshot on resolution.
 *
 * Returns { data, isFresh, isFetching, error, refetch }.
 */
export function useStaleWhileRevalidate(key, fetchFn, ttlMs = 5 * 60 * 1000) {
  const [state, setState] = useState(() => {
    const snap = readSwrSnapshot(key, ttlMs);
    if (!snap) return { data: null, isFresh: false, isFetching: true, error: null };
    return { data: snap.data, isFresh: snap.fresh, isFetching: !snap.fresh, error: null };
  });

  const fetchFnRef = useRef(fetchFn);
  fetchFnRef.current = fetchFn;
  const mountedRef = useRef(true);

  const doFetch = useCallback(async () => {
    setState((s) => ({ ...s, isFetching: true, error: null }));
    try {
      const data = await fetchFnRef.current();
      if (!mountedRef.current) return;
      writeSwrSnapshot(key, data);
      setState({ data, isFresh: true, isFetching: false, error: null });
    } catch (err) {
      if (!mountedRef.current) return;
      setState((s) => ({ ...s, isFetching: false, error: err }));
    }
  }, [key]);

  useEffect(() => {
    mountedRef.current = true;
    if (state.isFetching && !state.isFresh) doFetch();
    return () => { mountedRef.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { ...state, refetch: doFetch };
}
