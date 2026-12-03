import { useCallback, useEffect, useState } from 'react';
import { queryClient } from '@/lib/queryClient';
import { ArrowDown, ArrowUp, CalendarDays, Check, ExternalLink, FileText, Play, Plus, Presentation, Radio, RefreshCw, Users } from 'lucide-react';

const fieldClass = 'mt-1 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--app-action)] focus:ring-2 focus:ring-[var(--app-action)]/15';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-full bg-app-action px-4 py-2.5 text-sm font-semibold text-[var(--app-on-action)] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
const quietButtonClass = 'inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border-light)] px-3.5 py-2 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:opacity-50';
const dateTimeInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};
const requestId = () => {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  if (!window.crypto?.getRandomValues) throw new Error('Secure ID generation is unavailable. Refresh in a supported browser.');
  const bytes = window.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return [...bytes].map((byte, index) => `${[4, 6, 8, 10].includes(index) ? '-' : ''}${byte.toString(16).padStart(2, '0')}`).join('');
};
const dateLabel = (value) => value ? new Date(value).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

function SkeletonRows() {
  return <div className="mt-5 space-y-3" aria-label="Loading classroom">
    {[0, 1].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl bg-[var(--section-tint)]" />)}
  </div>;
}

function ItemForm({ item, members, busy, locked, onSave, onCancel }) {
  const [draft, setDraft] = useState(() => ({
    ...item,
    starts_at: dateTimeInput(item.starts_at),
    ends_at: dateTimeInput(item.ends_at),
    assigned_member_ids: (item.assigned_member_ids || []).map(String).filter((id) => members.some((member) => String(member.user_id) === id)),
  }));
  const update = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const toggleMember = (id) => update('assigned_member_ids', draft.assigned_member_ids.includes(String(id))
    ? draft.assigned_member_ids.filter((memberId) => memberId !== String(id))
    : [...draft.assigned_member_ids, String(id)]);
  const submit = (event) => {
    event.preventDefault();
    onSave({
      ...draft,
      title: draft.title.trim(),
      next_action: draft.next_action.trim(),
      starts_at: draft.starts_at ? new Date(draft.starts_at).toISOString() : null,
      ends_at: draft.ends_at ? new Date(draft.ends_at).toISOString() : null,
    });
  };
  return <form onSubmit={submit} className="mt-5 space-y-4 border-t border-[var(--border-light)] pt-5" data-testid="classroom-item-form">
    <fieldset disabled={busy || locked} className="space-y-4 disabled:opacity-70">
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-semibold">Item type<select className={fieldClass} value={draft.kind} onChange={(event) => update('kind', event.target.value)} data-testid="classroom-kind"><option value="lesson">Lesson</option><option value="live">Live session</option></select></label>
      <label className="text-sm font-semibold">Material type<select className={fieldClass} value={draft.material_kind} onChange={(event) => update('material_kind', event.target.value)} data-testid="classroom-material-kind"><option value="document">Document</option><option value="presentation">Presentation</option><option value="video">Video</option></select></label>
    </div>
    <label className="block text-sm font-semibold">Title<input required maxLength={180} className={fieldClass} value={draft.title} onChange={(event) => update('title', event.target.value)} placeholder="A focused topic for the group" data-testid="classroom-title" /></label>
      <label className="block text-sm font-semibold">Original source or meeting link<input required type="url" className={fieldClass} value={draft.source_url} onChange={(event) => update('source_url', event.target.value)} placeholder="https://…" data-testid="classroom-source-url" /><span className="mt-1 block text-xs font-normal leading-5 text-[var(--text-secondary)]">Link to the original material, not a copy. Use HTTPS. The source or meeting provider must restrict access to assigned members; UpSprint cannot revoke a link once it has been copied. Members only receive the link after the server authorizes Open.</span></label>
    <label className="block text-sm font-semibold">Suggested next action <span className="font-normal text-[var(--text-secondary)]">(optional)</span><textarea rows="2" maxLength={500} className={`${fieldClass} resize-y`} value={draft.next_action || ''} onChange={(event) => update('next_action', event.target.value)} placeholder="What could someone try after this?" data-testid="classroom-next-action" /></label>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-semibold">Starts <span className="font-normal text-[var(--text-secondary)]">({draft.kind === 'live' ? 'required, your local time' : 'optional'})</span><input required={draft.kind === 'live'} type="datetime-local" className={fieldClass} value={draft.starts_at} onChange={(event) => update('starts_at', event.target.value)} data-testid="classroom-starts-at" /></label>
      <label className="text-sm font-semibold">Ends <span className="font-normal text-[var(--text-secondary)]">({draft.kind === 'live' ? 'required, your local time' : 'optional'})</span><input required={draft.kind === 'live'} type="datetime-local" className={fieldClass} value={draft.ends_at} onChange={(event) => update('ends_at', event.target.value)} data-testid="classroom-ends-at" /></label>
    </div>
    <fieldset className="rounded-2xl bg-[var(--section-tint)] p-4">
      <legend className="px-1 text-sm font-semibold">Assigned members</legend>
      {members.length ? <div className="mt-2 grid gap-2 sm:grid-cols-2">{members.map((member) => <label key={member.user_id} className="flex items-center gap-2 rounded-xl px-2 py-2 text-sm hover:bg-[var(--surface)]"><input type="checkbox" checked={draft.assigned_member_ids.includes(String(member.user_id))} onChange={() => toggleMember(member.user_id)} data-testid={`classroom-assignee-${member.user_id}`} />{member.name || 'Member'}</label>)}</div> : <p className="mt-2 text-sm text-[var(--text-secondary)]">No members are available to assign.</p>}
    </fieldset>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={draft.status === 'published'} onChange={(event) => update('status', event.target.checked ? 'published' : 'archived')} data-testid="classroom-published" />Published</label>
    </div>
    </fieldset>
    {locked && <p className="text-xs text-[var(--status-error)]">The failed save is held exactly as submitted. Retry it or cancel and start a new item.</p>}
    <div className="flex justify-end gap-2"><button type="button" className={quietButtonClass} onClick={onCancel} disabled={busy}>Cancel</button><button type="submit" className={buttonClass} disabled={busy || (!locked && (!draft.title.trim() || !/^https:\/\//i.test(draft.source_url) || !draft.assigned_member_ids.length))}>{busy ? 'Saving…' : locked ? 'Retry exact save' : 'Save item'}</button></div>
  </form>;
}

export default function RGClassroom({ api, context, onStartSprint }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [draftPayload, setDraftPayload] = useState(null);
  const [actionDrafts, setActionDrafts] = useState({});
  const classroomApi = useCallback((path, options) => api(`/classroom${path}`, options), [api]);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const result = await classroomApi('');
      setData(result);
    } catch (requestError) {
      // Access can be revoked at any time. Never leave previously authorized material visible.
      setData(null);
      setEditing(null);
      setError(requestError.message || 'Classroom could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [classroomApi]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) load({ quiet: true }); };
    const interval = window.setInterval(refresh, 45000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(interval); window.removeEventListener('focus', refresh); };
  }, [load]);

  const members = data?.members?.length ? data.members : context?.members || [];
  const canManage = data?.can_manage === true && data?.role === 'coach';
  const sortedItems = (data?.role === 'leader' ? [] : [...(data?.items || [])]).filter((item) => item.status !== 'archived').sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const startNew = (kind = 'lesson') => {
    const id = requestId();
    setDraftPayload(null);
    setEditing({ item_id: id, kind, title: '', material_kind: 'document', position: sortedItems.length, source_url: '', starts_at: null, ends_at: null, next_action: '', assigned_member_ids: [], status: 'published' });
    setNotice('');
  };
  const saveItem = async (form) => {
    const id = editing?.item_id;
    if (!id) return;
    const payload = draftPayload || {
      kind: form.kind,
      title: form.title,
      material_kind: form.material_kind,
      position: editing.position ?? sortedItems.length,
      source_url: form.source_url,
      starts_at: form.starts_at,
      ends_at: form.ends_at,
      next_action: form.next_action,
      assigned_member_ids: form.assigned_member_ids,
      status: form.status,
    };
    setDraftPayload(payload);
    setBusy('save');
    setError('');
    try {
      await classroomApi(`/items/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) });
      setEditing(null);
      setDraftPayload(null);
      setNotice('Classroom item saved.');
      await load({ quiet: true });
    } catch (requestError) {
      setError(requestError.message || 'The item was not saved.');
    } finally { setBusy(''); }
  };
  const archiveItem = async (item) => {
    const payload = { kind: item.kind, title: item.title, material_kind: item.material_kind, position: item.position, source_url: item.source_url, starts_at: item.starts_at || null, ends_at: item.ends_at || null, next_action: item.next_action || '', assigned_member_ids: item.assigned_member_ids || [], status: 'archived' };
    setBusy(`archive-${item.item_id}`);
    try {
      await classroomApi(`/items/${encodeURIComponent(item.item_id)}`, { method: 'PUT', body: JSON.stringify(payload) });
      setNotice('Item archived.');
      await load({ quiet: true });
    } catch (requestError) { setError(requestError.message || 'The item could not be archived.'); }
    finally { setBusy(''); }
  };
  const moveItem = async (item, offset) => {
    const index = sortedItems.findIndex((entry) => String(entry.item_id) === String(item.item_id));
    const target = sortedItems[index + offset];
    if (!target || busy) return;
    const ordered = [...sortedItems];
    ordered[index] = target;
    ordered[index + offset] = item;
    setBusy('order');
    try {
      await Promise.all(ordered.map((entry, position) => classroomApi(`/items/${encodeURIComponent(entry.item_id)}`, {
        method: 'PUT',
        body: JSON.stringify({ kind: entry.kind, title: entry.title, material_kind: entry.material_kind, position, source_url: entry.source_url, starts_at: entry.starts_at || null, ends_at: entry.ends_at || null, next_action: entry.next_action || '', assigned_member_ids: entry.assigned_member_ids || [], status: entry.status || 'published' }),
      })));
      await load({ quiet: true });
    } catch (requestError) { setError(requestError.message || 'The order could not be saved.'); await load({ quiet: true }); }
    finally { setBusy(''); }
  };
  const openItem = async (item) => {
    // Pre-open synchronously so browsers permit the authorized URL to be opened after the request.
    const popup = window.open('about:blank', '_blank');
    if (!popup) { setError('Allow pop-ups for this site, then try Open again.'); return; }
    setBusy(`open-${item.item_id}`);
    try {
      const result = await classroomApi(`/items/${encodeURIComponent(item.item_id)}/open`, { method: 'POST', body: JSON.stringify({}) });
      if (!result?.url || !/^https:\/\//i.test(result.url)) throw new Error('The authorized link was not available.');
      popup.opener = null;
      popup.location.replace(result.url);
      setNotice('Opened in a new tab.');
      await load({ quiet: true });
    } catch (requestError) {
      popup.close();
      setError(requestError.message || 'This item is not available to open right now.');
    } finally { setBusy(''); }
  };
  const completeItem = async (item, completed) => {
    setBusy(`complete-${item.item_id}`);
    try {
      await classroomApi(`/items/${encodeURIComponent(item.item_id)}/complete`, { method: 'POST', body: JSON.stringify({ completed }) });
      await load({ quiet: true });
    } catch (requestError) { setError(requestError.message || 'Progress could not be updated.'); }
    finally { setBusy(''); }
  };
  const acceptAction = async (item) => {
    const savedAcceptance = item.progress?.acceptance;
    const draft = savedAcceptance || actionDrafts[item.item_id] || { title: item.next_action || '', due: '' };
    const snapshot = { title: draft.title.trim(), due: draft.due || null };
    if (!snapshot.title) return;
    setBusy(`accept-${item.item_id}`);
    try {
      const result = await classroomApi(`/items/${encodeURIComponent(item.item_id)}/accept`, { method: 'POST', body: JSON.stringify(snapshot) });
      queryClient.invalidateQueries({ queryKey: ['commitments'] });
      window.dispatchEvent(new CustomEvent('ultradia-coaching-commitment-accepted'));
      setNotice('Action accepted as a Commitment.');
      await load({ quiet: true });
      if (result?.commitment_id && result?.title) setActionDrafts((current) => ({ ...current, [item.item_id]: { ...snapshot, accepted: true } }));
    } catch (requestError) { await load({ quiet: true }); setError(requestError.message || 'The action could not be accepted.'); }
    finally { setBusy(''); }
  };
  const restoreItem = async (item) => {
    const payload = { kind: item.kind, title: item.title, material_kind: item.material_kind, position: item.position, source_url: item.source_url, starts_at: item.starts_at || null, ends_at: item.ends_at || null, next_action: item.next_action || '', assigned_member_ids: item.assigned_member_ids || [], status: 'published' };
    setBusy(`restore-${item.item_id}`);
    try {
      await classroomApi(`/items/${encodeURIComponent(item.item_id)}`, { method: 'PUT', body: JSON.stringify(payload) });
      setNotice('Item restored.');
      await load({ quiet: true });
    } catch (requestError) { setError(requestError.message || 'The item could not be restored.'); }
    finally { setBusy(''); }
  };

  return <section className="mb-8 overflow-hidden rounded-[1.75rem] border border-[var(--border-light)] bg-[var(--surface)] shadow-sm" data-testid="rg-classroom">
    <div className="relative overflow-hidden bg-[var(--section-tint)] px-5 py-6 sm:px-8 sm:py-7">
      <div aria-hidden="true" className="absolute -right-8 -top-16 h-56 w-56 rounded-full border-[28px] border-[var(--app-action)]/10" />
      <div className="relative flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-app-action">RG Group · shared space</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">The classroom</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--text-secondary)]">Lessons and live sessions for the work you are doing together. Open links are checked when you use them.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && <><button type="button" className={quietButtonClass} onClick={() => startNew('lesson')} data-testid="classroom-add-lesson"><Plus size={16} />Add lesson</button><button type="button" className={buttonClass} onClick={() => startNew('live')} data-testid="classroom-add-live"><Radio size={16} />Schedule live</button></>}
          <button type="button" className={quietButtonClass} onClick={() => load({ quiet: true })} disabled={refreshing} aria-label="Refresh classroom" data-testid="classroom-refresh"><RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />{refreshing ? 'Refreshing' : 'Refresh'}</button>
        </div>
      </div>
    </div>
    <div className="p-5 sm:p-8">
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--status-error)]/25 bg-[var(--status-error)]/5 px-4 py-3 text-sm text-[var(--status-error)]"><span>{error}</span><button type="button" className="font-semibold underline underline-offset-2" onClick={() => load()} data-testid="classroom-retry">Try again</button></div>}
      {notice && <p role="status" className="mb-4 rounded-2xl border border-[var(--app-action)]/20 bg-[var(--app-action-dim)] px-4 py-3 text-sm text-[var(--ink)]">{notice}</p>}
      {loading ? <SkeletonRows /> : <>
        {editing && <ItemForm key={editing.item_id} item={editing} members={members} busy={busy === 'save'} locked={Boolean(draftPayload)} onSave={saveItem} onCancel={() => { setEditing(null); setDraftPayload(null); }} />}
        {sortedItems.length ? <div className="mt-5 divide-y divide-[var(--border-light)]" data-testid="classroom-items">
          {sortedItems.map((item, index) => {
            const progress = item.progress || {};
            const accepted = progress.acceptance;
            const isLive = item.kind === 'live';
            const Icon = isLive ? Radio : item.material_kind === 'presentation' ? Presentation : item.material_kind === 'video' ? Play : FileText;
            const action = actionDrafts[item.item_id] || { title: item.next_action || '', due: '' };
            return <article key={item.item_id} className="group py-5 first:pt-0 last:pb-0" data-testid={`classroom-item-${item.item_id}`}>
              <div className="flex items-start gap-4">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[var(--app-action-dim)] text-app-action"><Icon size={19} strokeWidth={1.8} /></div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-bold uppercase tracking-[0.13em] text-app-action">{isLive ? 'Live session' : item.material_kind || 'Lesson'}</span>{item.status === 'archived' && <span className="rounded-full bg-[var(--section-tint)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">Archived</span>}</div>
                  <h3 className="mt-1 text-lg font-semibold leading-snug">{item.title}</h3>
                    {item.starts_at && <p className="mt-2 flex items-center gap-2 text-sm text-[var(--text-secondary)]"><CalendarDays size={15} />{dateLabel(item.starts_at)}{item.ends_at ? ` – ${new Date(item.ends_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}</p>}
                    {isLive && item.starts_at && <p className="mt-1 text-xs text-[var(--text-secondary)]">Joining opens 15 minutes before start and closes at the scheduled end.</p>}
                  {item.next_action && <div className="mt-3 rounded-r-xl border-l-2 border-[var(--app-action)] bg-[var(--section-tint)] px-3 py-2"><p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">Suggested next action</p><p className="mt-1 text-sm leading-5">{item.next_action}</p></div>}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button type="button" className={buttonClass} onClick={() => openItem(item)} disabled={busy === `open-${item.item_id}`} data-testid={`classroom-open-${item.item_id}`}><ExternalLink size={15} />{busy === `open-${item.item_id}` ? 'Checking access…' : isLive ? 'Join session' : 'Open material'}</button>
                    {data?.role === 'member' && item.kind === 'lesson' && <div className="flex flex-col items-start gap-1"><button type="button" className={quietButtonClass} onClick={() => completeItem(item, !progress.completed)} disabled={busy === `complete-${item.item_id}`} data-testid={`classroom-complete-${item.item_id}`}>{progress.completed ? <><Check size={15} />Member marked complete</> : 'Mark complete'}</button><span className="text-[11px] text-[var(--text-secondary)]">Completion is the member’s own mark.</span></div>}
                    {data?.role === 'member' && (item.next_action || progress.status === 'accepting') && progress.status !== 'accepted' && <div className="basis-full pt-2 sm:basis-auto sm:pt-0">
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="min-w-[180px] flex-1 text-xs font-semibold text-[var(--text-secondary)]">Commitment title<input disabled={!!accepted || !!busy} className={`${fieldClass} disabled:opacity-70`} value={accepted?.title || action.title} onChange={(event) => setActionDrafts((current) => ({ ...current, [item.item_id]: { ...action, title: event.target.value } }))} data-testid={`classroom-action-title-${item.item_id}`} /></label>
                        <label className="w-full text-xs font-semibold text-[var(--text-secondary)] sm:w-36">Due date<input type="date" disabled={!!accepted || !!busy} className={`${fieldClass} disabled:opacity-70`} value={accepted?.due || action.due} onChange={(event) => setActionDrafts((current) => ({ ...current, [item.item_id]: { ...action, due: event.target.value } }))} data-testid={`classroom-action-due-${item.item_id}`} /></label>
                        <button type="button" className={quietButtonClass} onClick={() => acceptAction(item)} disabled={!!busy || !((accepted?.title || action.title).trim())} data-testid={`classroom-accept-${item.item_id}`}>{progress.status === 'accepting' ? 'Retry acceptance' : 'Accept action'}</button>
                      </div>
                      {progress.status === 'accepting' && <p className="basis-full text-xs text-[var(--text-secondary)]">The saved title and due date are locked for this retry.</p>}
                    </div>}
                    {progress.status === 'accepted' && accepted && <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--section-tint)] px-4 py-3"><p className="text-sm"><span className="font-semibold">Accepted Commitment:</span> {accepted.title}{accepted.due ? ` · due ${accepted.due}` : ''}</p><button type="button" className={buttonClass} onClick={() => onStartSprint?.({ id: progress.commitment_id, title: accepted.title })} disabled={!progress.commitment_id} data-testid={`classroom-sprint-${item.item_id}`}>Start a Sprint</button></div>}
                  </div>
                </div>
                {canManage && <div className="flex shrink-0 flex-col gap-1">
                  <button type="button" className="rounded-full p-2 text-[var(--text-secondary)] hover:bg-[var(--section-tint)] disabled:opacity-35" onClick={() => moveItem(item, -1)} disabled={index === 0 || !!busy} aria-label={`Move ${item.title} up`} data-testid={`classroom-up-${item.item_id}`}><ArrowUp size={16} /></button>
                  <button type="button" className="rounded-full p-2 text-[var(--text-secondary)] hover:bg-[var(--section-tint)] disabled:opacity-35" onClick={() => moveItem(item, 1)} disabled={index === sortedItems.length - 1 || !!busy} aria-label={`Move ${item.title} down`} data-testid={`classroom-down-${item.item_id}`}><ArrowDown size={16} /></button>
                  <button type="button" className="rounded-full px-2 py-1 text-xs font-semibold text-app-action hover:bg-[var(--section-tint)]" onClick={() => { setEditing({ ...item }); setDraftPayload(null); }} data-testid={`classroom-edit-${item.item_id}`}>Edit</button>
                  <button type="button" className="rounded-full px-2 py-1 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--section-tint)] disabled:opacity-50" onClick={() => archiveItem(item)} disabled={!!busy} data-testid={`classroom-archive-${item.item_id}`}>{busy === `archive-${item.item_id}` ? '…' : 'Archive'}</button>
                </div>}
              </div>
            </article>;
          })}
        </div> : !editing && <div className="mt-5 rounded-2xl border border-dashed border-[var(--border-light)] px-5 py-9 text-center" data-testid="classroom-empty"><div className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-[var(--section-tint)] text-app-action"><Users size={19} /></div><h3 className="mt-3 font-semibold">{canManage ? 'Start the shared curriculum' : data?.role === 'leader' ? 'Classroom participation' : 'Nothing shared yet'}</h3><p className="mx-auto mt-1 max-w-md text-sm leading-6 text-[var(--text-secondary)]">{canManage ? 'Add a lesson or schedule a live session for assigned members.' : data?.role === 'leader' ? 'Participation appears here when members join classroom sessions.' : 'Your coach will add lessons and live sessions here.'}</p></div>}
      </>}
      {!loading && data?.role === 'leader' && <section className="mt-6 border-t border-[var(--border-light)] pt-5" data-testid="classroom-participation"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-app-action">Participation</p><h3 className="mt-1 text-lg font-semibold">Members joined</h3></div><p className="max-w-sm text-xs leading-5 text-[var(--text-secondary)]">Joined records a classroom join, not verified attendance.</p></div>
        {data.participation?.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2">{data.participation.map((person) => <div key={person.user_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--section-tint)] px-3 py-2.5" data-testid={`classroom-participation-${person.user_id}`}>
          <span className="text-sm font-medium">{person.name || 'Member'}</span>
          <span className="flex flex-wrap gap-2 text-xs text-[var(--text-secondary)]">
            <span>{person.assigned || 0} assigned</span>
            <span className="font-semibold text-app-action">Joined {Number(person.joined || 0)}</span>
            <span>Member marked complete: {Number(person.completed || 0)}</span>
          </span>
        </div>)}</div> : <p className="mt-3 rounded-xl bg-[var(--section-tint)] p-4 text-sm text-[var(--text-secondary)]">No classroom joins recorded yet.</p>}
      </section>}
      {!loading && canManage && data?.role === 'coach' && data.items?.some((item) => item.status === 'archived') && <details className="mt-5 border-t border-[var(--border-light)] pt-4"><summary className="cursor-pointer text-sm font-semibold text-[var(--text-secondary)]">Archived items ({data.items.filter((item) => item.status === 'archived').length})</summary><div className="mt-3 space-y-2">{data.items.filter((item) => item.status === 'archived').map((item) => <div key={item.item_id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--section-tint)] px-3 py-2"><span className="text-sm">{item.title}</span>
        <button type="button" disabled={!!busy} className="text-xs font-semibold text-app-action underline" onClick={() => { setEditing({ ...item }); setDraftPayload(null); }}>Edit</button>
        <button type="button" disabled={!!busy} className="text-xs font-semibold text-app-action underline disabled:opacity-50" onClick={() => restoreItem(item)} data-testid={`classroom-restore-${item.item_id}`}>{busy === `restore-${item.item_id}` ? 'Restoring…' : 'Restore'}</button></div>)}</div></details>}
    </div>
  </section>;
}
