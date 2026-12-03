import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronUp, CircleAlert, Clock3, NotebookPen, Phone, Search, Users, X } from 'lucide-react';
import { authFetch } from '@/lib/queryClient';
import { usePreviewFeatureFlag } from '@/lib/featureFlags';
import SideSheet from '@/components/today/SideSheet';
import CsvImportModal from '@/components/people/CsvImportModal';
import GoogleContactsImport from '@/components/people/GoogleContactsImport';

const ACTION_KINDS = ['call', 'email', 'text', 'meeting', 'note'];
let fallbackRequestSequence = 0;
const dayAfter = (value) => {
  const date = new Date(`${value || new Date().toISOString().slice(0, 10)}T12:00:00`);
  date.setDate(date.getDate() + 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};
export const approximateDailyCount = (goal, workingDays) => Math.ceil(Number(goal || 0) / Math.max(1, Number(workingDays || 0)));
export const isOutreachEnabled = (decision) => decision === true;
export const getNextCallBlockContact = (contacts = [], currentId = '') => {
  if (!contacts.length) return null;
  const index = contacts.findIndex((contact) => String(contact.id) === String(currentId));
  return contacts[index < 0 ? 0 : (index + 1) % contacts.length] || null;
};
const targetLabel = (contact) => contact?.email ? 'Email' : contact?.phone ? 'Call' : 'Contact';

async function request(path, options) {
  try {
    return await authFetch(`/api/outreach${path}`, options);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    if (error?.status === 401) throw new Error('Your session has ended. Sign in again to continue.');
    if (error?.status === 403) throw new Error('Outreach is not available for this account.');
    throw new Error(error?.message || 'Could not reach your outreach data. Try again.');
  }
}

function ContactRow({ contact, notesCount, active, today, onSelect, onAction }) {
  const [expanded, setExpanded] = useState(false);
  const [kind, setKind] = useState('call');
  const [body, setBody] = useState('');
  const [nextTouch, setNextTouch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notesError, setNotesError] = useState('');
  const [notesOpen, setNotesOpen] = useState(false);
  const [notes, setNotes] = useState(null);
  const [notesLoading, setNotesLoading] = useState(false);
  const [pendingAction, setPendingAction] = useState('note');
  const requestIdRef = useRef(null);

  const loadNotes = async (retry = false) => {
    if (retry) setNotesOpen(true);
    else setNotesOpen((value) => !value);
    if (!retry && notes !== null) return;
    setNotesLoading(true);
    setNotesError('');
    try {
      const data = await request(`/notes?person_id=${encodeURIComponent(contact.id)}&limit=10`);
      setNotes(data?.notes || []);
    } catch (cause) {
      setNotesError(cause.message || 'Notes could not be loaded.');
    } finally {
      setNotesLoading(false);
    }
  };
  const submitAction = async (action) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setPendingAction(action);
    const noteText = body.trim();
    const nextTouchDate = action === 'skip' ? dayAfter(today) : nextTouch || undefined;
    const fingerprint = JSON.stringify({ action, kind, body: noteText, next_touch_date: nextTouchDate });
    if (requestIdRef.current?.fingerprint !== fingerprint) {
      requestIdRef.current = {
        fingerprint,
        id: window.crypto?.randomUUID?.() || `outreach-${Date.now()}-${++fallbackRequestSequence}-${contact.id}`,
      };
    }
    try {
      await onAction(contact.id, {
        action,
        kind,
        body: noteText,
        ...(nextTouchDate ? { next_touch_date: nextTouchDate } : {}),
        request_id: requestIdRef.current.id,
      });
      requestIdRef.current = null;
      setBody('');
      setNextTouch('');
      setExpanded(false);
    } catch (cause) {
      setError(cause.message || 'Could not save that update. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="border-b border-[var(--border-light)] py-4 last:border-b-0" data-testid={`outreach-contact-${contact.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <button type="button" onClick={onSelect} aria-pressed={active} className="min-h-11 min-w-0 flex-1 text-left">
          <span className="block truncate text-base font-semibold text-[var(--ink)]">{contact.name || 'Unnamed contact'}</span>
          <span className="mt-1 block truncate text-sm text-[var(--text-secondary)]">{contact.company || contact.email || contact.phone || 'No company or contact details'}</span>
          <span className="mt-1 block text-xs text-[var(--text-secondary)]">{contact.last_note ? `Last note: ${contact.last_note}` : `${targetLabel(contact)} next`}</span>
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {contact.email && <a href={`mailto:${contact.email}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border-light)] px-3 text-sm text-[var(--ink)]" data-testid={`outreach-email-${contact.id}`}>Email</a>}
          {contact.phone && <a href={`tel:${contact.phone}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border-light)] px-3 text-sm text-[var(--ink)]" data-testid={`outreach-call-${contact.id}`}>Call</a>}
          <button type="button" onClick={() => { setExpanded(true); setPendingAction('done'); }} aria-expanded={expanded && pendingAction === 'done'} className="min-h-11 rounded-full bg-[var(--recovery)] px-4 text-sm font-semibold text-[#0B0B12]" data-testid={`outreach-done-${contact.id}`}>Done</button>
          <button type="button" onClick={() => { setExpanded(true); setPendingAction('note'); }} aria-expanded={expanded && pendingAction === 'note'} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 text-sm font-semibold text-[var(--ink)]" data-testid={`outreach-note-${contact.id}`}>Note</button>
          <button type="button" onClick={() => submitAction('skip')} disabled={busy} className="min-h-11 rounded-full px-3 text-sm font-medium text-[var(--text-secondary)] underline underline-offset-2 disabled:opacity-50" data-testid={`outreach-skip-${contact.id}`}>Skip to tomorrow</button>
        </div>
      </div>
      {active && <p className="mt-2 text-xs font-medium text-app-action" role="status">Selected for this call block</p>}
      {notesCount > 0 && (
        <button type="button" onClick={() => loadNotes()} aria-expanded={notesOpen} className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-xs text-[var(--text-secondary)]" data-testid={`outreach-note-count-${contact.id}`}>
          <NotebookPen size={14} strokeWidth={1.5} aria-hidden="true" /> {notesCount} {notesCount === 1 ? 'note' : 'notes'} {notesOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      )}
      {notesOpen && (
        <div className="mt-2 rounded-xl bg-[var(--paper)] p-3" data-testid={`outreach-inline-notes-${contact.id}`}>
          {notesLoading ? <p role="status" className="text-sm text-[var(--text-secondary)]">Loading notes…</p>
            : notesError ? <p role="alert" className="text-sm text-[var(--status-error)]">{notesError}<button type="button" onClick={() => loadNotes(true)} className="ml-2 min-h-11 px-2 font-semibold underline">Retry</button></p>
            : notes?.length ? notes.map((note) => <p key={note.id} className="border-b border-[var(--border-light)] py-2 text-sm last:border-0">{note.text}</p>)
              : <p className="text-sm text-[var(--text-secondary)]">No notes yet.</p>}
        </div>
      )}
      {expanded && (
        <div className="mt-3 grid gap-3 rounded-xl bg-[var(--paper)] p-3 sm:grid-cols-2" data-testid={`outreach-action-form-${contact.id}`}>
          <label className="text-xs font-medium text-[var(--text-secondary)]">Action
            <select value={kind} onChange={(event) => setKind(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-base text-[var(--ink)]">
              {ACTION_KINDS.map((option) => <option key={option} value={option}>{option[0].toUpperCase() + option.slice(1)}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-[var(--text-secondary)]">Next touch, optional
            <input type="date" value={nextTouch} onChange={(event) => setNextTouch(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-base text-[var(--ink)]" />
          </label>
          <label className="text-xs font-medium text-[var(--text-secondary)] sm:col-span-2">Private note, optional
            <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={2} className="mt-1 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] p-3 text-base text-[var(--ink)]" placeholder="A detail worth remembering" />
          </label>
          {error && <p role="alert" className="text-sm text-[var(--status-error)] sm:col-span-2"><CircleAlert size={15} className="mr-1 inline" />{error}</p>}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="button" onClick={() => submitAction('note')} disabled={busy || !body.trim()} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-50">{busy && pendingAction === 'note' ? 'Saving…' : 'Save note'}</button>
            <button type="button" onClick={() => submitAction('done')} disabled={busy} className="min-h-11 rounded-full bg-[var(--recovery)] px-4 text-sm font-semibold text-[#0B0B12] disabled:opacity-50">{busy && pendingAction === 'done' ? 'Saving…' : 'Done'}</button>
            <button type="button" onClick={() => setExpanded(false)} disabled={busy} className="min-h-11 rounded-full px-4 text-sm font-medium text-[var(--text-secondary)] disabled:opacity-50">Cancel</button>
          </div>
        </div>
      )}
    </li>
  );
}

function PlanSetup({ state, contacts, onStart, loading, error, onImport, initialTimezone }) {
  const [selected, setSelected] = useState([]);
  const [selectedTags, setSelectedTags] = useState([]);
  const [goal, setGoal] = useState(200);
  const [timezone, setTimezone] = useState(initialTimezone);
  const [excludedDates, setExcludedDates] = useState([]);
  const [order, setOrder] = useState('list');
  const tags = useMemo(() => [...new Set(contacts.flatMap((contact) => contact.tags || []))].sort(), [contacts]);
  const available = contacts.filter((contact) => !selectedTags.length || selectedTags.every((tag) => contact.tags?.includes(tag)));
  const setContact = (id, checked) => setSelected((current) => checked ? [...new Set([...current, String(id)])] : current.filter((value) => value !== String(id)));
  const toggleTag = (tag) => {
    const next = selectedTags.includes(tag) ? selectedTags.filter((item) => item !== tag) : [...selectedTags, tag];
    setSelectedTags(next);
    setSelected(contacts.filter((contact) => next.every((item) => contact.tags?.includes(item))).map((contact) => String(contact.id)));
  };
  const dates = state?.working_dates || [];
  const workCount = dates.filter((date) => !excludedDates.includes(date)).length;
  const effectiveGoal = Math.min(Number(goal || 0), selected.length);
  const perDay = approximateDailyCount(effectiveGoal, workCount);
  const submit = (event) => {
    event.preventDefault();
    if (!selected.length) return;
    onStart({ contact_ids: selected, goal: Number(goal), timezone, excluded_dates: excludedDates, order });
  };
  return (
    <form onSubmit={submit} className="mt-4 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4 sm:p-5" data-testid="outreach-plan-setup">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--app-action-dim)] text-app-action"><Users size={18} strokeWidth={1.5} /></div>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold text-[var(--ink)]">Build a contact plan</h3>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">Turn a focused list into a manageable daily practice.</p>
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-[var(--ink)]">Contact goal
          <input type="number" min="1" max="10000" value={goal} onChange={(event) => setGoal(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-base tabular-nums" data-testid="outreach-goal" />
        </label>
        <label className="text-sm font-medium text-[var(--ink)]">Order
          <select value={order} onChange={(event) => setOrder(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-base" data-testid="outreach-order">
            <option value="list">My list order</option><option value="oldest">Least recently contacted</option>
          </select>
        </label>
      </div>
      {tags.length > 0 && <fieldset className="mt-4"><legend className="text-sm font-medium text-[var(--ink)]">Narrow by tags</legend><div className="mt-2 flex flex-wrap gap-2">{tags.map((tag) => <label key={tag} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--border-light)] px-3 text-sm"><input type="checkbox" checked={selectedTags.includes(tag)} onChange={() => toggleTag(tag)} />{tag}</label>)}</div></fieldset>}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between gap-2"><p className="text-sm font-medium text-[var(--ink)]">Choose contacts <span className="text-[var(--text-secondary)]">({selected.length} selected)</span></p>
          <button type="button" onClick={() => setSelected(available.map((contact) => String(contact.id)))} className="min-h-11 px-2 text-xs font-semibold text-app-action underline underline-offset-2">Select shown</button>
        </div>
        <div className="max-h-52 overflow-y-auto rounded-xl border border-[var(--border-light)] px-3">
          {available.map((contact) => <label key={contact.id} className="flex min-h-11 items-center gap-3 border-b border-[var(--border-light)] text-sm last:border-0">
            <input type="checkbox" checked={selected.includes(String(contact.id))} onChange={(event) => setContact(contact.id, event.target.checked)} />
            <span className="min-w-0 flex-1 truncate font-medium">{contact.name}</span><span className="max-w-[40%] truncate text-xs text-[var(--text-secondary)]">{contact.company || contact.email || ''}</span>
          </label>)}
          {!available.length && <p className="py-4 text-sm text-[var(--text-secondary)]">No contacts match these tags.</p>}
        </div>
        {!contacts.length && <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => onImport('google')} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 text-sm font-medium">Import Google Contacts</button><button type="button" onClick={() => onImport('csv')} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 text-sm font-medium">Import CSV</button></div>}
      </div>
      <fieldset className="mt-4">
        <legend className="flex items-center gap-2 text-sm font-medium text-[var(--ink)]"><CalendarDays size={16} strokeWidth={1.5} /> Available weekdays this month</legend>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {dates.map((date) => <label key={date} className="flex min-h-11 items-center gap-2 rounded-lg bg-[var(--paper)] px-2 text-xs">
            <input type="checkbox" checked={!excludedDates.includes(date)} onChange={(event) => setExcludedDates((current) => event.target.checked ? current.filter((item) => item !== date) : [...current, date])} />{formatDate(date)}
          </label>)}
        </div>
      </fieldset>
      <p className="mt-3 flex items-center gap-2 text-sm text-[var(--text-secondary)]"><Clock3 size={15} strokeWidth={1.5} />About {perDay} contacts per workday across {workCount} selected days.</p>
      {error && <p role="alert" className="mt-3 text-sm text-[var(--status-error)]"><CircleAlert size={15} className="mr-1 inline" />{error}</p>}
      {selected.length > 0 && Number(goal) > selected.length && <p role="status" className="mt-2 text-sm text-[var(--ink-2)]">Your goal will be capped at {selected.length}, the number of selected contacts.</p>}
      <button type="submit" disabled={loading || !selected.length || !Number(goal) || !workCount} className="mt-4 min-h-12 w-full rounded-full bg-app-action px-5 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50" data-testid="outreach-start-plan">{loading ? 'Starting plan…' : `Start plan · ${selected.length} contacts`}</button>
    </form>
  );
}

function NotesSheet({ open, onClose, contacts, commitments, onSaved }) {
  const [query, setQuery] = useState('');
  const [personId, setPersonId] = useState('');
  const [commitmentId, setCommitmentId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState({ notes: [], total: 0, counts: { contacts: {}, commitments: {} } });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sourceItem, setSourceItem] = useState(null);
  const [draft, setDraft] = useState('');
  const [addPerson, setAddPerson] = useState('');
  const [addCommitment, setAddCommitment] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const pageSize = 30;

  const load = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ q: query, offset: String(offset), limit: String(pageSize) });
    if (personId) params.set('person_id', personId);
    if (commitmentId) params.set('commitment_id', commitmentId);
    if (fromDate) params.set('from_date', fromDate);
    if (toDate) params.set('to_date', toDate);
    try {
      const result = await request(`/notes?${params.toString()}`, { signal });
      if (signal?.aborted) return;
      setData(result || { notes: [], total: 0, counts: { contacts: {}, commitments: {} } });
    } catch (cause) {
      if (cause.name !== 'AbortError') setError(cause.message || 'Notes could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [query, offset, personId, commitmentId, fromDate, toDate]);
  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    const delay = window.setTimeout(() => load(controller.signal), 180);
    return () => { window.clearTimeout(delay); controller.abort(); };
  }, [open, load]);
  useEffect(() => { setOffset(0); }, [query, personId, commitmentId, fromDate, toDate]);

  const openSource = async (note) => {
    if (!note.source || !note.source_id) return;
    setSourceItem({ loading: true });
    try {
      const result = await request(`/note-items/${encodeURIComponent(note.source)}/${encodeURIComponent(note.source_id)}`);
      setSourceItem(result?.item || null);
    } catch (cause) {
      setSourceItem({ error: cause.message || 'This item is not available.' });
    }
  };
  const saveNote = async (event) => {
    event.preventDefault();
    if (!draft.trim() || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await request('/notes', { method: 'POST', body: JSON.stringify({
        text: draft.trim(),
        ...(addPerson ? { person_id: addPerson } : {}),
        ...(addCommitment ? { commitment_id: addCommitment } : {}),
      }) });
      setDraft('');
      await load();
      onSaved?.();
    } catch (cause) {
      setSaveError(cause.message || 'Your note could not be saved.');
    } finally {
      setSaving(false);
    }
  };
  return (
    <SideSheet open={open} onClose={onClose} title="Private notes" description="Find and add notes without leaving Today." testId="outreach-notes-sheet" wide>
      <div className="space-y-4">
        <label className="relative block"><Search size={17} className="absolute left-3 top-3.5 text-[var(--text-secondary)]" strokeWidth={1.5} /><span className="sr-only">Search notes</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your notes" className="min-h-12 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] pl-10 pr-3 text-base" data-testid="outreach-notes-search" /></label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-[var(--text-secondary)]">Contact<select value={personId} onChange={(event) => setPersonId(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm"><option value="">All contacts</option>{contacts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label className="text-xs text-[var(--text-secondary)]">Commitment<select value={commitmentId} onChange={(event) => setCommitmentId(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm"><option value="">All Commitments</option>{commitments.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
          <label className="text-xs text-[var(--text-secondary)]">From<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm" /></label>
          <label className="text-xs text-[var(--text-secondary)]">To<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm" /></label>
        </div>
        <form onSubmit={saveNote} className="rounded-2xl border border-[var(--border-light)] bg-[var(--paper)] p-4">
          <label className="block text-sm font-semibold">Add a private note<textarea rows={3} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Something useful to remember" className="mt-2 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] p-3 text-base" data-testid="outreach-note-draft" /></label>
          <div className="mt-2 grid gap-2 sm:grid-cols-2"><select value={addPerson} onChange={(event) => setAddPerson(event.target.value)} aria-label="Attach note to contact" className="min-h-11 rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm"><option value="">No contact</option>{contacts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><select value={addCommitment} onChange={(event) => setAddCommitment(event.target.value)} aria-label="Attach note to Commitment" className="min-h-11 rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm"><option value="">No Commitment</option>{commitments.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></div>
          {saveError && <p role="alert" className="mt-2 text-sm text-[var(--status-error)]">{saveError}</p>}
          <button type="submit" disabled={!draft.trim() || saving} className="mt-3 min-h-11 rounded-full bg-app-action px-5 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50">{saving ? 'Saving…' : 'Save note'}</button>
        </form>
        {sourceItem && <section className="rounded-2xl border border-[var(--border-light)] p-4" aria-label="Source detail" data-testid="outreach-note-source-detail">
          <div className="flex items-start justify-between gap-2"><h3 className="font-semibold">{sourceItem.title || 'Linked item'}</h3><button type="button" onClick={() => setSourceItem(null)} aria-label="Close linked item" className="min-h-11 min-w-11 rounded-full hover:bg-[var(--paper)]"><X size={16} /></button></div>
          {sourceItem.loading ? <p className="mt-2 text-sm">Loading item…</p> : sourceItem.error ? <p role="alert" className="mt-2 text-sm text-[var(--status-error)]">{sourceItem.error}</p> : <><p className="mt-2 whitespace-pre-wrap text-sm text-[var(--text-secondary)]">{sourceItem.text}</p>{sourceItem.notes?.map((note) => <p key={note.id} className="mt-2 border-t border-[var(--border-light)] pt-2 text-sm">{note.text}</p>)}</>}
        </section>}
        <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-[var(--ink)]">Newest first <span className="font-normal text-[var(--text-secondary)]">· {data.total || 0} notes</span></h3>{loading && <span role="status" className="text-xs text-[var(--text-secondary)]">Loading…</span>}</div>
        {error && <div role="alert" className="rounded-xl bg-[var(--paper)] p-3 text-sm text-[var(--status-error)]"><CircleAlert size={16} className="mr-1 inline" />{error}<button type="button" onClick={() => load()} className="ml-2 font-semibold underline">Retry</button></div>}
        {!loading && !error && !data.notes?.length && <p className="rounded-2xl bg-[var(--paper)] p-5 text-sm text-[var(--text-secondary)]">No notes match those filters.</p>}
        <ol className="divide-y divide-[var(--border-light)]">
          {data.notes?.map((note) => <li key={note.id} className="py-4" data-testid={`outreach-note-item-${note.id}`}>
            <p className="whitespace-pre-wrap text-sm leading-6 text-[var(--ink)]">{note.text}</p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]"><span>{note.title || note.source || 'Private note'} · {note.created_at ? new Date(note.created_at).toLocaleString() : ''}</span>{note.source && note.source_id && <button type="button" onClick={() => openSource(note)} className="min-h-11 rounded-full px-3 font-semibold text-app-action underline underline-offset-2">Open {note.source === 'commitment' ? 'Commitment' : note.source === 'contact' || note.source === 'activity' ? 'contact' : 'note'} here</button>}</div>
          </li>)}
        </ol>
        <div className="flex items-center justify-between border-t border-[var(--border-light)] pt-3"><button type="button" onClick={() => setOffset((value) => Math.max(0, value - pageSize))} disabled={offset === 0 || loading} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 text-sm disabled:opacity-40">Previous</button><span className="text-xs text-[var(--text-secondary)]">{data.total ? `${offset + 1}–${Math.min(offset + pageSize, data.total)} of ${data.total}` : '0 notes'}</span><button type="button" onClick={() => setOffset((value) => value + pageSize)} disabled={offset + pageSize >= data.total || loading} className="min-h-11 rounded-full border border-[var(--border-light)] px-4 text-sm disabled:opacity-40">Next</button></div>
      </div>
    </SideSheet>
  );
}

export default function OutreachToday({
  user, commitments = [], activeTask, notesOpen = false, onCloseNotes, onOpenNotes, onCountsChange,
  callBlockActive = false, onStartCallBlock, onContactSelected, onRegisterCallBlockNext, onFeatureDecision,
}) {
  const enabled = usePreviewFeatureFlag('outreach_notes', String(user?.user_id || ''));
  const userKey = String(user?.user_id || user?.id || '');
  const timezone = useMemo(() => user?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', [user?.timezone]);
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [minuteChoice, setMinuteChoice] = useState(45);
  const [selectedContactId, setSelectedContactId] = useState('');
  const [importType, setImportType] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  const [startError, setStartError] = useState('');
  const [noteCounts, setNoteCounts] = useState({ contacts: {}, commitments: {} });
  const populated = useRef(false);
  const accessEpoch = useRef({ identity: '', count: 0 });
  const identity = `${userKey}:${enabled}:${localStorage.getItem('ultradia-token') || ''}`;
  if (accessEpoch.current.identity !== identity) {
    accessEpoch.current = { identity, count: accessEpoch.current.count + 1 };
  }
  useEffect(() => {
    onFeatureDecision?.(isOutreachEnabled(enabled));
  }, [enabled, onFeatureDecision]);
  useEffect(() => {
    if (!enabled) onCountsChange?.({});
  }, [enabled, onCountsChange]);
  const loadState = useCallback(async (signal) => {
    const epoch = accessEpoch.current.count;
    setLoading(!populated.current);
    setError('');
    try {
      const result = await request(`/state?timezone=${encodeURIComponent(timezone)}`, { signal });
      if (signal?.aborted || epoch !== accessEpoch.current.count) return;
      populated.current = true;
      setState(result);
      setSelectedContactId((current) => current && result.today_contacts?.some((item) => String(item.id) === current)
        ? current : String(result.today_contacts?.[0]?.id || ''));
    } catch (cause) {
      if (cause.name !== 'AbortError') setError(cause.message || 'Your outreach plan could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [timezone]);
  useEffect(() => {
    if (!enabled || !userKey) { setState(null); setLoading(false); return undefined; }
    populated.current = false;
    setState(null);
    const controller = new AbortController();
    loadState(controller.signal);
    const refresh = () => { if (document.visibilityState !== 'hidden') loadState(controller.signal); };
    const interval = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    return () => { controller.abort(); clearInterval(interval); window.removeEventListener('focus', refresh); };
  }, [enabled, userKey, loadState]);
  const refreshCounts = useCallback(async () => {
    if (!enabled) return;
    const epoch = accessEpoch.current.count;
    try {
      const result = await request('/notes?limit=1');
      if (epoch !== accessEpoch.current.count) return;
      const counts = result?.counts || { contacts: {}, commitments: {} };
      setNoteCounts(counts);
      onCountsChange?.(counts.commitments || {});
    } catch { /* notes are optional; the plan remains usable */ }
  }, [enabled, onCountsChange]);
  useEffect(() => { refreshCounts(); }, [refreshCounts]);

  const contacts = state?.contacts || [];
  const todayContacts = state?.today_contacts || [];
  const activePlan = state?.plan?.status === 'active';
  const progress = state?.today_target ? Math.min(100, Math.round((Number(state.today_done || 0) / Number(state.today_target)) * 100)) : 0;
  const filteredToday = todayContacts.filter((contact) => !contactSearch || `${contact.name} ${contact.company || ''} ${contact.email || ''}`.toLowerCase().includes(contactSearch.toLowerCase()));
  const selectedContact = todayContacts.find((contact) => String(contact.id) === selectedContactId) || todayContacts[0];
  const nextCallBlockContact = useCallback(() => {
    const next = getNextCallBlockContact(todayContacts, selectedContactId);
    if (!next) return null;
    setSelectedContactId(String(next.id));
    onContactSelected?.(next);
    return next;
  }, [todayContacts, selectedContactId, onContactSelected]);
  useEffect(() => {
    if (callBlockActive && selectedContact) onContactSelected?.(selectedContact);
  }, [callBlockActive, selectedContact?.id, onContactSelected]);
  useEffect(() => {
    if (!isOutreachEnabled(enabled)) {
      onRegisterCallBlockNext?.(null);
      return undefined;
    }
    onRegisterCallBlockNext?.(nextCallBlockContact);
    return () => onRegisterCallBlockNext?.(null);
  }, [enabled, nextCallBlockContact, onRegisterCallBlockNext]);
  if (!isOutreachEnabled(enabled)) return null;
  const createPlan = async (payload) => {
    const epoch = accessEpoch.current.count;
    setStarting(true);
    setError('');
    try {
      const result = await request('/plans', { method: 'POST', body: JSON.stringify(payload) });
      if (epoch !== accessEpoch.current.count) return;
      setState(result);
      setSelectedContactId(String(result.today_contacts?.[0]?.id || ''));
    } catch (cause) {
      // A plan may have been saved before a response or assignment failed.
      // Recover its state instead of leaving a second Start plan opportunity.
      await loadState();
      setError(cause.message || 'The plan could not be started.');
    } finally {
      setStarting(false);
    }
  };
  const handleAction = async (contactId, payload) => {
    const epoch = accessEpoch.current.count;
    const result = await request(`/contacts/${encodeURIComponent(contactId)}/action`, { method: 'POST', body: JSON.stringify(payload) });
    if (epoch !== accessEpoch.current.count) return;
    setState(result);
    const nextSelected = result.today_contacts?.find((item) => String(item.id) === selectedContactId) || result.today_contacts?.[0];
    setSelectedContactId(String(nextSelected?.id || ''));
    if (nextSelected) onContactSelected?.(nextSelected);
    await refreshCounts();
  };
  const startBlock = async () => {
    if (!selectedContact || !onStartCallBlock) return;
    const remainingTarget = Math.max(0, Number(state.today_target ?? todayContacts.length) - Number(state.today_done || 0));
    const count = Math.max(1, Math.min(todayContacts.length, remainingTarget || todayContacts.length));
    setStartError('');
    setStarting(true);
    onContactSelected?.(selectedContact);
    try {
      await onStartCallBlock({ contact: selectedContact, count, minutes: minuteChoice });
    } catch (cause) {
      setStartError(cause.message || 'Could not start the call block. Try again.');
    } finally {
      setStarting(false);
    }
  };
  const changeContactDuringBlock = (contact) => {
    setSelectedContactId(String(contact.id));
    onContactSelected?.(contact);
  };
  const endedSummary = state?.summary && !activePlan;

  return (
    <section className="mt-5 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4 sm:p-5" aria-labelledby="outreach-today-title" data-testid="outreach-today">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="outreach-today-title" className="text-xl font-semibold text-[var(--ink)]">{activePlan ? `Today's ${state.today_target || 0}` : 'Outreach plan'}</h2>
        <button type="button" onClick={onOpenNotes} className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-semibold text-app-action underline underline-offset-2" data-testid="outreach-open-notes"><NotebookPen size={16} strokeWidth={1.5} />Notes</button>
      </div>
      {loading ? <div role="status" aria-label="Loading outreach" className="mt-4 space-y-3"><div className="h-4 w-2/3 rounded bg-[var(--paper)]" /><div className="h-12 rounded-xl bg-[var(--paper)]" /></div>
        : error && !state ? <div role="alert" className="mt-4 rounded-xl bg-[var(--paper)] p-4 text-sm text-[var(--status-error)]"><CircleAlert size={16} className="mr-1 inline" />{error}<button type="button" onClick={() => loadState()} className="ml-2 font-semibold underline">Retry</button></div>
          : activePlan ? (
            <div className="mt-4" data-testid="outreach-active-plan">
              <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-semibold text-[var(--ink)]">{state.today_done || 0} of {state.today_target || 0} contacts today</p><p className="mt-1 text-xs text-[var(--text-secondary)]">{state.month_done || 0} of {state.plan.goal || state.plan.original_goal} toward this month’s goal{state.carried_over ? ` · ${state.carried_over} carried over` : ''}</p></div><span className="tabular-nums text-sm font-medium text-[var(--text-secondary)]">{progress}%</span></div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--paper)]" aria-label={`${progress}% complete`}><div className="h-full rounded-full bg-[var(--recovery)] motion-safe:transition-[width] motion-safe:duration-150" style={{ width: `${progress}%` }} /></div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="mr-1 text-sm font-medium text-[var(--ink)]">Call block</span>
                {[30, 45, 60, 75].map((minutes) => <button key={minutes} type="button" aria-pressed={minuteChoice === minutes} onClick={() => setMinuteChoice(minutes)} className={`min-h-11 rounded-full border px-3 text-xs font-semibold ${minuteChoice === minutes ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]' : 'border-[var(--border-light)] text-[var(--ink)]'}`} data-testid={`outreach-call-length-${minutes}`}>{minutes}m</button>)}
                <button type="button" onClick={startBlock} disabled={!selectedContact || Boolean(activeTask) || starting} className="min-h-11 rounded-full bg-app-action px-4 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50" data-testid="outreach-start-call-block">{starting ? 'Starting call block…' : 'Start call block'}</button>
              </div>
              {callBlockActive && <p className="mt-2 text-sm text-[var(--text-secondary)]" role="status">Call block in progress. Next contact: <span className="font-semibold text-[var(--ink)]">{selectedContact?.name || 'Choose a contact below'}</span></p>}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-light)] pt-3">
                <h3 className="text-sm font-semibold text-[var(--ink)]">Today’s contacts <span className="font-normal text-[var(--text-secondary)]">({filteredToday.length})</span></h3>
                <label className="sr-only" htmlFor="outreach-contact-search">Filter today’s contacts</label><input id="outreach-contact-search" value={contactSearch} onChange={(event) => setContactSearch(event.target.value)} placeholder="Find a contact" className="min-h-11 w-full max-w-52 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm" />
              </div>
              {todayContacts.length > 0 ? <ul className="mt-1">
                {filteredToday.map((contact) => <ContactRow key={contact.id} contact={contact} today={state.today} notesCount={Number(noteCounts.contacts?.[contact.id] || 0)} active={String(contact.id) === selectedContactId} onSelect={() => changeContactDuringBlock(contact)} onAction={handleAction} />)}
              </ul> : <p className="mt-3 rounded-xl bg-[var(--paper)] p-4 text-sm text-[var(--text-secondary)]">Today’s contacts are complete. Your next eligible workday is ready.</p>}
            </div>
          ) : (
            <div className="mt-4">
              {endedSummary && <p className="mb-3 rounded-xl bg-[var(--paper)] p-3 text-sm text-[var(--text-secondary)]" data-testid="outreach-ended-summary">{state.summary}</p>}
              {!contacts.length && <div className="mb-3 rounded-xl bg-[var(--paper)] p-4 text-sm text-[var(--text-secondary)]">Import your contacts, then choose who you want to keep in touch with.</div>}
              {contacts.length > 0 && <div className="mb-3 flex flex-wrap gap-2"><button type="button" onClick={() => setImportType('google')} className="min-h-11 rounded-full border border-[var(--border-light)] px-3 text-xs font-semibold">Import Google Contacts</button><button type="button" onClick={() => setImportType('csv')} className="min-h-11 rounded-full border border-[var(--border-light)] px-3 text-xs font-semibold">Import CSV</button></div>}
              <PlanSetup state={state} contacts={contacts} onStart={createPlan} loading={starting} error={error} onImport={setImportType} initialTimezone={timezone} />
            </div>
          )}
      <NotesSheet key={userKey} open={notesOpen} onClose={onCloseNotes} contacts={contacts} commitments={commitments} onSaved={refreshCounts} />
      <CsvImportModal open={importType === 'csv'} onClose={() => { setImportType(''); loadState(); }} uid={user?.user_id || user?.id} />
      <GoogleContactsImport open={importType === 'google'} onClose={() => setImportType('')} onImported={() => loadState()} />
    </section>
  );
}
