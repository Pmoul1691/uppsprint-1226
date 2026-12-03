import * as Sentry from "@sentry/react";

// Initialize Sentry for error tracking
export const initSentry = () => {
  // Only initialize in production or when DSN is available
  const dsn = process.env.REACT_APP_SENTRY_DSN;
  
  if (!dsn) {
    console.log("Sentry DSN not configured - error tracking disabled");
    return;
  }

  Sentry.init({
    dsn: dsn,
    
    // Environment detection
    environment: window.location.hostname.includes("localhost") ? "development" : "production",
    
    // Performance monitoring
    tracesSampleRate: 0.2, // 20% of transactions for performance monitoring
    
    // Session replay for debugging (only in production)
    replaysSessionSampleRate: 0.1, // 10% of sessions
    replaysOnErrorSampleRate: 1.0, // 100% of sessions with errors
    
    // Filter out noisy errors
    ignoreErrors: [
      // Browser extensions
      "top.GLOBALS",
      "originalCreateNotification",
      "canvas.contentDocument",
      "MyApp_RemoveAllHighlights",
      "http://tt.telekomrouterstat.tr/telekomstat",
      // Facebook blocked
      "fb_xd_fragment",
      // Common non-actionable errors
      "ResizeObserver loop",
      "ResizeObserver loop completed with undelivered notifications",
      "Non-Error promise rejection captured",
      // Network errors (user's connection issues)
      "Network request failed",
      "Failed to fetch",
      "Load failed",
      "NetworkError",
    ],
    
    // Don't send errors from these URLs
    denyUrls: [
      // Chrome extensions
      /extensions\//i,
      /^chrome:\/\//i,
      /^chrome-extension:\/\//i,
      // Firefox extensions
      /^moz-extension:\/\//i,
      // Safari extensions
      /^safari-extension:\/\//i,
    ],
    
    // Before sending, sanitize sensitive data
    beforeSend(event) {
      // Remove any potential PII from error messages
      if (event.exception?.values) {
        event.exception.values.forEach((exception) => {
          if (exception.value) {
            // Redact email addresses
            exception.value = exception.value.replace(
              /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
              "[EMAIL_REDACTED]"
            );
            // Redact JWT tokens
            exception.value = exception.value.replace(
              /eyJ[a-zA-Z0-9_-]*\.eyJ[a-zA-Z0-9_-]*\.[a-zA-Z0-9_-]*/g,
              "[TOKEN_REDACTED]"
            );
          }
        });
      }
      return event;
    },
  });

  console.log("Sentry initialized for error tracking");
};

// Export Sentry for use in components
export { Sentry };

// Error boundary wrapper component
export const SentryErrorBoundary = Sentry.ErrorBoundary;

// Capture custom errors
export const captureError = (error, context = {}) => {
  Sentry.captureException(error, {
    extra: context,
  });
};

// Capture custom messages/events
export const captureMessage = (message, level = "info", context = {}) => {
  Sentry.captureMessage(message, {
    level,
    extra: context,
  });
};

// Set user context for better error tracking
export const setUserContext = (user) => {
  if (user) {
    Sentry.setUser({
      id: user.user_id,
      email: user.email,
      username: user.name,
    });
  } else {
    Sentry.setUser(null);
  }
};

// Add breadcrumb for debugging
export const addBreadcrumb = (message, category = "app", data = {}) => {
  Sentry.addBreadcrumb({
    message,
    category,
    data,
    level: "info",
  });
};
