import { useState, useEffect, useCallback } from 'react';
import { Flame, Clock, Mail, Send, X, AlertTriangle, RefreshCw, ChevronRight } from 'lucide-react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const API_URL = process.env.REACT_APP_BACKEND_URL;

const fmtCountdown = (expiresAtIso) => {
  if (!expiresAtIso) return null;
  const expires = new Date(expiresAtIso).getTime();
  const now = Date.now();
  const ms = expires - now;
  if (ms <= 0) return { text: 'Expired', expired: true, urgent: true };
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  const urgent = h < 6;
  if (h >= 1) return { text: `${h}h ${m}m left`, expired: false, urgent };
  return { text: `${m}m left`, expired: false, urgent: true };
};

const fmtTimeAgo = (iso) => {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
};

const InviteToCircleModal = ({ lead, realCircles, onClose, onSubmit, submitting }) => {
  const [selected, setSelected] = useState('');
  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={`Invite ${lead.user_name || lead.user_email} to a Circle`}
      overlayClassName="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] max-w-md w-full p-6"
      overlayTestId="invite-modal-backdrop"
    >
        <div className="flex items-start justify-between mb-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-app-action font-medium mb-1">Invite to a real Circle</p>
            <h3 className="text-lg font-semibold text-[var(--text-primary)]">
              {lead.user_name || lead.user_email}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1">requested → {lead.seed_circle_name}</p>
          </div>
          <button onClick={onClose} aria-label="Close Circle invitation" className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]" data-testid="invite-modal-close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-[var(--text-secondary)] mb-3">Pick one of your real Circles to invite this agent into. They'll get an email from you with a one-click join link.</p>

        {realCircles.length === 0 ? (
          <div className="bg-[var(--section-tint)] border border-[var(--border-light)] rounded-lg p-4 text-sm text-[var(--text-primary)]">
            You don't own any real (non-seed) Circles yet. Create one first via the Circles page.
          </div>
        ) : (
          <div className="space-y-2 mb-4">
            {realCircles.map((c) => (
              <label
                key={c.circle_id}
                className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                  selected === c.circle_id
                    ? 'border-app-action bg-[var(--surface)]'
                    : 'border-[var(--border-light)] hover:bg-[var(--section-tint)]'
                } ${c.is_full ? 'opacity-50 cursor-not-allowed' : ''}`}
                data-testid={`invite-modal-circle-option-${c.circle_id}`}
              >
                <input
                  type="radio"
                  name="real-circle"
                  value={c.circle_id}
                  checked={selected === c.circle_id}
                  onChange={() => !c.is_full && setSelected(c.circle_id)}
                  disabled={c.is_full}
                   className="accent-[var(--app-action)]"
                />
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-[var(--text-primary)] truncate">{c.name}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {c.member_count}/{c.max_members} members {c.is_full && '· FULL'}
                  </p>
                </div>
              </label>
            ))}
          </div>
        )}

        <div className="flex gap-2">
          <button
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-lg border border-[var(--border-light)] text-[var(--text-secondary)] hover:bg-[var(--section-tint)] font-medium text-sm"
            data-testid="invite-modal-cancel"
          >
            Cancel
          </button>
          <button
            onClick={() => selected && onSubmit(selected)}
            disabled={!selected || submitting || realCircles.length === 0}
            className="flex-1 px-4 py-2.5 rounded-lg bg-app-action text-white hover:bg-app-action-hover disabled:bg-[var(--border-light)] disabled:text-[var(--text-light)] font-medium text-sm flex items-center justify-center gap-2"
            data-testid="invite-modal-submit"
          >
            {submitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Send invite
          </button>
        </div>
    </AccessibleDialog>
  );
};

const HotLeadsTab = ({ token }) => {
  const [data, setData] = useState({ pending: [], auto_declined: [] });
  const [realCircles, setRealCircles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0); // Drives countdown re-render
  const [inviteLead, setInviteLead] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4500);
  };

  const fetchAll = useCallback(async () => {
    try {
      const [leadsRes, circlesRes] = await Promise.all([
        fetch(`${API_URL}/api/admin/seed-circle-leads`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_URL}/api/admin/seed-circle-leads/real-circles`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);
      if (!leadsRes.ok) throw new Error(`leads ${leadsRes.status}`);
      if (!circlesRes.ok) throw new Error(`circles ${circlesRes.status}`);
      const leads = await leadsRes.json();
      const circles = await circlesRes.json();
      setData(leads);
      setRealCircles(circles.circles || []);
      setError(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  // Re-render countdowns every minute
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const handleProcessExpired = async () => {
    setProcessing(true);
    try {
      const r = await fetch(`${API_URL}/api/admin/seed-circle-leads/process-expired`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await r.json();
      if (r.ok) {
        showToast(`Processed ${result.processed || 0} expired · ${result.user_emails_sent || 0} emails sent`);
        fetchAll();
      } else {
        showToast(result.detail || 'Failed to process', 'error');
      }
    } catch (e) {
      showToast('Network error', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handleInvite = async (circleId) => {
    if (!inviteLead) return;
    setSubmitting(true);
    try {
      const r = await fetch(
        `${API_URL}/api/admin/seed-circle-leads/${inviteLead.request_id}/redirect`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ target_circle_id: circleId }),
        }
      );
      const result = await r.json();
      if (r.ok) {
        showToast(`Invite sent to ${result.user_email} · ${result.target_circle_name}`);
        setInviteLead(null);
        fetchAll();
      } else {
        showToast(result.detail || 'Failed to send invite', 'error');
      }
    } catch (e) {
      showToast('Network error', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center">
        <div className="inline-block w-8 h-8 border-2 border-app-action border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-6">
        <p className="text-red-700">Failed to load: {error}</p>
      </div>
    );
  }

  const pendingCount = data.pending?.length || 0;
  const declinedCount = data.auto_declined?.length || 0;

  return (
    <div className="space-y-6" data-testid="hot-leads-tab">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed top-6 right-6 z-50 px-5 py-3 rounded-xl shadow-lg border text-sm font-medium ${
            toast.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--text-primary)]'
          }`}
          data-testid="hot-leads-toast"
        >
          {toast.msg}
        </div>
      )}

      {/* Header / KPIs */}
      <div className="bg-gradient-to-br from-[var(--surface)] to-[var(--section-tint)] rounded-3xl border border-[var(--border-light)] p-6">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Flame className="w-5 h-5 text-[#ea4335]" />
              <p className="text-[11px] uppercase tracking-[0.25em] text-app-action font-medium">Hot Leads · Seed Circle Inbound</p>
            </div>
            <h2 className="text-2xl font-semibold font-heading text-[var(--text-primary)] mb-1">
              {pendingCount} active {pendingCount === 1 ? 'lead' : 'leads'} awaiting your action
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Real agents who clicked "Request to join" on a seed Circle. After 24h, the system auto-declines and sends them a polite "want first dibs on the next one?" email.
            </p>
          </div>
          <button
            onClick={handleProcessExpired}
            disabled={processing}
            className="px-4 py-2 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] hover:bg-[var(--section-tint)] text-sm text-[var(--text-primary)] font-medium disabled:opacity-50 flex items-center gap-2"
            data-testid="hot-leads-process-expired-btn"
          >
            <RefreshCw className={`w-4 h-4 ${processing ? 'animate-spin' : ''}`} />
            Run auto-decline now
          </button>
        </div>
      </div>

      {/* Pending leads */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden" data-testid="hot-leads-pending-section">
        <div className="p-5 border-b border-[var(--border-light)] flex items-center justify-between">
          <h3 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#ea4335]" /> Active leads ({pendingCount})
          </h3>
          {realCircles.length === 0 && pendingCount > 0 && (
            <span className="text-xs text-[var(--text-primary)] bg-[var(--section-tint)] px-2 py-1 rounded-full flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> Create a real Circle to enable invites
            </span>
          )}
        </div>
        {pendingCount === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--text-secondary)]">
            No active leads. When real agents request to join your seed Circles, they'll show up here.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-light)]">
            {data.pending.map((lead) => {
              const cd = fmtCountdown(lead.expires_at);
              return (
                <div
                  key={lead.request_id}
                  className="p-5 flex items-start gap-4 hover:bg-[var(--section-tint)] transition-colors"
                  data-testid={`hot-lead-row-${lead.request_id}`}
                >
                  {/* Avatar */}
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-app-action to-app-action-hover flex items-center justify-center text-white font-semibold flex-shrink-0">
                    {(lead.user_name || lead.user_email || '?').charAt(0).toUpperCase()}
                  </div>
                  {/* Body */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <p className="font-semibold text-[var(--text-primary)]">{lead.user_name || 'Unknown'}</p>
                      <a href={`mailto:${lead.user_email}`} className="text-sm text-app-action hover:underline truncate">
                        {lead.user_email}
                      </a>
                    </div>
                    <p className="text-sm text-[var(--text-secondary)] mt-0.5">
                      → <span className="font-medium">{lead.seed_circle_name}</span>
                      <span className="text-[var(--text-light)] ml-2">· requested {fmtTimeAgo(lead.created_at)}</span>
                    </p>
                    {lead.message && (
                      <p className="text-sm text-[var(--text-secondary)] italic mt-2 bg-[var(--surface)] border-l-2 border-app-action px-3 py-1.5">
                        "{lead.message}"
                      </p>
                    )}
                  </div>
                  {/* Countdown + actions */}
                  <div className="flex flex-col items-end gap-2 flex-shrink-0">
                    <span
                      className={`text-xs font-medium px-2.5 py-1 rounded-full flex items-center gap-1 ${
                        cd?.expired
                          ? 'bg-red-100 text-red-700'
                          : cd?.urgent
                          ? 'bg-[var(--section-tint)] text-[var(--text-primary)]'
                          : 'bg-[var(--surface)] text-app-action border border-[var(--border-light)]'
                      }`}
                      data-testid={`hot-lead-countdown-${lead.request_id}`}
                    >
                      <Clock className="w-3 h-3" />
                      {cd?.text || '·'}
                    </span>
                    <button
                      onClick={() => setInviteLead(lead)}
                      disabled={realCircles.length === 0}
                      className="px-3 py-1.5 rounded-lg bg-app-action text-white text-xs font-medium hover:bg-app-action-hover disabled:bg-[var(--border-light)] disabled:text-[var(--text-light)] flex items-center gap-1"
                      data-testid={`hot-lead-invite-btn-${lead.request_id}`}
                    >
                      Invite to real Circle
                      <ChevronRight className="w-3 h-3" />
                    </button>
                    <a
                      href={`mailto:${lead.user_email}?subject=Re%3A%20Joining%20${encodeURIComponent(lead.seed_circle_name || 'UpSprint.io')}`}
                      className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1"
                    >
                      <Mail className="w-3 h-3" /> Email directly
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Auto-declined / redirected history */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden" data-testid="hot-leads-history-section">
        <div className="p-5 border-b border-[var(--border-light)]">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            History · last 30 days ({declinedCount})
          </h3>
        </div>
        {declinedCount === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--text-secondary)]">No auto-declined leads in the last 30 days.</div>
        ) : (
          <div className="divide-y divide-[var(--border-light)]">
            {data.auto_declined.map((lead) => (
              <div key={lead.request_id} className="p-4 flex items-center gap-3 text-sm">
                <div className="w-8 h-8 rounded-full bg-[var(--border-light)] flex items-center justify-center text-[var(--text-secondary)] text-xs font-semibold flex-shrink-0">
                  {(lead.user_name || '?').charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-[var(--text-primary)] truncate">
                    {lead.user_name} <span className="text-[var(--text-light)] font-normal">· {lead.user_email}</span>
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    → {lead.seed_circle_name} ·{' '}
                    {lead.status === 'redirected_to_real_circle' ? (
                      <span className="text-green-700">redirected to {lead.redirected_to_circle_name}</span>
                    ) : (
                      <span>auto-declined {fmtTimeAgo(lead.auto_declined_at)}</span>
                    )}
                  </p>
                </div>
                <a
                  href={`mailto:${lead.user_email}`}
                  className="text-xs text-app-action hover:underline flex items-center gap-1 flex-shrink-0"
                >
                  <Mail className="w-3 h-3" /> Reach out
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      {inviteLead && (
        <InviteToCircleModal
          lead={inviteLead}
          realCircles={realCircles}
          onClose={() => setInviteLead(null)}
          onSubmit={handleInvite}
          submitting={submitting}
        />
      )}
    </div>
  );
};

export default HotLeadsTab;
