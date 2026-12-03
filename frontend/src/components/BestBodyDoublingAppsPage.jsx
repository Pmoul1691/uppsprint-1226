import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle, ShieldCheck, Star } from "lucide-react";
import MetaDescription from "./MetaDescription";
import { BrandText, BrandWord, LogoMark } from "./Logo";
import WatchSprintPeek from "./ultradia/WatchSprintPeek";
import HeroRoomPulse from "./HeroRoomPulse";
import JsonLd from "./JsonLd";
import analytics from "../utils/analytics";
import { SEO_PAGES } from "../data/seoPages";

const SLUG = "best-body-doubling-apps";
const SITE_URL = "https://upsprint.io";

// Honest body-doubling round-up. AEO/GEO surface: an answer-first intro, an
// at-a-glance table, a per-app honest breakdown, and Q&A mirrored to FAQPage +
// ItemList schema. No fabricated proof, no competitor prices (those change), and
// Upsprint is clearly labelled as our own app rather than dressed up as neutral.
const APPS = [
  {
    name: "UpSprint.io",
    ours: true,
    format: "Drop-in group rooms",
    scheduling: "Continuous, drop in any time",
    rhythm: "90-minute ultradian cycle, recovery built in",
    bestFor: "A room that is already running, on a real focus-and-recovery rhythm",
    blurb:
      "Drop into a live group room that is already running on the 90-minute ultradian cycle, about 75 minutes of focus, then 15 of recovery, with your one task visible to the room. This is our app, so read it as the maker's pitch. The honest difference is the format: continuous rooms you can join now, and a science-based rhythm instead of an open-ended timer.",
  },
  {
    name: "Focusmate",
    format: "1-on-1 sessions",
    scheduling: "Book a slot, get matched",
    rhythm: "25 / 50 / 75-minute timer",
    bestFor: "A single accountability partner per session",
    blurb:
      "Books you a 1-on-1 session with a matched partner, camera on, for 25, 50, or 75 minutes. A strong fit if you want one quiet partner rather than a group, and there is a free plan for limited weekly use.",
  },
  {
    name: "Flow Club",
    format: "Host-led group sessions",
    scheduling: "Book a session in advance",
    rhythm: "Open-ended, breaks set by host",
    bestFor: "Structure with a live facilitator",
    blurb:
      "Host-led group sessions you book in advance, where a facilitator guides goal-setting, plays music, and checks you out at the end. Good if you like a live host setting the tone and a clear start and finish.",
  },
  {
    name: "Caveday",
    format: "Facilitated group 'caves'",
    scheduling: "Book a session in advance",
    rhythm: "Long sessions with guided breaks",
    bestFor: "Guided, ritual-driven deep work",
    blurb:
      "Facilitated group focus sessions with a host and light rituals around deep work. Good if you want a guided, community-driven container rather than a room you steer yourself.",
  },
  {
    name: "Discord study servers & 'study with me' streams",
    format: "Free communities and live streams",
    scheduling: "Drop in whenever one is live",
    rhythm: "Varies by room or streamer",
    bestFor: "Free body doubling with loose structure",
    blurb:
      "Free and everywhere: join a study server or a live 'study with me' stream and work alongside others. There is no cost, but accountability is loose and the quality depends entirely on the community you land in.",
  },
  {
    name: "A friend on a video call",
    format: "Personal 1-on-1",
    scheduling: "Whenever you both can",
    rhythm: "Whatever you agree on",
    bestFor: "A free, personal body double",
    blurb:
      "The original body double. Open a video call with a friend and work in parallel. It is free and personal, but it depends on someone else being available, and willing to stay quiet and actually focus.",
  },
];

// Visible Q&A, mirrored verbatim into the FAQPage JSON-LD below.
const FAQS = [
  {
    q: "What is the best body doubling app?",
    a: "It depends on how you work. If you want a quiet 1-on-1 partner, Focusmate fits. If you want a host-led group session, Flow Club or Caveday fit. If you want a drop-in room on a science-based 90-minute focus-and-recovery cycle, UpSprint.io fits. The best app is the one you will actually open every day.",
  },
  {
    q: "Is there a free body doubling app?",
    a: "Yes, several. Discord study servers and 'study with me' livestreams are free, and a video call with a friend costs nothing. Focusmate has a free plan for limited weekly use, and UpSprint.io offers a 7-day free trial with no card required so you can try the group rooms before paying.",
  },
  {
    q: "Do body doubling apps work for ADHD?",
    a: "Many ADHD adults find body doubling one of the most effective focus tools they have. In a 2024 survey of neurodivergent people, about 85% reported improved task initiation when working alongside someone. It is a focus strategy, not a treatment. If you are struggling, talk to a qualified professional.",
  },
  {
    q: "What should I look for in a body doubling app?",
    a: "Five things: format (a 1-on-1 partner or a group room), scheduling (book a slot or drop in), rhythm (an arbitrary timer or a real focus-and-recovery cycle), camera norms (required or optional), and cost. Match those to how you actually work rather than chasing the longest feature list.",
  },
  {
    q: "What is the difference between body doubling and virtual coworking?",
    a: "They are nearly the same thing. Body doubling is working alongside one or more people so their presence keeps you on task. Virtual coworking is body doubling over video in a shared room on a shared rhythm. The presence and the schedule are what make the work happen.",
  },
];

export default function BestBodyDoublingAppsPage() {
  const navigate = useNavigate();
  const [peekOpen, setPeekOpen] = useState(false);
  const page = SEO_PAGES[SLUG];

  useEffect(() => {
    analytics.pageView("best_apps_page");
  }, []);

  if (!page) return null;

  const startFree = () => {
    analytics.signupStarted({ source: SLUG, plan: "free" });
    navigate("/auth?mode=signup");
  };

  const watchSprint = () => {
    analytics.sprintDemoViewed({ source: SLUG });
    setPeekOpen(true);
  };

  const url = `${SITE_URL}${page.route}`;

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  const itemListSchema = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Best body doubling apps (2026)",
    itemListElement: APPS.map((a, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: a.name,
      description: a.bestFor,
    })),
  };

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL + "/" },
      { "@type": "ListItem", position: 2, name: "Best Body Doubling Apps", item: url },
    ],
  };

  return (
    <div className="min-h-screen bg-white" style={{ fontFamily: "Roboto, sans-serif" }}>
      <MetaDescription
        title={page.metaTitle}
        description={page.metaDescription}
        url={page.route}
        noSuffix
      />
      <JsonLd data={faqSchema} />
      <JsonLd data={itemListSchema} />
      <JsonLd data={breadcrumbSchema} />

      <nav className="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-lg border-b border-[var(--border-light)]">
        <div className="max-w-6xl mx-auto px-6 md:px-12 flex items-center justify-between h-16">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-8 h-8 text-base" />
            <BrandWord className="text-lg font-heading font-semibold" />
          </Link>
          <button
            onClick={startFree}
            className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-5 py-2 text-sm font-medium transition-all"
          >
            Start your free trial
          </button>
        </div>
      </nav>

      {/* Hero */}
      <section className="pt-20 pb-12 md:pt-36 md:pb-12 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <nav aria-label="Breadcrumb" className="text-xs text-[color:var(--text-secondary)] mb-6">
            <Link to="/" className="hover:text-[color:var(--text-primary)]">Home</Link>
            <span className="mx-2" aria-hidden="true">/</span>
            <span className="text-[color:var(--text-primary)]">Best Body Doubling Apps</span>
          </nav>
          <h1 className="text-3xl md:text-[2.75rem] font-display font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
            {page.h1}
          </h1>
          <p className="text-lg text-[color:var(--text-secondary)] max-w-2xl mb-7 leading-relaxed">
            {page.subhead}
          </p>
          <div className="mb-7">
            <HeroRoomPulse />
          </div>
          <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
            <button
              onClick={startFree}
              className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-8 py-3.5 text-base font-medium transition-all min-w-[140px]"
            >
              Start your free trial
            </button>
            <button
              onClick={watchSprint}
              className="text-[color:var(--app-action)] hover:text-[color:var(--app-action-hover)] border border-[var(--app-action)] hover:border-[var(--app-action)] rounded-full px-8 py-3.5 text-base font-medium transition-all"
            >
              Watch a sprint, no sign-up needed
            </button>
          </div>
          <p className="text-xs text-[color:var(--text-light)] mt-4">Seven days free. No card required. Cancel anytime.</p>
        </div>
      </section>

      {/* Answer-first */}
      <section className="px-6 md:px-12 pb-2">
        <div className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-6 md:p-8">
            <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--status-warning)] font-medium mb-4">The short answer</p>
            <p className="text-lg text-[color:var(--text-primary)] leading-relaxed">
              {page.answer}
            </p>
          </div>
        </div>
      </section>

      {/* Key takeaways */}
      {page.keyTakeaways && page.keyTakeaways.length > 0 && (
        <section className="px-6 md:px-12 py-10">
          <div className="max-w-3xl mx-auto">
            <div className="rounded-2xl border border-[var(--g-blue-tile)] bg-[var(--g-blue-tile)] p-6 md:p-8">
              <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--app-action)] font-medium mb-4">Key takeaways</p>
              <ul className="space-y-3">
                {page.keyTakeaways.map((t, i) => (
                  <li key={i} className="flex gap-3 items-start">
                    <CheckCircle size={18} className="flex-shrink-0 mt-0.5 text-[color:var(--app-action)]" strokeWidth={2} />
                    <span className="text-base text-[color:var(--text-primary)] leading-relaxed">{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* At-a-glance table */}
      <section className="px-6 md:px-12 pb-4">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] tracking-tight mb-6 text-center">
            Body doubling apps at a glance
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-light)]">
            <table className="w-full text-left border-collapse min-w-[720px]">
              <thead>
                <tr className="bg-[var(--bg-alt)]">
                  <th className="p-4 text-sm font-semibold text-[color:var(--text-secondary)]">App</th>
                  <th className="p-4 text-sm font-semibold text-[color:var(--text-secondary)]">Format</th>
                  <th className="p-4 text-sm font-semibold text-[color:var(--text-secondary)]">Scheduling</th>
                  <th className="p-4 text-sm font-semibold text-[color:var(--text-secondary)]">Rhythm</th>
                  <th className="p-4 text-sm font-semibold text-[color:var(--text-secondary)]">Best for</th>
                </tr>
              </thead>
              <tbody>
                {APPS.map((a, i) => (
                  <tr key={i} className={`border-t border-[var(--border-light)] ${a.ours ? "bg-amber/[0.04]" : ""}`}>
                    <th scope="row" className="p-4 text-sm font-medium text-[color:var(--text-primary)] align-top text-left whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {a.ours && <Star size={13} className="text-[color:var(--status-warning)] fill-[var(--status-warning)]" aria-hidden="true" />}
                        <BrandText>{a.name}</BrandText>
                      </span>
                    </th>
                    <td className="p-4 text-sm text-[color:var(--text-primary)] align-top"><BrandText>{a.format}</BrandText></td>
                    <td className="p-4 text-sm text-[color:var(--text-primary)] align-top"><BrandText>{a.scheduling}</BrandText></td>
                    <td className="p-4 text-sm text-[color:var(--text-primary)] align-top"><BrandText>{a.rhythm}</BrandText></td>
                    <td className="p-4 text-sm text-[color:var(--text-secondary)] align-top"><BrandText>{a.bestFor}</BrandText></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[color:var(--text-light)] mt-3 text-center">
            Prices change often, so we describe paid tiers generally rather than quoting figures that go stale. Check each app for current pricing.
          </p>
        </div>
      </section>

      {/* Per-app breakdown */}
      <section className="py-12 md:py-14 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-8 tracking-tight">
            The apps, honestly
          </h2>
          <div className="space-y-5">
            {APPS.map((a, i) => (
              <div key={i} className="rounded-2xl border border-[var(--border-light)] bg-white p-6 md:p-7">
                <div className="flex items-center gap-2 mb-2">
                  <h3 className="text-lg font-semibold text-[color:var(--text-primary)]"><BrandText>{a.name}</BrandText></h3>
                  {a.ours && (
                    <span className="inline-flex items-center gap-1 text-[11px] uppercase tracking-wider font-medium text-[color:var(--status-warning)] bg-[var(--g-yellow-tile)] rounded-full px-2 py-0.5">
                      <Star size={11} className="fill-[var(--status-warning)] text-[color:var(--status-warning)]" aria-hidden="true" /> Our app
                    </span>
                  )}
                </div>
                <p className="text-base text-[color:var(--text-secondary)] leading-relaxed"><BrandText>{a.blurb}</BrandText></p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Q&A, mirrored to FAQPage schema */}
      <section className="py-12 md:py-14 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-8 tracking-tight">
            Common questions
          </h2>
          <div className="space-y-3">
            {FAQS.map((f, i) => (
              <details
                key={i}
                className="group rounded-xl border border-[var(--border-light)] bg-white p-5 [&_summary::-webkit-details-marker]:hidden"
              >
                <summary className="flex cursor-pointer items-center justify-between gap-4 text-base font-medium text-[color:var(--text-primary)]">
                  <BrandText>{f.q}</BrandText>
                  <span className="text-[color:var(--text-secondary)] transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                </summary>
                <p className="mt-3 text-base text-[color:var(--text-secondary)] leading-relaxed"><BrandText>{f.a}</BrandText></p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ADHD disclaimer (this page mentions ADHD) */}
      <section className="px-6 md:px-12 pb-12">
        <div className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--border-light)] bg-white p-6 md:p-7">
            <div className="flex gap-3 items-start">
              <ShieldCheck size={20} className="flex-shrink-0 mt-0.5 text-[color:var(--status-success)]" strokeWidth={2} />
              <div>
                <p className="text-sm font-semibold text-[color:var(--text-primary)] mb-1">A note on ADHD</p>
                <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed">
                  <BrandText>Body doubling is a focus strategy, not a medical treatment. None of these apps, UpSprint.io included, diagnose, treat, or cure ADHD or any condition. They are tools many people find genuinely helpful, and they complement, rather than replace, clinical care. If you are struggling, talk to a qualified professional.</BrandText>
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-14 md:py-16 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-xl mx-auto text-center">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-4 tracking-tight">
            Try the room that is already running
          </h2>
          <p className="text-[color:var(--text-secondary)] mb-8 text-base">
            <BrandText>The best way to pick is to feel one. Drop into a live UpSprint.io room, name one task, and finish it on the 90-minute rhythm. Seven days free. No card required.</BrandText>
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center items-center">
            <button
              onClick={startFree}
              className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-8 py-3.5 text-base font-medium transition-all min-w-[140px]"
            >
              Start your free trial
            </button>
            <button
              onClick={watchSprint}
              className="text-[color:var(--app-action)] hover:text-[color:var(--app-action-hover)] border border-[var(--app-action)] hover:border-[var(--app-action)] rounded-full px-8 py-3.5 text-base font-medium transition-all"
            >
              Watch a sprint, no sign-up needed
            </button>
          </div>
          <p className="text-xs text-[color:var(--text-light)] mt-4">Seven days free. No card required.</p>
        </div>
      </section>

      {/* Related */}
      {page.related && page.related.length > 0 && (
        <section className="px-6 md:px-12 py-10">
          <div className="max-w-4xl mx-auto">
            <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--text-secondary)] mb-4 text-center">Keep reading</p>
            <div className="flex flex-wrap justify-center gap-3">
              {page.related.map((r) => (
                <Link key={r.to} to={r.to} className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">
                  <BrandText>{r.label}</BrandText>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      <footer className="py-8 px-6 border-t border-[var(--border-light)]">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-6 h-6 text-base" />
            <BrandWord className="text-sm font-semibold" />
          </Link>
          <nav className="flex flex-wrap gap-6 text-sm text-[color:var(--text-secondary)]">
            <Link to="/method" className="hover:text-[color:var(--text-primary)] transition-colors">The Method</Link>
            <Link to="/pricing" className="hover:text-[color:var(--text-primary)] transition-colors">Pricing</Link>
            <Link to="/faq" className="hover:text-[color:var(--text-primary)] transition-colors">FAQ</Link>
            <Link to="/about" className="hover:text-[color:var(--text-primary)] transition-colors">About</Link>
          </nav>
        </div>
      </footer>

      {peekOpen && (
        <WatchSprintPeek
          open={peekOpen}
          onClose={() => setPeekOpen(false)}
          onJoin={(roomKey) => {
            setPeekOpen(false);
            if (roomKey) {
              navigate(`/coworking?room=${encodeURIComponent(roomKey)}`);
              return;
            }
            startFree();
          }}
        />
      )}
    </div>
  );
}
