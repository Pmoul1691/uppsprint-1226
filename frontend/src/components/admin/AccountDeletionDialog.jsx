import { useEffect, useState } from "react";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

const countLabels = [
  ["sprints_completed", "Sprints completed"],
  ["commitments_total", "Commitments"],
  ["commitments_open", "Open commitments"],
  ["cowork_bookings", "Cowork bookings"],
  ["plans", "Plans"],
  ["circles", "Circles"],
];

export default function AccountDeletionDialog({ user, getPreview, deleteAccount, onDeleted, onClose }) {
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getPreview().then((data) => {
      if (active) setPreview(data);
    }).catch((err) => {
      if (active) setError(err.message || "The deletion preview could not be loaded.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [getPreview]);

  const targetEmail = preview?.email || user?.email || "";
  const eligible = preview?.eligible === true;
  const exact = email === targetEmail;

  const submit = async (event) => {
    event.preventDefault();
    if (!eligible || !exact || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await deleteAccount({ email, confirm: "DELETE" });
      onDeleted(result);
    } catch (err) {
      setError(err.message || "The account could not be deleted. Nothing was changed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Delete this account?"
      overlayClassName="fixed inset-0 z-[70] flex items-end justify-center bg-[var(--ink)]/45 p-0 backdrop-blur-sm sm:items-center sm:p-5"
      className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-[1.5rem] border border-[var(--border-light)] bg-[var(--surface)] shadow-2xl outline-none sm:rounded-[1.5rem]"
      testId="account-deletion-modal"
    >
        <div className="border-b border-[var(--border-light)] px-5 py-5 sm:px-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[var(--status-error)]">Irreversible action</p>
              <h2 id="account-deletion-title" className="mt-2 font-display text-2xl font-semibold text-[var(--text-primary)]">Delete this account?</h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">{preview?.name || user?.name || targetEmail}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close account deletion" data-testid="account-deletion-cancel" className="rounded-full px-3 py-1 text-2xl leading-none text-[var(--text-secondary)] hover:bg-[var(--section-tint)]">×</button>
          </div>
        </div>
        <div className="space-y-5 px-5 py-5 sm:px-7">
          {loading ? <div className="space-y-3" aria-label="Loading deletion preview"><div className="h-5 w-2/3 animate-pulse rounded bg-[var(--section-tint)]" /><div className="h-20 animate-pulse rounded-xl bg-[var(--section-tint)]" /><div className="h-16 animate-pulse rounded-xl bg-[var(--section-tint)]" /></div> : (
            <>
              <div className={`rounded-xl border p-4 ${eligible ? "border-[var(--status-error)]/30 bg-[var(--status-error)]/5" : "border-[var(--border-light)] bg-[var(--section-tint)]"}`}>
                <p className="text-sm font-semibold text-[var(--text-primary)]">{eligible ? "This account is eligible for permanent deletion." : "This account cannot be deleted."}</p>
                <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">{preview?.reason || "Review the account status before continuing."}</p>
                {eligible && preview?.category === "non_paying_account" && (
                  <p className="mt-2 text-xs leading-5 text-[var(--text-secondary)]">
                    Beta, trial, complimentary, and other access labels do not count as payment. This check uses positive Stripe payment evidence.
                  </p>
                )}
              </div>
              {preview?.counts && <div><p className="mb-2 text-xs font-bold uppercase tracking-[.14em] text-[var(--text-secondary)]">Data that will be removed</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{countLabels.filter(([key]) => preview.counts[key] !== undefined).map(([key, label]) => <div key={key} className="rounded-lg bg-[var(--section-tint)] px-3 py-2"><p className="text-lg font-semibold text-[var(--text-primary)]">{preview.counts[key]}</p><p className="text-xs text-[var(--text-secondary)]">{label}</p></div>)}</div></div>}
              {preview?.last_activity && <p className="text-xs text-[var(--text-secondary)]">Last activity: {new Date(preview.last_activity).toLocaleString()}</p>}
            </>
          )}
          {error && <p role="alert" data-testid="account-deletion-error" className="rounded-lg border border-[var(--status-error)]/30 bg-[var(--status-error)]/5 px-3 py-2 text-sm text-[var(--status-error)]">{error}</p>}
          <form onSubmit={submit} className="space-y-3">
            <label htmlFor="account-deletion-email" className="block text-sm font-semibold text-[var(--text-primary)]">Type the exact email to confirm</label>
            <input id="account-deletion-email" data-testid="account-deletion-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={targetEmail || "member@example.com"} autoComplete="off" disabled={!eligible || loading || submitting} className="w-full rounded-lg border border-[var(--border-light)] bg-[var(--bg-primary)] px-3 py-2.5 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--status-error)] focus:ring-2 focus:ring-[var(--status-error)]/20 disabled:opacity-60" />
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={onClose} data-testid="account-deletion-cancel-action" className="rounded-full border border-[var(--border-light)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--section-tint)]">Keep account</button>
              <button type="submit" disabled={!eligible || !exact || submitting || loading} data-testid="account-deletion-confirm" className="rounded-full bg-[var(--status-error)] px-4 py-2.5 text-sm font-semibold text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-45">{submitting ? "Deleting…" : "Delete account permanently"}</button>
            </div>
          </form>
        </div>
    </AccessibleDialog>
  );
}