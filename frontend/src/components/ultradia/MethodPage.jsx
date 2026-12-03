import React, { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import UltradiaNav from "./UltradiaNav";
import UltradiaFooter from "./UltradiaFooter";
import JsonLd from "../JsonLd";
import { BrandText } from "../Logo";
import { FocusRecoveryGraphic } from "./PublicExplanationGraphics";
import { FultonGraceLogo } from "@/components/FultonGraceBrand";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

const API_URL = process.env.REACT_APP_BACKEND_URL;
const SERIF = { fontFamily: "'DM Sans', var(--font-body), sans-serif" };

// A short, accurate example of beginning with two complete 90-minute cycles.
const DAY_ROWS = [
  { n: 1, time: "8:00 AM", label: "Choose one Commitment", focus: 75, kind: "Sprint 1" },
  { n: 2, time: "9:30 AM", label: "Continue or choose again", focus: 75, kind: "Sprint 2" },
];

const METHOD_SCIENCE_NOTES = [
  {
    eyebrow: "01 / Focus comes in waves",
    title: "You are not meant to feel equally focused all day.",
    body: "Researchers use the word ultradian for natural cycles that happen more than once a day. That does not establish a universal 90-minute focus clock while you are awake. The Method uses 75 minutes of focus and 15 minutes of recovery as a practical structure, not a proven biological period.",
  },
  {
    eyebrow: "02 / Recovery matters",
    title: "A real break helps you return with more to give.",
    body: "Mental effort becomes harder to sustain as the day goes on. Chemicals involved in sleep pressure, including adenosine, are part of that picture. You do not need to study the chemistry. You only need to notice when your attention fades and step away before forcing more work.",
  },
  {
    eyebrow: "03 / Choices use attention",
    title: "Fewer small decisions leave more room for the important one.",
    body: "Repeated choices can make later decisions harder. A pre-shaped day removes some of that friction. Instead of rebuilding your schedule every hour, you choose the one Commitment that deserves your next sprint and begin.",
  },
  {
    eyebrow: "04 / Deep work has limits",
    title: "More hours do not automatically create better work.",
    body: "Studies of expert practice suggest that people can sustain only a few hours of truly demanding work each day. The Method protects those hours for work that needs your best thinking, then makes room for routine work, recovery, and life outside work.",
  },
];

const METHOD_PRACTICES = [
  {
    n: "01",
    title: "Protect one important Commitment.",
    body: "Decide what deserves your attention before the Sprint begins. One clear outcome is easier to start and easier to finish than a crowded list.",
  },
  {
    n: "02",
    title: "Work, then recover.",
      body: "A 90-minute cycle contains up to 75 minutes of focused work and 15 minutes of recovery.",
  },
  {
    n: "03",
    title: "Connect today to a larger plan.",
    body: "Daily sprints support a short planning cycle, so the work you finish today moves an objective forward instead of simply keeping you busy.",
  },
  {
    n: "04",
    title: "Let other people strengthen the practice.",
    body: "Quiet company and honest accountability make your Commitments visible. You can see what happened, learn from it, and choose the next step.",
  },
  {
    n: "05",
    title: "Repeat without demanding perfection.",
    body: "Start with one sprint. Build the rhythm gradually. Progress comes from returning to the practice consistently, not from running a flawless schedule on day one.",
  },
];

const MethodPage = ({ user }) => {
  const navigate = useNavigate();
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const isFultonGraceExperience = isFultonGraceHost();

  // Per-route title + meta description for in-browser polish. Crawlers get the
  // prerendered <head> from the marketing island / seo_meta.py.
  useEffect(() => {
    const prevTitle = document.title;
    const desc = document.querySelector('meta[name="description"]');
    const prevDesc = desc?.getAttribute("content");
    document.title = isFultonGraceExperience ? "Fulton Grace Focus" : "The Ultradian Method© | UpSprint.io";
    if (desc) {
      desc.setAttribute(
        "content",
        isFultonGraceExperience
          ? "Fulton Grace Focus is a quiet focus workspace for Fulton Grace agents."
          : "The Ultradian Method© is a practical way to protect your attention, recover deliberately, and finish meaningful work one focused sprint at a time."
      );
    }
    return () => {
      document.title = prevTitle;
      if (desc && prevDesc != null) desc.setAttribute("content", prevDesc);
    };
  }, [isFultonGraceExperience]);

  const startTrial = async () => {
    if (isFultonGraceExperience) return navigate(user ? "/app" : "/join?program=fulton-grace");
    if (!user) return navigate("/auth?mode=signup");
    setIsCheckingOut(true);
    try {
      const token = localStorage.getItem("ultradia-token");
      const headers = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;
      const response = await fetch(`${API_URL}/api/subscription/checkout`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify({
          tier: "pro",
          billing_period: "monthly",
          origin_url: window.location.origin,
        }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.detail || "Could not start checkout");
      }
      const data = await response.json();
      if (data.url) window.location.href = data.url;
    } catch (e) {
      alert(`Could not start checkout. ${e.message}`);
    } finally {
      setIsCheckingOut(false);
    }
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: "https://upsprint.io/" },
      { "@type": "ListItem", position: 2, name: "The Method", item: "https://upsprint.io/method" },
    ],
  };

  return (
    <div className="bg-[var(--bg-primary)] text-[color:var(--text-primary)]">
      <JsonLd data={breadcrumbSchema} />
      <UltradiaNav user={user} onSignIn={() => navigate("/auth?mode=login")} onStartTrial={startTrial} />

      <main>
        <section className="px-6 lg:px-10 pt-14 pb-16 sm:pt-24 sm:pb-24" data-testid="method-hero">
          <div className="max-w-5xl mx-auto">
            <p className="text-[10px] sm:text-xs tracking-[0.18em] uppercase text-[color:var(--accent)] font-medium mb-6">
              The method
            </p>
            <h1
              style={SERIF}
              className="font-normal leading-[0.98] text-5xl sm:text-6xl lg:text-[5.75rem] tracking-[-0.025em]"
              data-testid="method-headline"
            >
              The Ultradian Method
              <sup className="ml-1 align-super text-[0.34em] font-medium tracking-normal">©</sup>
            </h1>
            <p style={SERIF} className="mt-8 text-xl sm:text-2xl lg:text-[2.2rem] leading-[1.2] max-w-4xl font-normal tracking-[-0.01em]">
               Choose one important Commitment. Protect time to finish it. Then step away before the next Sprint.
            </p>
            <div className="mt-10 flex flex-wrap gap-x-8 gap-y-3 text-sm text-[color:var(--text-secondary)]">
              <span><strong className="text-[color:var(--text-primary)]">75 min</strong> focus</span>
              <span><strong className="text-[color:var(--text-primary)]">15 min</strong> recovery</span>
              <span><strong className="text-[color:var(--text-primary)]">90 min</strong> per cycle</span>
            </div>
          </div>
        </section>

        <section
          className="px-6 lg:px-10 py-16 sm:py-24 bg-[var(--section-tint)] border-t border-b border-[var(--border-light)]"
          data-testid="method-origin"
        >
          <div className="max-w-5xl mx-auto grid md:grid-cols-[0.9fr_1.1fr] gap-10 md:gap-20 items-start">
            <div>
              <p className="text-[10px] sm:text-xs tracking-[0.18em] uppercase text-[color:var(--accent)] font-medium mb-4">
                Why I created it
              </p>
              <h2 style={SERIF} className="font-normal text-4xl sm:text-5xl leading-[1.04] tracking-[-0.02em]">
                I kept seeing capable people lose the day.
              </h2>
            </div>
            <div>
              <p className="text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)]">
                 For 28 years, I worked with capable people who cared about their work. Ambition was not the problem. Their best attention kept disappearing into interruptions, unclear priorities, and the pressure to work at the same intensity all day.
              </p>
              <p className="mt-5 text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)]">
                 I created the Ultradian Method© to make the pattern usable. Choose one important Commitment. Protect time to do it. Recover before the next Sprint. Then repeat.
              </p>
              <p className="mt-5 text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)]">
                My own experience with long-term recovery taught me that lasting change rarely comes from one dramatic breakthrough. It comes from daily practice, honest accountability, and beginning again tomorrow. One day at a time became one sprint at a time.
              </p>
              <p style={SERIF} className="mt-8 text-xl sm:text-2xl leading-[1.35] text-[color:var(--text-primary)]">
                The goal is not to turn you into a machine. It is to help you work like a human being again.
              </p>
              <p className="mt-6 text-sm font-semibold text-[color:var(--accent)]">Peter Moulton, creator of the Ultradian Method©</p>
            </div>
          </div>
        </section>

        <section className="px-6 lg:px-10 py-16 sm:py-24" data-testid="method-science-detail">
          <div className="max-w-5xl mx-auto">
            <div className="max-w-3xl">
              <p className="text-[10px] sm:text-xs tracking-[0.18em] uppercase text-[color:var(--accent)] font-medium mb-4">
                The science, in plain English
              </p>
              <h2 style={SERIF} className="font-normal text-4xl sm:text-5xl lg:text-6xl leading-[1.02] tracking-[-0.02em]">
                Your attention has a rhythm.
              </h2>
              <p className="mt-7 text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)]">
                 You do not need a neuroscience degree to use this. Research on sustained attention and breaks supports a practical decision you can make today. Work for a defined period, stop, and recover. It does not establish one ideal timer for everyone.
              </p>
            </div>
            <div className="mt-12 grid sm:grid-cols-2 gap-x-10 gap-y-10 border-t border-[var(--border-light)] pt-10">
              {METHOD_SCIENCE_NOTES.map((note) => (
                <article key={note.eyebrow}>
                  <p className="text-[10px] sm:text-xs tracking-[0.16em] uppercase text-[color:var(--accent)] font-medium mb-3">
                    {note.eyebrow}
                  </p>
                  <h3 style={SERIF} className="font-normal text-2xl sm:text-3xl leading-[1.08] tracking-[-0.02em]">
                    {note.title}
                  </h3>
                  <p className="mt-4 text-base leading-[1.65] text-[color:var(--text-secondary)]">
                    {note.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          className="px-6 lg:px-10 py-16 sm:py-20 bg-[var(--section-tint)] border-t border-b border-[var(--border-light)]"
          data-testid="method-battery"
        >
          <div className="max-w-5xl mx-auto grid lg:grid-cols-[0.9fr_1.1fr] gap-12 lg:gap-16 items-center">
            <div>
              <p className="text-[10px] sm:text-xs tracking-[0.18em] uppercase text-[color:var(--accent)] font-medium mb-4">
                The rhythm
              </p>
              <h2 style={SERIF} className="font-normal text-4xl sm:text-5xl leading-[1.04] tracking-[-0.02em]">
                Work with your attention, not against it.
              </h2>
              <p className="mt-7 text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)] max-w-2xl">
                A 90-minute cycle contains up to 75 minutes of focused work and 15 minutes of recovery. Then you decide whether you have the capacity for another cycle.
              </p>
              <p className="mt-5 text-base sm:text-lg leading-[1.7] font-medium max-w-2xl">
                Put work that needs judgment, creativity, or courage in your stronger hours. Save email and routine operations for later, when your attention naturally has less to give.
              </p>
              <Link to="/science" className="inline-block mt-6 font-semibold text-[color:var(--accent)] hover:underline">
                Read the science →
              </Link>
            </div>
            <FocusRecoveryGraphic />
          </div>
        </section>

        <section className="px-6 lg:px-10 py-16 sm:py-24" data-testid="method-practice">
          <div className="max-w-5xl mx-auto">
            <div className="max-w-3xl">
              <p className="text-[10px] sm:text-xs tracking-[0.18em] uppercase text-[color:var(--accent)] font-medium mb-4">
                More than a timer
              </p>
              <h2 style={SERIF} className="font-normal text-4xl sm:text-5xl lg:text-6xl leading-[1.02] tracking-[-0.02em]">
                The rhythm creates room. The practice turns it into progress.
              </h2>
              <p className="mt-7 text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)]">
                 The 75/15 rhythm gives the day its shape. The rest of the Method connects an objective to a concrete Commitment, a focused Sprint, honest accountability, and a Result you can see.
              </p>
            </div>
            <div className="mt-12 border-t border-[var(--border-light)]">
              {METHOD_PRACTICES.map((practice) => (
                <article
                  key={practice.n}
                  className="grid sm:grid-cols-[3rem_0.9fr_1.1fr] gap-3 sm:gap-8 py-7 border-b border-[var(--border-light)]"
                >
                  <span className="font-mono text-sm font-semibold text-[color:var(--accent)]">{practice.n}</span>
                  <h3 style={SERIF} className="font-normal text-2xl leading-[1.12] tracking-[-0.02em]">
                    {practice.title}
                  </h3>
                  <p className="text-base leading-[1.65] text-[color:var(--text-secondary)]">
                    {practice.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="px-6 lg:px-10 py-16 sm:py-24" data-testid="method-day-math">
          <div className="max-w-5xl mx-auto">
            <p className="text-[10px] sm:text-xs tracking-[0.18em] uppercase text-[color:var(--accent)] font-medium mb-4">
              A day with room to think
            </p>
            <h2 style={SERIF} className="font-normal text-4xl sm:text-5xl lg:text-6xl leading-[1.02] tracking-[-0.02em]">
              Start with two Sprints.
            </h2>
            <p className="mt-7 text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)] max-w-2xl">
              Begin at 8:00 AM. Two 90-minute cycles, each with up to 75 minutes of focus and 15 minutes of recovery, bring this example morning to 11:00. Start with two and choose a rhythm that fits.
            </p>

            <div className="mt-10 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] overflow-hidden shadow-[var(--shadow-sm)]" data-testid="method-day-table">
              <div className="divide-y divide-[var(--border-light)]">
                {DAY_ROWS.map((row) => (
                  <div
                    key={`${row.n}-${row.label}`}
                    className="grid grid-cols-[2.5rem_5.5rem_1fr_auto] sm:grid-cols-[3rem_7rem_1fr_auto] items-center gap-3 px-4 py-4 sm:px-6"
                    data-testid={`method-day-row-${row.n}`}
                  >
                    <span className="font-mono text-sm font-semibold text-[color:var(--accent)]">
                      {String(row.n).padStart(2, "0")}
                    </span>
                    <span className="text-sm tabular-nums text-[color:var(--text-secondary)] whitespace-nowrap">{row.time}</span>
                    <span>
                      <strong className="block text-sm sm:text-base capitalize">{row.label}</strong>
                      <span className="block mt-0.5 text-xs text-[color:var(--text-secondary)]">{row.kind}</span>
                    </span>
                    <span className="text-right text-sm whitespace-nowrap">
                      <span className="block tabular-nums">{row.focus} min focus</span>
                      <span className="block mt-0.5 text-xs text-[color:var(--text-secondary)]">15 min recovery</span>
                    </span>
                  </div>
                ))}
              </div>
              <div className="px-5 py-6 bg-[var(--bg-dark)] text-[#FAF7F2] grid sm:grid-cols-3 gap-4 text-sm sm:text-base" data-testid="method-day-totals">
                <p><span className="block font-mono text-[color:var(--accent)]">8:00 AM</span> first cycle begins</p>
                <p><span className="block font-mono text-[color:var(--accent)]">11:00 AM</span> two cycles complete</p>
                <p><span className="block font-mono text-[color:var(--accent)]">Your choice</span> choose your next rhythm</p>
              </div>
            </div>
          </div>
        </section>

        <section
          className="px-6 lg:px-10 py-16 sm:py-20 bg-[var(--section-tint)] border-t border-b border-[var(--border-light)]"
          data-testid="method-recovery"
        >
          <div className="max-w-5xl mx-auto grid md:grid-cols-2 gap-12 md:gap-20">
            <div>
              <p className="text-[10px] sm:text-xs tracking-[0.18em] uppercase text-[color:var(--accent)] font-medium mb-4">
                Recovery
              </p>
              <h2 style={SERIF} className="font-normal text-4xl sm:text-5xl leading-[1.04] tracking-[-0.02em]">
                The pause is part of the work.
              </h2>
              <p className="mt-7 text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)]">
                 Step away for 15 minutes. Move, get water, or go outside. Keep the phone away too. One screen is not much of a break from another.
              </p>
            </div>
            <div>
              <p className="text-[10px] sm:text-xs tracking-[0.18em] uppercase text-[color:var(--accent)] font-medium mb-4">
                Accountability
              </p>
              <h2 style={SERIF} className="font-normal text-4xl sm:text-5xl leading-[1.04] tracking-[-0.02em]">
                Make the work visible enough to finish.
              </h2>
              <p className="mt-6 text-base sm:text-lg leading-[1.7] text-[color:var(--text-secondary)]">
                 Commit to one thing. Start a Sprint, privately or alongside others. Record the Result. Repeat. Each Result gives you something real to use when you choose what comes next.
              </p>
              <Link to="/how-it-works" className="inline-block mt-6 font-semibold text-[color:var(--accent)] hover:underline">
                See how the loop works →
              </Link>
            </div>
          </div>
        </section>

        <section className="bg-[var(--bg-dark)] text-[#FAF7F2] px-6 lg:px-10 py-16 sm:py-20" data-testid="method-credibility">
          <div className="max-w-5xl mx-auto grid md:grid-cols-[1fr_1.3fr] gap-10 md:gap-20 items-start">
            <div>
              <p className="text-[10px] sm:text-xs tracking-[0.2em] uppercase text-[color:var(--accent)] font-medium mb-5">
                Built for real life
              </p>
              <h2 style={SERIF} className="font-normal leading-[1.04] text-4xl sm:text-5xl tracking-[-0.02em]">
                Start with one sprint, not a perfect day.
              </h2>
            </div>
            <div>
              <p className="text-[#FAF7F2]/70 text-base sm:text-lg leading-[1.7]">
                 <BrandText>UpSprint.io puts the Method into practice: commit to one thing, start a Sprint privately or alongside others, record the Result, and repeat.</BrandText>
              </p>
              <p style={SERIF} className="mt-7 text-xl sm:text-2xl leading-[1.35]">
                You do not have to change your whole life today. Protect the next sprint and begin there.
              </p>
            </div>
          </div>
        </section>

        <section className="px-6 lg:px-10 py-16 sm:py-24" data-testid="method-cta">
          <div className="max-w-4xl mx-auto text-center">
            {isFultonGraceExperience
              ? <FultonGraceLogo className="mx-auto mb-10 h-[84px] w-auto" />
              : <img src="/upsprint-logo-red-dots.svg" alt="" className="h-20 w-20 mx-auto mb-10 opacity-90" />}
            <h2 style={SERIF} className="font-normal text-4xl sm:text-5xl lg:text-6xl leading-[1.05] tracking-[-0.02em]">
              {isFultonGraceExperience ? "Your next Sprint starts here." : "Try one room tomorrow."}
            </h2>
            <p className="mt-7 text-lg sm:text-xl leading-[1.5] max-w-2xl mx-auto text-[color:var(--text-secondary)]">
              {isFultonGraceExperience ? "Use Fulton Grace Focus for the work that matters today." : "Use the free week to find out whether quiet company helps you start and finish."}
            </p>
            <button
              onClick={startTrial}
              disabled={isCheckingOut}
              className="mt-12 px-10 py-4 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[color:var(--action-text)] font-semibold text-lg transition-colors shadow-[var(--shadow-sm)]"
              data-testid="method-cta-button"
            >
              {isCheckingOut ? "Starting…" : isFultonGraceExperience ? user ? "Open your workspace" : "Join Fulton Grace Focus" : "Start your free trial"}
            </button>
            <p className="mt-6 text-sm text-[color:var(--text-secondary)]">
              {isFultonGraceExperience ? "Access is provided through your Fulton Grace organization." : "Seven days free. No card required. $29 a month or $265 a year. Cancel inside the product."}
            </p>

            <div className="mt-16 flex flex-wrap justify-center gap-x-8 gap-y-2 text-sm">
              <Link to="/" className="hover:text-[color:var(--accent)] transition" data-testid="method-back-home">
                {isFultonGraceExperience ? "← Back to Fulton Grace Focus" : <BrandText>← Back to UpSprint.io</BrandText>}
              </Link>
              <Link to="/science" className="hover:text-[color:var(--accent)] transition" data-testid="method-see-science">
                Read the science
              </Link>
              <Link to="/how-it-works" className="hover:text-[color:var(--accent)] transition" data-testid="method-see-how">
                How it works
              </Link>
            </div>
          </div>
        </section>
      </main>

      <UltradiaFooter />
    </div>
  );
};

export default MethodPage;