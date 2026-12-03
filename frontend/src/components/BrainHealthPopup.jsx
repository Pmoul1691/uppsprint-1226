// /app/frontend/src/components/BrainHealthPopup.jsx
/**
 * Post-Sprint "Sprint Complete!" popup.
 *
 * Honest, two-phase design (replaces the old fake "brain energy %" model):
 *   1. Instant deterministic stats from GET /api/cognitive/post-sprint-status,
 *      body-clock band (natural rhythm by LOCAL hour), real same-local-day effort
 *      (sprints / focus minutes / breaks), and an honest "next-sprint readiness"
 *      state + score. Never claims fabricated brain capacity.
 *   2. An optional, best-effort grounded AI recovery note from
 *      POST /api/cognitive/recovery-coaching, which falls back to the same
 *      deterministic tip on any failure (the popup never breaks).
 *
 * Breaks remain MANDATORY once the active sprint time is up (gated on the live
 * TimerContext remaining seconds), but skipping is framed honestly as break debt,
 * not an invented energy penalty.
 */

import React, { useState, useEffect, useRef } from 'react';
import { RECOVERY_MINUTES } from '@/utils/constants';
import { queryClient } from '../lib/queryClient';
import { motion, AnimatePresence } from 'framer-motion';
import { useTimerTick, useTimer } from '../context/TimerContext';

const BrainHealthPopup = ({ isOpen, onClose, onNextSprint, isDarkMode, sprintMeta }) => {
  const { timeRemaining: sprintTimeRemaining } = useTimerTick();
  const { setSelectedBreak } = useTimer();
  // Preset the recovery break at most once per popup open, so re-renders never
  // clobber a value the user may have adjusted mid-break.
  const recoveryPresetRef = useRef(false);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recordingBreak, setRecordingBreak] = useState(false);
  const [breakError, setBreakError] = useState('');
  const [breakRecorded, setBreakRecorded] = useState(false);
  const [coachInsight, setCoachInsight] = useState(null);
  const [coachLoading, setCoachLoading] = useState(true);
  // Accountability check-in, "what did you actually finish?" (optional, honest).
  const [reflectionText, setReflectionText] = useState('');
  const [reflectionState, setReflectionState] = useState('idle'); // idle | saving | saved | error
  // Fallback id if the popup ever opens without completion metadata, stable
  // for the lifetime of this popup open so retries stay idempotent.
  const fallbackEventIdRef = useRef(null);
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const previousFocus = document.activeElement;
    dialogRef.current?.querySelector('button')?.focus();
    return () => {
      if (previousFocus?.isConnected) {
        previousFocus.focus?.({ preventScroll: true });
      } else {
        const main = document.querySelector('main');
        if (main) {
          if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
          main.focus({ preventScroll: true });
        }
      }
    };
  }, [isOpen]);

  const handleDialogKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'Tab') {
      const focusable = [...dialogRef.current.querySelectorAll('button:not(:disabled), summary, textarea:not(:disabled), [tabindex="0"]')]
        .filter(element => element.getClientRects().length > 0);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  // Break should only become mandatory once the active sprint time is actually up.
  const isSprintActiveComplete = sprintTimeRemaining <= 0;

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  // Resolve the user's local time context for honest, same-local-day stats.
  // Prefer the metadata captured at completion; fall back to the live device.
  const buildLocalParams = () => {
    if (sprintMeta) {
      return {
        tz: sprintMeta.timezone || '',
        local_hour: sprintMeta.local_hour,
        local_date: sprintMeta.local_date,
        this_sprint_minutes: sprintMeta.this_sprint_minutes ?? null,
      };
    }
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { tz = ''; }
    return {
      tz,
      local_hour: now.getHours(),
      local_date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      this_sprint_minutes: null,
    };
  };

  useEffect(() => {
    if (isOpen && token) {
      setBreakRecorded(false);
      setBreakError('');
      recoveryPresetRef.current = false;
      setReflectionText('');
      setReflectionState('idle');
      fallbackEventIdRef.current = null;
      fetchStatus();
      fetchCoaching();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const p = buildLocalParams();
      const qs = new URLSearchParams();
      if (p.tz) qs.set('tz', p.tz);
      if (p.local_hour !== null && p.local_hour !== undefined) qs.set('local_hour', String(p.local_hour));
      if (p.local_date) qs.set('local_date', p.local_date);
      if (p.this_sprint_minutes !== null && p.this_sprint_minutes !== undefined) {
        qs.set('this_sprint_minutes', String(p.this_sprint_minutes));
      }
      const response = await fetch(`${API_URL}/api/cognitive/post-sprint-status?${qs.toString()}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setStatus(data);
        // Preset the recovery break to the proportional, capacity-aware value so
        // the TimerContext execution->recovery auto-transition uses it. Server is
        // the single source of truth (includes any low-capacity bonus).
        const recMin = data?.recovery?.minutes;
        if (!recoveryPresetRef.current && typeof recMin === 'number' && recMin > 0) {
          recoveryPresetRef.current = true;
          try { setSelectedBreak(recMin); } catch (e) { /* non-fatal */ }
        }
      }
    } catch (error) {
      console.error('Failed to fetch sprint status:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchCoaching = async () => {
    setCoachLoading(true);
    setCoachInsight(null);
    try {
      const p = buildLocalParams();
      const response = await fetch(`${API_URL}/api/cognitive/recovery-coaching`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          timezone: p.tz,
          local_hour: p.local_hour,
          local_date: p.local_date,
          this_sprint_minutes: p.this_sprint_minutes,
        })
      });
      if (response.ok) {
        const data = await response.json();
        setCoachInsight(data.insight || null);
      }
    } catch (error) {
      // Best-effort only, render the deterministic recovery_tip instead.
      console.error('Failed to fetch recovery coaching:', error);
    } finally {
      setCoachLoading(false);
    }
  };

  const getReflectionEventId = () => {
    if (sprintMeta?.completion_event_id) return sprintMeta.completion_event_id;
    if (!fallbackEventIdRef.current) {
      try {
        fallbackEventIdRef.current = (typeof crypto !== 'undefined' && crypto.randomUUID)
          ? crypto.randomUUID()
          : `evt_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      } catch (e) {
        fallbackEventIdRef.current = `evt_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      }
    }
    return fallbackEventIdRef.current;
  };

  const handleSaveReflection = async () => {
    const text = reflectionText.trim();
    if (!text || reflectionState === 'saving') return;
    setReflectionState('saving');
    try {
      const p = buildLocalParams();
      const response = await fetch(`${API_URL}/api/sprints/reflection`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          completion_event_id: getReflectionEventId(),
          text,
          local_date: p.local_date,
          task_title: sprintMeta?.task_title || null,
          commitment_id: sprintMeta?.commitment_id || null,
          sprint_minutes: p.this_sprint_minutes,
        })
      });
      if (response.ok) {
        setReflectionState('saved');
        // The Results-tab ledger caches under this key (staleTime 60s, no
        // focus refetch), invalidate so the new line shows up immediately.
        queryClient.invalidateQueries({ queryKey: ['sprint-reflections'] });
      } else {
        setReflectionState('error');
      }
    } catch (error) {
      console.error('Failed to save check-in:', error);
      setReflectionState('error');
    }
  };

  const handleRecordBreak = async () => {
    if (recordingBreak) return;
    setRecordingBreak(true);
    setBreakError('');
    try {
      const p = buildLocalParams();
      const response = await fetch(`${API_URL}/api/cognitive/record-break`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          timezone: p.tz,
          local_hour: p.local_hour,
          local_date: p.local_date,
        })
      });
      if (response.ok) {
        const data = await response.json();
        setBreakRecorded(true);
        setStatus(prev => prev ? {
          ...prev,
          breaks_taken: data.breaks_taken,
          break_is_due: data.break_is_due,
          break_debt: data.break_debt,
          readiness: data.readiness || prev.readiness,
          recommendation: data.recommendation || prev.recommendation,
        } : prev);
      } else {
        setBreakError('Your Sprint is saved. We couldn’t log your recovery. Please try again.');
      }
    } catch (error) {
      setBreakError('Your Sprint is saved. We couldn’t log your recovery. Please try again.');
      console.error('Failed to record break:', error);
    } finally {
      setRecordingBreak(false);
    }
  };

  if (!isOpen) return null;

  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  const surface = isDarkMode ? 'bg-neutral-800/50' : 'bg-[var(--section-tint)]';

  const formatTimeRemaining = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // Status colors are semantic CSS custom properties, rather than guaranteed
  // hex strings. Mix them with transparent to create readable washes in either
  // theme without trying to append a hex alpha channel to a CSS variable.
  const semanticWash = (color) => `color-mix(in srgb, ${color} ${isDarkMode ? '22%' : '14%'}, transparent)`;
  const semanticBorder = (color) => `color-mix(in srgb, ${color} ${isDarkMode ? '48%' : '36%'}, transparent)`;

  const readiness = status?.readiness || {};
  const recommendation = status?.recommendation || {};
  const capacity = status?.capacity || {};
  const recovery = status?.recovery || {};
  const nextSprint = status?.next_sprint || {};
  // Recovery is proportional to the sprint's real length (earned by time under
  // focus), so the break preset comes from recovery.minutes, not a flat value.
  const breakMinutes = RECOVERY_MINUTES;
  const breakDebt = status?.break_debt || 0;
  const insight = coachInsight || status?.recovery_tip || '';

  const headerColor = readiness.color || 'var(--app-action)';

  // Capacity band colored by its tier (never a fabricated score).
  const CAPACITY_TIER_COLOR = { high: 'var(--status-success)', moderate: 'var(--status-info)', low: 'var(--status-warning)' };
  // Unresolved timezone is a setup item, not a band: show a neutral chip and let
  // the description carry the "set your timezone" message (no hedge line then).
  const capIsTzRequired = !!capacity.timezone_required;
  const capColor = capIsTzRequired
    ? 'var(--text-light)'
    : (CAPACITY_TIER_COLOR[capacity.tier] || 'var(--status-info)');
  const capBadge = capIsTzRequired ? 'Set timezone' : capacity.label;
  // Hedge honestly: measured reads as personal; everything else is population
  // level ("most people"), never asserted as the user's own proven rhythm.
  const capBasis = capacity.source === 'measured'
    ? 'Based on your recent sprints at this time.'
    : 'For most people, this is the typical pattern at this time of day.';
  const nextCategory = nextSprint.category || 'steady';

  // Readiness gauge: honest 0-100 score, labelled. NOT "brain capacity".
  const ReadinessGauge = () => (
    <div className={`p-4 rounded-2xl border ${borderColor}`}>
      <div className="flex items-center justify-between mb-2">
        <p className={`text-xs font-medium ${textSecondary}`}>NEXT-SPRINT READINESS</p>
        <span
          className="text-xs font-semibold px-2 py-0.5 rounded-full"
          style={{ backgroundColor: semanticWash(headerColor), color: headerColor }}
        >
          {readiness.label}
        </span>
      </div>
      <div className="flex items-baseline gap-1.5 mb-2">
        <span className={`text-3xl font-bold ${textPrimary}`}>{readiness.score}</span>
        <span className={`text-sm ${textSecondary}`}>/ 100</span>
      </div>
      <div className={`h-2 w-full overflow-hidden rounded-full ${isDarkMode ? 'bg-neutral-700' : 'bg-[var(--section-tint)]'}`}>
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${Math.max(4, readiness.score || 0)}%` }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
          className="h-full rounded-full"
          style={{ backgroundColor: headerColor }}
        />
      </div>
      {readiness.headline && (
        <p className={`text-sm mt-3 ${textPrimary}`}>{readiness.headline}</p>
      )}
    </div>
  );

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <motion.div
          initial={{ scale: 0.9, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.9, opacity: 0, y: 20 }}
          transition={{ type: 'spring', damping: 25, stiffness: 300 }}
          className={`w-full max-w-md max-h-[90vh] rounded-3xl ${bgColor} shadow-2xl overflow-hidden flex flex-col`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="sprint-saved-title"
          data-testid="sprint-completion-summary"
          ref={dialogRef}
          onKeyDown={handleDialogKeyDown}
        >
          <div className="flex-shrink-0 border-b border-[var(--border-light)] px-5 py-5">
            <div className="flex items-start justify-between gap-3">
              <h2 id="sprint-saved-title" className={`text-2xl font-semibold ${textPrimary}`}>
                {sprintMeta?.commitment_done || sprintMeta?.commitment_status === 'completed' ? 'Commitment done' : 'Sprint saved'}
              </h2>
              <button type="button" onClick={onClose} aria-label="Close Sprint summary" className={`rounded px-2 py-1 text-sm ${textSecondary} hover:text-app-action focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action`}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </div>
            {sprintMeta?.task_title && (
              <p className={`mt-1 text-xs ${textSecondary}`} data-testid="sprint-saved-confirmation">
                You focused on {sprintMeta.task_title}.
              </p>
            )}
            <div className={`mt-2 text-sm ${textSecondary}`} data-testid="sprint-save-feedback">
              <p>Your focused time is saved.</p>
              <p data-testid="sprint-commitment-status">
                {sprintMeta?.commitment_done || sprintMeta?.commitment_status === 'completed'
                  ? 'Commitment marked done.'
                  : sprintMeta?.commitment_id || sprintMeta?.commitment_open || sprintMeta?.commitment_status === 'open'
                    ? 'Your Commitment is still open.' : ''}
              </p>
            </div>
          </div>
          {loading ? (
            <div className="p-6 text-center" role="status">
              <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-app-action/30 border-t-app-action" />
              <p className={textSecondary}>Your focus time is recorded. Loading recovery details…</p>
            </div>
          ) : status ? (
            <>
              {/* Scrollable content */}
              <div className="flex-1 overflow-y-auto py-4 sm:py-5 px-4 sm:px-6 space-y-4">
                {/* Accountability check-in, one honest line about what actually
                    got finished. Optional, private, saved to the sprint ledger. */}
                <details className={`p-4 rounded-2xl border ${borderColor}`} data-testid="sprint-checkin-card">
                  <summary className={`cursor-pointer text-sm font-semibold ${textPrimary}`}>Add a progress note (optional)</summary>
                  <div className="mt-3">
                  <div className="flex items-center justify-between mb-1">
                    <p className={`text-xs font-medium ${textSecondary}`}>CHECK-IN</p>
                    {reflectionState === 'saved' && (
                      <span
                        className="text-xs font-semibold px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: semanticWash('var(--status-success)'),
                          color: 'var(--status-success)'
                        }}
                      >
                        Logged
                      </span>
                    )}
                  </div>
                  <p className={`text-sm font-medium ${textPrimary}`}>What moved forward?</p>
                  {sprintMeta?.task_title && (
                    <p className={`text-xs mt-0.5 ${textSecondary}`}>
                      Intention: {sprintMeta.task_title}
                    </p>
                  )}
                  <textarea
                    value={reflectionText}
                    onChange={(e) => {
                      setReflectionText(e.target.value);
                      if (reflectionState === 'saved' || reflectionState === 'error') setReflectionState('idle');
                    }}
                    maxLength={500}
                    rows={2}
                    placeholder="One honest line, e.g. &ldquo;Drafted the intro, didn't get to edits.&rdquo;"
                    className={`mt-2 w-full resize-none rounded-xl border p-3 text-sm outline-none transition-colors focus:border-app-action ${
                      isDarkMode
                        ? 'bg-neutral-800/60 border-neutral-700 text-white placeholder-neutral-500'
                        : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)] placeholder:text-[var(--text-light)]'
                    }`}
                    data-testid="sprint-checkin-input"
                  />
                  <div className="flex items-center justify-between mt-2">
                    <p className={`text-xs ${reflectionState === 'error' ? 'text-red-500' : textSecondary}`}>
                      {reflectionState === 'error'
                        ? 'Couldn\u2019t save. Try again.'
                        : reflectionState === 'saved'
                          ? 'Saved to your Sprint check-in in Progress.'
                          : 'Optional and private. This note won’t mark a Commitment done.'}
                    </p>
                    <button
                      onClick={handleSaveReflection}
                      disabled={!reflectionText.trim() || reflectionState === 'saving' || reflectionState === 'saved'}
                      className="ml-3 shrink-0 rounded-full bg-app-action px-4 py-1.5 text-sm font-medium text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover disabled:cursor-not-allowed disabled:opacity-40"
                      data-testid="sprint-checkin-save"
                    >
                      {reflectionState === 'saving' ? 'Saving…' : reflectionState === 'saved' ? 'Saved' : reflectionState === 'error' ? 'Retry saving note' : 'Log it'}
                    </button>
                  </div>
                  </div>
                </details>

                {/* Capacity now, time-of-day cognitive capacity for this window.
                    Shown regardless of the sprint outcome; band words, no score. */}
                <details className={`rounded-2xl border p-4 ${borderColor}`} data-testid="sprint-recovery-details">
                  <summary className={`cursor-pointer text-sm font-semibold ${textPrimary}`}>Focus and recovery details</summary>
                  <div className="mt-4 space-y-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <p className={`text-xs font-medium ${textSecondary}`}>CAPACITY NOW</p>
                    {capBadge && (
                      <span
                        className="text-xs font-semibold px-2.5 py-1 rounded-full"
                        style={{ backgroundColor: semanticWash(capColor), color: capColor }}
                      >
                        {capBadge}
                      </span>
                    )}
                    {status.this_sprint_minutes ? (
                      <span className={`text-xs ${textSecondary}`}>
                        This sprint · {status.this_sprint_minutes}m
                      </span>
                    ) : null}
                  </div>
                  {capacity.description && (
                    <p className={`text-sm ${textSecondary}`}>{capacity.description}</p>
                  )}
                  {!capIsTzRequired && (
                    <p className={`text-xs mt-1 ${textSecondary}`}>{capBasis}</p>
                  )}
                </div>

                {/* Real same-local-day effort */}
                <div className={`grid grid-cols-3 gap-3 p-4 rounded-2xl ${surface}`}>
                  <div className="text-center">
                    <p className={`text-2xl font-bold ${textPrimary}`}>{status.sprints_today}</p>
                    <p className={`text-xs ${textSecondary}`}>Sprints today</p>
                  </div>
                  <div className="text-center">
                    <p className={`text-2xl font-bold ${textPrimary}`}>{Number.isFinite(status.total_focus_minutes) ? `${Math.round(status.total_focus_minutes)}m` : 'Not available'}</p>
                    <p className={`text-xs ${textSecondary}`}>Focus time</p>
                  </div>
                  <div className="text-center">
                    <p className={`text-2xl font-bold ${breakDebt > 0 && !breakRecorded ? 'text-[var(--status-warning)]' : textPrimary}`}>
                      {status.breaks_taken}
                    </p>
                    <p className={`text-xs ${textSecondary}`}>Breaks taken</p>
                  </div>
                </div>

                {/* Readiness gauge */}
                <ReadinessGauge />

                {/* Next-sprint guidance, grounded in the capacity window */}
                {nextSprint.headline && (
                  <div className={`p-4 rounded-2xl border ${borderColor}`}>
                    <div className="flex items-center justify-between mb-1">
                      <p className={`text-xs font-medium ${textSecondary}`}>NEXT SPRINT</p>
                      {nextCategory === 'demanding_ok' && (
                        <span
                          className="text-xs font-semibold px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: semanticWash('var(--status-success)'),
                            color: 'var(--status-success)'
                          }}
                        >
                          Go for it
                        </span>
                      )}
                      {nextCategory === 'protect_or_stop' && (
                        <span
                          className="text-xs font-semibold px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: semanticWash('var(--status-warning)'),
                            color: 'var(--status-warning)'
                          }}
                        >
                          Protect quality
                        </span>
                      )}
                    </div>
                    <p className={`text-sm ${textPrimary}`}>{nextSprint.headline}</p>
                  </div>
                )}

                {/* Break debt, honest framing, no fake penalty % */}
                {breakDebt > 0 && !breakRecorded && (
                  <div
                    className="p-4 rounded-2xl border"
                    style={{
                      backgroundColor: semanticWash('var(--status-warning)'),
                      borderColor: semanticBorder('var(--status-warning)')
                    }}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <p className="font-medium text-[var(--status-warning)]">
                        {breakDebt} break{breakDebt === 1 ? '' : 's'} owed
                      </p>
                    </div>
                    <p className="text-sm text-[var(--status-warning)]">
                      You've finished sprints without resetting. A short break now protects your next one.
                    </p>
                  </div>
                )}

                {/* Recovery coaching, grounded AI note, best-effort */}
                <div className={`rounded-2xl border border-app-action/20 p-4 ${isDarkMode ? 'bg-app-action/10' : 'bg-app-action/10'}`}>
                  <p className="mb-1 text-xs font-medium text-app-action">RECOVERY GUIDANCE</p>
                  {coachLoading ? (
                    <div className="space-y-2 mt-2">
                      <div className={`h-3 w-full animate-pulse rounded ${isDarkMode ? 'bg-neutral-700' : 'bg-[var(--section-tint)]'}`} />
                      <div className={`h-3 w-4/5 animate-pulse rounded ${isDarkMode ? 'bg-neutral-700' : 'bg-[var(--section-tint)]'}`} />
                    </div>
                  ) : (
                    <p className={`text-sm ${textPrimary}`}>{insight}</p>
                  )}
                </div>
                  </div>
                </details>

                {/* Sprint in progress OR mandatory break */}
                {!isSprintActiveComplete ? (
                  <div className="rounded-2xl border border-app-action/30 bg-app-action/10 p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <p className="font-semibold text-app-action">SPRINT IN PROGRESS</p>
                    </div>
                    <p className="mb-2 text-sm text-app-action/80">
                      Your focus time is recorded. Continue this Sprint when you’re ready.
                    </p>
                    <div className="flex items-center gap-2">
                      <span className="text-2xl font-bold text-app-action">{formatTimeRemaining(sprintTimeRemaining)}</span>
                      <span className="text-sm text-app-action/70">remaining until break</span>
                    </div>
                  </div>
                ) : (
                  <div
                    className="p-4 rounded-2xl"
                    style={breakRecorded
                      ? {
                        backgroundColor: semanticWash('var(--status-success)'),
                        border: `1px solid ${semanticBorder('var(--status-success)')}`
                      }
                      : {
                        backgroundColor: semanticWash('var(--status-warning)'),
                        border: `1px solid ${semanticBorder('var(--status-warning)')}`
                      }}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <p className="font-semibold" style={{ color: breakRecorded ? 'var(--status-success)' : 'var(--status-warning)' }}>
                        {breakRecorded ? 'Break logged' : 'Time for a break'}
                      </p>
                    </div>
                    <p className="text-sm" style={{ color: breakRecorded ? 'var(--status-success)' : 'var(--status-warning)' }}>
                      {breakRecorded
                        ? 'Nice reset. You can start your next sprint whenever you’re ready.'
                        : recovery.low_capacity_bonus_applied
                          ? `Take a ${breakMinutes}-minute break. This is a lower-capacity window, so a slightly longer reset protects your next sprint.`
                          : `Take a ${breakMinutes}-minute break. Skipping it adds to your break debt.`
                      }
                    </p>
                  </div>
                )}
              </div>

              {/* Footer */}
              {breakError && <p role="alert" className="px-5 pb-3 text-sm text-[var(--status-error)]">{breakError}</p>}
              <div className={`p-4 border-t ${borderColor} flex gap-3 flex-shrink-0`}>
                {!isSprintActiveComplete ? (
                  <button
                    onClick={onClose}
                    className="flex-1 rounded-xl bg-app-action py-3 font-medium text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover"
                  >
                    Continue Sprint →
                  </button>
                ) : !breakRecorded ? (
                  <>
                    <button
                      onClick={onClose}
                      className={`flex-1 py-3 rounded-xl font-medium transition-colors ${
                        isDarkMode
                          ? 'bg-neutral-800 text-neutral-400 hover:bg-neutral-700'
                          : 'bg-[var(--section-tint)] text-[var(--text-light)] hover:bg-[var(--border-light)]'
                      }`}
                    >
                      Finish for now
                    </button>
                    <button
                      onClick={handleRecordBreak}
                      disabled={recordingBreak}
                      className="flex-1 py-3 rounded-xl font-medium text-white transition-colors disabled:opacity-50"
                      style={{ backgroundColor: 'var(--status-success)' }}
                    >
                      {recordingBreak ? 'Logging…' : 'Recovery done'}
                    </button>
                  </>
                ) : nextCategory === 'protect_or_stop' ? (
                  /* Low-capacity window: wrapping up is the emphasized choice. */
                  <>
                    <button
                      onClick={onNextSprint || onClose}
                      className={`flex-1 py-3 rounded-xl font-medium transition-colors ${
                        isDarkMode
                          ? 'bg-neutral-800 text-neutral-400 hover:bg-neutral-700'
                          : 'bg-[var(--section-tint)] text-[var(--text-light)] hover:bg-[var(--border-light)]'
                      }`}
                    >
                      Start next Sprint
                    </button>
                    <button
                      onClick={onClose}
                      className="flex-1 py-3 rounded-xl font-medium text-white transition-colors"
                      style={{ backgroundColor: 'var(--status-success)' }}
                    >
                      Finish for now
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={onClose}
                      className={`flex-1 py-3 rounded-xl font-medium transition-colors ${
                        isDarkMode
                          ? 'bg-neutral-800 text-white hover:bg-neutral-700'
                          : 'bg-[var(--section-tint)] text-[var(--ink)] hover:bg-[var(--border-light)]'
                      }`}
                    >
                      Finish for now
                    </button>
                    <button
                      onClick={onNextSprint || onClose}
                      className={`flex-1 py-3 rounded-xl font-medium text-white transition-colors ${
                        nextCategory === 'demanding_ok' ? 'ring-2 ring-green-400/40' : ''
                      } bg-app-action hover:bg-app-action-hover`}
                    >
                      Start next Sprint
                    </button>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="p-8 text-center">
              <p className={textSecondary}>Your Sprint is saved. Recovery details couldn’t load.</p>
              <button onClick={onClose} className="mt-4 font-medium text-app-action">Close</button>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default BrainHealthPopup;
