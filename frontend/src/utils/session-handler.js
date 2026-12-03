// /app/frontend/src/utils/session-handler.js
/**
 * Session Handler for Upsprint
 * Handles token expiry, auth errors, and session management
 */

import { toast } from '@/lib/toast';

// Check if token is expired (JWT decode)
export const isTokenExpired = (token) => {
  if (!token) return true;
  
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    const exp = payload.exp * 1000; // Convert to milliseconds
    return Date.now() >= exp;
  } catch (e) {
    return true;
  }
};

// Get remaining time until token expires (in minutes)
export const getTokenRemainingTime = (token) => {
  if (!token) return 0;
  
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    const exp = payload.exp * 1000;
    const remaining = exp - Date.now();
    return Math.max(0, Math.floor(remaining / 60000)); // Minutes
  } catch (e) {
    return 0;
  }
};

// Handle session expiry
export const handleSessionExpiry = (navigate) => {
  // Clear token
  localStorage.removeItem('ultradia-token');
  
  // Show toast notification
  toast.error('Session Expired', {
    description: 'Please log in again to continue',
    duration: 5000,
    icon: '🔒'
  });
  
  // Redirect to home/login
  if (navigate) {
    navigate('/');
  } else {
    window.location.href = '/';
  }
};

// Handle 401 errors from API responses
export const handleAuthError = (response, navigate) => {
  if (response.status === 401) {
    handleSessionExpiry(navigate);
    return true;
  }
  return false;
};

// Wrapper for fetch that handles auth errors
export const authenticatedFetch = async (url, options = {}, navigate) => {
  const token = localStorage.getItem('ultradia-token');
  
  // Check if token is expired before making request
  if (isTokenExpired(token)) {
    handleSessionExpiry(navigate);
    throw new Error('Session expired');
  }
  
  // Add auth header
  const headers = {
    ...options.headers,
    'Authorization': `Bearer ${token}`
  };
  
  try {
    const response = await fetch(url, { ...options, headers });
    
    // Handle auth errors
    if (response.status === 401) {
      handleSessionExpiry(navigate);
      throw new Error('Session expired');
    }
    
    return response;
  } catch (error) {
    // Check if it's a network error
    if (error.message === 'Failed to fetch') {
      toast.error('Connection Error', {
        description: 'Please check your internet connection',
        icon: '📡'
      });
    }
    throw error;
  }
};

// Session warning - show warning before expiry
export const startSessionWarning = (token, warningMinutes = 5) => {
  const remaining = getTokenRemainingTime(token);
  
  if (remaining > warningMinutes) {
    // Set timeout to show warning
    const warningTime = (remaining - warningMinutes) * 60 * 1000;
    
    return setTimeout(() => {
      toast.warning('Session Expiring Soon', {
        description: `Your session will expire in ${warningMinutes} minutes. Save your work!`,
        duration: 10000,
        icon: '⏰'
      });
    }, warningTime);
  }
  
  return null;
};

// Create a session context provider (optional, for React context)
export const createSessionChecker = (navigate) => {
  let checkInterval = null;
  
  const start = () => {
    // Check every minute
    checkInterval = setInterval(() => {
      const token = localStorage.getItem('ultradia-token');
      if (isTokenExpired(token)) {
        handleSessionExpiry(navigate);
        stop();
      }
    }, 60000);
  };
  
  const stop = () => {
    if (checkInterval) {
      clearInterval(checkInterval);
      checkInterval = null;
    }
  };
  
  return { start, stop };
};

export default {
  isTokenExpired,
  getTokenRemainingTime,
  handleSessionExpiry,
  handleAuthError,
  authenticatedFetch,
  startSessionWarning,
  createSessionChecker
};
