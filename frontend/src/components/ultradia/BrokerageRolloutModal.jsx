import React, { useState } from "react";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Brokerage rollout inquiry form. High-touch sales handoff for orgs of 50+
// agents (or anyone who wants Peter walking the implementation in person).
// Submits to /api/brokerages/rollout-request which persists + emails Peter.
const BrokerageRolloutModal = ({ open, onClose }) => {
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    contact_name: "",
    contact_email: "",
    contact_phone: "",
    brokerage_name: "",
    office_count: "",
    agent_count: "",
    notes: "",
  });

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!form.contact_name.trim() || !form.contact_email.trim() || !form.brokerage_name.trim()) {
      setError("Name, email, and organization are required.");
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        office_count: form.office_count ? parseInt(form.office_count, 10) : null,
        agent_count: form.agent_count ? parseInt(form.agent_count, 10) : null,
      };
      const r = await fetch(`${API_URL}/api/brokerages/rollout-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        throw new Error(data.detail || `HTTP ${r.status}`);
      }
      setDone(true);
    } catch (e2) {
      setError(e2.message || "Could not submit. Try emailing peter@1691inc.com directly.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccessibleDialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Team rollout inquiry"
      overlayClassName="fixed inset-0 z-[100] flex items-start sm:[align-items:safe_center] justify-center bg-black/40 backdrop-blur-sm p-4 overflow-y-auto"
      className="relative z-[101] my-8 w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-light)] bg-[#ffffff] shadow-2xl"
      style={{ fontFamily: "Roboto, sans-serif" }}
      testId="brokerage-rollout-modal"
    >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-[color:var(--text-primary)] hover:text-[color:var(--text-primary)] text-2xl leading-none w-8 h-8 flex items-center justify-center"
          aria-label="Close"
          data-testid="brokerage-modal-close"
        >
          ×
        </button>

        {!done ? (
          <>
            <div className="px-8 pt-10 pb-2">
              <h2 className="text-3xl font-semibold text-[color:var(--text-primary)]">Team rollout.</h2>
              <p className="mt-3 text-[color:var(--text-primary)] text-base leading-[1.7]">
                For teams of 50+ and multi-team organizations. I walk these in personally:
                onboarding sessions, manager training, and a culture install that does not collapse the
                week after I leave. Tell me about your team and I will reach out inside one business day.
              </p>
            </div>

            <form onSubmit={submit} className="px-8 py-6 grid sm:grid-cols-2 gap-5">
              <FormField label="Your name *">
                <input type="text" value={form.contact_name} onChange={set("contact_name")}
                  className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white focus:outline-none focus:border-[var(--app-action)]"
                  data-testid="brokerage-name-input" />
              </FormField>
              <FormField label="Email *">
                <input type="email" value={form.contact_email} onChange={set("contact_email")}
                  className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white focus:outline-none focus:border-[var(--app-action)]"
                  data-testid="brokerage-email-input" />
              </FormField>
              <FormField label="Phone (optional)">
                <input type="tel" value={form.contact_phone} onChange={set("contact_phone")}
                  className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white focus:outline-none focus:border-[var(--app-action)]"
                  data-testid="brokerage-phone-input" />
              </FormField>
              <FormField label="Organization *">
                <input type="text" value={form.brokerage_name} onChange={set("brokerage_name")}
                  className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white focus:outline-none focus:border-[var(--app-action)]"
                  data-testid="brokerage-brokerage-input" />
              </FormField>
              <FormField label="Number of teams">
                <input type="number" min={1} value={form.office_count} onChange={set("office_count")}
                  className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white focus:outline-none focus:border-[var(--app-action)]"
                  data-testid="brokerage-office-input" />
              </FormField>
              <FormField label="Number of people">
                <input type="number" min={1} value={form.agent_count} onChange={set("agent_count")}
                  className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white focus:outline-none focus:border-[var(--app-action)]"
                  data-testid="brokerage-agent-input" />
              </FormField>
              <div className="sm:col-span-2">
                <FormField label="What are you trying to fix?">
                  <textarea rows={3} value={form.notes} onChange={set("notes")}
                    placeholder="The thing you keep saying out loud about your team that you wish would change."
                    className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white focus:outline-none focus:border-[var(--app-action)]"
                    data-testid="brokerage-notes-input" />
                </FormField>
              </div>
              {error && (
                <div className="sm:col-span-2 text-sm text-[color:var(--status-error)] bg-[var(--g-red-tile)] border border-[var(--g-red-tile)] rounded-lg px-3 py-2"
                  data-testid="brokerage-error">{error}</div>
              )}
              <div className="sm:col-span-2">
                <button type="submit" disabled={submitting}
                  className="w-full py-3.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[color:var(--action-text)] font-medium text-base transition"
                  data-testid="brokerage-submit-btn">
                  {submitting ? "Sending…" : "Send to Peter"}
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="px-8 py-16 text-center" data-testid="brokerage-success">
            <img src="/upsprint-logo-red-dots.svg" alt="" className="h-20 w-20 mx-auto mb-6" />
            <h2 className="text-3xl font-semibold text-[color:var(--text-primary)]">Got it.</h2>
            <p className="mt-4 text-[color:var(--text-primary)] text-base leading-[1.7] max-w-md mx-auto">
              I'll be in touch inside one business day. If you want to talk sooner, just email me directly at <strong>peter@1691inc.com</strong>.
            </p>
            <button onClick={onClose}
              className="mt-8 px-6 py-3 rounded-full border border-[var(--app-action)] text-[color:var(--app-action)] hover:bg-[var(--accent-hover)] hover:text-white text-sm font-medium transition"
              data-testid="brokerage-success-close">
              Close
            </button>
          </div>
        )}
    </AccessibleDialog>
  );
};

const FormField = ({ label, children }) => (
  <div>
    <label className="block text-sm font-semibold text-[color:var(--text-primary)] mb-2">{label}</label>
    {children}
  </div>
);

export default BrokerageRolloutModal;
