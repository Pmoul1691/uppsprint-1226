import { useCallback, useEffect, useState } from 'react';

const emptyForm = {
  first_name: '',
  last_name: '',
  email: '',
  coaching_start_date: new Date().toISOString().slice(0, 10),
  welcome_message: '',
};

export default function CoachingClientInvites({ API_URL, token, onUserCreated }) {
  const [invites, setInvites] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/admin/coaching-client-invites`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('Could not load coaching invitations');
      const data = await response.json();
      setInvites(data.invites || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);

  useEffect(() => { load(); }, [load]);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${API_URL}/api/admin/coaching-client-invites`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || 'Could not send invitation');
      setForm({ ...emptyForm, coaching_start_date: new Date().toISOString().slice(0, 10) });
      setShowForm(false);
      setMessage(data.invite?.delivery_status === 'sent'
        ? `Invitation sent to ${data.invite.email}.`
        : `The account was created, but the invitation email needs to be resent.`);
      await load();
      onUserCreated?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const act = async (invite, action) => {
    setError('');
    setMessage('');
    const response = await fetch(`${API_URL}/api/admin/coaching-client-invites/${invite.invite_id}${action === 'resend' ? '/resend' : ''}`, {
      method: action === 'resend' ? 'POST' : 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.detail || `Could not ${action} invitation`);
      return;
    }
    setMessage(action === 'resend' ? `A new invitation was sent to ${invite.email}.` : `Invitation for ${invite.email} was revoked.`);
    await load();
  };

  return (
    <section className="border-b border-[var(--border-light)] bg-[var(--section-tint)] p-6" data-testid="coaching-client-invites">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-app-action">Coaching clients</p>
          <h2 className="mt-1 text-lg font-semibold text-[var(--text-primary)]">Invite a coaching client</h2>
          <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">
            Their UpSprint access is included while coaching. Existing paid subscriptions remain unchanged.
          </p>
        </div>
        <button type="button" onClick={() => setShowForm((value) => !value)} className="rounded-lg bg-app-action px-4 py-2 text-sm font-semibold text-white hover:bg-app-action-hover">
          {showForm ? 'Cancel' : 'Invite client'}
        </button>
      </div>

      {error && <p className="mt-4 text-sm text-[var(--status-error)]" role="alert">{error}</p>}
      {message && <p className="mt-4 text-sm text-[var(--status-recovery)]" role="status">{message}</p>}

      {showForm && (
        <form onSubmit={submit} className="mt-5 grid gap-4 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-5 md:grid-cols-2">
          <label className="text-sm font-medium text-[var(--text-primary)]">First name
            <input required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-[var(--text-primary)]">Last name
            <input value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-[var(--text-primary)]">Email
            <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-[var(--text-primary)]">Coaching start date
            <input required type="date" value={form.coaching_start_date} onChange={(e) => setForm({ ...form, coaching_start_date: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] px-3 py-2" />
          </label>
          <label className="text-sm font-medium text-[var(--text-primary)] md:col-span-2">Optional welcome message
            <textarea rows="3" maxLength="500" value={form.welcome_message} onChange={(e) => setForm({ ...form, welcome_message: e.target.value })} className="mt-1 w-full rounded-lg border border-[var(--border-light)] px-3 py-2" />
          </label>
          <div className="md:col-span-2 flex items-center justify-between gap-4">
            <p className="text-xs text-[var(--text-secondary)]">A secure one-time activation link will expire in seven days.</p>
            <button disabled={saving} className="rounded-lg bg-app-action px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {saving ? 'Sending…' : 'Create account and send invitation'}
            </button>
          </div>
        </form>
      )}

      <div className="mt-5 space-y-2">
        {loading && <p className="text-sm text-[var(--text-secondary)]">Loading invitations…</p>}
        {!loading && invites.length === 0 && <p className="text-sm text-[var(--text-secondary)]">No coaching clients have been invited yet.</p>}
        {invites.map((invite) => (
          <div key={invite.invite_id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3">
            <div>
              <p className="font-medium text-[var(--text-primary)]">{invite.name}</p>
              <p className="text-sm text-[var(--text-secondary)]">{invite.email} · <span className="capitalize">{invite.status}</span></p>
            </div>
            {invite.status !== 'activated' && (
              <div className="flex gap-2">
                <button type="button" onClick={() => act(invite, 'resend')} className="rounded-lg border border-[var(--border-light)] px-3 py-2 text-sm font-medium">Resend</button>
                {invite.status !== 'revoked' && <button type="button" onClick={() => act(invite, 'revoke')} className="rounded-lg px-3 py-2 text-sm font-medium text-[var(--status-error)]">Revoke</button>}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}