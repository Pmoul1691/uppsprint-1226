// /app/frontend/src/utils/toast-helpers.js
/**
 * Toast Helper Functions for Upsprint
 * Provides consistent toast notifications across the app
 */

import { toast } from '@/lib/toast';

// Success toasts
export const showSuccess = (message, description) => {
  toast.success(message, { description });
};

export const showTaskCompleted = (taskTitle) => {
  toast.success('Task completed!', {
    description: taskTitle ? `"${taskTitle}" marked as done` : 'Great work!',
    icon: '✅'
  });
};

export const showSprintCompleted = (minutes) => {
  toast.success('Sprint complete!', {
    description: `You focused for ${minutes} minutes. Time for a break!`,
    icon: '🎉'
  });
};

export const showCircleCreated = (circleName) => {
  toast.success('Circle created!', {
    description: circleName ? `"${circleName}" is ready for members` : 'Your new circle is ready',
    icon: '🔵'
  });
};

export const showCircleJoined = (circleName) => {
  toast.success('Welcome to the circle!', {
    description: circleName ? `You've joined "${circleName}"` : 'You\'ve joined the circle',
    icon: '🎉'
  });
};

export const showJoinRequestSent = (circleName) => {
  toast.success('Request sent!', {
    description: circleName ? `Your request to join "${circleName}" is pending` : 'Your join request is pending',
    icon: '📨'
  });
};

export const showSaved = (what) => {
  toast.success('Saved!', {
    description: what ? `${what} has been saved` : 'Your changes have been saved'
  });
};

export const showCopied = (what) => {
  toast.success('Copied!', {
    description: what ? `${what} copied to clipboard` : 'Copied to clipboard',
    icon: '📋'
  });
};

// Error toasts
export const showError = (message, description) => {
  toast.error(message || 'Something went wrong', {
    description: description || 'Please try again',
    icon: '❌'
  });
};

export const showNetworkError = () => {
  toast.error('Connection error', {
    description: 'Please check your internet connection and try again',
    icon: '📡'
  });
};

export const showAuthError = () => {
  toast.error('Session expired', {
    description: 'Please log in again to continue',
    icon: '🔒'
  });
};

export const showValidationError = (field) => {
  toast.error('Invalid input', {
    description: field ? `Please check the ${field} field` : 'Please check your input',
    icon: '⚠️'
  });
};

// Info toasts
export const showInfo = (message, description) => {
  toast.info(message, { description });
};

export const showLoading = (message) => {
  return toast.loading(message || 'Loading...');
};

export const dismissToast = (toastId) => {
  toast.dismiss(toastId);
};

// Warning toasts
export const showWarning = (message, description) => {
  toast.warning(message, { description, icon: '⚠️' });
};

// Promise-based toast for async operations
export const showPromise = (promise, { loading, success, error }) => {
  return toast.promise(promise, {
    loading: loading || 'Loading...',
    success: success || 'Done!',
    error: error || 'Something went wrong'
  });
};

// Custom action toast
export const showActionToast = (message, actionLabel, onAction) => {
  toast(message, {
    action: {
      label: actionLabel,
      onClick: onAction
    }
  });
};

export default {
  showSuccess,
  showError,
  showInfo,
  showWarning,
  showLoading,
  dismissToast,
  showPromise,
  showTaskCompleted,
  showSprintCompleted,
  showCircleCreated,
  showCircleJoined,
  showJoinRequestSent,
  showSaved,
  showCopied,
  showNetworkError,
  showAuthError,
  showValidationError,
  showActionToast
};
