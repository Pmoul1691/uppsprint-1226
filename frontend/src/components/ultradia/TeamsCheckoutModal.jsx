import React, { useState, useEffect, useMemo } from "react";
import analytics from "@/utils/analytics";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Self-serve team checkout modal. Opens from the Pricing page. Collects
// team name, seat count (no upper cap), member emails (one per line),
// billing period (monthly/annual). Posts to /api/teams/checkout. The team
// lead pays for everyone; on Stripe success the backend webhook fans out
// Brevo invite emails to each address. Pete-voiced copy throughout.
const TeamsCheckoutModal = ({
  open,
  onClose,
  user,
  initialSeatCount = 5,
  signupAttribution = null,
}) => {
  const [teamName, setTeamName] = useState("");
  const [seatCount, setSeatCount] = useState(5);
  // Raw text while the exact-seats field is being edited (null = mirror seatCount).
  const [seatInput, setSeatInput] = useState(null);
  const [billingPeriod, setBillingPeriod] = useState("monthly");
  const [accountLevel, setAccountLevel] = useState("team");
  const [memberEmailsRaw, setMemberEmailsRaw] = useState("");
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // Homepage pricing cards can open the established flow at the matching
  // volume band; the standalone pricing page keeps its five-seat default.
  useEffect(() => {
    if (!open) return;
    setSeatCount(Math.max(5, initialSeatCount || 5));
    setSeatInput(null);
  }, [open, initialSeatCount]);

  // Fetch a quote whenever seat count or billing period change.
  useEffect(() => {
    if (!open) return;
    if (seatCount < 5) {
      setQuote(null);
      return;
    }
    setQuoteLoading(true);
    fetch(`${API_URL}/api/teams/quote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seat_count: seatCount, billing_period: billingPeriod }),
    })
      .then((r) => r.json())
      .then(setQuote)
      .catch(() => setQuote(null))
      .finally(() => setQuoteLoading(false));
  }, [seatCount, billingPeriod, open]);

  const cleanedEmails = useMemo(
    () =>
      memberEmailsRaw
        .split(/[\n,;]/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.length > 3 && s.includes("@")),
    [memberEmailsRaw]
  );

  const minBoughtSeats = Math.max(5, cleanedEmails.length + 1); // lead + members

  // Auto-bump seat count if user types more emails than seats purchased.
  useEffect(() => {
    if (cleanedEmails.length + 1 > seatCount) {
      setSeatCount(cleanedEmails.length + 1);
    }
  }, [cleanedEmails.length]); // eslint-disable-line

  const startCheckout = async (e) => {
    e?.preventDefault?.();
    setError("");
    if (!user) {
      if (signupAttribution?.homepage_section) {
        analytics.signupStarted({
          source: signupAttribution.source || "team_pricing",
          plan: "team",
          homepage_section: signupAttribution.homepage_section,
        });
      }
      window.location.href = `/auth?mode=signup&next=${encodeURIComponent("/pricing")}`;
      return;
    }
    if (!teamName.trim()) {
      setError("Give your team a name.");
      return;
    }
    if (accountLevel === "team" && seatCount < 5) {
      setError("A team plan needs at least 5 seats.");
      return;
    }
    setSubmitting(true);
    try {
      const token = localStorage.getItem("ultradia-token");
      const headers = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const r = await fetch(`${API_URL}/api/teams/checkout`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          team_name: teamName.trim(),
          account_level: accountLevel,
          seat_count: seatCount,
          member_emails: cleanedEmails,
          billing_period: billingPeriod,
          origin_url: window.location.origin,
        }),
      });
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        throw new Error(data.detail || `HTTP ${r.status}`);
      }
      const data = await r.json();
      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error("No checkout URL returned");
      }
    } catch (e2) {
      setError(e2.message || "Could not start team checkout.");
      setSubmitting(false);
    }
  };

  return (
    <AccessibleDialog
      open={open}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Set up shared work"
      overlayClassName="fixed inset-0 z-[100] flex items-start sm:[align-items:safe_center] justify-center bg-black/40 backdrop-blur-sm p-4 overflow-y-auto"
      className="relative z-[101] my-8 w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-light)] bg-[#ffffff] shadow-2xl"
      style={{ fontFamily: "Roboto, sans-serif" }}
      testId="teams-checkout-modal"
    >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-[color:var(--text-primary)] hover:text-[color:var(--text-primary)] text-2xl leading-none w-8 h-8 flex items-center justify-center"
          aria-label="Close"
          data-testid="teams-modal-close"
        >
          ×
        </button>

        <div className="px-8 pt-10 pb-2">
          <h2 className="text-3xl font-semibold text-[color:var(--text-primary)]">Set up shared work.</h2>
          <p className="mt-3 text-[color:var(--text-primary)] text-base leading-[1.7]">
            Choose the shape that fits your people. Current seat pricing applies to every option; the checkout quote is the source of truth.
          </p>
        </div>

        <form onSubmit={startCheckout} className="px-8 py-6 space-y-6">
          <Field label="Team name">
            <input
              type="text"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="The Moulton Group"
              className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white text-[color:var(--text-primary)] focus:outline-none focus:border-[var(--app-action)]"
              data-testid="teams-name-input"
            />
          </Field>

          <Field label="Account level" hint="You can choose Group, Team, or Organization before checkout.">
            <div className="grid grid-cols-3 gap-2" data-testid="teams-account-level">
              {["group", "team", "organization"].map((level) => (
                <button key={level} type="button" onClick={() => setAccountLevel(level)}
                  className={`py-2.5 rounded-lg border text-sm font-medium transition ${accountLevel === level ? "border-[var(--app-action)] bg-[var(--accent)] text-[color:var(--action-text)]" : "border-[var(--border-light)] bg-white text-[color:var(--text-primary)] hover:border-[var(--app-action)]"}`}
                  data-testid={`teams-account-level-${level}`}>{level[0].toUpperCase() + level.slice(1)}</button>
              ))}
            </div>
          </Field>

          <Field label="Billing">
            <div className="grid grid-cols-2 gap-3" data-testid="teams-billing-toggle">
              {["monthly", "annual"].map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBillingPeriod(b)}
                  className={`py-2.5 rounded-lg border text-sm font-medium transition ${
                    billingPeriod === b
                      ? "border-[var(--app-action)] bg-[var(--accent)] text-[color:var(--action-text)]"
                      : "border-[var(--border-light)] bg-white text-[color:var(--text-primary)] hover:border-[var(--app-action)]"
                  }`}
                  data-testid={`teams-billing-${b}`}
                >
                  {b === "monthly" ? "Monthly" : "Annual"}
                </button>
              ))}
            </div>
          </Field>

          <Field label={`Seats · ${seatCount}`}>
            <input
              type="range"
              min={Math.max(5, minBoughtSeats)}
              max={Math.max(100, seatCount)}
              value={seatCount}
              onChange={(e) => setSeatCount(parseInt(e.target.value, 10))}
              className="w-full accent-[var(--app-action)]"
              data-testid="teams-seat-slider"
            />
            <div className="flex justify-between text-xs text-[color:var(--text-primary)] mt-1">
              <span>5</span>
              <span>{billingPeriod === "monthly" ? "50+ · $10 / person / month" : "50+ · $120 / person / year"}</span>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <span className="text-xs text-[color:var(--text-primary)]">Or set exactly:</span>
              <input
                type="number"
                min={5}
                value={seatInput ?? seatCount}
                onChange={(e) => {
                  const raw = e.target.value;
                  setSeatInput(raw);
                  const n = parseInt(raw, 10);
                  if (Number.isFinite(n) && n >= 5) setSeatCount(n);
                }}
                onBlur={() => {
                  const n = parseInt(seatInput ?? "", 10);
                  if (Number.isFinite(n)) setSeatCount(Math.max(5, n));
                  setSeatInput(null);
                }}
                className="w-24 px-3 py-1.5 rounded-md border border-[var(--border-light)] bg-white text-[color:var(--text-primary)] focus:outline-none focus:border-[var(--app-action)]"
                data-testid="teams-seat-input"
              />
            </div>
          </Field>

          <Field
            label="Member emails (one per line)"
            hint="Skip for now if you want to add seats later. Your own email is included automatically."
          >
            <textarea
              rows={4}
              value={memberEmailsRaw}
              onChange={(e) => setMemberEmailsRaw(e.target.value)}
              placeholder={"alice@yourteam.com\nbob@yourteam.com"}
              className="w-full px-4 py-2.5 rounded-lg border border-[var(--border-light)] bg-white text-[color:var(--text-primary)] text-sm focus:outline-none focus:border-[var(--app-action)] font-mono"
              data-testid="teams-emails-input"
            />
            {cleanedEmails.length > 0 && (
              <p className="mt-2 text-xs text-[color:var(--text-secondary)]" data-testid="teams-emails-count">
                {cleanedEmails.length} invite{cleanedEmails.length === 1 ? "" : "s"} will be sent on payment success.
              </p>
            )}
          </Field>

          {/* Quote summary */}
          <div
            className="rounded-xl border border-[var(--border-light)] bg-white p-5"
            data-testid="teams-quote-summary"
          >
            {quoteLoading && !quote && <div className="text-sm text-[color:var(--text-primary)]">Calculating…</div>}
            {quote && (
              <div className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[color:var(--text-primary)]">Per seat</span>
                  <span className="text-[color:var(--text-primary)] font-semibold">
                    {quote.per_seat_display} / {billingPeriod === "monthly" ? "month" : "year"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[color:var(--text-primary)]">Seats</span>
                  <span className="text-[color:var(--text-primary)] font-semibold">× {seatCount}</span>
                </div>
                <div className="border-t border-[var(--border-light)] pt-2 flex justify-between text-base">
                  <span className="text-[color:var(--text-primary)]">Total {billingPeriod === "monthly" ? "/ month" : "/ year"}</span>
                  <span className="text-[color:var(--text-primary)] font-semibold">{quote.total_display}</span>
                </div>
                {quote.savings_label && (
                  <div className="text-xs text-[color:var(--app-action)] font-medium pt-1">{quote.savings_label}</div>
                )}
                {seatCount <= 9 && (
                  <div className="text-xs text-[color:var(--text-primary)] pt-1">
                    Add {10 - seatCount} more seat{10 - seatCount === 1 ? "" : "s"} to unlock {billingPeriod === "monthly" ? "$20 per seat / month" : "$175 per seat / year"}.
                  </div>
                )}
                {seatCount >= 10 && seatCount <= 25 && (
                  <div className="text-xs text-[color:var(--text-primary)] pt-1">
                    Add {26 - seatCount} more seat{26 - seatCount === 1 ? "" : "s"} to unlock {billingPeriod === "monthly" ? "$15 per seat / month" : "$145 per seat / year"}.
                  </div>
                )}
                {seatCount >= 26 && seatCount < 50 && (
                  <div className="text-xs text-[color:var(--text-primary)] pt-1">
                    Add {50 - seatCount} more seat{50 - seatCount === 1 ? "" : "s"} to unlock {billingPeriod === "monthly" ? "$10 per seat / month" : "$120 per seat / year"}.
                  </div>
                )}
              </div>
            )}
          </div>

          {error && (
            <div
              className="text-sm text-[color:var(--status-error)] bg-[var(--g-red-tile)] border border-[var(--g-red-tile)] rounded-lg px-3 py-2"
              data-testid="teams-error"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !teamName.trim() || seatCount < 5}
            className="w-full py-3.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[color:var(--action-text)] font-medium text-base transition"
            data-testid="teams-submit-btn"
          >
            {submitting ? "Opening checkout…" : "Get started now"}
          </button>
          <p className="text-xs text-center text-[color:var(--text-primary)]">
            Secure checkout by Stripe. Cancel any time.
          </p>
        </form>
    </AccessibleDialog>
  );
};

const Field = ({ label, hint, children }) => (
  <div>
    <label className="block text-sm font-semibold text-[color:var(--text-primary)] mb-2">{label}</label>
    {children}
    {hint && <p className="mt-1.5 text-xs text-[color:var(--text-primary)]">{hint}</p>}
  </div>
);

export default TeamsCheckoutModal;
