import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BrandText } from './Logo';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Must match backend CANCELLATION_REASONS keys exactly.
const REASONS = [
  { key: 'not_using', label: "I'm not using it consistently." },
  { key: 'business_slow', label: "My business is slow right now." },
  { key: 'stepping_back', label: "I'm changing how I work." },
  { key: 'coaching', label: "I'm joining Pete's coaching program." },
  { key: 'missing_feature', label: "It is missing something I need." },
  { key: 'other', label: "Other." },
];

/**
 * CancelSubscriptionModal, captures a friendly reason + comment + opt-in followup,
 * then calls POST /api/subscription/cancel which schedules Stripe cancel-at-period-end
 * (or aborts to flag the coaching upsell).
 */
export default function CancelSubscriptionModal({ isOpen, onClose, onCanceled }) {
  const [reasonKey, setReasonKey] = useState(null);
  const [comment, setComment] = useState('');
  const [allowFollowup, setAllowFollowup] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const requiresComment = reasonKey === 'missing_feature' || reasonKey === 'other';
  const trimmedComment = comment.trim();
  const canSubmit = !!reasonKey && (!requiresComment || trimmedComment.length > 0) && !submitting;

  const close = () => {
    setReasonKey(null);
    setComment('');
    setAllowFollowup(false);
    setSubmitting(false);
    setResult(null);
    setError('');
    onClose && onClose();
  };

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API_URL}/api/subscription/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          reason: reasonKey,
          comment: trimmedComment || null,
          allow_followup: allowFollowup,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.detail || 'Could not submit cancellation. Try again in a few minutes.');
        return;
      }
      const data = await res.json();
      setResult(data);
      if (onCanceled) onCanceled(data);
    } catch (e) {
      setError(e.message || 'Network error');
    } finally {
      setSubmitting(false);
    }
  };

  // SUCCESS / DONE STATES
  if (result) {
    const aborted = result.aborted === true;
    const noSub = result.no_active_subscription === true;
    return (
      <AccessibleDialog
        open={isOpen}
        onOpenChange={(next) => { if (!next) close(); }}
        title="Subscription cancellation result"
        overlayClassName="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
        className="w-full max-w-md"
        overlayTestId="cancel-result"
        dismissOnOutside={false}
      >
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[var(--surface)] rounded-2xl shadow-xl max-w-md w-full p-7"
        >
          <div className="text-center">
            <div className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${
              aborted ? 'bg-status-recovery/15 text-[var(--status-recovery)]' : noSub ? 'bg-[var(--section-tint)] text-[var(--text-secondary)]' : 'bg-status-recovery/15 text-[var(--status-recovery)]'
            }`}>
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={aborted ? 'M5 13l4 4L19 7' : 'M9 12l2 2 4-4M5 13l4 4L19 7'} />
              </svg>
            </div>
            <h2 className="text-xl font-heading font-bold text-[var(--ink)] mb-3">
              {aborted ? 'Got it. Pete will reach out.' : noSub ? 'Feedback recorded.' : 'Your subscription will end soon.'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed mb-6">{result.message}</p>
            <button
              onClick={close}
              data-testid="cancel-result-close"
              className="w-full bg-app-action text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] rounded-full px-6 py-3 font-semibold text-sm transition-colors"
            >
              Close
            </button>
          </div>
        </motion.div>
      </AccessibleDialog>
    );
  }

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) close(); }}
      title="Cancel subscription"
      overlayClassName="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
      className="w-full max-w-lg max-h-[90vh] overflow-y-auto"
      overlayTestId="cancel-modal"
      dismissOnOutside={false}
    >
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-[var(--surface)] rounded-2xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto"
      >
        <div className="p-7">
          <div className="flex items-start justify-between mb-2">
            <p className="text-[11px] uppercase tracking-[0.25em] text-app-action font-semibold">
              Cancel subscription
            </p>
            <button onClick={close} aria-label="Close cancellation form" className="text-[var(--text-light)] hover:text-[var(--text-secondary)]" data-testid="cancel-modal-close">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <h2 className="text-2xl font-heading font-bold text-[var(--ink)] tracking-tight mb-3">
            Before you go.
          </h2>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed mb-6">
            <BrandText>One question. It helps me make UpSprint.io better for the next member.</BrandText>
          </p>

          <div className="space-y-2 mb-5">
            {REASONS.map((r) => (
              <label
                key={r.key}
                data-testid={`reason-${r.key}`}
                className={`flex items-start gap-3 px-4 py-3 rounded-xl border cursor-pointer transition-colors ${
                  reasonKey === r.key
                    ? 'border-app-action bg-[var(--section-tint)]'
                    : 'border-[var(--border-light)] bg-[var(--surface)] hover:border-app-action'
                }`}
              >
                <input
                  type="radio"
                  name="cancel-reason"
                  value={r.key}
                  checked={reasonKey === r.key}
                  onChange={() => setReasonKey(r.key)}
                  className="mt-0.5 accent-[var(--app-action)]"
                />
                <span className="text-sm text-[var(--text-primary)] leading-snug">{r.label}</span>
              </label>
            ))}
          </div>

          <div className="mb-4">
            <label className="block text-xs uppercase tracking-widest text-[var(--text-secondary)] font-semibold mb-2">
              Anything else? {requiresComment ? <span className="text-[var(--status-error)]">required</span> : <span className="text-[var(--text-light)]">optional</span>}
            </label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={requiresComment ? "Tell us what is missing or why" : "If you want to add color, type here"}
              rows={3}
              maxLength={2000}
              data-testid="cancel-comment"
              className="w-full text-sm bg-[var(--surface)] text-[var(--text-primary)] rounded-lg px-3 py-2.5 border border-[var(--border-light)] focus:border-app-action focus:outline-none resize-none"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)] mb-6 cursor-pointer">
            <input
              type="checkbox"
              checked={allowFollowup}
              onChange={(e) => setAllowFollowup(e.target.checked)}
              data-testid="cancel-allow-followup"
              className="accent-[var(--app-action)]"
            />
            <span>Pete can email me once to ask what would bring me back.</span>
          </label>

          {error && (
            <div className="mb-4 px-4 py-2.5 rounded-lg bg-status-error/10 border border-status-error/30 text-sm text-[var(--status-error)]" data-testid="cancel-error">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <button
              onClick={close}
              disabled={submitting}
              data-testid="cancel-keep-btn"
              className="flex-1 bg-[var(--surface)] text-[var(--ink)] border border-[var(--border-light)] hover:bg-[var(--section-tint)] rounded-full px-6 py-3 text-sm font-semibold transition-colors disabled:opacity-60"
            >
              Keep my subscription
            </button>
            <button
              onClick={submit}
              disabled={!canSubmit}
              data-testid="cancel-confirm-btn"
              className="flex-1 bg-[var(--status-error)] text-[var(--app-on-action)] hover:opacity-90 disabled:bg-[var(--border-light)] disabled:text-[var(--text-light)] disabled:cursor-not-allowed rounded-full px-6 py-3 text-sm font-semibold transition-colors"
            >
              {submitting ? 'Submitting…' : 'Cancel subscription'}
            </button>
          </div>

          <p className="text-[11px] text-[var(--text-light)] mt-4 text-center">
            Cancellation takes effect at the end of your current billing period. You keep access until then.
          </p>
        </div>
      </motion.div>
    </AccessibleDialog>
  );
}
