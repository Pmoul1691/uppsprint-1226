import React from 'react';
import { useNavigate } from 'react-router-dom';
import Navigation from './Navigation';

const SubscriptionCancel = ({ isDarkMode }) => {
  const navigate = useNavigate();

  return (
    <div className="theme-app-warm min-h-screen bg-[var(--bg-primary)] text-[var(--ink)] flex flex-col font-body">
      <Navigation />
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md text-center">
        {/* Logo */}
        <img src="/upsprint-logo-red-dots.svg" alt="UpSprint.io" className="w-20 h-20 mx-auto mb-8" />

        {/* Cancel Icon */}
        <div className="w-16 h-16 bg-[var(--section-tint)] rounded-full flex items-center justify-center mx-auto mb-6">
          <svg className="w-8 h-8 text-[var(--text-secondary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </div>

        <h1 className="text-2xl font-display font-semibold text-[var(--ink)] mb-2">
          Payment Cancelled
        </h1>
        <p className="text-[var(--text-secondary)] mb-8">
          Your subscription was not processed. No charges were made.
        </p>

        <div className="space-y-3">
          <button
            onClick={() => navigate('/pricing')}
            className="w-full bg-app-action hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)] py-3.5 rounded-full text-sm font-semibold transition-colors"
            data-testid="try-again-btn"
          >
            Try Again
          </button>
          <button
            onClick={() => navigate('/')}
            className="w-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] py-3 rounded-full text-sm font-semibold transition-colors hover:border-app-action"
            data-testid="return-home-btn"
          >
            Return Home
          </button>
        </div>

        <p className="text-sm text-[var(--text-secondary)] mt-8">
          Questions? Contact us at{' '}
          <a href="mailto:support@ultradianpartners.com" className="text-app-action hover:underline">
            support@ultradianpartners.com
          </a>
        </p>
      </div>
      </div>
    </div>
  );
};

export default SubscriptionCancel;
