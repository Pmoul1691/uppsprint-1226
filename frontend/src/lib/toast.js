// Do-Not-Disturb-aware wrapper around sonner's toast.
//
// While DND is on (see lib/dnd.js), informational toasts, toast(),
// toast.success, toast.info, toast.message, are suppressed. Actionable
// feedback still gets through: toast.error, toast.warning, toast.loading,
// toast.promise, plus dismiss/custom and every other sonner method, which
// pass through untouched via Object.assign.
//
// Suppressed calls return a dummy id (not undefined) because callers feed the
// return value to toast.dismiss(id) or use it for loading→success updates.

import { toast as sonnerToast } from 'sonner';
import { isDndActive } from './dnd';

const SUPPRESSED_TOAST_ID = -1;

const gated = (fn) => (...args) =>
  isDndActive() ? SUPPRESSED_TOAST_ID : fn(...args);

const toast = Object.assign(
  gated((...args) => sonnerToast(...args)),
  sonnerToast,
  {
    success: gated(sonnerToast.success),
    info: gated(sonnerToast.info),
    message: gated(sonnerToast.message),
  }
);

export { toast };
