import { useState } from 'react';
import PopupCloseButton from '../PopupCloseButton';
import AccessibleDialog from '../a11y/AccessibleDialog';
import { normalizePriority } from './whatsNext';
import { queryClient } from '@/lib/queryClient';
import { deferWithUndo } from '@/lib/undoableAction';

export default function CommitmentCardActions({ commitment, onSaved, onDeleted }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const id = commitment.id || commitment.commitment_id;
  const change = key => e => setForm(prev => ({ ...prev, [key]: e.target.value }));
  const send = async (method, values) => {
    const response = await fetch(`/api/commitments/${encodeURIComponent(id)}`, {
      method, headers: { Authorization: `Bearer ${localStorage.getItem('ultradia-token')}`, 'Content-Type': 'application/json' },
      ...(values ? { body: JSON.stringify(values) } : {}),
    });
    if (!response.ok) throw new Error(`Could not ${method === 'DELETE' ? 'delete' : 'save'} this Commitment. Try again.`);
    queryClient.invalidateQueries({ queryKey: ['commitments'] });
    queryClient.invalidateQueries({ queryKey: ['execution-snapshot'] });
  };
  const remove = async () => {
    if (!(await deferWithUndo('Commitment deleted.'))) return;
    setBusy(true); setError('');
    try { await send('DELETE'); onDeleted(id); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const save = async e => {
    e.preventDefault();
    if (!form.title.trim()) return;
    setBusy(true); setError('');
    const values = { ...form, title: form.title.trim(),
      deadline: /^\d{4}-\d{2}-\d{2}$/.test(form.due) ? form.due : null };
    try { await send('PUT', values); onSaved(id, values); setEditing(false); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return <div className="shrink-0 text-sm" onClick={e => e.stopPropagation()}>
    <details>
      <summary className="min-h-11 cursor-pointer rounded-lg px-3 py-2" aria-label={`Actions for ${commitment.title}`}>More</summary>
      <button disabled={busy} className="block min-h-11 px-3" onClick={() => {
        setForm({ title: commitment.title, description: commitment.description || '',
          priority: normalizePriority(commitment.priority), due: commitment.deadline?.slice(0, 10) || commitment.due || 'This Week' });
        setEditing(true); setError('');
      }}>Edit</button>
      <button disabled={busy} className="block min-h-11 px-3 text-[var(--status-error)]" onClick={remove}>Delete</button>
    </details>
    {error && <p role="alert" className="max-w-48">{error}</p>}
    <AccessibleDialog
      open={editing}
      onOpenChange={(next) => { if (!next) setEditing(false); }}
      title="Edit Commitment"
      description="Update the title, details, priority, or due date for this Commitment."
      overlayClassName="fixed inset-0 z-[95] flex items-center justify-center bg-black/40 p-4"
      className="relative w-full max-w-md rounded-2xl bg-[var(--surface)] p-6 text-[var(--ink)]"
      dismissOnOutside={false}
    >
      {editing && <form onSubmit={save} className="space-y-4">
        <PopupCloseButton onClose={() => setEditing(false)} label="Close Commitment editor" />
        <h2 className="pr-12 text-lg font-semibold">Edit Commitment</h2>
        <label className="block">Commitment<input required value={form.title} onChange={change('title')} className="block w-full rounded border bg-transparent p-2" /></label>
        <label className="block">Details<textarea value={form.description} onChange={change('description')} className="block w-full rounded border bg-transparent p-2" /></label>
        <label className="block">Priority<select value={form.priority} onChange={change('priority')} className="block w-full rounded border bg-[var(--surface)] p-2"><option value="High">High</option><option value="Med">Med</option><option value="Low">Low</option></select></label>
        <label className="block">Due<input value={form.due} onChange={change('due')} placeholder="Today, This Week, or YYYY-MM-DD" className="block w-full rounded border bg-transparent p-2" /></label>
        <div className="flex gap-3"><button disabled={busy} className="rounded-full bg-app-action px-4 py-2 text-white">Save</button><button type="button" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div>
      </form>}
    </AccessibleDialog>
  </div>;
}
