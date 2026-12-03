import { useState, useEffect, useCallback } from 'react';

// Admin bulk-email composer. Flow is intentionally gated because sends are
// irreversible: choose audience -> compose -> generate preview -> (optional)
// send a test to yourself -> type the exact confirmation phrase -> send.

const fmt = (n) => (typeof n === 'number' ? n.toLocaleString() : n);

const BroadcastTab = ({ token, API_URL }) => {
  const [audiences, setAudiences] = useState([]);
  const [loadingAudiences, setLoadingAudiences] = useState(true);

  const [audience, setAudience] = useState('');
  const [subject, setSubject] = useState('');
  const [mode, setMode] = useState('simple'); // 'simple' | 'html'
  const [body, setBody] = useState('');

  const [draft, setDraft] = useState(null); // { draft_id, html, recipient_count, confirmation_phrase, warnings, mechanism }
  const [confirmation, setConfirmation] = useState('');

  const [previewing, setPreviewing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [sending, setSending] = useState(false);

  const [error, setError] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [sendResult, setSendResult] = useState(null);

  const authHeaders = useCallback(
    () => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }),
    [token]
  );

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/admin/broadcast/audiences`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error('Failed to load audiences');
        const json = await res.json();
        setAudiences(json.audiences || []);
        if (json.audiences?.length) setAudience(json.audiences[0].id);
      } catch (e) {
        setError(e.message || 'Failed to load audiences');
      } finally {
        setLoadingAudiences(false);
      }
    })();
  }, [API_URL, token]);

  // Any change to the content invalidates a generated preview so the admin can
  // never send something different from what they previewed/confirmed.
  const invalidate = () => {
    setDraft(null);
    setConfirmation('');
    setSendResult(null);
    setTestResult(null);
  };

  const selectedAudience = audiences.find((a) => a.id === audience);

  const generatePreview = async () => {
    setError(null);
    setTestResult(null);
    setSendResult(null);
    if (!audience) return setError('Choose an audience first.');
    if (!subject.trim()) return setError('Subject is required.');
    if (!body.trim()) return setError('Email body is required.');
    setPreviewing(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/broadcast/preview`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ audience, subject, mode, body }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Preview failed');
      setDraft(json);
      setConfirmation('');
    } catch (e) {
      setError(e.message || 'Preview failed');
      setDraft(null);
    } finally {
      setPreviewing(false);
    }
  };

  const sendTest = async () => {
    if (!draft) return;
    setError(null);
    setTestResult(null);
    setTesting(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/broadcast/send-test`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ draft_id: draft.draft_id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Test send failed');
      setTestResult(json);
    } catch (e) {
      setTestResult({ error: e.message || 'Test send failed' });
    } finally {
      setTesting(false);
    }
  };

  // Once a send has been attempted (any response, success, partial, quota_blocked,
  // or error), the in-app send is locked. Re-sending could double-send or create a
  // duplicate Resend broadcast, so a new send requires regenerating the preview.
  const canSend = draft && confirmation.trim() === draft.confirmation_phrase && !sendResult;

  const doSend = async () => {
    if (!canSend) return;
    setError(null);
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/broadcast/send`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ draft_id: draft.draft_id, confirmation }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.detail || 'Send failed');
      setSendResult(json);
    } catch (e) {
      setSendResult({ error: e.message || 'Send failed' });
    } finally {
      setSending(false);
    }
  };

  const recipientLabel = (a) => {
    if (!a) return '';
    if (a.recipient_count == null) return '~14,000 contacts · managed by Resend';
    return `${fmt(a.recipient_count)} recipient${a.recipient_count === 1 ? '' : 's'}`;
  };

  if (loadingAudiences) {
    return (
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center">
        <div className="animate-spin w-8 h-8 border-2 border-app-action border-t-transparent rounded-full mx-auto mb-3" />
        <p className="text-[var(--text-secondary)]">Loading broadcast tools…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="broadcast-tab">
      {/* Intro / danger note */}
      <div className="bg-[var(--section-tint)] border border-[var(--border-light)] rounded-2xl p-5">
        <div className="flex items-start gap-3">
          <svg className="w-5 h-5 text-[var(--status-warning)] flex-shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
          <div>
            <h3 className="font-semibold text-[var(--text-primary)]">Bulk email, sends are irreversible</h3>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              Compose, generate a preview, send a test to yourself, then type the confirmation phrase to send.
              There is no undo once a broadcast goes out.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-[#fce8e6] border border-[#FCE8E6] rounded-lg p-4 text-sm text-[#c5221f]" data-testid="broadcast-error">
          {error}
        </div>
      )}

      {/* Compose */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6 space-y-5">
        <h3 className="text-base font-semibold text-[var(--text-primary)]">Compose</h3>

        {/* Audience */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">Audience</label>
          <select
            value={audience}
            onChange={(e) => { setAudience(e.target.value); invalidate(); }}
            className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-light)] text-[var(--text-primary)] bg-[var(--surface)] focus:outline-none focus:ring-2 focus:ring-app-action/40"
            data-testid="broadcast-audience"
          >
            {audiences.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
          {selectedAudience && (
            <p className="text-xs text-[var(--text-secondary)] mt-1.5">
              {recipientLabel(selectedAudience)}
              {selectedAudience.mechanism === 'transactional_batch'
                ? ' · sent individually (no CC) as transactional email'
                : ' · sent as a Resend broadcast with managed unsubscribe'}
            </p>
          )}
        </div>

        {/* Subject */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">Subject</label>
          <input
            type="text"
            value={subject}
            onChange={(e) => { setSubject(e.target.value); invalidate(); }}
            placeholder="Subject line"
            className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-light)] text-[var(--text-primary)] bg-[var(--surface)] focus:outline-none focus:ring-2 focus:ring-app-action/40"
            data-testid="broadcast-subject"
          />
        </div>

        {/* Mode toggle */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">Body format</label>
          <div className="inline-flex rounded-lg border border-[var(--border-light)] overflow-hidden">
            {[
              { id: 'simple', label: 'Simple message' },
              { id: 'html', label: 'Raw HTML' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => { setMode(m.id); invalidate(); }}
                className={`px-4 py-2 text-sm font-medium transition-colors ${
                  mode === m.id ? 'bg-app-action text-white' : 'bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--section-tint)]'
                }`}
                data-testid={`broadcast-mode-${m.id}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1.5">
            {mode === 'simple'
              ? 'Plain text wrapped in the branded UpSprint.io template. Line breaks and links are preserved.'
              : 'Your HTML is sent exactly as written.' +
                (selectedAudience?.mechanism === 'transactional_batch'
                  ? ' Include your own unsubscribe / preferences link.'
                  : ' Resend appends its managed unsubscribe footer.')}
          </p>
        </div>

        {/* Body */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-primary)] mb-1.5">
            {mode === 'simple' ? 'Message' : 'HTML'}
          </label>
          <textarea
            value={body}
            onChange={(e) => { setBody(e.target.value); invalidate(); }}
            rows={mode === 'html' ? 14 : 10}
            placeholder={mode === 'simple' ? 'Write your message…' : '<html>…</html>'}
            className={`w-full px-3 py-2.5 rounded-lg border border-[var(--border-light)] text-[var(--text-primary)] bg-[var(--surface)] focus:outline-none focus:ring-2 focus:ring-app-action/40 ${
              mode === 'html' ? 'font-mono text-sm' : ''
            }`}
            data-testid="broadcast-body"
          />
        </div>

        <div>
          <button
            type="button"
            onClick={generatePreview}
            disabled={previewing}
            className="px-5 py-2.5 rounded-lg bg-app-action text-white font-medium hover:bg-app-action-hover transition-colors disabled:opacity-50"
            data-testid="broadcast-preview-btn"
          >
            {previewing ? 'Generating…' : 'Generate preview'}
          </button>
        </div>
      </div>

      {/* Preview + send */}
      {draft && (
        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6 space-y-5" data-testid="broadcast-preview">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">Preview</h3>
            <span className="text-sm text-[var(--text-secondary)]">
              {draft.recipient_count == null ? '~14,000 contacts (Resend)' : `${fmt(draft.recipient_count)} recipients`}
            </span>
          </div>

          {/* Warnings */}
          {draft.warnings?.length > 0 && (
            <ul className="space-y-1.5">
              {draft.warnings.map((w, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-[var(--text-primary)]">
                  <span className="mt-0.5">•</span>
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Rendered email */}
          <div>
            <p className="text-xs text-[var(--text-light)] uppercase tracking-wide mb-2">Subject: {draft.subject}</p>
            <iframe
              title="Email preview"
              srcDoc={draft.html}
              sandbox=""
              className="w-full h-[480px] border border-[var(--border-light)] rounded-lg bg-[var(--surface)]"
              data-testid="broadcast-iframe"
            />
          </div>

          {/* Test send */}
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={sendTest}
              disabled={testing}
              className="px-4 py-2 rounded-lg border border-[var(--border-light)] text-[var(--text-primary)] text-sm font-medium hover:bg-[var(--section-tint)] transition-colors disabled:opacity-50"
              data-testid="broadcast-test-btn"
            >
              {testing ? 'Sending test…' : 'Send test to me'}
            </button>
            {testResult && (
              <span className={`text-sm ${testResult.error ? 'text-[#c5221f]' : 'text-[#137333]'}`}>
                {testResult.error ? testResult.error : `Test sent to ${testResult.sent_to}`}
              </span>
            )}
          </div>

          {/* Confirm + send */}
          <div className="border-t border-[var(--border-light)] pt-5 space-y-3">
            <label className="block text-sm font-medium text-[var(--text-primary)]">
              To send, type{' '}
              <code className="px-1.5 py-0.5 rounded bg-[var(--section-tint)] text-[var(--status-error)] font-mono text-xs">
                {draft.confirmation_phrase}
              </code>
            </label>
            <input
              type="text"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder={draft.confirmation_phrase}
              className="w-full px-3 py-2.5 rounded-lg border border-[var(--border-light)] text-[var(--text-primary)] bg-[var(--surface)] focus:outline-none focus:ring-2 focus:ring-app-action/40"
              data-testid="broadcast-confirm-input"
            />
            <button
              type="button"
              onClick={doSend}
              disabled={!canSend || sending}
              className="px-5 py-2.5 rounded-lg bg-[#C5221F] text-white font-medium hover:bg-[#C5221F] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="broadcast-send-btn"
            >
              {sending ? 'Sending…' : draft.recipient_count == null ? 'Send to marketing list' : `Send to ${fmt(draft.recipient_count)} users`}
            </button>
          </div>

          {/* Result */}
          {sendResult && (
            <div data-testid="broadcast-result">
              {sendResult.error ? (
                <div className="bg-[#fce8e6] border border-[#FCE8E6] rounded-lg p-4 text-sm text-[#c5221f]">
                  {sendResult.error}
                </div>
              ) : sendResult.mechanism === 'resend_broadcast' ? (
                sendResult.status === 'quota_blocked' ? (
                  <div className="bg-[var(--section-tint)] border border-[var(--border-light)] rounded-lg p-4 text-sm text-[var(--text-primary)]">
                    <p className="font-medium">Broadcast created but blocked by Resend's contacts quota.</p>
                    <p className="mt-1">
                      The draft exists in Resend (id <code className="font-mono">{sendResult.broadcast_id}</code>). Upgrade the
                      Resend contacts plan, then send it from the Resend dashboard.
                    </p>
                  </div>
                ) : sendResult.success ? (
                  <div className="bg-[#e6f4ea] border border-[#CEEAD6] rounded-lg p-4 text-sm text-[#137333]">
                    Broadcast sent to the marketing list. Resend broadcast id{' '}
                    <code className="font-mono">{sendResult.broadcast_id}</code>.
                  </div>
                ) : (
                  <div className="bg-[#fce8e6] border border-[#FCE8E6] rounded-lg p-4 text-sm text-[#c5221f]">
                    Send failed: {sendResult.message || 'unknown error'}
                  </div>
                )
              ) : (
                <div
                  className={`rounded-lg p-4 text-sm ${
                    sendResult.failed
                      ? 'bg-[var(--section-tint)] border border-[var(--border-light)] text-[var(--text-primary)]'
                      : 'bg-[#e6f4ea] border border-[#CEEAD6] text-[#137333]'
                  }`}
                >
                  <p className="font-medium">
                    Sent {fmt(sendResult.sent)} of {fmt(sendResult.total)} emails
                    {sendResult.failed ? ` · ${fmt(sendResult.failed)} failed` : ''}.
                  </p>
                  {sendResult.errors?.length > 0 && (
                    <ul className="mt-2 space-y-1 font-mono text-xs">
                      {sendResult.errors.map((er, i) => (
                        <li key={i}>{er}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default BroadcastTab;
