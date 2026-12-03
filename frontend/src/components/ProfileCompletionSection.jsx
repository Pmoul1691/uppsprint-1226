import React, { useEffect, useMemo, useState } from 'react';
import { OCCUPATIONS } from './onboarding/occupations';
import { getTimezoneOptions } from './ProfileCompletionGate';

const API_URL = process.env.REACT_APP_BACKEND_URL || '';
const currentTimezone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

export default function ProfileCompletionSection({ user, showWhenComplete = false }) {
  const [fields, setFields] = useState({ first_name: '', last_name: '', occupation: '', timezone: currentTimezone() });
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const token = localStorage.getItem('ultradia-token') || '';
  const timezones = useMemo(() => getTimezoneOptions(fields.timezone), [fields.timezone]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/profile/completion`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('Profile details could not be loaded.')))
      .then((data) => {
        if (cancelled) return;
        const current = data.fields || {};
        setFields({
          first_name: current.first_name || user?.first_name || '',
          last_name: current.last_name || user?.last_name || '',
          occupation: current.occupation || user?.occupation || '',
          timezone: current.timezone || currentTimezone(),
        });
        setVisible(!data.complete);
      })
      .catch(() => { if (!cancelled) setMessage('Profile details could not be loaded right now.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token, user?.user_id, user?.id]);

  if (loading) return null;
  if (!visible) {
    // The Today profile sheet confirms a finished profile instead of going blank.
    return showWhenComplete ? (
      <p className="mb-4 rounded-2xl bg-[var(--section-tint)] p-4 text-sm text-[var(--ink)]" role="status" data-testid="profile-completion-done">
        {message || 'Your profile is complete.'}
      </p>
    ) : null;
  }
  const update = (key) => (event) => setFields((current) => ({ ...current, [key]: event.target.value }));
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch(`${API_URL}/api/profile/completion`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(fields),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || 'Those details could not be saved.');
      setVisible(false);
      setMessage('Profile details saved.');
    } catch (error) {
      setMessage(error.message || 'Those details could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mb-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5" data-testid="profile-completion-section">
      <h2 className="font-display text-xl font-semibold text-[var(--ink)]">A few details about you</h2>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">You can finish this whenever it suits you.</p>
      <form onSubmit={save} className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-[var(--ink)]">First name
          <input value={fields.first_name} onChange={update('first_name')} required className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 text-[var(--ink)]" />
        </label>
        <label className="text-sm font-medium text-[var(--ink)]">Last name
          <input value={fields.last_name} onChange={update('last_name')} required className="mt-1 min-h-11 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 text-[var(--ink)]" />
        </label>
        <label className="text-sm font-medium text-[var(--ink)]">What do you do?
          {React.createElement('select', {
            value: fields.occupation,
            onChange: update('occupation'),
            required: true,
            className: 'mt-1 min-h-11 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 text-[var(--ink)]',
            'aria-label': 'What do you do?',
          }, [
            React.createElement('option', { key: 'empty', value: '' }, 'Choose one'),
            ...OCCUPATIONS.filter((item) => item.value !== 'Other').map((item) =>
              React.createElement('option', { key: item.value, value: item.value }, item.label)),
            ...(fields.occupation && !OCCUPATIONS.some((item) => item.value === fields.occupation)
              ? [React.createElement('option', { key: fields.occupation, value: fields.occupation }, fields.occupation)]
              : []),
          ])}
        </label>
        <label className="text-sm font-medium text-[var(--ink)]">Time zone
          {React.createElement('select', {
            value: fields.timezone,
            onChange: update('timezone'),
            required: true,
            className: 'mt-1 min-h-11 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 text-[var(--ink)]',
            'aria-label': 'Time zone',
          }, timezones.map((timezone) =>
            React.createElement('option', { key: timezone, value: timezone }, timezone.replaceAll('_', ' '))))}
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button type="submit" disabled={saving} className="min-h-11 rounded-full bg-app-action px-5 py-2 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50">{saving ? 'Saving…' : 'Save details'}</button>
          {message && <p className="text-sm text-[var(--text-secondary)]" role="status">{message}</p>}
        </div>
      </form>
    </section>
  );
}
