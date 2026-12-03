import React, { useCallback, useEffect, useState } from 'react';
import { LogoMark } from './Logo';
import FirstStep from './ui/FirstStep';
import { AiLoadingState, AiErrorState, AiSkeleton } from './ui/AiCallState';
import useAiCall from '@/hooks/useAiCall';
import { requestSprintLaunch } from './sprintLaunchRequest';

/**
 * CoachPage, the AI coach as a first-class, top-level tab.
 *
 * Surfaces: a coach recommendation (with reasoning + first step) on demand,
 * an ask-anything input, and the reasoning history of everything the coach
 * has told this member. A persistent one-line explainer keeps the promise
 * honest about what this is.
 *
 * Coach name: "Your Productivity Coach" with the mandala as its avatar.
 * The descriptive label keeps the AI distinct from the real Pete Moulton.
 */
export const COACH_NAME = 'Your Productivity Coach';

const API_URL = process.env.REACT_APP_BACKEND_URL;

const authHeaders = () => ({
  Authorization: `Bearer ${localStorage.getItem('ultradia-token')}`,
  'Content-Type': 'application/json',
});

const timeLabel = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
    ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

function executeInSprint(title, onStartSprint) {
  requestSprintLaunch(onStartSprint, title);
}

// Shared hook: put an action item on Google Calendar at the next sprint window.
function useScheduleSprint() {
  const [state, setState] = useState({}); // key -> {status, message}
  const schedule = async (key, title, description) => {
    setState((s) => ({ ...s, [key]: { status: 'loading' } }));
    try {
      const r = await fetch(`${API_URL}/api/coach/schedule-sprint`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ title, description: description || null }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.detail || 'Could not schedule this.');
      const when = new Date(data.start);
      const whenLabel = isNaN(when.getTime())
        ? data.label
        : when.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) +
          ' · ' + when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      setState((s) => ({ ...s, [key]: { status: 'done', message: `On your calendar: ${data.label}, ${whenLabel}` } }));
    } catch (e) {
      setState((s) => ({ ...s, [key]: { status: 'error', message: e.message } }));
    }
  };
  return [state, schedule];
}

function SprintActions({ itemKey, title, description, onStartSprint, scheduleState, onSchedule }) {
  const st = scheduleState[itemKey] || {};
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => executeInSprint(title, onStartSprint)}
          data-testid={`coach-execute-${itemKey}`}
          className="inline-flex items-center gap-2 rounded-full bg-app-action px-4 py-2 font-sans text-sm font-bold text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
        >
          Execute this sprint
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
          </svg>
        </button>
        <button
          onClick={() => onSchedule(itemKey, title, description)}
          disabled={st.status === 'loading' || st.status === 'done'}
          data-testid={`coach-schedule-${itemKey}`}
          className="inline-flex items-center gap-2 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2 font-sans text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)] transition-colors disabled:opacity-50"
        >
          {st.status === 'loading' ? 'Scheduling…' : st.status === 'done' ? 'Scheduled ✓' : 'Schedule in a sprint'}
        </button>
      </div>
      {st.message && (
        <p className={`mt-2 text-xs ${st.status === 'error' ? 'text-red-600' : 'text-[var(--text-secondary)]'}`}>
          {st.message}
        </p>
      )}
    </div>
  );
}

export default function CoachPage({ onStartSprint }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState(null); // null = loading
  const [historyError, setHistoryError] = useState(null);
  const [scheduleState, scheduleSprint] = useScheduleSprint();

  const rec = useAiCall(); // recommendation call
  const ask = useAiCall(); // ask-anything call

  const loadHistory = useCallback(async () => {
    try {
      const r = await fetch(`${API_URL}/api/coach/history`, { headers: authHeaders() });
      if (!r.ok) throw new Error(`history ${r.status}`);
      const data = await r.json();
      setHistory(data.items || []);
      setHistoryError(null);
    } catch (e) {
      setHistory([]);
      setHistoryError('Could not load your coach history.');
    }
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const requestRecommendation = () =>
    rec.run(async () => {
      const r = await fetch(`${API_URL}/api/focus/suggest-intention`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ duration_minutes: 75 }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.detail || 'Your coach is unavailable right now, try again in a moment.');
      if (!data.suggestion) throw new Error('Nothing open to suggest, add a commitment first.');
      return data.suggestion;
    }).then((s) => { if (s) loadHistory(); });

  const submitQuestion = (e) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || ask.loading) return;
    ask.run(async () => {
      const r = await fetch(`${API_URL}/api/coach/ask`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ question: q }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.detail || 'Your coach is unavailable right now, try again in a moment.');
      return { question: q, ...data };
    }).then((a) => { if (a) { setQuestion(''); loadHistory(); } });
  };

  const suggestion = rec.data;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6" data-testid="coach-page">
      {/* Coach identity */}
      <div className="flex items-center gap-3 mb-2">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--section-tint)] border border-[var(--border-light)]">
          <LogoMark className="w-7 h-7" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold text-[var(--ink)]" style={{ fontFamily: 'Roboto, sans-serif' }}>
            {COACH_NAME}
          </h1>
        </div>
      </div>
      {/* Persistent explainer, always visible, spec-verbatim */}
      <p className="text-sm text-[var(--text-secondary)] mb-6" data-testid="coach-explainer">
        AI trained on Pete Moulton's Ultradian Method©. Reads your day, tells you what deserves this sprint.
      </p>

      {/* Ask-anything input */}
      <form onSubmit={submitQuestion} className="mb-4" data-testid="coach-ask-form">
        <div className="flex gap-2">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={500}
            placeholder="Ask anything. What deserves your next Sprint?"
            data-testid="coach-ask-input"
            className="flex-1 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-5 py-3 text-[var(--ink)] placeholder-[var(--text-light)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action"
          />
          <button
            type="submit"
            disabled={!question.trim() || ask.loading}
            data-testid="coach-ask-submit"
            className="rounded-full bg-app-action px-6 py-3 font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Ask
          </button>
        </div>
      </form>

      {/* Ask result */}
      {ask.loading && (
        <AiLoadingState
          elapsed={ask.elapsed}
          slow={ask.slow}
          onRetry={ask.retry}
          messages={['Thinking…', 'Reading your rhythm and commitments…', 'Almost there…']}
          testId="coach-ask-loading"
        />
      )}
      {!ask.loading && ask.error && (
        <div className="mb-6">
          <AiErrorState error={ask.error} onRetry={ask.retry} testId="coach-ask-error">
            {ask.lastGood && <AnswerCard item={ask.lastGood} />}
          </AiErrorState>
        </div>
      )}
      {!ask.loading && !ask.error && ask.data && (
        <div className="mb-6" data-testid="coach-ask-answer">
          <AnswerCard item={ask.data} />
        </div>
      )}

      {/* Recommendation */}
      <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6 mb-8" data-testid="coach-recommendation-card">
        <p className="font-sans text-[11px] font-bold tracking-[0.2em] uppercase text-app-action mb-2">
          Recommendation
        </p>
        {rec.loading ? (
          <AiLoadingState
            elapsed={rec.elapsed}
            slow={rec.slow}
            onRetry={rec.retry}
            messages={['Reading your rhythm and commitments…', 'Weighing deadlines against your energy…', 'Almost there…']}
            testId="coach-rec-loading"
          />
        ) : rec.error ? (
          <AiErrorState error={rec.error} onRetry={rec.retry} testId="coach-rec-error" />
        ) : suggestion ? (
          <div>
            <h3 className="text-[var(--ink)] font-semibold leading-snug mb-1.5" style={{ fontSize: 'clamp(1.1rem, 2vw, 1.35rem)' }}>
              {suggestion.intention}
            </h3>
            {suggestion.reason && (
              <p className="font-sans text-sm text-[var(--text-secondary)] mb-4">{suggestion.reason}</p>
            )}
            {suggestion.first_step && (
              <div className="mb-4">
                <FirstStep>{suggestion.first_step}</FirstStep>
              </div>
            )}
            <SprintActions
              itemKey="live-rec"
              title={suggestion.intention}
              description={[suggestion.reason, suggestion.first_step && `First step: ${suggestion.first_step}`].filter(Boolean).join('\n')}
              onStartSprint={onStartSprint}
              scheduleState={scheduleState}
              onSchedule={scheduleSprint}
            />
          </div>
        ) : (
          <div>
            <p className="text-sm text-[var(--text-secondary)] mb-3">
              One bounded call: the coach picks the open Commitment that most deserves your next Sprint, and why.
            </p>
            <button
              onClick={requestRecommendation}
              data-testid="coach-rec-request"
              className="inline-flex items-center gap-2 rounded-full bg-app-action px-5 py-2.5 text-sm font-bold text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
            >
              What deserves my next Sprint?
            </button>
          </div>
        )}
      </div>

      {/* History */}
      <div data-testid="coach-history">
        <h2 className="text-[10px] font-bold tracking-[0.25em] uppercase text-[var(--text-light)] mb-3">
          Coach history
        </h2>
        {history === null ? (
          <AiSkeleton rows={3} testId="coach-history-skeleton" />
        ) : historyError ? (
          <p className="text-sm text-[var(--text-light)]">{historyError}</p>
        ) : history.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6 text-center">
            <p className="text-sm text-[var(--ink)] mb-3">
              Nothing yet. Everything the coach tells you, and why, lands here.
            </p>
            <FirstStep>Ask the coach what deserves your next Sprint.</FirstStep>
          </div>
        ) : (
          <div className="space-y-3">
            {history.map((it) => (
              <HistoryItem
                key={it.id || it.created_at}
                item={it}
                onStartSprint={onStartSprint}
                scheduleState={scheduleState}
                onSchedule={scheduleSprint}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AnswerCard({ item }) {
  return (
    <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5">
      {item.question && (
        <p className="text-xs font-semibold text-[var(--text-light)] mb-2">You asked: {item.question}</p>
      )}
      <p className="text-[15px] text-[var(--ink)] leading-relaxed">{item.answer}</p>
      {item.first_step && (
        <div className="mt-3">
          <FirstStep>{item.first_step}</FirstStep>
        </div>
      )}
    </div>
  );
}

function HistoryItem({ item, onStartSprint, scheduleState, onSchedule }) {
  const isRec = item.kind === 'recommendation';
  return (
    <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4" data-testid="coach-history-item">
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <span className={`text-[10px] font-bold tracking-[0.15em] uppercase ${isRec ? 'text-app-action' : 'text-[var(--text-light)]'}`}>
          {isRec ? 'Recommendation' : 'You asked'}
        </span>
        <span className="text-[11px] text-[var(--text-light)]">{timeLabel(item.created_at)}</span>
      </div>
      {isRec ? (
        <>
          <p className="text-sm font-semibold text-[var(--ink)]">{item.intention}</p>
          {item.reason && <p className="mt-1 text-sm text-[var(--text-secondary)]">{item.reason}</p>}
        </>
      ) : (
        <>
          {item.question && <p className="text-sm font-semibold text-[var(--ink)]">{item.question}</p>}
          {item.answer && <p className="mt-1 text-sm text-[var(--text-secondary)]">{item.answer}</p>}
        </>
      )}
      {item.first_step && (
        <div className="mt-2">
          <FirstStep>{item.first_step}</FirstStep>
        </div>
      )}
      {isRec && item.intention && (
        <SprintActions
          itemKey={item.id || item.created_at}
          title={item.intention}
          description={[item.reason, item.first_step && `First step: ${item.first_step}`].filter(Boolean).join('\n')}
          onStartSprint={onStartSprint}
          scheduleState={scheduleState}
          onSchedule={onSchedule}
        />
      )}
    </div>
  );
}
