import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';

export default function CoachingWeekEntry() {
  const [context, setContext] = useState(null);

  useEffect(() => {
    let active = true;
    const token = localStorage.getItem('ultradia-token');
    if (!token) return undefined;
    fetch(`${API_URL}/api/coaching-week/context`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => res.ok ? res.json() : null)
      .then((context) => {
        if (active) setContext(context?.enabled ? context : null);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  if (!context) return null;
  return (
    <Link
      to="/coaching-week"
      data-testid="today-coaching-week-entry"
      className="mb-5 flex w-fit items-center gap-2 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--section-tint)]"
    >
      <span className="h-2 w-2 rounded-full bg-app-action" aria-hidden="true" />
      {context.role === 'coach' ? 'Open weekly coaching' : context.role === 'leader' ? 'Review program progress' : 'Review coaching proposals'}
      <span className="text-app-action" aria-hidden="true">→</span>
    </Link>
  );
}
