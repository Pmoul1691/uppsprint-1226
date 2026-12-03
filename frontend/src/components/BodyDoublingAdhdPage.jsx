import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle, ShieldCheck } from "lucide-react";
import MetaDescription from "./MetaDescription";
import { BrandText, BrandWord, LogoMark } from "./Logo";
import WatchSprintPeek from "./ultradia/WatchSprintPeek";
import HeroRoomPulse from "./HeroRoomPulse";
import JsonLd from "./JsonLd";
import analytics from "../utils/analytics";
import { SEO_PAGES } from "../data/seoPages";

const SLUG = "body-doubling-for-adhd";
const SITE_URL = "https://upsprint.io";

// Flagship ADHD / body-doubling page. The brief's highest-priority SEO/AEO/GEO
// surface: an extractable definition, a citation-ready "In short" key-facts box,
// Q&A blocks mirrored to FAQPage schema, accurately-cited sources, a non-clinical
// disclaimer, the live-room social-proof widget, and the real signup flow.
//
// ADHD copy rule: body doubling is a FOCUS STRATEGY, not a medical treatment.
// Never imply Upsprint diagnoses, treats, or cures anything.

// Visible Q&A, mirrored verbatim into the FAQPage JSON-LD below so answer
// engines and voice assistants can lift exactly what a visitor reads.
const FAQS = [
  {
    q: "What is body doubling?",
    a: "Body doubling means working alongside another person so their presence helps you start and stay on task. Each person works on their own work. The other person does not coach or check in. Their presence alone is what makes the difference.",
  },
  {
    q: "Does body doubling work for ADHD?",
    a: "Many ADHD adults find it one of the most effective focus tools they have. In a 2024 survey of neurodivergent people, about 85% reported improved task initiation when working alongside someone. It is a focus strategy, not a treatment, and it works because starting is easier when someone else is already working.",
  },
  {
    q: "How do I start body doubling with ADHD?",
    a: "Pick one task, join a live room on the next 90-minute cycle, name the task out loud or in the room, and work heads-down while others do the same. Your camera is optional. When the focus block ends, take the recovery break with the room and decide whether to go again.",
  },
  {
    q: "Is body doubling a treatment for ADHD?",
    a: "No. Body doubling is a focus strategy that complements clinical care, it does not replace it. UpSprint.io does not diagnose, treat, or cure ADHD or any condition. If you are struggling, talk to a qualified professional.",
  },
  {
    q: "What is the difference between body doubling and virtual coworking?",
    a: "They are nearly the same thing. Virtual coworking is body doubling over video with one or more other people. You each do your own work in a shared room on a shared rhythm. The presence and the schedule are what make the work happen.",
  },
  {
    q: "Is UpSprint.io free to try?",
    a: "Yes. You can start a 7-day free trial with no card required, and cancel anytime in the app. After the trial, UpSprint.io is $29/month or $265/year.",
  },
];

// "How to start", ordered list for AEO "how to" capture.
const HOW_TO = [
  "Pick one task, the single thing you have been avoiding.",
  "Join a live room on the next 90-minute cycle, or start one now.",
  "Name the one task in the room. Saying it is half the battle.",
  "Work heads-down for the focus block, about 75 minutes. Camera optional.",
  "Take the 15-minute recovery break with the room, then decide if you go again.",
];

// Sources are listed for transparency and accuracy. Where a direct link is shown
// it points to the named study or reference; the 85% figure is attributed to its
// survey and a verified link can be dropped in here without touching layout.
const SOURCES = [
  {
    claim: "~85% of neurodivergent people reported improved task initiation from body doubling.",
    attribution: "2024 survey of neurodivergent adults",
    href: null,
  },
  {
    claim: "It takes about 23 minutes to refocus after an interruption.",
    attribution: "Gloria Mark, UC Irvine",
    href: "https://www.ics.uci.edu/~gmark/",
  },
  {
    claim: "Your brain runs on roughly 90-minute cycles of activity and rest (the Basic Rest–Activity Cycle).",
    attribution: "Nathaniel Kleitman",
    href: "https://en.wikipedia.org/wiki/Basic_rest%E2%80%93activity_cycle",
  },
];

export default function BodyDoublingAdhdPage() {
  const navigate = useNavigate();
  const [peekOpen, setPeekOpen] = useState(false);
  const page = SEO_PAGES[SLUG];

  useEffect(() => {
    analytics.pageView("adhd_page");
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

  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL + "/" },
      { "@type": "ListItem", position: 2, name: "Body Doubling for ADHD", item: url },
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
            <span className="text-[color:var(--text-primary)]">Body Doubling for ADHD</span>
          </nav>
          <h1 className="text-3xl md:text-[2.75rem] font-display font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
            <BrandText>{page.h1}</BrandText>
          </h1>
          <p className="text-lg text-[color:var(--text-secondary)] max-w-2xl mb-7 leading-relaxed">
            <BrandText>{page.subhead}</BrandText>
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

      {/* In short, citation-ready key facts box */}
      <section className="px-6 md:px-12 pb-4">
        <div className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-6 md:p-8">
            <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--status-warning)] font-medium mb-4">In short</p>
            <dl className="space-y-3 text-base">
              <div className="flex flex-col sm:flex-row sm:gap-3">
                <dt className="font-semibold text-[color:var(--text-primary)] sm:w-40 flex-shrink-0">What it is</dt>
                <dd className="text-[color:var(--text-secondary)]">Working alongside others in a live video room so you actually start the task.</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:gap-3">
                <dt className="font-semibold text-[color:var(--text-primary)] sm:w-40 flex-shrink-0">Who it is for</dt>
                <dd className="text-[color:var(--text-secondary)]">Adults with ADHD, and anyone who struggles to begin, not because of willpower but task initiation.</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:gap-3">
                <dt className="font-semibold text-[color:var(--text-primary)] sm:w-40 flex-shrink-0">How it works</dt>
                <dd className="text-[color:var(--text-secondary)]">90-minute cycles: about 75 minutes of focus, then 15 of recovery. Name one task. Camera optional.</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:gap-3">
                <dt className="font-semibold text-[color:var(--text-primary)] sm:w-40 flex-shrink-0">Price</dt>
                <dd className="text-[color:var(--text-secondary)]">$29/month or $265/year.</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:gap-3">
                <dt className="font-semibold text-[color:var(--text-primary)] sm:w-40 flex-shrink-0">Free trial</dt>
                <dd className="text-[color:var(--text-secondary)]">Seven days free. No card required. Cancel anytime.</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Extractable definition */}
      <section className="py-12 md:py-14 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-4 tracking-tight">
            What is body doubling for ADHD?
          </h2>
          <p className="text-lg text-[color:var(--text-primary)] leading-relaxed">
            <BrandText>{page.answer}</BrandText>
          </p>
          <p className="text-base text-[color:var(--text-secondary)] leading-relaxed mt-4">
            The real ADHD pain is not laziness or willpower. It is task initiation: the
            gap between &ldquo;I should&rdquo; and &ldquo;I am doing it.&rdquo; A live room shrinks that gap,
            because starting is easier when you are not starting alone.
          </p>
        </div>
      </section>

      {/* Key takeaways */}
      {page.keyTakeaways && page.keyTakeaways.length > 0 && (
        <section className="px-6 md:px-12 pb-2">
          <div className="max-w-3xl mx-auto">
            <div className="rounded-2xl border border-[var(--g-blue-tile)] bg-[var(--g-blue-tile)] p-6 md:p-8">
              <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--app-action)] font-medium mb-4">Key takeaways</p>
              <ul className="space-y-3">
                {page.keyTakeaways.map((t, i) => (
                  <li key={i} className="flex gap-3 items-start">
                    <CheckCircle size={18} className="flex-shrink-0 mt-0.5 text-[color:var(--app-action)]" strokeWidth={2} />
                    <span className="text-base text-[color:var(--text-primary)] leading-relaxed"><BrandText>{t}</BrandText></span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Why it works */}
      <section className="py-12 md:py-14 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-10 tracking-tight">
            <BrandText>{page.bulletsHeading || "Why it works"}</BrandText>
          </h2>
          <ul className="space-y-7">
            {page.bullets.map((b, i) => (
              <li key={i} className="flex gap-4 items-start">
                <CheckCircle size={20} className="flex-shrink-0 mt-0.5 text-[color:var(--app-action)]" strokeWidth={2} />
                <p className="text-base text-[color:var(--text-primary)] leading-relaxed">
                  <strong className="font-semibold"><BrandText>{b.heading}</BrandText></strong>{" "}
                  <BrandText>{b.body}</BrandText>
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How to start */}
      <section className="py-12 md:py-14 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-8 tracking-tight">
            How to start body doubling for ADHD
          </h2>
          <ol className="space-y-5">
            {HOW_TO.map((step, i) => (
              <li key={i} className="flex gap-4 items-start">
                <span className="flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-full bg-[var(--accent)] text-[color:var(--ink)] text-sm font-medium">
                  {i + 1}
                </span>
                <span className="text-base text-[color:var(--text-primary)] leading-relaxed pt-0.5"><BrandText>{step}</BrandText></span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Q&A, mirrored to FAQPage schema */}
      <section className="py-12 md:py-14 px-6 md:px-12 bg-[var(--bg-alt)]">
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

      {/* Disclaimer + privacy promise */}
      <section className="py-12 md:py-14 px-6 md:px-12">
        <div className="max-w-3xl mx-auto space-y-5">
          <div className="rounded-2xl border border-[var(--border-light)] bg-white p-6 md:p-7">
            <div className="flex gap-3 items-start">
              <ShieldCheck size={20} className="flex-shrink-0 mt-0.5 text-[color:var(--status-success)]" strokeWidth={2} />
              <div>
                <p className="text-sm font-semibold text-[color:var(--text-primary)] mb-1">A note on ADHD</p>
                <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed">
                  <BrandText>Body doubling is a focus strategy, not a medical treatment. UpSprint.io does not diagnose, treat, or cure ADHD or any condition. It is a tool many people find genuinely helpful, and it complements, rather than replaces, clinical care. If you are struggling, talk to a qualified professional.</BrandText>
                </p>
              </div>
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--border-light)] bg-white p-6 md:p-7">
            <div className="flex gap-3 items-start">
              <ShieldCheck size={20} className="flex-shrink-0 mt-0.5 text-[color:var(--app-action)]" strokeWidth={2} />
              <div>
                <p className="text-sm font-semibold text-[color:var(--text-primary)] mb-1">Your privacy</p>
                <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed">
                  We do not sell your data. Your camera is optional, and your task data stays yours.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Sources */}
      <section className="px-6 md:px-12 pb-12">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-lg font-display font-normal text-[color:var(--text-primary)] mb-4 tracking-tight">Sources</h2>
          <ul className="space-y-3">
            {SOURCES.map((s, i) => (
              <li key={i} className="text-sm text-[color:var(--text-secondary)] leading-relaxed">
                {s.claim}{" "}
                {s.href ? (
                  <a
                    href={s.href}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="text-[color:var(--app-action)] hover:underline"
                  >
                    {s.attribution}
                  </a>
                ) : (
                  <span className="text-[color:var(--text-muted)]">, {s.attribution}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-14 md:py-16 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-xl mx-auto text-center">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-4 tracking-tight">
            Stop starting alone
          </h2>
          <p className="text-[color:var(--text-secondary)] mb-8 text-base">
            Join a live room today and name the one task that counts. Seven days free. No card required.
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

      {/* People also ask / related */}
      {page.related && page.related.length > 0 && (
        <section className="px-6 md:px-12 py-10">
          <div className="max-w-4xl mx-auto">
            <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--text-secondary)] mb-4 text-center">Keep reading</p>
            <div className="flex flex-wrap justify-center gap-3">
              {page.related.map((r) => (
                <Link key={r.to} to={r.to} className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">
                  {r.label}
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
