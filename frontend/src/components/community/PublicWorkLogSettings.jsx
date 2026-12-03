import React, { useCallback, useEffect, useState } from 'react';
import {
  copyText,
  handleError,
  linkedInShareUrl,
  normalizeHandle,
  openShareWindow,
  publicLogShareText,
  publicLogUrl,
  xShareUrl,
} from '@/lib/publicLog';

export const WORK_IN_PUBLIC_SECTION_ID = 'work-in-public';

const API_PATH = '/api/profile/public-log';

async function request(method, body) {
  const API = process.env.REACT_APP_BACKEND_URL || '';
  const token = localStorage.getItem('ultradia-token');
  const res = await fetch(`${API}${API_PATH}`, {
    method,
    credentials: 'include',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = typeof data?.detail === 'string' ? data.detail : 'Could not save. Please try again.';
    const err = new Error(detail);
    err.status = res.status;
    throw err;
  }
  return data;
}

const Switch = ({ enabled, onChange, label, description, disabled, testId }) => (
  <div className="flex items-center justify-between py-3 gap-4">
    <div className="flex-1">
      <p className="font-medium text-[var(--ink)]">{label}</p>
      <p className="mt-0.5 text-sm text-[var(--ink-2)]">{description}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      data-testid={testId}
      className={`relative inline-flex h-6 w-11 flex-shrink-0 rounded-full border-2 border-transparent transition-colors disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[var(--app-action)] ${
        enabled ? 'bg-app-action' : 'bg-[var(--line-strong)]'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-[var(--surface)] shadow transition-transform ${
          enabled ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
);

const PublicWorkLogSettings = () => {
  const [saved, setSaved] = useState(null);
  const [handleInput, setHandleInput] = useState('');
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    request('GET')
      .then((data) => {
        if (cancelled) return;
        setSaved(data);
        setHandleInput(data.handle || data.suggested_handle || '');
      })
      .catch(() => { if (!cancelled) setLoadError('Could not load your public work log settings.'); });
    return () => { cancelled = true; };
  }, []);

  // Deep link from the share card: /profile#work-in-public
  useEffect(() => {
    if (!saved || window.location.hash !== `#${WORK_IN_PUBLIC_SECTION_ID}`) return;
    const frame = requestAnimationFrame(() => {
      const el = document.getElementById(WORK_IN_PUBLIC_SECTION_ID);
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [saved]);

  const save = useCallback(async (patch) => {
    if (!saved) return;
    // Toggles keep the saved handle; an unsaved draft is only sent by
    // "Save handle", or when the log is turned on for the first time.
    const next = {
      enabled: saved.enabled,
      handle: saved.handle || normalizeHandle(handleInput) || saved.suggested_handle,
      show_finish_lines: saved.show_finish_lines,
      ...patch,
    };
    const problem = handleError(next.handle);
    if (problem) {
      setSaveError(problem);
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const data = await request('PUT', next);
      setSaved(data);
      setHandleInput(data.handle || data.suggested_handle || '');
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  }, [saved, handleInput]);

  const card = 'bg-[var(--surface)] border-[var(--line)]';
  const textPrimary = 'text-[var(--ink)]';
  const textSecondary = 'text-[var(--ink-2)]';

  const draft = normalizeHandle(handleInput);
  const draftProblem = draft ? handleError(draft) : 'Choose a handle.';
  const handleChanged = !!saved && draft !== (saved.handle || '');
  const previewUrl = publicLogUrl(draft || saved?.suggested_handle || 'your-handle');
  const live = !!saved?.enabled && !!saved?.handle;
  const liveUrl = live ? publicLogUrl(saved.handle) : '';

  const copyLink = async () => {
    if (!liveUrl) return;
    const ok = await copyText(liveUrl);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section
      id={WORK_IN_PUBLIC_SECTION_ID}
      tabIndex={-1}
      aria-labelledby="work-in-public-heading"
      className={`rounded-2xl p-6 mb-6 border focus:outline-none ${card}`}
      data-testid="work-in-public-section"
    >
      <h2 id="work-in-public-heading" className={`font-heading text-lg font-semibold ${textPrimary}`}>
        Work in public
      </h2>
      <p className={`text-sm mt-1 ${textSecondary}`}>
        Share a public page with your streak and Sprint counts. Your email, last name and Rooms are never shown.
        Off by default.
      </p>

      {loadError && <p className="mt-4 text-sm text-[var(--status-error)]" role="alert">{loadError}</p>}
      {!saved && !loadError && <p className={`mt-4 text-sm ${textSecondary}`} role="status">Loading…</p>}

      {saved && (
        <div className="mt-2">
          <Switch
            enabled={saved.enabled}
            disabled={saving}
            onChange={() => save({ enabled: !saved.enabled })}
            label="Public work log"
            description="Anyone with the link can see your streak, Sprint counts and focus hours."
            testId="toggle-public-log"
          />

          <div className="py-3">
            <label htmlFor="public-log-handle" className={`block font-medium ${textPrimary}`}>Handle</label>
            <div className="mt-2 flex flex-col sm:flex-row gap-2">
              <input
                id="public-log-handle"
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={30}
                value={handleInput}
                onChange={(e) => { setHandleInput(e.target.value.toLowerCase()); setSaveError(''); }}
                aria-invalid={!!(draft && draftProblem)}
                aria-describedby="public-log-handle-help"
                className="min-h-11 flex-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-base text-[var(--ink)]"
                data-testid="public-log-handle-input"
              />
              {handleChanged && (
                <button
                  type="button"
                  disabled={saving || !!draftProblem}
                  onClick={() => save({ handle: draft })}
                  className="min-h-11 rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50"
                  data-testid="public-log-save-handle"
                >
                  {saving ? 'Saving…' : 'Save handle'}
                </button>
              )}
            </div>
            <p id="public-log-handle-help" className={`text-xs mt-2 break-all ${textSecondary}`} data-testid="public-log-url-preview">
              {draft && draftProblem ? (
                <span className="text-[var(--status-error)]">{draftProblem}</span>
              ) : (
                <>Your page: <span className={`font-medium ${textPrimary}`}>{previewUrl}</span></>
              )}
            </p>
          </div>

          <Switch
            enabled={saved.show_finish_lines}
            disabled={saving}
            onChange={() => save({ show_finish_lines: !saved.show_finish_lines })}
            label="Show my finish lines"
            description="Also list the last 20 finish lines you marked Done. Otherwise only counts are shown."
            testId="toggle-public-log-finish-lines"
          />

          {saveError && <p className="mt-2 text-sm text-[var(--status-error)]" role="alert" data-testid="public-log-error">{saveError}</p>}

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!live}
              onClick={copyLink}
              className="min-h-11 rounded-full border border-[var(--line)] px-4 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
              data-testid="public-log-copy"
            >
              {copied ? 'Link copied' : 'Copy link'}
            </button>
            <button
              type="button"
              disabled={!live}
              onClick={() => openShareWindow(linkedInShareUrl(liveUrl))}
              className="px-4 py-2 rounded-full text-sm font-semibold bg-[#0A66C2] text-white disabled:opacity-50"
              data-testid="public-log-share-linkedin"
            >
              Share to LinkedIn
            </button>
            <button
              type="button"
              disabled={!live}
              onClick={() => openShareWindow(xShareUrl(liveUrl, publicLogShareText()))}
              className="px-4 py-2 rounded-full text-sm font-semibold bg-[#202124] text-white disabled:opacity-50"
              data-testid="public-log-share-x"
            >
              Share to X
            </button>
            {live && (
              <a
                href={`/log/${saved.handle}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-full text-sm font-semibold text-app-action hover:underline"
                data-testid="public-log-view"
              >
                View page
              </a>
            )}
          </div>
          {!live && (
            <p className={`text-xs mt-2 ${textSecondary}`}>Turn on your public work log to share it.</p>
          )}
        </div>
      )}
    </section>
  );
};

export default PublicWorkLogSettings;
