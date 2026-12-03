import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BrandText } from '../Logo';

const CoachLogin = ({ onCoachLogin }) => {
  const [searchParams] = useSearchParams();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const API_URL = process.env.REACT_APP_BACKEND_URL;

  // After the regular Google sign-in, AuthCallback stores the app token and
  // returns here (via ultradia-post-auth-redirect). Exchange that server-issued
  // token for a coach token; the backend checks the account itself.
  useEffect(() => {
    let appToken = null;
    let pending = false;
    try {
      appToken = localStorage.getItem('ultradia-token');
      pending = localStorage.getItem('ultradia-coach-login-pending') === '1';
      localStorage.removeItem('ultradia-coach-login-pending');
    } catch (e) { /* ignore */ }
    if (appToken) {
      exchangeForCoachToken(appToken, pending);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const exchangeForCoachToken = async (appToken, showErrors) => {
    setLoading(true);
    setError('');

    try {
      const response = await fetch(`${API_URL}/api/coach/auth/google`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${appToken}`,
        },
        body: JSON.stringify({})
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || 'Coach authentication failed');
      }

      // Store coach token
      localStorage.setItem('ultradia-coach-token', data.token);
      onCoachLogin(data.coach);
    } catch (err) {
      // A signed-in non-coach just visiting this page shouldn't see an error
      // until they actually try to sign in.
      if (showErrors) setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = () => {
    const API_URL = process.env.REACT_APP_BACKEND_URL;
    try {
      localStorage.setItem('ultradia-post-auth-redirect', '/coach/login');
      localStorage.setItem('ultradia-coach-login-pending', '1');
    } catch (e) { /* ignore */ }
    const currentUrl = window.location.origin + '/coach/login';
    window.location.href = `${API_URL}/api/oauth/start/google?final_destination=${encodeURIComponent(currentUrl)}`;
  };

  return (
    <div className="min-h-screen bg-[#202124] flex flex-col items-center justify-center px-6">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-10">
          <div className="w-20 h-20 mx-auto mb-6 bg-[var(--app-action)] rounded-2xl flex items-center justify-center">
            <svg className="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </div>
          <h1 className="text-2xl font-light text-white mb-2">
            Coach Portal
          </h1>
          <p className="text-sm text-neutral-400">
            <span className="text-[var(--app-action)]">Ultradian</span> Partners
          </p>
        </div>

        {/* Restricted Access Notice */}
        <div className="mb-8 p-4 rounded-xl bg-[var(--app-action-dim)] border border-[var(--app-action)]">
          <p className="text-sm text-[var(--app-action)] text-center">
            Access restricted to <strong>@ultradianpartners.com</strong> email addresses
          </p>
        </div>

        {/* Error Display */}
        {error && (
          <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-sm text-center">
            {error}
          </div>
        )}

        {/* Loading State */}
        {loading ? (
          <div className="text-center py-8">
            <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-[var(--app-action)] mx-auto mb-4"></div>
            <p className="text-neutral-400">Authenticating...</p>
          </div>
        ) : (
          <>
            {/* Google Login Button */}
            <button
              onClick={handleGoogleLogin}
              className="w-full flex items-center justify-center gap-3 py-3.5 px-4 rounded-full bg-white text-neutral-900 font-medium text-sm hover:bg-gray-100 transition-colors"
              data-testid="coach-google-login"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#0F9D58" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#F9AB00" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
              </svg>
              Sign in with Google
            </button>

            {/* Back to main site */}
            <div className="text-center mt-8">
              <a 
                href="/"
                className="text-sm text-neutral-400 hover:text-[var(--app-action)] transition-colors"
              >
                <BrandText>← Back to UpSprint.io</BrandText>
              </a>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default CoachLogin;
