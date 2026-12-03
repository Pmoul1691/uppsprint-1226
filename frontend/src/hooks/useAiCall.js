import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * useAiCall, shared reliability wrapper for every AI-backed call in the app
 * (Coach, Sprint Plans, and any future AI surface).
 *
 * Contract (three states, honest by design):
 *  - working:  data is present, no request in flight.
 *  - loading:  request in flight; `elapsed` ticks every second so the UI can
 *              show progressive messages; after `timeoutMs` (default 15s)
 *              `slow` flips true so the UI offers an escape hatch (the request
 *              itself is NOT aborted, a late success still lands).
 *  - failed:   `error` is set, `retry()` re-runs the last call, and
 *              `lastGood` still holds the last successful result so the UI can
 *              keep showing known-good content instead of a blank screen.
 */
export function useAiCall({ timeoutMs = 15000 } = {}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [lastGood, setLastGood] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const lastFnRef = useRef(null);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  // StrictMode runs setup → cleanup → setup on mount: re-arm the ref in setup,
  // or every request after the double-invoke resolves into the void.
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // 1s tick while loading, for progressive messages + the slow flag.
  useEffect(() => {
    if (!loading) { setElapsed(0); return undefined; }
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [loading]);

  const run = useCallback(async (fn) => {
    lastFnRef.current = fn;
    const seq = ++seqRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fn();
      if (!mountedRef.current || seq !== seqRef.current) return result;
      setData(result);
      setLastGood(result);
      return result;
    } catch (e) {
      if (mountedRef.current && seq === seqRef.current) {
        setError(e?.message || 'Something went wrong.');
      }
      return null;
    } finally {
      if (mountedRef.current && seq === seqRef.current) setLoading(false);
    }
  }, []);

  const retry = useCallback(() => {
    if (lastFnRef.current) return run(lastFnRef.current);
    return null;
  }, [run]);

  const reset = useCallback(() => {
    seqRef.current += 1;
    setLoading(false);
    setError(null);
    setData(null);
  }, []);

  return {
    run,
    retry,
    reset,
    loading,
    error,
    data,
    lastGood,
    elapsed,
    slow: loading && elapsed * 1000 >= timeoutMs,
  };
}

export default useAiCall;
