import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import "./index.css";
import App from "@/App";
import { queryClient } from "@/lib/queryClient";
import { initSentry, SentryErrorBoundary } from "@/sentry";
import { PartnerHostAttribution } from "@/components/PartnerAttribution";
import { CircleAlert } from "lucide-react";

// Initialize Sentry error tracking
initSentry();

// Build marker, changing this value busts the CRA content hash so a republish
// writes fresh /static artifacts instead of reusing a cached (possibly corrupt) deploy layer.
window.__BUILD__ = "2026-07-01.1";

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <SentryErrorBoundary fallback={<ErrorFallback />}>
      <BrowserRouter>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </BrowserRouter>
    </SentryErrorBoundary>
    <PartnerHostAttribution />
  </React.StrictMode>,
);

// Fallback UI when an error is caught
function ErrorFallback() {
  return (
    <div role="alert" style={{
      display: 'flex', 
      flexDirection: 'column', 
      alignItems: 'center', 
      justifyContent: 'center', 
      minHeight: '100vh',
      padding: '20px',
      textAlign: 'center',
       fontFamily: "var(--font-body)",
       backgroundColor: 'var(--bg-primary)',
    }}>
       <CircleAlert size={32} strokeWidth={1.5} aria-hidden="true" style={{ color: 'var(--error)', marginBottom: '16px' }} />
       <h1 style={{ color: 'var(--status-error)', marginBottom: '16px' }}>Something went wrong</h1>
       <p style={{ color: 'var(--text-secondary)', marginBottom: '24px', maxWidth: '400px' }}>
        Please refresh the page and try again.
      </p>
      <button 
        onClick={() => window.location.reload()}
        style={{
           backgroundColor: 'var(--app-action)',
           color: 'var(--app-on-action)',
          border: 'none',
          padding: '12px 24px',
          borderRadius: '50px',
          cursor: 'pointer',
          fontSize: '16px',
          fontWeight: 'bold'
        }}
      >
        Refresh page
      </button>
    </div>
  );
}
