import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

const API = process.env.REACT_APP_BACKEND_URL;

const SHEERID_CSS = 'https://cdn.jsdelivr.net/npm/@sheerid/jslib@2/sheerid-install.css';
const SHEERID_JS = 'https://cdn.jsdelivr.net/npm/@sheerid/jslib@2/sheerid-install.js';

/**
 * Loads the SheerID JS library (ESM from CDN) and resolves with the global
 * `sheerId` object. CRA/webpack would mangle a bare `import()` of a CDN URL, so
 * we inject a real <script type="module"> that assigns the lib to window.
 */
function loadSheerId() {
  return new Promise((resolve, reject) => {
    if (window.sheerId) return resolve(window.sheerId);

    if (!document.querySelector('link[data-sheerid]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = SHEERID_CSS;
      link.crossOrigin = 'anonymous';
      link.setAttribute('data-sheerid', '1');
      document.head.appendChild(link);
    }

    if (!document.querySelector('script[data-sheerid]')) {
      const s = document.createElement('script');
      s.type = 'module';
      s.setAttribute('data-sheerid', '1');
      s.textContent =
        `import sheerId from "${SHEERID_JS}"; window.sheerId = sheerId; ` +
        `window.dispatchEvent(new Event("sheerid-ready"));`;
      document.head.appendChild(s);
    }

    const start = Date.now();
    const poll = setInterval(() => {
      if (window.sheerId) {
        clearInterval(poll);
        resolve(window.sheerId);
      } else if (Date.now() - start > 15000) {
        clearInterval(poll);
        reject(new Error('The verification library took too long to load. Refresh and try again.'));
      }
    }, 100);
  });
}

/**
 * StudentVerificationPage, third-party (SheerID) student verification.
 *
 * - Unconfigured (no SheerID creds, e.g. dev): graceful "coming soon" state.
 * - Configured + not verified: renders the SheerID inline iframe; on success we
 *   POST the verificationId to /confirm, which re-checks it server-side.
 * - Verified: success state with links to the student plan + back to the app.
 */
export default function StudentVerificationPage({ user, setUser }) {
  const navigate = useNavigate();
  const iframeRef = useRef(null);
  const formRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [justVerified, setJustVerified] = useState(false);

  const token = (() => {
    try { return localStorage.getItem('ultradia-token'); } catch { return null; }
  })();

  useEffect(() => {
    if (!token && !user) navigate('/auth');
  }, [token, user, navigate]);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(`${API}/api/student-verification/status`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setStatus(await res.json());
    } catch (e) {
      setError('Could not load verification status. Refresh and try again.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { fetchStatus(); }, [fetchStatus]);

  const handleSuccess = useCallback(
    async (verificationResponse) => {
      const verificationId =
        verificationResponse?.verificationId ||
        verificationResponse?.verification?.id ||
        verificationResponse?.id;
      if (!verificationId) {
        setError('Verification finished but no reference was returned. Contact support@upsprint.io.');
        return;
      }
      setConfirming(true);
      setError('');
      try {
        const res = await fetch(`${API}/api/student-verification/confirm`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ verification_id: verificationId }),
        });
        let data = {};
        try { data = await res.json(); } catch { data = {}; }
        if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
        setJustVerified(true);
        await fetchStatus();
        // Refresh the app-wide user so /pick-plan immediately sees student_verified.
        if (typeof setUser === 'function') {
          try {
            const meRes = await fetch(`${API}/api/auth/me`, {
              headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            });
            if (meRes.ok) setUser(await meRes.json());
          } catch { /* non-fatal */ }
        }
      } catch (e) {
        setError(e.message || 'Could not confirm your verification.');
      } finally {
        setConfirming(false);
      }
    },
    [token, fetchStatus, setUser]
  );

  // Mount the SheerID inline iframe once we know we're configured + unverified.
  useEffect(() => {
    if (!status || !status.configured || status.verified || justVerified) return;
    let cancelled = false;
    let unsubscribe = null;

    (async () => {
      try {
        const sheerId = await loadSheerId();
        if (cancelled || !iframeRef.current) return;
        const programUrl = `https://services.sheerid.com/verify/${status.program_id}/`;
        const form = sheerId.loadInlineIframe(iframeRef.current, programUrl);
        formRef.current = form;
        if (user?.email && typeof form.setViewModel === 'function') {
          try { form.setViewModel({ email: user.email }); } catch { /* non-fatal */ }
        }
        if (typeof form.on === 'function') {
          unsubscribe = form.on('ON_VERIFICATION_SUCCESS', handleSuccess);
        }
      } catch (e) {
        if (!cancelled) setError(e.message || 'Could not load the verification form.');
      }
    })();

    return () => {
      cancelled = true;
      if (typeof unsubscribe === 'function') {
        try { unsubscribe(); } catch { /* ignore */ }
      }
    };
  }, [status, justVerified, user, handleSuccess]);

  const verified = status?.verified || justVerified;

  return (
    <div className="theme-app-warm min-h-screen bg-[var(--bg-primary)] px-6 py-16 font-body text-[var(--ink)]" data-testid="verify-student-page">
      <div className="max-w-2xl mx-auto">
        <div className="text-center mb-10">
          <img
            src="/upsprint-logo-red-dots.svg"
            alt="UpSprint.io"
            onClick={() => navigate('/')}
            className="w-12 h-12 mx-auto mb-6 cursor-pointer hover:opacity-80 transition-opacity"
            data-testid="verify-student-logo-home"
          />
          <p className="text-[11px] font-body uppercase tracking-[0.25em] text-app-action mb-3">
            Student verification
          </p>
          <h1 className="text-3xl md:text-4xl font-display font-semibold text-[var(--ink)] tracking-tight leading-tight mb-3">
            {verified ? "You're a verified student." : 'Verify you’re a student.'}
          </h1>
          <p className="text-base md:text-lg text-[var(--text-secondary)] max-w-lg mx-auto leading-relaxed">
            {verified
              ? 'Study Hall and the $10/mo student plan are open to you now. Verification stays valid for a year.'
              : 'Verification is handled by our partner SheerID. We only ever store the result. Your documents stay with SheerID.'}
          </p>
        </div>

        {error && (
          <div className="mb-6 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700" data-testid="verify-student-error">
            {error}
          </div>
        )}

        {loading && (
          <div className="h-40 rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] animate-pulse" data-testid="verify-student-loading" />
        )}

        {!loading && verified && (
          <div className="bg-[var(--surface)] border border-[var(--border-light)] rounded-2xl p-8 text-center" data-testid="verify-student-success">
            <div className="w-12 h-12 rounded-full bg-[var(--g-green-tile)] text-[var(--status-success)] flex items-center justify-center mx-auto mb-5 text-2xl">✓</div>
            <p className="text-[var(--ink)] font-semibold mb-2">Verification complete</p>
            <p className="text-sm text-[var(--text-secondary)] mb-6">You can now join Study Hall and subscribe at the student price.</p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                onClick={() => navigate('/pick-plan')}
                data-testid="verify-student-to-plan"
                className="inline-flex items-center justify-center rounded-full bg-app-action text-[var(--app-on-action)] px-6 py-3 font-semibold text-sm hover:bg-[var(--app-action-hover)] transition-colors"
              >
                Get the $10/mo student plan
              </button>
              <button
                onClick={() => navigate('/home')}
                data-testid="verify-student-to-app"
                className="inline-flex items-center justify-center rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] px-6 py-3 font-semibold text-sm hover:bg-[var(--section-tint)] transition-colors"
              >
                Back to the app
              </button>
            </div>
          </div>
        )}

        {!loading && !verified && status && !status.configured && (
          <div className="bg-[var(--surface)] border border-[var(--border-light)] rounded-2xl p-8 text-center" data-testid="verify-student-coming-soon">
            <p className="text-[var(--ink)] font-semibold mb-2">Student verification is coming soon.</p>
            <p className="text-sm text-[var(--text-secondary)] mb-6 max-w-md mx-auto">
              We’re finishing the setup with our verification partner. Check back shortly. Once it’s live you’ll be able to verify here and get the student plan and Study Hall.
            </p>
            <button
              onClick={() => navigate('/home')}
              data-testid="verify-student-coming-soon-back"
              className="inline-flex items-center justify-center rounded-full border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] px-6 py-3 font-semibold text-sm hover:bg-[var(--section-tint)] transition-colors"
            >
              Back to the app
            </button>
          </div>
        )}

        {!loading && !verified && status && status.configured && (
          <div data-testid="verify-student-form-wrap">
            {confirming && (
              <div className="mb-4 px-4 py-3 rounded-lg bg-[var(--accent-dim)] border border-app-action/20 text-sm text-app-action" data-testid="verify-student-confirming">
                Confirming your verification…
              </div>
            )}
            <div
              ref={iframeRef}
              id="sheerid-iframe"
              className="rounded-2xl border border-[var(--border-light)] overflow-hidden min-h-[480px] bg-[var(--surface)]"
              data-testid="verify-student-iframe"
            />
          </div>
        )}

        <div className="mt-8 pt-6 border-t border-[var(--border-light)] text-center text-sm text-[var(--text-secondary)]">
          <a href="mailto:support@upsprint.io" className="hover:text-[var(--ink)] hover:underline transition-colors" data-testid="verify-student-support">
            Questions? support@upsprint.io
          </a>
        </div>
      </div>
    </div>
  );
}
