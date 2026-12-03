import { useCallback, useSyncExternalStore } from 'react';

const API = process.env.REACT_APP_BACKEND_URL || '';
let current;

function storeForAccount() {
  const token = localStorage.getItem('ultradia-token') || '';
  if (current?.token === token) return current;
  const store = {
    token, listeners: new Set(), started: false, revision: 0,
    snapshot: { states: {}, loading: Boolean(token), saving: false, error: '' },
  };
  store.emit = (patch) => {
    store.snapshot = { ...store.snapshot, ...patch };
    store.listeners.forEach((listener) => listener());
  };
  store.request = async (method = 'GET', states) => {
    const response = await fetch(`${API}/api/circle-layer/card-preferences`, {
      method, credentials: 'include',
      headers: { Authorization: `Bearer ${token}`, ...(states ? { 'Content-Type': 'application/json' } : {}) },
      ...(states ? { body: JSON.stringify({ states }) } : {}),
    });
    if (!response.ok) throw new Error("Couldn't save your card layout. Try again.");
    return response.json();
  };
  store.load = async () => {
    if (!token || store.snapshot.saving) return;
    const revision = store.revision;
    try {
      const data = await store.request();
      if (revision === store.revision) store.emit({ states: data.states || {}, loading: false, error: '' });
    } catch {
      if (revision === store.revision) store.emit({ loading: false, error: "Couldn't load your card layout. Refresh to try again." });
    }
  };
  store.save = async (states) => {
    if (!token || store.snapshot.loading || store.snapshot.saving) return;
    const previous = store.snapshot.states;
    store.revision += 1;
    store.emit({ states: { ...previous, ...states }, saving: true, error: '' });
    try {
      await store.request('PATCH', states);
      store.emit({ saving: false });
    } catch (error) {
      store.emit({ states: previous, saving: false, error: error.message });
    }
  };
  store.subscribe = (listener) => {
    store.listeners.add(listener);
    if (!store.started) {
      store.started = true;
      store.load();
      store.onFocus = () => { if (!document.hidden) store.load(); };
      window.addEventListener('focus', store.onFocus);
      document.addEventListener('visibilitychange', store.onFocus);
      store.interval = window.setInterval(store.onFocus, 15000);
    }
    return () => {
      store.listeners.delete(listener);
      if (!store.listeners.size) {
        window.clearInterval(store.interval);
        window.removeEventListener('focus', store.onFocus);
        document.removeEventListener('visibilitychange', store.onFocus);
        store.started = false;
      }
    };
  };
  current = store;
  return store;
}

export default function useCardPreferences() {
  const store = storeForAccount();
  const snapshot = useSyncExternalStore(store.subscribe, () => store.snapshot);
  const save = useCallback((states) => store.save(states), [store]);
  return { ...snapshot, save };
}
