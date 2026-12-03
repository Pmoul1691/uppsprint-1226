import { useQuery } from '@tanstack/react-query';
import { authFetch } from '@/lib/queryClient';

// One shared source for Today's numbers: the Progress row, the Progress
// dashboard and the coach note all read /api/stats/today-progress, which
// counts in the member's own local day. That keeps them from disagreeing.
export const TODAY_PROGRESS_KEY = ['stats', 'today-progress'];

export default function useTodayProgress({ enabled = true } = {}) {
  return useQuery({
    queryKey: TODAY_PROGRESS_KEY,
    queryFn: () => authFetch('/api/stats/today-progress'),
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

export const formatFocusMinutes = (minutes) => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total < 60) return `${total}m`;
  return `${Math.floor(total / 60)}h ${total % 60}m`;
};

/** "2 Sprints · 2h 30m focus · 4-day streak" */
export function progressSummary(progress) {
  if (!progress) return '';
  const sprints = Number(progress.sprints_today || 0);
  const streak = Number(progress.streak_days || 0);
  return [
    `${sprints} ${sprints === 1 ? 'Sprint' : 'Sprints'} today`,
    `${formatFocusMinutes(progress.focus_minutes_today)} focus`,
    streak > 0 ? `${streak}-day streak` : 'Start a streak today',
  ].join(' · ');
}

/** Local calendar date label for the API's YYYY-MM-DD local_date. */
export function localDateLabel(localDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate || '')) return '';
  return new Date(`${localDate}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}
