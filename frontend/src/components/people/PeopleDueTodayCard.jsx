/**
 * PeopleDueTodayCard, compact widget on FocusPage showing contacts whose
 * next_touch_date is today or past. Hidden at count 0. Each row pre-fills
 * AddCommitmentModal with the contact attached and a default title.
 *
 * Gated upstream: parent only renders this when peopleEnabled is true.
 */
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { authFetch } from '../../lib/queryClient';

export default function PeopleDueTodayCard({ uid, onContactClick, isDarkMode }) {
  const { data } = useQuery({
    queryKey: ['people-due-today', uid],
    queryFn: () => authFetch('/api/people/contacts/due-today'),
    enabled: !!uid,
    staleTime: 5 * 60 * 1000,
  });

  const contacts = data?.contacts || [];
  if (!contacts.length) return null;

  return (
    <div
      id="people-due-today-card"
      className={`mb-6 rounded-2xl border p-4 shadow-[var(--shadow-sm)] ${
        isDarkMode
          ? 'border-[#3c4043] bg-[#202124]'
          : 'border-[var(--border-light)] bg-[var(--surface)]'
      }`}
      data-testid="people-due-today-card"
    >
      <p className="text-[10px] tracking-[0.2em] font-bold uppercase text-app-action mb-3">
        {contacts.length === 1
          ? '1 person due for a touch'
          : `${contacts.length} people due for a touch`}
      </p>
      <div className="space-y-1">
        {contacts.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onContactClick(c)}
            className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
              isDarkMode ? 'hover:bg-[#292a2d]' : 'hover:bg-[var(--section-tint)]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-full bg-app-action/15 text-app-action text-xs font-bold flex items-center justify-center shrink-0">
                {(c.name || c.email || '?')[0].toUpperCase()}
              </span>
              <span
                className={`font-medium text-sm truncate ${
                  isDarkMode ? 'text-white' : 'text-[var(--ink)]'
                }`}
              >
                {c.name || c.email || '·'}
              </span>
            </div>
            {c.next_touch_date && (
              <span className="text-xs shrink-0" style={{ color: 'var(--status-warning, #d97706)' }}>
                {c.next_touch_date}
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
