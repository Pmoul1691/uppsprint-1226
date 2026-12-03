import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { setSprintsPerDay } from './sprintConstants';
import { SPRINT_MODEL } from '@/utils/constants';

export default function DailySprintPicker({ user, isToday }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const key = ['daily-sprint-choice', user?.user_id];
  const api = async (method = 'GET', count) => {
    if (method === 'GET') {
      const config = await fetch('/api/sprints/model');
      if (!config.ok) throw new Error('Could not load the Sprint model.');
      const model = await config.json();
      if (model.focus_minutes !== SPRINT_MODEL.focus_minutes || model.recovery_minutes !== SPRINT_MODEL.recovery_minutes) {
        throw new Error('The Sprint model changed. Reload the page to continue.');
      }
    }
    const r = await fetch(`/api/sprints/daily-choice`, {
      method, credentials: 'include',
      headers: { Authorization: `Bearer ${localStorage.getItem('ultradia-token')}`,
        ...(method === 'PUT' ? { 'Content-Type': 'application/json' } : {}) },
      ...(method === 'PUT' ? { body: JSON.stringify({ count }) } : {}),
    });
    if (!r.ok) throw new Error('Could not save your daily Sprint choice. Try again.');
    return r.json();
  };
  const query = useQuery({ queryKey: key, queryFn: () => api(), enabled: !!user?.user_id,
    refetchInterval: 60000, refetchOnWindowFocus: true });
  useEffect(() => {
    if (query.data) setSprintsPerDay(query.data.count);
  }, [query.data?.date, query.data?.count]);
  const choose = async (count) => {
    setSaving(true); setError('');
    try {
      const saved = await api('PUT', count);
      client.setQueryData(key, saved);
      client.invalidateQueries({ queryKey: ['execution-snapshot'] });
      setSprintsPerDay(saved.count);
      setEditing(false);
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };
  if (!query.data) return query.isError ? <p role="alert">Your daily Sprint plan could not load. <button onClick={() => query.refetch()}>Retry</button></p> : null;
  const show = !query.data.chosen || editing;
  if (!show && !isToday) return null;
  return <section className="mx-auto my-4 max-w-3xl rounded-[20px] border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="daily-sprint-picker">
    {show ? <>
      <h2 className="text-xl font-semibold text-[var(--ink)]" style={{ fontFamily: 'var(--font-heading)', letterSpacing: '-0.025em' }}>How many sprints today?</h2>
      <div className="mt-4 flex flex-wrap gap-2">
        {Array.from({ length: 4 }, (_, i) => i + 1).map(n =>
          <button key={n} aria-pressed={query.data.count === n} disabled={saving}
            onClick={() => choose(n)} className={`h-12 w-12 rounded-full border text-base font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-action disabled:opacity-50 ${query.data.count === n ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]' : 'border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]'}`}>{n}</button>)}
      </div>
    </> : <button onClick={() => setEditing(true)} className="text-sm font-medium text-[var(--ink)] underline decoration-[var(--border-light)] underline-offset-4 hover:decoration-[var(--ink)]">Today: {query.data.count} Sprints · {query.data.focus_minutes_goal} focus minutes · Change</button>}
    {query.data.count >= 5 && <p className="mt-3 text-sm text-[var(--text-secondary)]">Most people stop at 4.</p>}
    {error && <p role="alert" className="mt-2 text-sm text-[var(--status-error)]">{error}</p>}
  </section>;
}
