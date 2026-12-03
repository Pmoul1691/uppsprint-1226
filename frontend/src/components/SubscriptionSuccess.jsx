import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Navigation from './Navigation';
import analytics from '@/utils/analytics';
import { BrandText } from './Logo';

const SubscriptionSuccess = ({ user, onLogin, isDarkMode }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState('checking');
  const [paymentData, setPaymentData] = useState(null);
  const [error, setError] = useState(null);
  const [isGuest, setIsGuest] = useState(false);
  const hasFiredConversionRef = useRef(false);
  
  // Guest registration form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [registering, setRegistering] = useState(false);
  const [regError, setRegError] = useState('');
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const sessionId = searchParams.get('session_id');

  useEffect(() => {
    if (!sessionId) {
      setError('No session ID found');
      setStatus('error');
      return;
    }

    const pollPaymentStatus = async (attempts = 0) => {
      const maxAttempts = 10;
      const pollInterval = 2000;

      if (attempts >= maxAttempts) {
        setError('Payment verification timed out. Please contact support if charged.');
        setStatus('timeout');
        return;
      }

      try {
        const token = localStorage.getItem('ultradia-token');
        const headers = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch(`${API_URL}/api/subscription/status/${sessionId}`, {
          headers,
          credentials: 'include'
        });

        if (!response.ok) {
          throw new Error('Failed to check payment status');
        }

        const data = await response.json();
        setPaymentData(data);
        setIsGuest(data.is_guest);
        if (data.email) setEmail(data.email);

        if (data.payment_status === 'paid' || data.payment_status === 'completed' || data.trial_active) {
          // Refresh user state with the latest subscription info before continuing.
          try {
            const refreshToken = localStorage.getItem('ultradia-token');
            if (refreshToken) {
              const meRes = await fetch(`${API_URL}/api/auth/me`, {
                headers: { Authorization: `Bearer ${refreshToken}` },
              });
              if (meRes.ok) {
                const fresh = await meRes.json();
                fresh.token = refreshToken;
                if (onLogin) onLogin(fresh);
              }
            }
          } catch {
            // best-effort refresh, ignore failure
          }
          // Fire GA4 purchase conversion exactly once.
          if (!hasFiredConversionRef.current) {
            hasFiredConversionRef.current = true;
            const PRICE_MAP = { pro: { monthly: 29, annual: 265 }, student: { monthly: 10, annual: 96 } };
            const conversionValue = (PRICE_MAP[data.tier] || {})[data.billing_period] || 29;
            analytics.subscriptionStarted({
              plan: data.tier || 'pro',
              billing_period: data.billing_period || 'monthly',
              price: conversionValue,
              mrr: data.billing_period === 'annual' ? Math.round(conversionValue / 12) : conversionValue,
              transaction_id: sessionId,
            });
          }
          setStatus('success');
          return;
        } else if (data.status === 'expired') {
          setError('Payment session expired. Please try again.');
          setStatus('expired');
          return;
        }

        // Continue polling
        setStatus('processing');
        setTimeout(() => pollPaymentStatus(attempts + 1), pollInterval);
      } catch (err) {
        console.error('Error checking payment status:', err);
        if (attempts < maxAttempts - 1) {
          setTimeout(() => pollPaymentStatus(attempts + 1), pollInterval);
        } else {
          setError('Error verifying payment. Please contact support.');
          setStatus('error');
        }
      }
    };

    pollPaymentStatus();
  }, [sessionId, API_URL]);

  const handleGuestRegistration = async (e) => {
    e.preventDefault();
    setRegError('');
    setRegistering(true);

    try {
      const response = await fetch(`${API_URL}/api/subscription/complete-registration`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: sessionId,
          email,
          password,
          name
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || 'Registration failed');
      }

      // Store token and login
      localStorage.setItem('ultradia-token', data.token);
      if (onLogin) {
        onLogin(data);
      }
      
      // Redirect to dashboard
      navigate('/app');
    } catch (err) {
      setRegError(err.message);
    } finally {
      setRegistering(false);
    }
  };

  const getTierLabel = (tier) => {
    if (tier === 'pro') return 'Pro';
    if (tier === 'coaching') return 'Coaching';
    return tier;
  };

  const getBillingLabel = (period) => {
    return period === 'annual' ? 'Annual' : 'Monthly';
  };

  return (
    <div className="theme-app-warm min-h-screen bg-[var(--bg-primary)] text-[var(--ink)] flex flex-col font-body">
      <Navigation />
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md text-center">
        {/* Logo */}
        <img src="/upsprint-logo-red-dots.svg" alt="UpSprint.io" className="w-20 h-20 mx-auto mb-8" />

        {status === 'checking' || status === 'processing' ? (
          <>
            <div className="w-16 h-16 border-4 border-app-action border-t-transparent rounded-full animate-spin mx-auto mb-6" />
            <h1 className="text-2xl font-display font-semibold text-[var(--ink)] mb-2">
              {status === 'checking' ? 'Verifying Payment...' : 'Processing...'}
            </h1>
            <p className="text-[var(--text-secondary)]">
              Please wait while we confirm your subscription.
            </p>
          </>
        ) : status === 'success' && isGuest ? (
          // Guest registration form
          <>
            <div className="w-16 h-16 bg-[var(--status-success)] rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h1 className="text-2xl font-display font-semibold text-[var(--ink)] mb-2">
              Payment Successful!
            </h1>
            <p className="text-[var(--text-secondary)] mb-6">
              Your {getTierLabel(paymentData?.tier)} ({getBillingLabel(paymentData?.billing_period)}) subscription is confirmed.
              <br />Complete your account to get started.
            </p>
            
            <form onSubmit={handleGuestRegistration} className="space-y-4 text-left">
              <div>
                 <label className="block text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-2">Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-4 py-3 rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] text-sm focus:outline-none focus:border-app-action focus:ring-4 focus:ring-[var(--accent-dim)] transition-colors"
                  placeholder="Your name"
                  required
                  data-testid="guest-name-input"
                />
              </div>
              
              <div>
                 <label className="block text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-2">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-3 rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] text-sm focus:outline-none focus:border-app-action focus:ring-4 focus:ring-[var(--accent-dim)] transition-colors"
                  placeholder="you@example.com"
                  required
                  data-testid="guest-email-input"
                />
              </div>

              <div>
                 <label className="block text-xs uppercase tracking-wider text-[var(--text-secondary)] mb-2">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] text-sm focus:outline-none focus:border-app-action focus:ring-4 focus:ring-[var(--accent-dim)] transition-colors"
                  placeholder="Create a password (min 6 characters)"
                  required
                  minLength={6}
                  data-testid="guest-password-input"
                />
              </div>

              {regError && (
                <div className="p-3 rounded-lg bg-red-50 text-red-600 text-sm text-center">
                  {regError}
                </div>
              )}

              <button
                type="submit"
                disabled={registering}
                className="w-full bg-app-action hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)] py-3.5 rounded-full text-sm font-semibold transition-colors disabled:opacity-50"
                data-testid="complete-registration-btn"
              >
                {registering ? 'Creating Account...' : 'Complete Registration'}
              </button>
            </form>
          </>
        ) : status === 'success' ? (
          // Already logged in user
          <>
            <div className="w-16 h-16 bg-[var(--status-success)] rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h1 className="text-2xl font-display font-semibold text-[var(--ink)] mb-2">
              {paymentData?.trial_active ? 'Your free trial is active.' : `Welcome to ${getTierLabel(paymentData?.tier)}!`}
            </h1>
            <p className="text-[var(--text-secondary)] mb-8">
              {paymentData?.trial_active
                ? `7 days free. Then $${paymentData?.billing_period === 'annual' ? '265/year' : '29/month'}. Cancel any time inside the app.`
                : <BrandText>{`Your ${getBillingLabel(paymentData?.billing_period)} subscription is now active. Thank you for joining UpSprint.io!`}</BrandText>}
            </p>
            <button
              onClick={() => navigate('/app')}
              className="w-full bg-app-action hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)] py-3.5 rounded-full text-sm font-semibold transition-colors"
              data-testid="go-to-dashboard-btn"
            >
              {paymentData?.trial_active ? 'Start your first sprint' : 'Go to Dashboard'}
            </button>
          </>
        ) : (
          <>
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-8 h-8 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </div>
            <h1 className="text-2xl font-display font-semibold text-[var(--ink)] mb-2">
              {status === 'timeout' ? 'Verification Timeout' : 'Something Went Wrong'}
            </h1>
            <p className="text-[var(--text-secondary)] mb-8">
              {error || 'An unexpected error occurred.'}
            </p>
            <div className="space-y-3">
              <button
                onClick={() => navigate('/')}
                className="w-full bg-app-action hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)] py-3 rounded-full text-sm font-semibold transition-colors"
              >
                Return Home
              </button>
              <button
                onClick={() => window.location.reload()}
                className="w-full border border-app-action text-app-action py-3 rounded-full text-sm font-semibold transition-colors hover:bg-[var(--accent-dim)]"
              >
                Try Again
              </button>
            </div>
          </>
        )}
      </div>
      </div>
    </div>
  );
};

export default SubscriptionSuccess;
