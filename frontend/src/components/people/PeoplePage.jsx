/**
 * PeoplePage, the People tab: lightweight contacts that feed the commitment
 * loop. Surfaces the Google sync panel + Google Contacts import (used in the
 * Google OAuth verification demo).
 *
 * Feature-gated: only rendered when the server says enable_people is on for
 * this user (AppShell fetches /api/people/config).
 */
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import GoogleSyncPanel from './GoogleSyncPanel';
import GoogleContactsImport from './GoogleContactsImport';
import CsvImportModal from './CsvImportModal';
import './people.css';
import { deferWithUndo } from '@/lib/undoableAction';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

async function apiFetch(path, opts = {}) {
  const token = localStorage.getItem('ultradia-token');
  const res = await fetch(path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.detail || String(res.status));
  }
  return res.json();
}

const EMPTY_FORM = { name: '', email: '', phone: '', company: '', notes: '', next_touch_date: '' };

export default function PeoplePage({ user }) {
  const qc = useQueryClient();
  const uid = user?.user_id || user?.id || 'me';
  const [showImport, setShowImport] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [expandedId, setExpandedId] = useState(null);
  const [formError, setFormError] = useState('');
  const [search, setSearch] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['people-contacts', uid],
    queryFn: () => apiFetch('/api/people/contacts'),
  });
  const allContacts = data?.contacts || [];
  const q = search.trim().toLowerCase();
  const contacts = q
    ? allContacts.filter((c) =>
        [c.name, c.email, c.company, c.phone]
          .some((v) => (v || '').toLowerCase().includes(q))
      )
    : allContacts;

  const { data: detail } = useQuery({
    queryKey: ['people-contact', uid, expandedId],
    queryFn: () => apiFetch(`/api/people/contacts/${expandedId}`),
    enabled: !!expandedId,
  });

  const { data: contactCommitmentsData } = useQuery({
    queryKey: ['people-contact-commitments', uid, expandedId],
    queryFn: () => apiFetch(`/api/people/contacts/${expandedId}/commitments`),
    enabled: !!expandedId,
  });

  const detachMutation = useMutation({
    mutationFn: ({ contactId, commitmentId }) =>
      apiFetch(`/api/people/contacts/${contactId}/commitments/${commitmentId}`, {
        method: 'DELETE',
      }),
    onSuccess: (_, { contactId }) => {
      qc.invalidateQueries({ queryKey: ['people-contact-commitments', uid, contactId] });
      // Also invalidate the commitment list in case anything watches it.
      qc.invalidateQueries({ queryKey: ['commitments'] });
    },
  });

  const saveMutation = useMutation({
    mutationFn: (payload) =>
      editingId
        ? apiFetch(`/api/people/contacts/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : apiFetch('/api/people/contacts', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['people-contacts', uid] });
      if (editingId) qc.invalidateQueries({ queryKey: ['people-contact', uid, editingId] });
      closeForm();
    },
    onError: (e) => setFormError(e.message || 'Could not save'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => apiFetch(`/api/people/contacts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['people-contacts', uid] });
      setExpandedId(null);
    },
  });

  function openAdd() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setShowForm(true);
  }

  function openEdit(contact) {
    setEditingId(contact.id);
    setForm({
      name: contact.name || '',
      email: contact.email || '',
      phone: contact.phone || '',
      company: contact.company || '',
      notes: contact.notes || '',
      next_touch_date: contact.next_touch_date || '',
    });
    setFormError('');
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormError('');
  }

  function submitForm(e) {
    e.preventDefault();
    if (!form.name.trim()) { setFormError('Name is required'); return; }
    saveMutation.mutate({
      name: form.name,
      email: form.email || null,
      phone: form.phone || null,
      company: form.company || null,
      notes: form.notes || null,
      next_touch_date: form.next_touch_date || null,
    });
  }

  const field = (label, key, type = 'text', props = {}) => (
    <label className="people-field">
      <span>{label}</span>
      <input
        type={type}
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        {...props}
      />
    </label>
  );

  // Deep link (/people) while the feature flag is off → honest notice, not broken UI.
  if (error && /403|not enabled|People/i.test(error.message || '')) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="text-2xl font-semibold text-[var(--ink)]">People isn't enabled yet</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-2">
          This feature is in early access. Check back soon.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--ink)]">People</h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            The relationships behind your commitments.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={() => setShowImport(true)}>
            Import from Google
          </button>
          <button className="btn-secondary" onClick={() => setShowCsvImport(true)} data-testid="people-csv-import">
            Upload CSV
          </button>
          <button className="btn-primary" onClick={openAdd} data-testid="people-add">
            Add person
          </button>
        </div>
      </div>

      {/* Google sync status / toggle */}
      <div className="mb-6">
        <GoogleSyncPanel userId={uid} />
      </div>

      {/* Search */}
      {allContacts.length > 0 && (
        <div className="mb-4">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people by name, email, company, or phone"
            data-testid="people-search"
            className="w-full rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-5 py-2.5 text-sm text-[var(--ink)] placeholder-[var(--text-light)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action"
          />
        </div>
      )}

      {/* Contact list */}
      {isLoading ? (
        <p className="text-sm text-[var(--text-secondary)] py-8 text-center">Loading…</p>
      ) : allContacts.length === 0 ? (
        <div className="people-empty">
          <p className="font-medium text-[var(--ink)]">No people yet</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Add someone by hand or import your Google contacts to get started.
          </p>
        </div>
      ) : contacts.length === 0 ? (
        <div className="people-empty">
          <p className="font-medium text-[var(--ink)]">No matches for “{search.trim()}”</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1">Try a different name, email, or company.</p>
        </div>
      ) : (
        <div className="people-list" data-testid="people-list">
          {contacts.map((c) => (
            <div key={c.id} className="people-row-wrap">
              <button
                className={`people-row ${expandedId === c.id ? 'expanded' : ''}`}
                onClick={() => setExpandedId(expandedId === c.id ? null : c.id)}
              >
                <span className="people-avatar" aria-hidden="true">
                  {(c.name || c.email || '?').charAt(0).toUpperCase()}
                </span>
                <span className="people-row-main">
                  <span className="people-row-name">{c.name || c.email || '·'}</span>
                  <span className="people-row-sub">
                    {[c.company, c.email].filter(Boolean).join(' · ') || '·'}
                  </span>
                </span>
                {c.next_touch_date && (
                  <span className="people-touch-pill">
                    Touch {c.next_touch_date}
                  </span>
                )}
                {c.source === 'google' && (
                  <span className="people-source-pill">Google</span>
                )}
              </button>

              {expandedId === c.id && (
                <div className="people-detail">
                  <div className="people-detail-meta">
                    {c.phone && <span>📞 {c.phone}</span>}
                    {c.email && <span>✉️ {c.email}</span>}
                  </div>
                  {c.notes && <p className="people-detail-notes">{c.notes}</p>}

                  {/* Take action + document it */}
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    {c.phone && (
                      <a className="btn-secondary" href={`tel:${c.phone}`} data-testid="people-action-call">Call</a>
                    )}
                    {c.phone && (
                      <a className="btn-secondary" href={`sms:${c.phone}`} data-testid="people-action-text">Text</a>
                    )}
                    {c.email && (
                      <a className="btn-secondary" href={`mailto:${c.email}`} data-testid="people-action-email">Email</a>
                    )}
                  </div>
                  <LogActionForm contactId={c.id} uid={uid} qc={qc} />

                  {/* Open commitments linked to this contact */}
                  <div className="people-detail-commitments">
                    <h4>Open commitments</h4>
                    {(contactCommitmentsData?.commitments || []).length === 0 ? (
                      <p className="text-sm text-[var(--text-secondary)]">
                        No open commitments linked yet.
                      </p>
                    ) : (
                      <ul>
                        {contactCommitmentsData.commitments.map((cmt) => (
                          <li key={cmt.id} className="people-commitment-row">
                            <span className="people-commitment-title">{cmt.title}</span>
                            {cmt.priority && (
                              <span className={`people-commitment-priority people-commitment-priority--${(cmt.priority || '').toLowerCase()}`}>
                                {cmt.priority}
                              </span>
                            )}
                            {cmt.due && (
                              <span className="people-commitment-due">
                                {String(cmt.due).slice(0, 10)}
                              </span>
                            )}
                            <button
                              className="people-commitment-detach"
                              title="Detach from this contact"
                              disabled={detachMutation.isPending}
                              onClick={() =>
                                detachMutation.mutate({
                                  contactId: c.id,
                                  commitmentId: cmt.id,
                                })
                              }
                            >
                              ×
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="people-detail-activities">
                    <h4>Activity</h4>
                    {(detail?.activities || []).length === 0 ? (
                      <p className="text-sm text-[var(--text-secondary)]">
                        No activity logged yet. Email and meeting history appears
                        here once Google sync is on.
                      </p>
                    ) : (
                      <ul>
                        {detail.activities.map((a, i) => (
                          <li key={a.id || i}>
                            <span className="people-activity-kind">{a.kind || a.type || 'activity'}</span>
                            <span className="people-activity-summary">{a.summary || a.subject || a.body || ''}</span>
                            <span className="people-activity-date">
                              {(a.occurred_at || '').slice(0, 10)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="people-detail-actions">
                    <button className="btn-secondary" onClick={() => openEdit(c)}>Edit</button>
                    <button
                      className="people-delete-btn"
                      onClick={async () => {
                        if (await deferWithUndo(`${c.name} deleted, with their activity history.`)) {
                          deleteMutation.mutate(c.id);
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Add / edit modal */}
      <AccessibleDialog
        open={showForm}
        onOpenChange={(next) => { if (!next) closeForm(); }}
        title={editingId ? 'Edit person' : 'Add person'}
        overlayClassName="modal-overlay"
        className="modal-box"
      >
            <button className="modal-close-btn" onClick={closeForm} aria-label="Close">×</button>
            <h2 className="people-form-title">{editingId ? 'Edit person' : 'Add person'}</h2>
            <form onSubmit={submitForm} className="people-form">
              {field('Name *', 'name', 'text', { autoFocus: true })}
              {field('Email', 'email', 'email')}
              {field('Phone', 'phone', 'tel')}
              {field('Company', 'company')}
              {field('Next touch date', 'next_touch_date', 'date')}
              <label className="people-field">
                <span>Notes</span>
                <textarea
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </label>
              {formError && <p className="people-form-error">{formError}</p>}
              <div className="people-import-modal-actions">
                <button type="button" className="btn-secondary" onClick={closeForm}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
      </AccessibleDialog>

      <GoogleContactsImport
        open={showImport}
        onClose={() => setShowImport(false)}
        onImported={() => qc.invalidateQueries({ queryKey: ['people-contacts', uid] })}
      />

      <CsvImportModal
        open={showCsvImport}
        onClose={() => setShowCsvImport(false)}
        uid={uid}
      />
    </div>
  );
}

const ACTION_KINDS = ['call', 'email', 'text', 'meeting', 'note'];

/** Document an action taken with a contact, writes to the same activity
 *  ledger the Google sync and commitment auto-log use. */
function LogActionForm({ contactId, uid, qc }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('call');
  const [body, setBody] = useState('');
  const [nextTouch, setNextTouch] = useState('');
  const [error, setError] = useState('');

  const logMutation = useMutation({
    mutationFn: (payload) =>
      apiFetch(`/api/people/contacts/${contactId}/activities`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['people-contact', uid, contactId] });
      qc.invalidateQueries({ queryKey: ['people-contacts', uid] });
      setBody('');
      setNextTouch('');
      setError('');
      setOpen(false);
    },
    onError: (e) => setError(e.message || 'Could not log this action'),
  });

  if (!open) {
    return (
      <button
        className="btn-secondary mt-2"
        onClick={() => setOpen(true)}
        data-testid="people-log-action"
      >
        Log an action
      </button>
    );
  }

  return (
    <form
      className="mt-3 rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)] p-3 space-y-2"
      data-testid="people-log-action-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!body.trim()) { setError('Describe what you did'); return; }
        const payload = { kind, body: body.trim() };
        if (nextTouch) payload.next_touch_date = nextTouch;
        logMutation.mutate(payload);
      }}
    >
      <div className="flex flex-wrap gap-1.5">
        {ACTION_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={`rounded-full px-3 py-1 text-xs font-semibold capitalize border transition-colors ${
              kind === k
                ? 'bg-app-action text-[var(--app-on-action)] border-app-action'
                : 'bg-[var(--surface)] text-[var(--text-secondary)] border-[var(--border-light)] hover:text-[var(--ink)]'
            }`}
          >
            {k}
          </button>
        ))}
      </div>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={2}
        maxLength={1000}
        placeholder="What happened? e.g. Left a voicemail about the listing. Following up Friday."
        className="w-full rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] placeholder-[var(--text-light)] focus:outline-none focus:ring-2 focus:ring-app-action/40"
      />
      <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
        Next touch
        <input
          type="date"
          value={nextTouch}
          onChange={(e) => setNextTouch(e.target.value)}
          className="rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)]"
        />
      </label>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" className="btn-primary" disabled={logMutation.isPending}>
          {logMutation.isPending ? 'Saving…' : 'Save action'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => { setOpen(false); setError(''); }}>
          Cancel
        </button>
      </div>
    </form>
  );
}
