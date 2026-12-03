/**
 * GoogleSyncPanel, shows Google connection status for the People feature and
 * lets users toggle automatic Gmail + Calendar sync.
 *
 * Usage (inside the People settings section):
 *   <GoogleSyncPanel />
 *
 * No props required; fetches its own status.
 */
import React, { useEffect, useState, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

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
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

export default function GoogleSyncPanel({ userId }) {
  const qc = useQueryClient();

  const { data: status, isLoading } = useQuery({
    queryKey: ['people-google-status', userId || 'me'],
    queryFn: () => apiFetch('/api/people/google/status'),
    retry: false,
    staleTime: 60_000,
  });

  const toggleMutation = useMutation({
    mutationFn: (enabled) =>
      apiFetch('/api/people/google/enable-sync', {
        method: 'POST',
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['people-google-status', userId || 'me'] }),
  });

  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);

  const runSync = useCallback(async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const [gmailRes, calRes] = await Promise.all([
        apiFetch('/api/people/sync/gmail', { method: 'POST' }),
        apiFetch('/api/people/sync/calendar', { method: 'POST' }),
      ]);
      const added =
        (gmailRes.activities_added || 0) + (calRes.activities_added || 0);
      setSyncResult({ ok: true, added });
      qc.invalidateQueries({ queryKey: ['people-contacts', userId || 'me'] });
    } catch {
      setSyncResult({ ok: false });
    } finally {
      setSyncing(false);
    }
  }, [qc]);

  // ─── reconnect banner ──────────────────────────────────────────────────────
  if (status?.needs_reauth || (!isLoading && !status?.connected && status?.reconnect_url)) {
    return (
      <div className="people-google-reconnect-banner">
        <span className="people-google-reconnect-icon" aria-hidden="true">⚠</span>
        <div className="people-google-reconnect-text">
          <strong>Reconnect Google</strong>
          <span>
            Your Google connection needs to be refreshed to sync email and
            calendar activity.
          </span>
        </div>
        <a
          href={status?.reconnect_url || '/api/oauth/start/google?purpose=people&include_granted_scopes=true'}
          className="people-google-reconnect-btn"
        >
          Reconnect
        </a>
      </div>
    );
  }

  // ─── not connected (first time) ────────────────────────────────────────────
  if (!isLoading && !status?.connected) {
    return (
      <div className="people-google-connect-prompt">
        <div className="people-google-connect-text">
          <strong>Connect Google</strong>
          <span>
            Sync email history and calendar meetings with your contacts
            automatically.
          </span>
        </div>
        <a
          href="/api/oauth/start/google?purpose=people&include_granted_scopes=true"
          className="people-google-connect-btn"
        >
          Connect Google
        </a>
      </div>
    );
  }

  // ─── connected, show toggle ────────────────────────────────────────────────
  return (
    <div className="people-google-panel">
      <div className="people-google-panel-header">
        <div className="people-google-panel-title">
          <span className="people-google-panel-icon" aria-hidden="true">✓</span>
          <strong>Google connected</strong>
        </div>
        <label className="people-google-toggle" aria-label="Auto-sync Gmail and Calendar">
          <input
            type="checkbox"
            checked={!!status?.sync_enabled}
            onChange={(e) => toggleMutation.mutate(e.target.checked)}
            disabled={toggleMutation.isPending}
          />
          <span className="people-google-toggle-track" />
        </label>
      </div>

      <p className="people-google-panel-desc">
        Auto-sync logs email and calendar meeting activity with your contacts
        every 30 minutes. Email bodies are never stored.
      </p>

      {status?.sync_enabled && (
        <div className="people-google-sync-row">
          <div className="people-google-last-synced">
            {status.gmail_last_synced_at
              ? `Last synced ${_relativeTime(status.gmail_last_synced_at)}`
              : 'Not yet synced'}
          </div>
          <button
            className="people-google-sync-btn"
            onClick={runSync}
            disabled={syncing}
          >
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        </div>
      )}

      {syncResult && (
        <p
          className={`people-google-sync-result ${syncResult.ok ? 'ok' : 'error'}`}
        >
          {syncResult.ok
            ? `Sync complete. ${syncResult.added} new activit${syncResult.added === 1 ? 'y' : 'ies'} added.`
            : 'Sync failed. Try again.'}
        </p>
      )}
    </div>
  );
}

function _relativeTime(iso) {
  try {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60_000);
    if (mins < 2) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  } catch {
    return '';
  }
}
