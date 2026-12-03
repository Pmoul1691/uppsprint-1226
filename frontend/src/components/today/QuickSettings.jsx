import { useEffect, useRef, useState } from 'react';
import { authFetch } from '@/lib/queryClient';

// The few settings people actually change. Each saves the moment it flips.
export const QUICK_TOGGLES = Object.freeze([
  { key: 'sprint_reminders', label: 'Sprint reminders', hint: 'A nudge when your next Sprint is due.' },
  { key: 'daily_digest', label: 'Morning email', hint: 'Your day’s Commitments, each morning.' },
  { key: 'weekly_summary', label: 'Friday results email', hint: 'What you got done this week.' },
]);

function Toggle({ id, label, hint, checked, disabled, onChange, testId }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-2">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-semibold text-[var(--ink)]">{label}</label>
        {hint && <p className="text-xs text-[var(--text-secondary)]">{hint}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        data-testid={testId}
        className={`relative inline-flex h-11 w-[3.75rem] shrink-0 items-center rounded-full p-1.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:opacity-50 ${checked ? 'bg-app-action' : 'bg-[var(--border-light)]'}`}
      >
        <span className={`block h-8 w-8 rounded-full bg-[var(--surface)] shadow-sm transition-transform ${checked ? 'translate-x-4' : 'translate-x-0'}`} />
      </button>
    </div>
  );
}

/**
 * Settings sheet body. Auto-saves; there is no Save button. The full
 * preference list is still one tap away inside the same sheet.
 */
export default function QuickSettings({ isDarkMode, setIsDarkMode, fullSettings = null }) {
  const [prefs, setPrefs] = useState(null);
  const [status, setStatus] = useState({ state: 'idle', text: '' });
  const [showAll, setShowAll] = useState(false);
  const latest = useRef(null);

  useEffect(() => {
    let cancelled = false;
    authFetch('/api/notifications/preferences')
      .then((data) => { if (!cancelled) { latest.current = data?.preferences || {}; setPrefs(latest.current); } })
      .catch(() => { if (!cancelled) setStatus({ state: 'error', text: 'Settings couldn’t load. Close and try again.' }); });
    return () => { cancelled = true; };
  }, []);

  const save = async (key, value) => {
    const previous = latest.current;
    // The server replaces every listed key, so always send the full set.
    const next = { ...previous, [key]: value };
    latest.current = next;
    setPrefs(next);
    setStatus({ state: 'saving', text: 'Saving…' });
    try {
      await authFetch('/api/notifications/preferences', { method: 'PUT', body: JSON.stringify(next) });
      setStatus({ state: 'saved', text: 'Saved' });
    } catch {
      latest.current = previous;
      setPrefs(previous);
      setStatus({ state: 'error', text: 'That didn’t save. Try again.' });
    }
  };

  return (
    <div data-testid="quick-settings">
      <div className="divide-y divide-[var(--border-light)]">
        {QUICK_TOGGLES.map((toggle) => (
          <Toggle
            key={toggle.key}
            id={`quick-setting-${toggle.key}`}
            label={toggle.label}
            hint={toggle.hint}
            checked={Boolean(prefs?.[toggle.key])}
            disabled={!prefs}
            onChange={(value) => save(toggle.key, value)}
            testId={`quick-setting-${toggle.key}`}
          />
        ))}
        {setIsDarkMode && (
          <Toggle
            id="quick-setting-dark-mode"
            label="Dark mode"
            hint="Easier on the eyes at night."
            checked={Boolean(isDarkMode)}
            onChange={(value) => setIsDarkMode(value)}
            testId="quick-setting-dark-mode"
          />
        )}
      </div>
      <p className={`mt-2 min-h-5 text-xs ${status.state === 'error' ? 'text-[var(--status-error)]' : 'text-[var(--text-secondary)]'}`} role={status.state === 'error' ? 'alert' : 'status'} data-testid="quick-settings-status">{status.text}</p>
      {fullSettings && (
        <div className="mt-4 border-t border-[var(--border-light)] pt-4">
          <button type="button" aria-expanded={showAll} onClick={() => setShowAll((open) => !open)} className="min-h-11 text-sm font-semibold text-[var(--ink)] underline underline-offset-4" data-testid="quick-settings-all">
            {showAll ? 'Hide other settings' : 'All settings'}
          </button>
          {showAll && <div className="mt-3">{fullSettings}</div>}
        </div>
      )}
    </div>
  );
}
