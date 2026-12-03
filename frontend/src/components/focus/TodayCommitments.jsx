import { useState, useRef } from 'react';
import { rankCommitments } from './whatsNext';
import { authFetch, queryClient } from '@/lib/queryClient';
import { CommitmentRow, EmptyState } from '@/components/shared/Stage1Components';

function CommitmentNotes({ commitmentId, count }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notes, setNotes] = useState(null);
  const [error, setError] = useState('');
  const loadNotes = async (retry = false) => {
    if (retry) setOpen(true);
    else setOpen((value) => !value);
    if (!retry && notes !== null) return;
    setLoading(true);
    setError('');
    try {
      const result = await authFetch(`/api/outreach/notes?commitment_id=${encodeURIComponent(commitmentId)}&limit=10`);
      setNotes(result?.notes || []);
    } catch {
      setError('Notes could not be loaded. Try again.');
    } finally {
      setLoading(false);
    }
  };
  if (!count) return null;
  return (
    <div className="mt-2">
      <button type="button" onClick={() => loadNotes()} aria-expanded={open} className="min-h-11 text-xs text-[var(--text-secondary)] underline underline-offset-2" data-testid={`commitment-note-count-${commitmentId}`}>
        {count} {count === 1 ? 'note' : 'notes'}
      </button>
      {open && <div className="mt-1 rounded-xl bg-[var(--paper)] px-3 py-2" data-testid={`commitment-inline-notes-${commitmentId}`}>
        {loading ? <p className="text-xs text-[var(--text-secondary)]">Loading notes…</p>
          : error ? <p role="alert" className="text-xs text-[var(--status-error)]">{error}<button type="button" onClick={() => loadNotes(true)} className="ml-1 min-h-11 px-2 underline">Retry</button></p>
            : notes?.map((note) => <p key={note.id} className="border-b border-[var(--border-light)] py-2 text-sm last:border-0">{note.text}</p>)}
      </div>}
    </div>
  );
}

// One ordering for the open list, so "next" on Today matches what members see.
export const orderOpenCommitments = (commitments = [], launchCommitmentId = null) => {
  const ranked = rankCommitments(commitments.filter((item) => !item.completed));
  const explicitChoice = launchCommitmentId == null
    ? null
    : ranked.find((item) => String(item.id) === String(launchCommitmentId));
  return [
    ...(explicitChoice ? [explicitChoice] : []),
    ...ranked.filter((item) => item !== explicitChoice),
  ];
};

const TodayCommitments = ({
  commitments = [],
  activeTask,
  apiUrl,
  token,
  setCommitments,
  launchCommitmentId,
  onStartSprint,
  onAddCommitment,
  initialVisibleCount = 20,
  selectedCommitmentId = '',
  onFocusOnThis,
  onSelectRow,
  filter = 'all',
  googleListNames = {},
  showHeader = true,
  showAddButton = true,
  allowance,
  noteCounts = {},
}) => {
  const [visibleCount, setVisibleCount] = useState(initialVisibleCount);
  const [savingIds, setSavingIds] = useState({});
  const [errors, setErrors] = useState({});
  const inFlight = useRef(new Set());
  const openCommitments = orderOpenCommitments(commitments, launchCommitmentId);
  const completedCommitments = commitments.filter((item) => item.completed);
  const isGoogleTask = (item) => Boolean(item.importedFromGoogle || item.google_task_id || item.googleTaskId || item.googleListId);
  const filteredCommitments = [
    ...openCommitments,
    ...completedCommitments,
  ].filter((item) => filter === 'all' || (filter === 'google' ? isGoogleTask(item) : !isGoogleTask(item)));
  const visibleCommitments = filteredCommitments.slice(0, visibleCount);
  const dueLabel = (commitment) => {
    if (!commitment.scheduled_date) return commitment.deadline
      ? new Date(commitment.deadline).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      : commitment.due;
    const date = new Date(`${commitment.scheduled_date}T00:00:00`);
    if (Number.isNaN(date.getTime())) return commitment.scheduled_date;
    const todayDate = new Date();
    todayDate.setHours(0, 0, 0, 0);
    const days = Math.round((date.getTime() - todayDate.getTime()) / 86400000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Tomorrow';
    if (commitment.recurrence === 'weekdays' && days <= 3) return 'Next weekday';
    if (commitment.recurrence === 'weekly') return `Next ${date.toLocaleDateString(undefined, { weekday: 'long' })}`;
    if (commitment.recurrence === 'monthly') return 'Next month';
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  const markComplete = async (commitment) => {
    const id = commitment.id;
    if (!id || inFlight.current.has(id)) return;
    inFlight.current.add(id);
    setSavingIds((current) => ({ ...current, [id]: true }));
    setErrors((current) => ({ ...current, [id]: null }));
    const completedAt = new Date().toISOString();
    try {
      const response = await fetch(`${apiUrl}/api/commitments/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ completed: true, status: 'completed', completed_at: completedAt }),
      });
      if (!response.ok) throw new Error('Could not save this Commitment.');
      setCommitments((current) => current.map((item) => String(item.id) === String(id)
        ? { ...item, completed: true, status: 'completed', completedAt, completed_at: completedAt }
        : item));
      queryClient.invalidateQueries({ queryKey: ['commitments'] });
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      window.dispatchEvent(new CustomEvent('ultradia-people-note-prompt', { detail: { commitmentId: id } }));
    } catch (error) {
      setErrors((current) => ({ ...current, [id]: error.message || 'Could not save this Commitment. Try again.' }));
    } finally {
      inFlight.current.delete(id);
      setSavingIds((current) => ({ ...current, [id]: false }));
    }
  };

  const isActiveCommitment = (commitment) => Boolean(activeTask && (
    (activeTask.id != null && String(activeTask.id) === String(commitment.id))
    || (activeTask.title && commitment.title && activeTask.title.trim() === commitment.title.trim())
  ));

  return (
    <section className="mx-auto mt-6 w-full max-w-3xl" aria-labelledby="today-commitments-title" data-testid="today-open-commitments">
      {showHeader && <div className="flex items-end justify-between gap-4 border-b border-[var(--border-light)] pb-3">
        <div>
          <h2 id="today-commitments-title" className="mt-1.5 text-[22px] font-semibold leading-tight text-[var(--ink)]" style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}>Commitments</h2>
        </div>
        {showAddButton && <button
          type="button"
          onClick={onAddCommitment}
          data-testid="today-add-commitment"
          className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action"
        >
          Add Commitment
        </button>}
      </div>}

      {filteredCommitments.length === 0 ? (
        <EmptyState className="mt-4" title="Name your next Commitment above." />
      ) : (
        <ul className="divide-y divide-[var(--border-light)]">
          {visibleCommitments.map((commitment) => {
            const active = isActiveCommitment(commitment);
            const google = isGoogleTask(commitment);
            const selected = !commitment.completed && String(commitment.id) === String(selectedCommitmentId);
            const due = dueLabel(commitment);
            const repeatLabel = commitment.recurrence === 'weekdays'
              ? 'Weekdays'
              : commitment.recurrence === 'daily'
                ? 'Every day'
                : commitment.recurrence === 'weekly'
                  ? 'Weekly'
                  : commitment.recurrence === 'monthly' ? 'Monthly' : null;
            return (
              <li key={commitment.id} className={`flex flex-col gap-3 rounded-xl px-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${selected ? 'bg-[var(--app-action-dim)]' : ''} ${commitment.completed ? 'opacity-70' : ''}`} data-testid={`today-commitment-${commitment.id}`}
                onClick={onSelectRow && !commitment.completed ? (event) => {
                  // Tapping the row loads it into the timer; controls keep their own job.
                  if (event.target.closest('button, input, a, select, textarea, label')) return;
                  onSelectRow(commitment);
                } : undefined}
                style={onSelectRow && !commitment.completed ? { cursor: 'pointer' } : undefined}>
                <div className="flex min-w-0 flex-1 items-start gap-4">
                  <CommitmentRow
                    title={commitment.title}
                    description={commitment.description}
                    completed={!!commitment.completed}
                    disabled={!!savingIds[commitment.id] || !!commitment.completed}
                    onToggle={() => { if (!commitment.completed) markComplete(commitment); }}
                    checkboxLabel={commitment.completed ? `${commitment.title} complete` : `Mark ${commitment.title} complete`}
                    checkboxTestId={`today-complete-commitment-${commitment.id}`}
                    className="min-w-0 flex-1 items-start"
                  >
                    <div className="min-w-0">
                    {active && <p className="mt-1 text-xs text-[var(--text-secondary)]">Active in this Sprint. Checking it off won’t end your Sprint.</p>}
                    <CommitmentNotes commitmentId={commitment.id} count={Number(noteCounts[commitment.id] || 0)} />
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
                      {due && <span>{due}</span>}
                      {repeatLabel && <span className="inline-flex items-center gap-1 rounded-full bg-[var(--section-tint)] px-2 py-0.5">↻ {repeatLabel}</span>}
                      {google && <span className="inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[#1a73e8]">Google Tasks{(commitment.googleListName || googleListNames[commitment.google_list_id]) ? ` · ${commitment.googleListName || googleListNames[commitment.google_list_id]}` : ''}</span>}
                    </p>
                    {errors[commitment.id] && (
                      <p className="mt-1 text-sm text-[var(--status-error)]" role="alert">
                        {errors[commitment.id]} Select the checkbox to retry.
                      </p>
                    )}
                    </div>
                  </CommitmentRow>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onFocusOnThis?.(commitment);
                    onStartSprint?.(commitment);
                  }}
                  disabled={!!activeTask || !!commitment.completed}
                  data-testid={`today-start-commitment-${commitment.id}`}
                  data-walkthrough-target="start-sprint"
                  className={`inline-flex min-h-10 shrink-0 items-center justify-center self-start whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:cursor-not-allowed disabled:opacity-50 sm:self-auto ${selected ? 'border-app-action bg-[var(--app-action)] text-[var(--app-on-action)]' : 'border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]'}`}
                >
                  {selected ? 'Focusing' : 'Focus on this'}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {filteredCommitments.length > visibleCount && (
        <button
          type="button"
          onClick={() => setVisibleCount((count) => count + 20)}
          data-testid="today-load-more-commitments"
          className="mt-3 min-h-10 rounded-full px-4 py-2 text-sm font-semibold text-app-action underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action"
        >
          Load more Commitments
        </button>
      )}
    </section>
  );
};

export default TodayCommitments;
