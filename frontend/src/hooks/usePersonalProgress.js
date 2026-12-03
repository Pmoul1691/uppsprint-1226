import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authFetch } from '@/lib/queryClient';

export const PERSONAL_PROGRESS_KEY = ['stats', 'personal-results'];

export function validatePersonalProgress(data) {
  if (!data || !['sprints_completed', 'commitments_completed', 'focus_minutes'].every(
    key => typeof data[key] === 'number' && Number.isFinite(data[key]) && data[key] >= 0
  ) || !Array.isArray(data.history) || !Array.isArray(data.daily)) {
    throw new Error('Personal progress is unavailable');
  }
  return data;
}

export default function usePersonalProgress(user, period = 'week') {
  const client = useQueryClient();
  const userId = user?.user_id || user?.id;
  useEffect(() => {
    const refresh = () => client.invalidateQueries({ queryKey: PERSONAL_PROGRESS_KEY });
    const unsubscribe = client.getQueryCache().subscribe(event => {
      if (event.type === 'updated' && ['commitments', 'sprint-reflections'].includes(event.query.queryKey[0])
          && ['success', 'invalidate'].includes(event.action?.type)) refresh();
    });
    const events = ['ultradia-sprint-completed', 'ultradia-commitment-completed', 'ultradia-result-saved', 'upsprint:sprint-day-updated'];
    events.forEach(event => window.addEventListener(event, refresh));
    return () => {
      unsubscribe();
      events.forEach(event => window.removeEventListener(event, refresh));
    };
  }, [client]);
  return useQuery({
    queryKey: [...PERSONAL_PROGRESS_KEY, userId, user?.timezone, period],
    queryFn: async () => validatePersonalProgress(await authFetch(`/api/stats/personal-results?period=${period}`)),
    enabled: Boolean(userId),
    staleTime: 0,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
}
