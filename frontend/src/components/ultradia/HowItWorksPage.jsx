import React, { useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import UltradiaNav from "./UltradiaNav";
import UltradiaFooter from "./UltradiaFooter";
import JsonLd from "../JsonLd";
import { CommitmentRoomProgressGraphic } from "./PublicExplanationGraphics";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

/**
 * HowItWorksPage explains the UpSprint loop in four sections, ending at
 * "Start your free trial".
 *
 * SSG-safe: static content only.
 */
const STEPS = [
  {
    n: "1",
    title: "Start a Sprint",
    body: "Set aside time to focus on the work that matters. A 90-minute cycle contains up to 75 minutes of focused work and 15 minutes of recovery. Shorter Sprints adapt to the work.",
  },
  {
    n: "2",
    title: "Choose a Commitment",
    body: "Objectives are goals. Commitments are the concrete actions that move them forward. Choose one action to work on during your Sprint.",
  },
  {
    n: "3",
    title: "Execute",
    body: "Work on your own, or join a Room or invite others to one with Pro. A Room is optional. Each person focuses on their own Commitment.",
  },
  {
    n: "4",
    title: "Record, recover, repeat",
    body: "Save the Sprint to record your focused work. Saving a Sprint does not mark the Commitment done. Mark it done only when the action is finished. Recover, then return for your next Sprint.",
  },
];

// Supporting details for the same Sprint-first loop.
const LOOP = [
  "Start a Sprint. Set aside time for focused work.",
  "Choose a Commitment: one concrete action toward an Objective.",
  "Optionally join a Room or invite others with Pro, then execute. Working solo is always an option.",
  "Save the Sprint. Mark the Commitment done only when it is finished. Recover, then repeat.",
];

const HowItWorksPage = ({ user }) => {
  const navigate = useNavigate();
  const isFultonGraceExperience = isFultonGraceHost();

  useEffect(() => {
    const prevTitle = document.title;
    const desc = document.querySelector('meta[name="description"]');
    const prevDesc = desc?.getAttribute("content");
    document.title = isFultonGraceExperience ? "Fulton Grace Focus" : "How It Works | UpSprint.io";
    if (desc) {
      desc.setAttribute(
        "content",
        isFultonGraceExperience
          ? "Fulton Grace Focus is a quiet focus workspace for Fulton Grace agents."
          : "Start a Sprint, choose a Commitment, and work solo or optionally in a Room with Pro. Save your Sprint, recover, and repeat with UpSprint.io."
      );
    }
    return () => {
      document.title = prevTitle;
      if (desc && prevDesc != null) desc.setAttribute("content", prevDesc);
    };
  }, [isFultonGraceExperience]);

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://upsprint.io/" },
      { "@type": "ListItem", position: 2, name: "How It Works", item: "https://upsprint.io/how-it-works" },
    ],
  };

  return (
    <div className="bg-[var(--bg-primary)] text-[color:var(--text-primary)]">
      <JsonLd data={breadcrumbSchema} />
      <UltradiaNav user={user} onSignIn={() => navigate("/auth?mode=login")} />

      <main>
      {/* Hero */}
      <section className="px-6 lg:px-10 pt-16 pb-14 sm:pb-16" data-testid="hiw-hero">
        <div className="max-w-5xl mx-auto">
          <p className="text-[10px] sm:text-xs tracking-[0.22em] uppercase text-[color:var(--accent)] font-bold mb-6">
            How it works
          </p>
          <h1 className="font-display font-normal leading-[0.98] text-[2.5rem] sm:text-[4rem] lg:text-[5rem] tracking-tight" data-testid="hiw-headline">
            Start a Sprint.
            <br />
            <span className="text-[color:var(--accent)]">Then turn it into progress.</span>
          </h1>
          <p className="mt-10 text-lg sm:text-xl leading-[1.55] max-w-2xl">
            Start a Sprint. Choose a Commitment. Work solo or optionally in a Room with Pro. Execute, record, recover, repeat.
          </p>
        </div>
      </section>

      {/* Four actions */}
      <section className="px-6 lg:px-10 py-16 sm:py-20 bg-[var(--section-tint)] border-t border-b border-[var(--border-light)]" data-testid="hiw-steps">
        <div className="max-w-6xl mx-auto">
          <CommitmentRoomProgressGraphic />
          <ol className="max-w-4xl mx-auto space-y-8 list-none">
            {STEPS.map((s) => (
              <li key={s.n} className="border-t border-[var(--border-light)] pt-6 first:border-t-0 first:pt-0" data-testid={`hiw-step-${s.n}`}>
                <div className="flex items-baseline gap-5">
                  <span className="font-mono text-2xl font-semibold text-[color:var(--accent)]">{s.n}</span>
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-display font-normal tracking-tight">{s.title}</h2>
                    <p className="mt-3 text-lg leading-[1.7] text-[color:var(--text-secondary)]">{s.body}</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* The Loop */}
      <section className="px-6 lg:px-10 py-16 sm:py-20" data-testid="hiw-loop">
        <div className="max-w-4xl mx-auto">
          <p className="text-[10px] sm:text-xs tracking-[0.22em] uppercase text-[color:var(--accent)] font-bold mb-4">
            The Loop
          </p>
          <h2 className="font-display font-normal text-4xl sm:text-5xl lg:text-[4.5rem] leading-[1.02] tracking-tight">
            One clear loop.
            <br />
            <span className="text-[color:var(--accent)]">Four actions.</span>
          </h2>
          <p className="mt-10 text-lg sm:text-xl leading-[1.7] max-w-2xl">
            Each action makes the next one easier. You always know what to do now and what comes next.
          </p>
           <ol className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 list-none" data-testid="hiw-loop-grid">
            {LOOP.map((step, i) => (
               <li key={i} className="flex items-center gap-2 text-sm sm:text-base" data-testid={`hiw-loop-step-${i + 1}`}>
                 <div className="flex items-center gap-2">
                   <span className="w-7 h-7 rounded-full bg-[var(--section-tint)] border border-[var(--border-light)] flex items-center justify-center font-mono text-xs font-semibold text-[color:var(--accent)]">
                    {i + 1}
                  </span>
                  {i === LOOP.length - 1 && (
                     <span className="text-xs text-[color:var(--text-secondary)]">back to 1</span>
                  )}
                </div>
                 <p className="leading-relaxed">{step}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* CTA */}
      <section className="px-6 lg:px-10 py-16 sm:py-20 bg-[var(--section-tint)] border-t border-[var(--border-light)]" data-testid="hiw-cta">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="font-display font-normal text-4xl sm:text-5xl leading-[1.05] tracking-tight">
            The first Sprint takes a minute to start.
          </h2>
          <button
            onClick={() => navigate(user ? "/app" : "/auth?mode=signup")}
            className="mt-10 px-10 py-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[color:var(--action-text)] font-semibold text-lg transition-colors shadow-[var(--shadow-sm)]"
            data-testid="hiw-cta-button"
          >
             Start your free trial
          </button>
          <p className="mt-6 text-sm text-[color:var(--text-secondary)]">
             Seven days free. No card required. Cancel inside the product.
          </p>
          <div className="mt-14 flex flex-wrap justify-center gap-x-8 gap-y-2 text-sm">
            <Link to="/method" className="hover:text-[color:var(--accent)] transition">Read the whole method</Link>
            <Link to="/science" className="hover:text-[color:var(--accent)] transition">Read the science</Link>
            <Link to="/pricing" className="hover:text-[color:var(--accent)] transition">Pricing</Link>
          </div>
        </div>
      </section>
      </main>

      <UltradiaFooter />
    </div>
  );
};

export default HowItWorksPage;
