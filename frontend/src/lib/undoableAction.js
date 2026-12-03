// 2-click rule: destructive actions run after a short undo window instead of
// asking for a confirmation pop-up. The action runs when the window ends, or
// right away if the page is closed first, so a navigation never loses it.
//
// Usage:
//   if (!(await deferWithUndo('Commitment deleted'))) return; // undone
//   await actuallyDelete();
//
// The undo toast uses toast.warning so Do Not Disturb never hides it.
import { toast } from './toast';

export const UNDO_WINDOW_MS = 6000;

export function deferWithUndo(message, { delayMs = UNDO_WINDOW_MS, undoLabel = 'Undo' } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let toastId = null;
    let timer = null;
    const onHide = () => finish(true);
    function finish(proceed) {
      if (settled) return;
      settled = true;
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('pagehide', onHide);
      if (toastId !== null) toast.dismiss(toastId);
      resolve(proceed);
    }
    window.addEventListener('pagehide', onHide);
    timer = window.setTimeout(() => finish(true), delayMs);
    toastId = toast.warning(message, {
      duration: delayMs,
      action: { label: undoLabel, onClick: () => finish(false) },
    });
  });
}
