/**
 * GoogleContactsImport, modal that lets users import contacts from Google.
 *
 * Usage:
 *   <GoogleContactsImport open={open} onClose={() => setOpen(false)} onImported={refetch} />
 */
import React, { useState } from 'react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

async function apiFetch(path, opts = {}) {
  const token = localStorage.getItem('ultradia-token');
  const res = await fetch(path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || String(res.status));
  }
  return res.json();
}

export default function GoogleContactsImport({ open, onClose, onImported }) {
  const [phase, setPhase] = useState('idle'); // idle | loading | result | error
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  async function handleImport() {
    setPhase('loading');
    setError('');
    try {
      const data = await apiFetch('/api/people/contacts/import/google', {
        method: 'POST',
      });
      if (data.status === 'needs_reauth') {
        window.location.href =
          data.reconnect_url ||
          '/api/oauth/start/google?purpose=people&include_granted_scopes=true';
        return;
      }
      setResult(data);
      setPhase('result');
      if (onImported) onImported();
    } catch (err) {
      setError(err.message || 'Import failed');
      setPhase('error');
    }
  }

  function handleClose() {
    setPhase('idle');
    setResult(null);
    setError('');
    onClose();
  }

  return (
    <AccessibleDialog
      open={open}
      onOpenChange={(next) => { if (!next) handleClose(); }}
      title="Import from Google Contacts"
      overlayClassName="modal-overlay"
      className="modal-box people-import-modal"
    >
      <div
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-close-btn" onClick={handleClose} aria-label="Close">
          ×
        </button>

        <h2 className="people-import-modal-title">Import from Google Contacts</h2>

        {phase === 'idle' && (
          <>
            <p className="people-import-modal-desc">
              This imports your Google contacts, names, email addresses, and
              phone numbers only. Existing contacts are matched and not
              duplicated. Nothing is written back to Google.
            </p>
            <div className="people-import-modal-actions">
              <button className="btn-secondary" onClick={handleClose}>
                Cancel
              </button>
              <button className="btn-primary" onClick={handleImport}>
                Import contacts
              </button>
            </div>
          </>
        )}

        {phase === 'loading' && (
          <div className="people-import-modal-loading">
            <div className="spinner" aria-label="Importing…" />
            <p>Importing contacts from Google…</p>
          </div>
        )}

        {phase === 'result' && result && (
          <>
            <div className="people-import-modal-result">
              <div className="people-import-stat">
                <span className="people-import-stat-value">{result.new ?? 0}</span>
                <span className="people-import-stat-label">New contacts added</span>
              </div>
              <div className="people-import-stat">
                <span className="people-import-stat-value">{result.matched ?? 0}</span>
                <span className="people-import-stat-label">Matched existing</span>
              </div>
            </div>
            <p className="people-import-modal-footer">
              {result.total_fetched ?? 0} contacts fetched from Google in total.
            </p>
            <button className="btn-primary" onClick={handleClose} style={{ width: '100%' }}>
              Done
            </button>
          </>
        )}

        {phase === 'error' && (
          <>
            <p className="people-import-modal-error">{error}</p>
            <div className="people-import-modal-actions">
              <button className="btn-secondary" onClick={handleClose}>
                Cancel
              </button>
              <button className="btn-primary" onClick={handleImport}>
                Try again
              </button>
            </div>
          </>
        )}
      </div>
    </AccessibleDialog>
  );
}
