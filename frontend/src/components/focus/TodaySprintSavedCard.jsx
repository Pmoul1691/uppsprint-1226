import React, { useEffect, useState } from 'react';
import { SprintRecapInline } from '@/components/SprintRecapModal';

const API_URL = process.env.REACT_APP_BACKEND_URL;

const formatClock = (seconds) => {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
};

export function useRecoveryCountdown(endsAt) {
  const [now, setNow] = useState(() => Date.now());
  const left = endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0;
  useEffect(() => {
    if (!endsAt || left <= 0) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [endsAt, left > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  return left;
}

// Teammate reactions for the Sprint that just wrapped. One request per saved
// Sprint, never a repeating poll.
function useJustEndedRecap(savedId) {
  const [recap, setRecap] = useState(null);
  useEffect(() => {
    if (!savedId) return undefined;
    let cancelled = false;
    const token = localStorage.getItem('ultradia-token');
    if (!token) return undefined;
    fetch(`${API_URL}/api/coworking/overview`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        const last = data?.last_recap;
        if (!cancelled && last?.just_ended && (last.items || []).length) setRecap(last);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [savedId]);
  return recap;
}

/**
 * One-screen Today: the inline "Sprint saved" card inside the timer card.
 * It replaces the post-Sprint pop-ups. Done / Not done never block starting
 * the next Sprint.
 */
export default function TodaySprintSavedCard({
  saved, sprintLength, dailySession, resultSaving,
  onRecordResult, onStartNext, startDisabled, whatsNext, onClose, recap: recapOverride,
}) {
  const recoveryLeft = useRecoveryCountdown(saved?.recoveryEndsAt);
  const [choice, setChoice] = useState(null);
  useEffect(() => { setChoice(null); }, [saved?.id]);
  const fetchedRecap = useJustEndedRecap(recapOverride === undefined ? saved?.id : null);
  const recap = recapOverride === undefined ? fetchedRecap : recapOverride;
  if (!saved) return null;
  const minutes = Math.max(0, Math.round(Number(saved.minutes) || 0));
  const canRecord = Boolean(dailySession?.id) && !dailySession.result;
  // The daily session may close once a result is saved, so remember the tap.
  const result = dailySession?.result || (!canRecord ? choice : null);
  const record = (value) => { setChoice(value); onRecordResult?.(value); };

  return (
    <div className="space-y-3" data-testid="today-sprint-saved">
      <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#28784a]">Sprint saved</p>
            <p className="mt-1 break-words text-base font-semibold text-[var(--ink)]" data-testid="today-sprint-saved-title">{saved.title || 'Focused work'}</p>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]" data-testid="today-sprint-saved-minutes">
              {minutes === 1 ? '1 minute focused' : `${minutes} minutes focused`}
            </p>
          </div>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close Sprint saved" className="-mr-1 -mt-1 inline-flex min-h-10 min-w-10 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface)]" data-testid="today-sprint-saved-close">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </button>
          )}
        </div>

        {recoveryLeft > 0 && (
          <p className="mt-3 rounded-xl bg-[#eaf5ee] px-3 py-2 text-sm text-[#28784a]" role="timer" aria-live="off" data-testid="today-recovery-countdown">
            Recovery: <span className="font-semibold tabular-nums">{formatClock(recoveryLeft)}</span> left. Step away, then come back.
          </p>
        )}

        {canRecord && (
          <div className="mt-3" data-testid="today-sprint-saved-result">
            <p className="text-sm text-[var(--text-secondary)]">Did you finish it?</p>
            <div className="mt-2 flex gap-2">
              <button type="button" disabled={resultSaving} onClick={() => record('done')} className="min-h-10 flex-1 rounded-full border border-[var(--ink)] px-4 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-50 sm:flex-none" data-testid="today-sprint-saved-done">Done</button>
              <button type="button" disabled={resultSaving} onClick={() => record('not_done')} className="min-h-10 flex-1 rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)] disabled:opacity-50 sm:flex-none" data-testid="today-sprint-saved-not-done">Not done</button>
            </div>
          </div>
        )}
        {result && (
          <p className="mt-3 text-sm text-[var(--text-secondary)]" data-testid="today-sprint-saved-recorded">
            {result === 'done' ? 'Marked done. Nice work.' : 'Saved as not done. It stays on your list.'}
          </p>
        )}
      </div>

      <button type="button" onClick={onStartNext} disabled={startDisabled} className="min-h-12 w-full rounded-full bg-app-action px-5 py-3 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:cursor-not-allowed disabled:opacity-50" data-testid="today-start-next">
        Start next {sprintLength}-minute Sprint
      </button>
      {whatsNext}

      {recap && <div className="[&>div]:p-4" data-testid="today-sprint-saved-recap"><SprintRecapInline recap={recap} /></div>}
    </div>
  );
}
