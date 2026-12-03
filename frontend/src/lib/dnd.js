// Module-level Do Not Disturb flag.
//
// AppShell owns the React state (hydrated from the user's profile and
// persisted via PUT /api/profile/me) and mirrors it here so non-React code
// paths, the sonner toast wrapper (lib/toast.js) and TimerContext's browser
// notifications, can check DND without threading a context through the tree.
// CSR-only app, so a module singleton is safe. Changes are also announced as a
// window event so React surfaces (the Today prompt queue) can follow along.

export const DND_CHANGED_EVENT = 'upsprint:dnd-changed';

let dndActive = false;

export function setDndActive(value) {
  const next = !!value;
  if (next === dndActive) return;
  dndActive = next;
  try {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(DND_CHANGED_EVENT, { detail: { active: next } }));
  } catch (_) { /* events are best effort */ }
}

export function isDndActive() {
  return dndActive;
}
