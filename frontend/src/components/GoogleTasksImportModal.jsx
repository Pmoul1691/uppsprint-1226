import React, { useState, useEffect, useCallback } from 'react';
import { X, Check, AlertCircle, Loader2, ListTodo, ChevronRight, ExternalLink, RefreshCw } from 'lucide-react';
import { BrandText } from './Logo';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

/* Google Tasks <-> Upsprint bridge. Two modes from one list picker:
 *
 *  - Two-way sync (toggle ON): POST /api/tasks/sync-settings {enabled, list_id}.
 *    The backend then keeps the chosen list and Upsprint commitments mirrored
 *    both ways, creates, edits, completions and deletions flow in both
 *    directions. Enabling runs an immediate reconcile (first-enable backfill of
 *    current open commitments + pull of existing tasks). Pull thereafter happens
 *    on Focus load + a light interval while open (no 24/7 poller).
 *
 *  - One-time import (toggle OFF): the original READ-ONLY behavior, POST
 *    /api/tasks/import-to-commitments, nothing written back to Google.
 *
 * If Google isn't connected (400/401) we surface a "Connect Google" step that
 * bounces through OAuth and back. AI classification is opt-in (off by default)
 * and applies to the one-time import. */
export const GOOGLE_TASKS_AUTOCONNECT_KEY = 'upsprint-google-tasks-autoconnect';

// autoConnect: 'start' skips the intro and goes straight to Google when not
// connected; 'start' or 'resume' turns on two-way sync with the first list
// as soon as lists load (2-click rule). 'resume' never redirects again, so a
// cancelled Google screen shows the normal Connect step instead of looping.
const GoogleTasksImportModal = ({ isOpen, onClose, onImportComplete, isDarkMode, autoConnect = false }) => {
  const [step, setStep] = useState('loading'); // loading, connect, select, importing, complete, error
  const [lists, setLists] = useState([]);
  const [selectedListId, setSelectedListId] = useState(null);
  const [useAi, setUseAi] = useState(false);
  const [syncEnabled, setSyncEnabled] = useState(true); // two-way sync is the headline
  const [previouslyEnabled, setPreviouslyEnabled] = useState(false);
  const [mode, setMode] = useState('sync'); // 'sync' | 'import', shapes the complete screen
  const [importResult, setImportResult] = useState(null);
  const [syncResult, setSyncResult] = useState(null);
  const [error, setError] = useState(null);

  const API_URL = process.env.REACT_APP_BACKEND_URL || '';
  const token = localStorage.getItem('ultradia-token');

  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-700' : 'border-[var(--border-light)]';

  const loadLists = useCallback(async () => {
    setStep('loading');
    setError(null);
    try {
      const response = await fetch(`${API_URL}/api/tasks/lists`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });
      // 400 = Google not connected, 401 = token expired/revoked -> reconnect.
      if (response.status === 400 || response.status === 401) {
        if (autoConnect === 'start') { handleConnectGoogle(true); return; }
        setStep('connect');
        return;
      }
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        setError(errData.detail || 'Failed to load your Google Task lists.');
        setStep('error');
        return;
      }
      const data = await response.json();
      const taskLists = Array.isArray(data.task_lists) ? data.task_lists : [];
      setLists(taskLists);
      let preselect = taskLists.length > 0 ? taskLists[0].id : null;
      let enabledAlready = false;
      // Reflect any existing two-way sync settings (enabled + chosen list).
      try {
        const sres = await fetch(`${API_URL}/api/tasks/sync-settings`, {
          headers: { 'Authorization': `Bearer ${token}` },
        });
        if (sres.ok) {
          const s = await sres.json();
          setSyncEnabled(!!s.enabled);
          setPreviouslyEnabled(!!s.enabled);
          enabledAlready = !!s.enabled;
          if (s.enabled && s.list_id && taskLists.some((l) => l.id === s.list_id)) {
            preselect = s.list_id;
          }
        }
      } catch (_e) {
        /* settings are best-effort; fall back to defaults */
      }
      setSelectedListId(preselect);
      if (autoConnect && !enabledAlready && preselect) { await enableSync(preselect); return; }
      setStep('select');
    } catch (err) {
      console.error('Failed to load Google Task lists:', err);
      setError('Could not reach the server. Please try again.');
      setStep('error');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [API_URL, token, autoConnect]);

  useEffect(() => {
    if (isOpen) {
      loadLists();
    }
  }, [isOpen, loadLists]);

  function handleConnectGoogle(finishOnReturn = false) {
    if (finishOnReturn === true) {
      try { sessionStorage.setItem(GOOGLE_TASKS_AUTOCONNECT_KEY, String(Date.now())); } catch { /* private mode */ }
    }
    // Return the user to exactly where they are after consent so they can retry.
    // prompt=consent on the backend re-issues the read/write tasks scope.
    const dest = encodeURIComponent(window.location.href);
    window.location.href = `${API_URL}/api/oauth/start/google?purpose=tasks&include_granted_scopes=true&final_destination=${dest}`;
  }

  // One-time, read-only import (sync toggle OFF).
  const runReadOnlyImport = async () => {
    setStep('importing');
    setError(null);
    try {
      const response = await fetch(`${API_URL}/api/tasks/import-to-commitments`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ list_id: selectedListId, use_ai_classification: useAi }),
      });
      if (response.status === 400 || response.status === 401) {
        setStep('connect');
        return;
      }
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        setError(errData.detail || 'Import failed. Please try again.');
        setStep('select');
        return;
      }
      const result = await response.json();
      setImportResult(result);
      setMode('import');
      setStep('complete');
      if (onImportComplete) {
        onImportComplete(result.imported_count || 0);
      }
    } catch (err) {
      console.error('Google Tasks import error:', err);
      setError('Import failed. Please try again.');
      setStep('select');
    }
  };

  // Turn two-way sync on for the chosen list (runs an initial reconcile server-side).
  async function enableSync(listId = selectedListId) {
    setStep('importing');
    setError(null);
    try {
      const response = await fetch(`${API_URL}/api/tasks/sync-settings`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ enabled: true, list_id: listId }),
      });
      if (response.status === 400 || response.status === 401) {
        setStep('connect');
        return;
      }
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        setError(errData.detail || 'Could not turn on sync. Please try again.');
        setStep('select');
        return;
      }
      const result = await response.json();
      setSyncResult(result.initial_sync || {});
      setMode('sync');
      setStep('complete');
      setPreviouslyEnabled(true);
      if (onImportComplete) {
        onImportComplete(0); // pull the newly synced commitments into view
      }
    } catch (err) {
      console.error('Google Tasks sync enable error:', err);
      setError('Could not turn on sync. Please try again.');
      setStep('select');
    }
  }

  const handleConfirm = async () => {
    if (!selectedListId) return;
    if (syncEnabled) {
      await enableSync(selectedListId);
      return;
    }
    // Sync toggle OFF: if it was previously on, turn it off, then one-time import.
    if (previouslyEnabled) {
      try {
        await fetch(`${API_URL}/api/tasks/sync-settings`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ enabled: false, list_id: selectedListId }),
        });
        setPreviouslyEnabled(false);
      } catch (_e) {
        /* non-fatal, still attempt the one-time import */
      }
    }
    await runReadOnlyImport();
  };

  const handleClose = () => {
    setStep('loading');
    setLists([]);
    setSelectedListId(null);
    setUseAi(false);
    setSyncEnabled(true);
    setPreviouslyEnabled(false);
    setMode('sync');
    setImportResult(null);
    setSyncResult(null);
    setError(null);
    onClose();
  };

  const subtitle = {
    loading: 'Checking your Google connection…',
    connect: 'Connect your Google account',
    select: syncEnabled ? 'Choose a list to keep in two-way sync' : 'Choose a task list to import',
    importing: syncEnabled ? 'Turning on sync…' : 'Importing tasks…',
    complete: mode === 'sync' ? 'Two-way sync is on' : 'Import complete',
    error: 'Something went wrong',
  }[step];

  const syncCounts = syncResult || {};
  const syncPulledIn = (syncCounts.created || 0) + (syncCounts.linked || 0);
  const syncSentOut = syncCounts.pushed || 0;

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) handleClose(); }}
      title="Google Tasks"
      description={subtitle}
      overlayClassName="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
      className={`${cardBg} rounded-2xl w-full max-w-lg max-h-[85vh] overflow-hidden flex flex-col`}
      testId="google-tasks-import-modal"
    >
          {/* Header */}
          <div className={`flex items-center justify-between p-6 border-b ${borderColor}`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[var(--app-action)] to-[var(--app-action-hover)] flex items-center justify-center">
                <ListTodo className="w-5 h-5 text-[var(--app-on-action)]" />
              </div>
              <div>
                <h2 className={`text-xl font-bold ${textPrimary}`}>Google Tasks</h2>
                <p className={`text-sm ${textSecondary}`}>{subtitle}</p>
              </div>
            </div>
            <button
              onClick={handleClose}
              className={`p-2 rounded-lg hover:bg-[var(--section-tint)] ${isDarkMode ? 'hover:bg-neutral-800' : ''}`}
              data-testid="google-tasks-import-close"
            >
              <X className={`w-5 h-5 ${textSecondary}`} />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-6">
            {error && step !== 'error' && (
              <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
                <span className="text-red-500 text-sm">{error}</span>
              </div>
            )}

            {/* Step: Loading */}
            {step === 'loading' && (
              <div className="text-center py-12">
                <Loader2 className="w-10 h-10 text-[var(--app-action)] animate-spin mx-auto mb-4" />
                <p className={textSecondary}>Checking your Google connection…</p>
              </div>
            )}

            {/* Step: Connect Google */}
            {step === 'connect' && (
              <div className="text-center py-8">
                <div className="w-16 h-16 rounded-full bg-[var(--app-action-dim)] flex items-center justify-center mx-auto mb-4">
                  <ListTodo className="w-8 h-8 text-[var(--app-action)]" />
                </div>
                <h3 className={`text-lg font-bold ${textPrimary} mb-2`}>Connect Google Tasks</h3>
                <p className={`text-sm ${textSecondary} max-w-sm mx-auto mb-6`}>
                  <BrandText>Grant access to your Google Tasks so UpSprint.io can keep them in sync with your commitments, or pull them in once.</BrandText>
                </p>
                <button
                  onClick={() => handleConnectGoogle(Boolean(autoConnect))}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors"
                  data-testid="google-tasks-connect-btn"
                >
                  <ExternalLink className="w-4 h-4" />
                  Connect Google
                </button>
              </div>
            )}

            {/* Step: Select list */}
            {step === 'select' && (
              <div>
                {lists.length === 0 ? (
                  <div className="text-center py-8">
                    <p className={`${textPrimary} font-medium mb-1`}>No task lists found</p>
                    <p className={`text-sm ${textSecondary}`}>
                      You don&rsquo;t have any Google Task lists yet.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2 mb-6">
                      {lists.map((list) => {
                        const selected = selectedListId === list.id;
                        return (
                          <button
                            key={list.id}
                            onClick={() => setSelectedListId(list.id)}
                            className={`w-full flex items-center justify-between p-4 rounded-xl border text-left transition-colors ${
                              selected
                                ? 'border-[var(--app-action)] bg-[var(--app-action-dim)]'
                                : `${borderColor} ${isDarkMode ? 'hover:border-neutral-600' : 'hover:border-app-action'}`
                            }`}
                            data-testid={`google-tasks-list-${list.id}`}
                          >
                            <span className={`font-medium ${textPrimary}`}>{list.title || 'Untitled list'}</span>
                            {selected ? (
                              <Check className="w-5 h-5 text-[var(--app-action)]" />
                            ) : (
                              <ChevronRight className={`w-5 h-5 ${textSecondary}`} />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Two-way sync, the headline option, on by default */}
                    <label
                      className={`flex items-start gap-3 p-4 rounded-xl border mb-3 cursor-pointer ${
                        syncEnabled ? 'border-[var(--app-action)] bg-[var(--app-action-dim)]' : borderColor
                      }`}
                      data-testid="google-tasks-sync-toggle"
                    >
                      <input
                        type="checkbox"
                        checked={syncEnabled}
                        onChange={(e) => setSyncEnabled(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[var(--app-action)]"
                      />
                      <span>
                        <span className={`flex items-center gap-1.5 font-medium ${textPrimary}`}>
                          <RefreshCw className="w-4 h-4 text-[var(--app-action)]" />
                          Keep this list in two-way sync
                        </span>
                        <span className={`block text-sm ${textSecondary}`}>
                          <BrandText>Changes flow both ways, new tasks, edits, completions and deletions stay matched between UpSprint.io and Google Tasks.</BrandText>
                        </span>
                      </span>
                    </label>

                    {/* AI classification, applies to one-time import only */}
                    {!syncEnabled && (
                      <label
                        className={`flex items-start gap-3 p-4 rounded-xl border ${borderColor} cursor-pointer`}
                        data-testid="google-tasks-ai-toggle"
                      >
                        <input
                          type="checkbox"
                          checked={useAi}
                          onChange={(e) => setUseAi(e.target.checked)}
                          className="mt-0.5 w-4 h-4 accent-[var(--app-action)]"
                        />
                        <span>
                          <span className={`block font-medium ${textPrimary}`}>Use AI to sort into sprints</span>
                          <span className={`block text-sm ${textSecondary}`}>
                            Let AI suggest a sprint slot and cognitive load for each task. Off by default.
                          </span>
                        </span>
                      </label>
                    )}

                    <p className={`mt-4 text-xs ${textSecondary} flex items-center gap-1.5`}>
                      <AlertCircle className="w-3.5 h-3.5" />
                      {syncEnabled
                        ? 'You can turn sync off any time by reopening this and unchecking it.'
                        : 'One-time read-only import. Already-imported tasks are skipped.'}
                    </p>
                  </>
                )}
              </div>
            )}

            {/* Step: Importing / enabling */}
            {step === 'importing' && (
              <div className="text-center py-12">
                <Loader2 className="w-12 h-12 text-[var(--app-action)] animate-spin mx-auto mb-4" />
                <p className={`font-medium ${textPrimary}`}>{syncEnabled ? 'Turning on sync…' : 'Importing tasks…'}</p>
                <p className={`text-sm ${textSecondary} mt-1`}>
                  {syncEnabled ? 'Matching up your tasks and commitments' : 'Creating commitments from your Google Tasks'}
                </p>
              </div>
            )}

            {/* Step: Complete */}
            {step === 'complete' && mode === 'import' && importResult && (
              <div className="text-center py-8">
                <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4">
                  <Check className="w-8 h-8 text-green-500" />
                </div>
                <h3 className={`text-xl font-bold ${textPrimary} mb-2`}>Import complete</h3>
                <div className="grid grid-cols-2 gap-4 mt-6 max-w-xs mx-auto">
                  <div className={`p-4 rounded-xl border ${borderColor}`}>
                    <div className="text-2xl font-bold text-green-500">{importResult.imported_count ?? 0}</div>
                    <div className={`text-sm ${textSecondary}`}>Imported</div>
                  </div>
                  <div className={`p-4 rounded-xl border ${borderColor}`}>
                    <div className={`text-2xl font-bold ${(importResult.skipped_count ?? 0) > 0 ? 'text-[var(--status-warning)]' : textSecondary}`}>
                      {importResult.skipped_count ?? 0}
                    </div>
                    <div className={`text-sm ${textSecondary}`}>Skipped</div>
                  </div>
                </div>
              </div>
            )}

            {step === 'complete' && mode === 'sync' && (
              <div className="text-center py-8">
                <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4">
                  <RefreshCw className="w-8 h-8 text-green-500" />
                </div>
                <h3 className={`text-xl font-bold ${textPrimary} mb-2`}>Two-way sync is on</h3>
                <p className={`text-sm ${textSecondary} max-w-sm mx-auto`}>
                  This list now stays matched with your commitments. We&rsquo;ll keep
                  it up to date while you work.
                </p>
                <div className="grid grid-cols-2 gap-4 mt-6 max-w-xs mx-auto">
                  <div className={`p-4 rounded-xl border ${borderColor}`}>
                    <div className="text-2xl font-bold text-green-500">{syncPulledIn}</div>
                    <div className={`text-sm ${textSecondary}`}>From Google</div>
                  </div>
                  <div className={`p-4 rounded-xl border ${borderColor}`}>
                    <div className={`text-2xl font-bold text-[var(--app-action)]`}>{syncSentOut}</div>
                    <div className={`text-sm ${textSecondary}`}>Sent to Google</div>
                  </div>
                </div>
              </div>
            )}

            {/* Step: Error */}
            {step === 'error' && (
              <div className="text-center py-8">
                <div className="w-16 h-16 rounded-full bg-red-500/10 flex items-center justify-center mx-auto mb-4">
                  <AlertCircle className="w-8 h-8 text-red-500" />
                </div>
                <h3 className={`text-lg font-bold ${textPrimary} mb-2`}>Couldn&rsquo;t load your tasks</h3>
                <p className={`text-sm ${textSecondary} max-w-sm mx-auto`}>{error}</p>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className={`flex items-center justify-between p-6 border-t ${borderColor}`}>
            <button
              onClick={handleClose}
              className={`px-4 py-2 rounded-lg ${textSecondary} hover:bg-[var(--section-tint)] ${isDarkMode ? 'hover:bg-neutral-800' : ''}`}
              data-testid="google-tasks-import-cancel"
            >
              {step === 'complete' ? 'Close' : 'Cancel'}
            </button>

            {step === 'select' && lists.length > 0 && (
              <button
                onClick={handleConfirm}
                disabled={!selectedListId}
                className="flex items-center gap-2 px-6 py-2 rounded-lg bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                data-testid="google-tasks-import-confirm"
              >
                {syncEnabled ? <RefreshCw className="w-4 h-4" /> : <ListTodo className="w-4 h-4" />}
                {syncEnabled ? 'Turn on sync' : 'Import tasks'}
              </button>
            )}

            {step === 'error' && (
              <button
                onClick={loadLists}
                className="px-6 py-2 rounded-lg bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors"
                data-testid="google-tasks-import-retry"
              >
                Try again
              </button>
            )}

            {step === 'complete' && (
              <button
                onClick={handleClose}
                className="px-6 py-2 rounded-lg bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] transition-colors"
                data-testid="google-tasks-import-done"
              >
                Done
              </button>
            )}
          </div>
    </AccessibleDialog>
  );
};

export default GoogleTasksImportModal;
