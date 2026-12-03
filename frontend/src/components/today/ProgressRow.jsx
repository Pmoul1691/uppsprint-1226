import useTodayProgress, { progressSummary } from '@/hooks/useTodayProgress';
import { ChevronDown } from 'lucide-react';

/**
 * One line under Today's plan bar: today's Sprints, focus time and streak.
 * Tapping it expands the full Progress dashboard in place.
 */
export default function ProgressRow({ expanded = false, onToggle }) {
  const { data, isError } = useTodayProgress();
  const text = data ? progressSummary(data) : isError ? 'Progress is unavailable right now' : 'Loading today’s progress…';
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls="today-panel-progress"
      className="mt-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-1 text-left text-sm text-[var(--text-secondary)] hover:text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action"
      data-testid="today-progress-row"
    >
      <span className="min-w-0 truncate" data-testid="today-progress-summary">{text}</span>
      <ChevronDown size={16} strokeWidth={1.5} className={`shrink-0 motion-safe:transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );
}
