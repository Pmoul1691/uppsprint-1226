import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, ChevronDown } from "lucide-react";
import UltradiaNav from "./UltradiaNav";
import UltradiaFooter from "./UltradiaFooter";
import TeamsCheckoutModal from "./TeamsCheckoutModal";
import BrokerageRolloutModal from "./BrokerageRolloutModal";
import JsonLd from "@/components/JsonLd";
import { GoogleCalendarLogo, GoogleTasksLogo } from "@/components/integrations/IntegrationLogos";

const API_URL = process.env.REACT_APP_BACKEND_URL;

const GoogleIntegrationLabel = () => (
  <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1">
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true"><GoogleCalendarLogo className="w-5 h-5 shrink-0" /></span>
      Google Calendar
    </span>
    {" "}and{" "}
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden="true"><GoogleTasksLogo className="w-5 h-5 shrink-0" /></span>
      Google Tasks
    </span>
  </span>
);

// Pricing FAQ, single source for both visible copy and the FAQPage schema.
const PRICING_FAQ = [
  {
    q: "What is included in the trial?",
    a: "Try UpSprint for 7 days with your Commitments, Sprints, shared Rooms, coach, integrations, and progress tracking. No card is required to start.",
  },
  {
    q: "What does Pro add?",
    a: "Pro adds coworking Rooms, Google Calendar and Google Tasks integrations, an AI coach that suggests a concrete next step for your next Commitment, and Results tracking for completed Commitments, Sprints, logged focus, and check-ins.",
  },
  {
    q: "What happens after 7 days?",
    a: "Choose a subscription to continue: $29 per month or $265 per year. You will not be charged unless you subscribe. OneDay membership remains free.",
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes. Cancel a monthly or annual plan anytime from inside the app. No email or phone call needed. Monthly billing stops at the end of your current period. Annual plans are billed once for twelve months.",
  },
  {
    q: "How does pricing work for teams and organizations?",
    a: "Monthly team pricing is $25 per person for 5 to 9 seats, $20 for 10 to 25 seats, $15 for 26 to 49 seats, and $10 for 50 or more seats. Team leads can see daily Commitments and follow-through. Set up your team yourself, or request a hands-on rollout for a larger organization.",
  },
];

const PRICING_FAQ_SCHEMA = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: PRICING_FAQ.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
};

const PricingPage = ({ user, embedded = false, onStartFree }) => {
  const navigate = useNavigate();
  const Heading = embedded ? "h2" : "h1";
  const heroHeadingClassName = "text-[color:var(--text-primary)] font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] sm:text-[40px] sm:leading-[44px]";
  const sectionHeadingClassName = "text-[color:var(--text-primary)] font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em]";
  const [busy, setBusy] = useState(false);
  const [billingPeriod, setBillingPeriod] = useState("monthly");
  const [teamsModalOpen, setTeamsModalOpen] = useState(false);
  const [brokerageModalOpen, setBrokerageModalOpen] = useState(false);

  const startCheckout = async (billing_period, tier = "pro") => {
    if (!user) return navigate("/auth?mode=signup");
    if (user.subscription_tier === "pro" && !user.requires_checkout) return navigate("/app");
    setBusy(true);
    try {
      const token = localStorage.getItem("ultradia-token");
      const headers = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const r = await fetch(`${API_URL}/api/subscription/checkout`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({ tier, billing_period, origin_url: window.location.origin }),
      });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        throw new Error(e.detail || "Could not start checkout");
      }
      const d = await r.json();
      if (d.url) window.location.href = d.url;
    } catch (e) {
      alert(`Could not start checkout. ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`theme-warm public-page bg-[var(--bg-primary)] text-[color:var(--text-primary)] ${embedded ? "pt-24 pb-8 lg:pt-32" : "min-h-[100dvh]"}`}>
      {!embedded && <UltradiaNav user={user} onSignIn={() => navigate("/auth?mode=login")} />}

      <section className={`px-6 mx-auto ${embedded ? "max-w-[1240px] pb-[52px]" : "lg:px-10 pt-7 pb-5 max-w-4xl"}`} data-testid="pricing-hero">
        {embedded ? (
          <>
            <p className="mb-4 text-xs font-semibold text-[var(--ink-2)]">Pricing</p>
            <Heading id="pricing-heading" className={heroHeadingClassName}>
              <span className="text-[#8A8A99]">Try it for 7 days.</span> No card required.
            </Heading>
          </>
        ) : (
          <>
            <Heading id="pricing-heading" className={heroHeadingClassName}>
              Try UpSprint free for 7 days.
            </Heading>
            <p className="mt-3 max-w-2xl text-[color:var(--text-secondary)] text-base leading-6">
              Start without a card. Choose $29/month or $265/year to continue after your trial. OneDay membership stays free.
            </p>
          </>
        )}
      </section>

      <section aria-label="Trial and subscription" className={`px-6 pb-12 mx-auto grid md:grid-cols-2 gap-5 ${embedded ? "max-w-[1240px]" : "lg:px-10 max-w-4xl"}`}>
        <article className="rounded-3xl border border-[#E4E4EB] bg-white p-7 sm:p-9" data-testid="pricing-card-free">
          <p className="text-sm font-semibold text-[#6B6B7B]">7-day trial</p>
          <div className="mt-4 flex items-baseline gap-2">
            <span className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[var(--ink)]">$0</span>
            <span className="text-sm leading-5 text-[var(--ink-3)]">/ first 7 days</span>
          </div>
          <p className="mt-5 text-base leading-6 text-[var(--ink-2)]">
            Choose a Commitment, start a Sprint, and work alongside others.
          </p>
          <ul className="mt-7 space-y-3 text-sm leading-5 text-[var(--ink-2)]">
            <li>Commitments and personal Sprints</li>
            <li>Shared Rooms and accountability</li>
            <li>Coach, integrations, and progress tracking</li>
            <li>No card required. Subscribe after 7 days to continue.</li>
          </ul>
          <button
            onClick={() => onStartFree ? onStartFree() : user ? navigate("/app") : navigate("/auth?mode=signup")}
            className="mt-8 w-full py-3.5 rounded-full border border-[#DCDCE4] bg-white text-base font-semibold text-[#0B0B12] hover:border-[#0B0B12] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#AE4F56]"
            data-testid="pricing-free-cta"
          >
            {user ? "Open the app" : "Start my 7-day trial"}
          </button>
          <p className="mt-3 text-center text-sm text-[color:var(--text-secondary)]">No automatic charge. Subscribe when your trial ends.</p>
        </article>

        <article className="relative rounded-3xl border-[1.5px] border-[#0B0B12] bg-white p-7 sm:p-9" data-testid="pricing-card-pro">
          <span className="absolute top-5 right-5 rounded-full bg-[var(--paper)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-2)]">
            Save $83 yearly
          </span>
          <p className="text-sm font-semibold text-[#6B6B7B]">Pro</p>
          <div className="mt-4" role="group" aria-label="Choose Pro billing period">
            <button
              type="button"
              onClick={() => setBillingPeriod("monthly")}
              aria-pressed={billingPeriod === "monthly"}
              className={`mr-2 rounded-full px-4 py-2 text-sm font-medium transition ${billingPeriod === "monthly" ? "border border-[var(--line-strong)] bg-[var(--paper)] text-[var(--ink)]" : "border border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)]"}`}
              data-testid="pricing-pro-monthly-option"
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingPeriod("annual")}
              aria-pressed={billingPeriod === "annual"}
              className={`rounded-full px-4 py-2 text-sm font-medium transition ${billingPeriod === "annual" ? "border border-[var(--line-strong)] bg-[var(--paper)] text-[var(--ink)]" : "border border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)]"}`}
              data-testid="pricing-pro-annual-option"
            >
              Annual
            </button>
          </div>
          <div className="mt-5 flex items-baseline gap-2">
            <span className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[var(--ink)]">{billingPeriod === "annual" ? "$265" : "$29"}</span>
            <span className="text-base font-medium text-[var(--ink-3)]">{billingPeriod === "annual" ? "/ year" : "/ month"}</span>
          </div>
          <p className="mt-4 text-sm leading-5 text-[var(--ink-3)]">
            {billingPeriod === "annual" ? "$22.08 per month, billed annually." : "Pay month to month."} Cancel from inside the app.
          </p>
          <ul className="mt-7 space-y-3 text-sm leading-5 text-[var(--ink-2)]">
            <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--ink-2)]" aria-hidden="true" /><span>Unlimited Commitments</span></li>
            <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--ink-2)]" aria-hidden="true" /><span>Coworking Rooms</span></li>
            <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--ink-2)]" aria-hidden="true" /><span><GoogleIntegrationLabel />{" "}integrations</span></li>
            <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--ink-2)]" aria-hidden="true" /><span>Built-in AI coach suggests a concrete next step for your next Commitment</span></li>
            <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-[var(--ink-2)]" aria-hidden="true" /><span>Results: completed Commitments, Sprints, logged focus, and check-ins</span></li>
          </ul>
          <button
            onClick={() => startCheckout(billingPeriod)}
            disabled={busy}
            className={`mt-8 min-h-11 w-full rounded-full py-3 text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] disabled:opacity-50 ${embedded ? "border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)]" : "bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)]"}`}
            data-testid="pricing-pro-cta"
          >
            {busy ? "Starting…" : user ? "Continue to checkout" : "Choose Pro"}
          </button>
          <p className="mt-3 text-center text-sm text-[color:var(--text-secondary)]">
            Eligible accounts may see a 7-day Pro trial in checkout. Terms and payment requirements are shown there.
          </p>
        </article>
        <p className="text-center text-sm text-[color:var(--text-secondary)] md:col-start-2">
          Do your daily Commitment at least 3 days a week for 30 days. If it doesn't move your work, you get your money back.
        </p>
      </section>

      {/* Standard Pro pricing context */}
      <section className={`px-6 -mt-4 pb-2 mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${embedded ? "max-w-[1240px]" : "lg:px-10 max-w-4xl"}`} data-testid="pricing-nudges">
        <p className="text-sm leading-5 text-[var(--ink-2)]">
          That is $1.45 per workday in a 20-day month.
          {embedded && <> Leading a team or brokerage? <a href="#team-pricing" className="font-semibold text-[#0B0B12] underline underline-offset-4">See team plans</a>. OneDay membership stays free.</>}
        </p>
      </section>

      {/* What $29 replaces, promoted: this is the strongest argument on the page */}
      {!embedded && <section className="px-6 lg:px-10 py-14 max-w-3xl mx-auto">
        <h2 className="text-[color:var(--text-primary)] font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em]">Seven days to try your new routine.</h2>
        <p className="mt-4 text-[color:var(--text-primary)] text-base">
           Try Commitments, Sprints, Rooms, coaching, and Results. Subscribe after seven days to continue.
        </p>
        <div className="mt-8 divide-y divide-[var(--border-light)] border border-[var(--border-light)] rounded-2xl bg-white overflow-hidden">
          {[
            { what: "Coworking Rooms", price: "Work alongside other people" },
            { what: "Google Calendar and Google Tasks", price: "Pro integrations", google: true },
            { what: "AI coach", price: "A concrete next step for your next Commitment" },
            { what: "Results", price: "Completed Commitments, Sprints, logged focus, and check-ins" },
          ].map((r) => (
            <div key={r.what} className="flex flex-wrap items-baseline justify-between gap-2 px-6 py-5">
              <span className="text-[color:var(--text-primary)] text-base">{r.google ? <GoogleIntegrationLabel /> : r.what}</span>
              <span className="text-[color:var(--text-secondary)] text-sm font-medium">{r.price}</span>
            </div>
          ))}
        </div>
        <p className="mt-8 text-[color:var(--text-primary)] leading-[1.75]">
          These tools provide structure for your work; what gets done is up to you.
        </p>
      </section>}

      {/* For teams and brokerages */}
      <section id="team-pricing" className="px-6 lg:px-10 py-14 bg-[var(--section-tint)] scroll-mt-24">
        <div className="max-w-4xl mx-auto">
          <h2 className={`${sectionHeadingClassName} text-center`}>
             See who followed through, without asking.
          </h2>
          <p className="text-center text-[color:var(--text-primary)] text-base leading-6 mt-6 max-w-2xl mx-auto">
              Team leads see each person's daily Commitments and whether they got done. No status meeting needed.
          </p>

          <div className="mt-12 grid md:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8" data-testid="pricing-card-teams">
              <div className="text-xs font-medium text-[var(--ink-2)]">Teams</div>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="font-heading text-[28px] font-semibold leading-[34px] text-[var(--ink)]">$25</span>
                <span className="text-[color:var(--text-primary)]">/ person / month</span>
              </div>
              <ul className="mt-6 space-y-2 text-[color:var(--text-primary)] text-base leading-relaxed">
                <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-1 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />Teams of 5–9 seats. Volume tier: $20 / seat from 10 to 25 seats</li>
                <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-1 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />Team-lead visibility on daily commitments and weekly follow-through</li>
                <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-1 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />A Friday report on each person's week.</li>
              </ul>
              <button
                onClick={() => setTeamsModalOpen(true)}
            className="mt-8 min-h-11 w-full rounded-full border border-[var(--line-strong)] bg-[var(--surface)] py-3.5 text-[var(--ink)] font-medium transition-colors hover:border-[var(--ink)]"
                data-testid="pricing-teams-cta"
              >
                Set up your team
              </button>
            </div>

            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8" data-testid="pricing-card-brokerages">
              <div className="text-xs font-medium text-[var(--ink-2)]">Organizations</div>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="font-heading text-[28px] font-semibold leading-[34px] text-[var(--ink)]">$10</span>
                <span className="text-[color:var(--text-primary)]">/ person / month at 50+ seats</span>
              </div>
              <ul className="mt-6 space-y-2 text-[color:var(--text-primary)] text-base leading-relaxed">
                <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-1 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />$15 per person per month for 26–49 seats. $10 at 50+ seats.</li>
                <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-1 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />Or request a hands-on rollout: manager training and setup</li>
                <li className="flex items-start gap-3"><Check size={16} strokeWidth={1.5} className="mt-1 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />Manager visibility across all members</li>
              </ul>
              <div className="mt-8 grid grid-cols-1 gap-3">
                <button
                  onClick={() => setTeamsModalOpen(true)}
                  className="min-h-11 w-full rounded-full border border-[var(--line-strong)] bg-[var(--surface)] py-3 text-[var(--ink)] font-medium transition-colors hover:border-[var(--ink)]"
                  data-testid="pricing-brokerages-selfserve-cta"
                >
                  Talk to us
                </button>
                <button
                  onClick={() => setBrokerageModalOpen(true)}
                  className="min-h-11 w-full rounded-full border border-[var(--line-strong)] py-3 text-[var(--ink)] font-medium transition-colors hover:border-[var(--ink)]"
                  data-testid="pricing-brokerages-rollout-cta"
                >
                  Request pricing
                </button>
              </div>
            </div>
          </div>
          <p className="text-center text-[color:var(--text-primary)] text-sm mt-8">
            Monthly team pricing: $25 per person for 5–9 seats, $20 for 10–25, $15 for 26–49, and $10 for 50+.
            {" "}At 50+ seats, choose $500 per month or $6,000 per year for 50 seats. Additional seats are $10 per month or $120 per year each.
          </p>
        </div>
      </section>

      {/* Pricing FAQ, visible content is mirrored by the FAQPage schema below */}
      <section className="px-6 lg:px-10 py-16 max-w-3xl mx-auto" data-testid="pricing-faq">
        <h2 className={`${sectionHeadingClassName} text-center`}>
          Straight answers about price
        </h2>
        <div className="mt-10 bg-white rounded-2xl border border-[var(--border-light)] px-6">
          {PRICING_FAQ.map((f, i) => (
            <details
              key={i}
              className="border-b border-[var(--border-light)] last:border-0 group/details"
              data-testid={`pricing-faq-${i}`}
            >
              <summary className="w-full py-5 flex items-center justify-between text-left cursor-pointer list-none group hover:text-[color:var(--app-action)]">
                <span className="text-[color:var(--text-primary)] font-medium text-base pr-8 group-hover:text-[color:var(--app-action)] transition-colors">{f.q}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--ink-2)] transition-transform group-open/details:rotate-180" strokeWidth={1.5} aria-hidden="true" />
              </summary>
              <p className="pb-5 text-[color:var(--text-secondary)] text-base leading-relaxed pr-8">{f.a}</p>
            </details>
          ))}
        </div>
        <JsonLd data={PRICING_FAQ_SCHEMA} />
      </section>

      {/* Closing free-signup CTA */}
      {!embedded && <section className="px-6 lg:px-10 pb-20 max-w-3xl mx-auto text-center" data-testid="pricing-closing-cta">
        <h2 className="text-[color:var(--text-primary)] font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em]">
          Start with your first Sprint.
        </h2>
        <p className="mt-5 text-[color:var(--text-primary)] text-base leading-6 max-w-2xl mx-auto">
          Try UpSprint for 7 days without a card. Choose a subscription when your trial ends. OneDay membership remains free.
        </p>
        <button
          onClick={() => user ? navigate("/app") : navigate("/auth?mode=signup")}
          className="mt-9 min-h-11 rounded-full border border-[var(--line-strong)] px-10 py-3 text-[var(--ink)] font-medium transition-colors hover:border-[var(--ink)]"
          data-testid="pricing-closing-free-cta"
        >
          {user ? "Open the app" : "Start my 7-day trial"}
        </button>
        <p className="mt-4 text-sm text-[color:var(--text-secondary)]">
          7 days free. No card required.
        </p>
      </section>}

      <TeamsCheckoutModal open={teamsModalOpen} onClose={() => setTeamsModalOpen(false)} user={user} />
      <BrokerageRolloutModal open={brokerageModalOpen} onClose={() => setBrokerageModalOpen(false)} />

      {!embedded && <UltradiaFooter />}
    </div>
  );
};

export default PricingPage;
