/**
 * PeopleNotePrompt, non-blocking fixed card shown after a commitment with
 * attached contacts is completed. Lets the user optionally enrich the
 * auto-logged activity with a kind, note text, and a next touch date.
 *
 * Fail-open: errors show a toast but the card dismisses so the user can keep
 * working. The backend has already auto-logged the completion activity.
 */
import React, { useState } from 'react';
import PopupCloseButton from '../PopupCloseButton';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { authFetch } from '../../lib/queryClient';

const KIND_OPTIONS = [
  { value: 'note', label: 'Note' },
  { value: 'call', label: 'Call' },
  { value: 'email', label: 'Email' },
  { value: 'text', label: 'Text' },
  { value: 'meeting', label: 'Meeting' },
];

export default function PeopleNotePrompt({ pending, uid, onDismiss, isDarkMode }) {
  const [body, setBody] = useState('');
  const [kind, setKind] = useState('note');
  const [nextTouch, setNextTouch] = useState('');
  const [saving, setSaving] = useState(false);
  const qc = useQueryClient();

  if (!pending) return null;

  const { contacts } = pending;
  const names = contacts.map((c) => c.name).join(', ');

  const handleSave = async () => {
    setSaving(true);
    try {
      for (const c of contacts) {
        await authFetch(`/api/people/contacts/${c.id}/activities`, {
          method: 'POST',
          body: JSON.stringify({
            kind,
            body: body.trim() || 'Completed commitment',
            occurred_at: new Date().toISOString(),
            ...(nextTouch
              ? { next_touch_date: nextTouch }
              : { clear_next_touch: true }),
          }),
        });
      }
      qc.invalidateQueries({ queryKey: ['people-contacts', uid] });
      qc.invalidateQueries({ queryKey: ['people-due-today', uid] });
      onDismiss();
    } catch (_e) {
      toast.error('Could not save note. Activity was already logged automatically.');
      onDismiss();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`fixed bottom-4 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-2xl shadow-2xl border ${
        isDarkMode
          ? 'bg-[#202124] border-[#3c4043]'
          : 'bg-[var(--surface)] border-[var(--border-light)]'
      } p-4`}
      role="region"
      aria-label="Add a note about this contact interaction"
      data-testid="people-note-prompt"
    >
      <PopupCloseButton onClose={onDismiss} label="Skip contact note" />
      <p className="pr-12 text-[10px] font-bold uppercase tracking-[0.15em] text-app-action mb-0.5">
        Add a note?
      </p>
      <p
        className={`text-sm mb-3 font-medium truncate ${
          isDarkMode ? 'text-neutral-300' : 'text-[var(--ink)]'
        }`}
        title={names}
      >
        {names}
      </p>

      {/* Kind selector */}
      <div className="flex flex-wrap gap-1.5 mb-3">
        {KIND_OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => setKind(o.value)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
              kind === o.value
                ? 'bg-app-action text-white'
                : `border ${
                    isDarkMode
                      ? 'border-[#3c4043] text-neutral-400 hover:bg-[#292a2d]'
                      : 'border-[var(--border-light)] text-[var(--text-secondary)] hover:bg-[var(--section-tint)]'
                  }`
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>

      <textarea
        rows={2}
        placeholder="What happened? (optional, auto-logged already)"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className={`w-full px-3 py-2 rounded-xl border text-sm resize-none mb-2 focus:outline-none focus:ring-1 focus:ring-app-action ${
          isDarkMode
            ? 'bg-[#292a2d] border-[#3c4043] text-white placeholder:text-neutral-500'
            : 'bg-[var(--section-tint)] border-[var(--border-light)] text-[var(--ink)] placeholder:text-[var(--text-secondary)]'
        }`}
      />

      <div className="mb-3">
        <label
          className={`text-xs ${
            isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'
          }`}
        >
          Next touch (optional)
        </label>
        <input
          type="date"
          value={nextTouch}
          onChange={(e) => setNextTouch(e.target.value)}
          className={`w-full mt-1 px-3 py-1.5 rounded-xl border text-sm focus:outline-none focus:ring-1 focus:ring-app-action ${
            isDarkMode
              ? 'bg-[#292a2d] border-[#3c4043] text-white'
              : 'bg-[var(--section-tint)] border-[var(--border-light)] text-[var(--ink)]'
          }`}
        />
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onDismiss}
          className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-colors ${
            isDarkMode
              ? 'border-[#3c4043] text-neutral-400 hover:bg-[#292a2d]'
              : 'border-[var(--border-light)] text-[var(--text-secondary)] hover:bg-[var(--section-tint)]'
          }`}
        >
          Dismiss
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="flex-1 py-2 rounded-xl text-sm font-semibold bg-app-action text-white disabled:opacity-50 transition-opacity"
        >
          {saving ? 'Saving…' : 'Save note'}
        </button>
      </div>
    </div>
  );
}
