import { useEffect, useState } from 'react';

// Per-member feature flags from /api/me/features. A member we have never
// heard about starts off until the server answers.
const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const cache = new Map(); // token -> Promise<flags>

export const fetchFeatureFlags = (token) => {
  if (!token) return Promise.resolve({});
  if (!cache.has(token)) {
    const request = fetch(`${API_URL}/api/me/features`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => (response.ok ? response.json() : {}))
      .then((data) => (data && typeof data.features === 'object' && data.features) || {})
      .catch(() => {
        cache.delete(token);
        return {};
      });
    cache.set(token, request);
  }
  return cache.get(token);
};

export const resetFeatureFlagCache = () => cache.clear();

// The server decides every flag (see backend services/feature_flags.py for
// the global kill switch and per-account opt-out). The last answer is
// remembered per member so a reload doesn't flash the old layout first; a
// changed answer from the server always wins on the next response.
const rememberKey = (name, userKey) => `upsprint-flag:${name}:${userKey}`;
const readRemembered = (name, userKey) => {
  if (!userKey) return false;
  try { return localStorage.getItem(rememberKey(name, userKey)) === '1'; } catch (_) { return false; }
};
const remember = (name, userKey, value) => {
  if (!userKey) return;
  try { localStorage.setItem(rememberKey(name, userKey), value ? '1' : '0'); } catch (_) { /* private mode */ }
};

export function useFeatureFlag(name, userKey = '') {
  const [enabled, setEnabled] = useState(() => readRemembered(name, userKey));
  useEffect(() => {
    let cancelled = false;
    const token = typeof window !== 'undefined' ? localStorage.getItem('ultradia-token') : null;
    setEnabled(readRemembered(name, userKey));
    fetchFeatureFlags(token).then((flags) => {
      if (cancelled) return;
      // An empty answer means the request failed: keep what we had.
      if (!flags || !Object.prototype.hasOwnProperty.call(flags, name)) return;
      const value = flags[name] === true;
      remember(name, userKey, value);
      setEnabled(value);
    });
    return () => { cancelled = true; };
  }, [name, userKey]);
  return enabled;
}

export const ONE_SCREEN_TODAY = 'one_screen_today';
export const MEET_ROOM_LAYOUT = 'meet_room_layout';

// Restricted previews never trust remembered answers or the ordinary flag
// promise cache. New mounts/account changes wait for a fresh server decision.
export function usePreviewFeatureFlag(name, userKey = '') {
  const token = typeof window === 'undefined' ? null : localStorage.getItem('ultradia-token');
  const [decision, setDecision] = useState(null);
  useEffect(() => {
    let cancelled = false;
    let controller;
    let timeout;
    let requestNumber = 0;
    setDecision(null);
    const refresh = async () => {
      const currentRequest = ++requestNumber;
      controller?.abort();
      clearTimeout(timeout);
      controller = new AbortController();
      if (!token) return;
      let expired = false;
      timeout = setTimeout(() => {
        expired = true;
        controller.abort();
        if (!cancelled && currentRequest === requestNumber) setDecision(null);
      }, 5000);
      try {
        const response = await fetch(`${API_URL}/api/me/features`, {
          headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
          cache: 'no-store',
        });
        const data = response.ok ? await response.json() : {};
        if (!cancelled && !expired && currentRequest === requestNumber) {
          setDecision({ name, userKey, token, enabled: data?.features?.[name] === true });
        }
      } catch (_) {
        if (!cancelled && currentRequest === requestNumber) setDecision(null);
      } finally {
        if (currentRequest === requestNumber) clearTimeout(timeout);
      }
    };
    refresh();
    const onVisibility = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    const interval = setInterval(refresh, 60000);
    return () => {
      cancelled = true;
      controller?.abort();
      clearTimeout(timeout);
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [name, userKey, token]);
  return Boolean(token && decision?.token === token && decision?.name === name
    && decision?.userKey === userKey && decision?.enabled);
}

// Today's timer card remembers the last Sprint length the member picked.
export const SPRINT_LENGTHS = [30, 45, 60, 75];
const lengthKey = (userId) => `upsprint-sprint-length:${userId || 'anon'}`;
export const readSprintLength = (userId) => {
  try {
    const value = Number(localStorage.getItem(lengthKey(userId)));
    return SPRINT_LENGTHS.includes(value) ? value : 75;
  } catch (_) {
    return 75;
  }
};
export const saveSprintLength = (userId, minutes) => {
  try { localStorage.setItem(lengthKey(userId), String(minutes)); } catch (_) { /* private mode */ }
};

// A request from elsewhere in the app ("start a Sprint on this") lands in the
// Today timer instead of opening a guide. Stored briefly so it survives the
// tab switch that mounts Today.
export const TODAY_LOAD_EVENT = 'upsprint:today-load';
const TODAY_LOAD_KEY = 'upsprint-today-load';
export const requestTodayLoad = (task) => {
  const payload = {
    id: task && typeof task === 'object' && task.id ? String(task.id) : null,
    title: typeof task === 'string' ? task : String(task?.title || ''),
    ts: Date.now(),
  };
  try { sessionStorage.setItem(TODAY_LOAD_KEY, JSON.stringify(payload)); } catch (_) { /* noop */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(TODAY_LOAD_EVENT, { detail: payload }));
};
export const takeTodayLoad = () => {
  try {
    const raw = sessionStorage.getItem(TODAY_LOAD_KEY);
    sessionStorage.removeItem(TODAY_LOAD_KEY);
    const payload = raw ? JSON.parse(raw) : null;
    return payload && Date.now() - Number(payload.ts || 0) < 60000 ? payload : null;
  } catch (_) {
    return null;
  }
};
