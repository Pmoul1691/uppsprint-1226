import { useState } from 'react';

export default function ProfileCompletionCampaign({ API_URL, token }) {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const request = async (path, options = {}) => {
    const response = await fetch(`${API_URL}${path}`, { ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(options.headers || {}) } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'The campaign service is unavailable.');
    return data;
  };
  const runPreview = async () => {
    setLoading(true); setError(''); setMessage('');
    try { setPreview(await request('/api/admin/profile-completion-campaign/preview', { method: 'POST', body: JSON.stringify({}) })); }
    catch (err) { setError(err.message); } finally { setLoading(false); }
  };
  const sendTest = async () => {
    setLoading(true); setError(''); setMessage('');
    try { const data = await request('/api/admin/profile-completion-campaign/send-test', { method: 'POST', body: JSON.stringify({ draft_id: preview.draft_id }) }); setMessage(data.success ? 'Test email sent to your admin address.' : `Test email was not sent (${data.status || 'unavailable'}).`); }
    catch (err) { setError(err.message); } finally { setLoading(false); }
  };
  const sendCampaign = async () => {
    if (confirmation !== preview?.confirmation_phrase || sent) return;
    setLoading(true); setError('');
    try { const data = await request('/api/admin/profile-completion-campaign/send', { method: 'POST', body: JSON.stringify({ draft_id: preview.draft_id, confirmation }) }); setSent(true); setMessage(data.message || `Campaign completed: ${data.sent_count || 0} sent, ${data.failed_count || 0} failed.`); }
    catch (err) { setError(err.message); setSent(true); }
    finally { setLoading(false); }
  };

  return (
    <section className="border-b border-[var(--border-light)] bg-[var(--section-tint)] p-6" data-testid="profile-completion-campaign">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-[0.12em] text-app-action">Member care</p><h2 className="mt-1 text-lg font-semibold text-[var(--text-primary)]">Profile completion campaign</h2><p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">Preview the audience and email before anything leaves UpSprint. Sending is manual and irreversible.</p></div>
        <button type="button" data-testid="button-campaign-preview" onClick={runPreview} disabled={loading} className="rounded-lg bg-app-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{loading ? 'Working…' : 'Preview campaign'}</button>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-[var(--status-error)]">{error}</p>}
      {message && <p role="status" data-testid="campaign-message" className="mt-4 text-sm text-[var(--status-recovery)]">{message}</p>}
      {preview && <div className="mt-5 grid gap-5 lg:grid-cols-[0.7fr_1.3fr]">
        <div className="rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-5"><p className="text-sm text-[var(--text-secondary)]">Members who would receive this</p><p data-testid="campaign-recipient-count" className="mt-1 text-4xl font-semibold text-[var(--text-primary)]">{preview.count ?? preview.recipient_count ?? preview.recipients?.length ?? 0}</p><p className="mt-2 text-xs text-[var(--text-secondary)]">No email has been sent.</p>
          <div className="mt-6 border-t border-[var(--border-light)] pt-5"><p className="text-sm font-medium text-[var(--text-primary)]">Check it first</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Send one copy to your admin email address.</p><button type="button" onClick={sendTest} data-testid="button-campaign-send-test" disabled={loading} className="mt-3 rounded-lg border border-[var(--border-light)] px-3 py-2 text-sm font-semibold text-[var(--text-primary)]">Send test to me</button></div>
        </div>
        <div className="rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-5"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">Rendered email</p><div data-testid="campaign-rendered-email" className="mt-3 whitespace-pre-wrap rounded-lg bg-[var(--bg-primary)] p-4 text-sm leading-6 text-[var(--text-primary)]">{preview.rendered_email || preview.email_html || preview.html || preview.body || 'No rendered email was returned.'}</div></div>
      </div>}
      {preview && <div className="mt-5 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-5"><p className="text-sm font-semibold text-[var(--text-primary)]">Send to all eligible members</p><p className="mt-1 text-xs text-[var(--text-secondary)]">Type the exact phrase to confirm. This control locks after the send endpoint responds.</p><p className="mt-3 select-all rounded-lg bg-[var(--section-tint)] px-3 py-2 font-mono text-xs text-[var(--text-primary)]">{preview.confirmation_phrase}</p><div className="mt-3 flex flex-col gap-3 md:flex-row"><input data-testid="input-campaign-confirmation" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} disabled={sent} placeholder={preview.confirmation_phrase} className="flex-1 rounded-lg border border-[var(--border-light)] px-3 py-2 font-mono text-xs disabled:bg-[var(--section-tint)]" /><button type="button" data-testid="button-campaign-send" onClick={sendCampaign} disabled={sent || loading || confirmation !== preview.confirmation_phrase} className="rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">{sent ? 'Send locked' : 'Send campaign'}</button></div></div>}
    </section>
  );
}