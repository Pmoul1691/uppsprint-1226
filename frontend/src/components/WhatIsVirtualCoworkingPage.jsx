import React, { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle, Users, Video, MonitorSmartphone, ArrowRight } from "lucide-react";
import MetaDescription from "./MetaDescription";
import { BrandText, BrandWord, LogoMark } from "./Logo";
import WatchSprintPeek from "./ultradia/WatchSprintPeek";
import HeroRoomPulse from "./HeroRoomPulse";
import JsonLd from "./JsonLd";
import analytics from "../utils/analytics";
import { SEO_PAGES } from "../data/seoPages";

const SLUG = "what-is-virtual-coworking";
const SITE_URL = "https://upsprint.io";

// Pillar page for the virtual-coworking topic cluster. Answer-first definition,
// an extractable "in short" box, key takeaways, how-it-works, a "how it differs"
// section, a how-to, a curated cluster hub of internal links, and Q&A mirrored to
// FAQPage + BreadcrumbList schema.

const HOW_TO = [
  "Pick the one task you want to finish, not your whole list.",
  "Join a live room on the next 90-minute cycle, or start one now.",
  "Name your one task so the room can see what you set out to do.",
  "Work heads-down for the focus block, about 75 minutes. Camera optional.",
  "Take the 15-minute recovery break with the room, then decide if you go again.",
];

// How virtual coworking differs from things people confuse it with.
const DIFFERS = [
  {
    icon: Video,
    title: "Not a meeting",
    body: "In a meeting, people talk. In virtual coworking, everyone is heads-down on their own work. The shared room is for presence and accountability, not discussion.",
  },
  {
    icon: Users,
    title: "Body doubling, online",
    body: "Virtual coworking is body doubling over video, with one or more people. Their presence is what helps you start and stay on task, no one coaches or checks in.",
  },
  {
    icon: MonitorSmartphone,
    title: "More than a chat room",
    body: "A Discord or a group chat is always-on but shapeless. Virtual coworking adds a shared start time and a rhythm, so the work actually happens instead of drifting.",
  },
];

// Curated cluster hub, the internal links that make this a true pillar.
const HUB = [
  { to: "/what-is-body-doubling", title: "What is body doubling?", desc: "The focus technique virtual coworking is built on." },
  { to: "/body-doubling-for-adhd", title: "Body doubling for ADHD", desc: "Why live rooms help ADHD brains actually start." },
  { to: "/the-90-minute-cycle", title: "The 90-minute cycle", desc: "The ultradian rhythm UpSprint.io is built around." },
  { to: "/best-body-doubling-apps", title: "Best body doubling apps", desc: "An honest round-up of the options, ours included." },
  { to: "/focusmate-alternative", title: "Focusmate alternative", desc: "Group rooms vs booked 1-on-1 sessions." },
  { to: "/flow-club-alternative", title: "Flow Club alternative", desc: "Drop-in rooms vs host-led sessions." },
  { to: "/virtual-coworking-on-zoom", title: "Virtual coworking on Zoom", desc: "Why a purpose-built room beats an empty call." },
  { to: "/caveday-alternative", title: "Caveday alternative", desc: "A science-based rhythm vs facilitated caves." },
];

// Visible Q&A, mirrored verbatim into the FAQPage JSON-LD below.
const FAQS = [
  {
    q: "What is virtual coworking?",
    a: "Virtual coworking is focused, independent work done alongside other people over video. You are not in a meeting. Everyone works on their own tasks, in the same room, at the same time. The shared presence and rhythm create the accountability that makes the work happen.",
  },
  {
    q: "How is virtual coworking different from a video meeting?",
    a: "A meeting is people talking to each other about work. Virtual coworking is people quietly doing their own work in the same room. There is no agenda and no discussion, just shared presence, a shared start time, and a rhythm that keeps everyone focused.",
  },
  {
    q: "Is virtual coworking the same as body doubling?",
    a: "They are nearly the same thing. Body doubling is working alongside another person so their presence keeps you on task. Virtual coworking is body doubling over video, in a shared room on a shared rhythm, usually with more than one other person.",
  },
  {
    q: "Does virtual coworking actually work?",
    a: "For a lot of people, yes. Working alongside others makes it far easier to start and to stay on task, because you are not relying on willpower alone. A shared start time removes the 'I'll do it later' gap, and the room's presence keeps you accountable while you work.",
  },
  {
    q: "How do I start virtual coworking?",
    a: "Pick one task, join a live room on the next 90-minute cycle, name the task so the room can see it, and work heads-down for about 75 minutes. Your camera is optional. When the focus block ends, take the recovery break with the room and decide whether to go again.",
  },
  {
    q: "Is UpSprint.io free to try?",
    a: "Yes. You can start a 7-day free trial with no card required, and cancel anytime in the app. After the trial, UpSprint.io is $29/month or $265/year.",
  },
];

export default function WhatIsVirtualCoworkingPage() {
  const navigate = useNavigate();
  const [peekOpen, setPeekOpen] = useState(false);
  const page = SEO_PAGES[SLUG];

  useEffect(() => {
    analytics.pageView("virtual_coworking_pillar");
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
      { "@type": "ListItem", position: 2, name: "What is Virtual Coworking?", item: url },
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
            <span className="text-[color:var(--text-primary)]">What is Virtual Coworking?</span>
          </nav>
          <h1 className="text-3xl md:text-[2.75rem] font-display font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
            {page.h1}
          </h1>
          <p className="text-sm text-[color:var(--text-light)] mb-5">
            By <Link to="/about" className="text-[color:var(--app-action)] hover:underline">Pete Moulton</Link>, founder of <BrandWord />. Teaching the Ultradian Method© since 2006.
          </p>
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

      {/* In short, citation-ready key facts box */}
      <section className="px-6 md:px-12 pb-4">
        <div className="max-w-3xl mx-auto">
          <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-6 md:p-8">
            <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--status-warning)] font-medium mb-4">In short</p>
            <dl className="space-y-3 text-base">
              <div className="flex flex-col sm:flex-row sm:gap-3">
                <dt className="font-semibold text-[color:var(--text-primary)] sm:w-40 flex-shrink-0">What it is</dt>
                <dd className="text-[color:var(--text-secondary)]">Focused, independent work done alongside other people over video, on a shared rhythm.</dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:gap-3">
                <dt className="font-semibold text-[color:var(--text-primary)] sm:w-40 flex-shrink-0">What it is not</dt>
                <dd className="text-[color:var(--text-secondary)]">A meeting. No agenda, no discussion, everyone does their own work.</dd>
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
            What is virtual coworking?
          </h2>
          <p className="text-lg text-[color:var(--text-primary)] leading-relaxed">
            {page.answer}
          </p>
          <p className="text-sm text-[color:var(--text-light)] leading-relaxed mt-4">
            Why it helps: working alongside others reduces task-switching. Research at <a href="https://www.ics.uci.edu/~gmark/" target="_blank" rel="noopener noreferrer nofollow" className="text-[color:var(--app-action)] hover:underline">UC Irvine</a> found it takes about 23 minutes to refocus after a single interruption.
          </p>
          {page.closing && (
            <p className="text-base text-[color:var(--text-secondary)] leading-relaxed mt-4 border-l-2 border-[var(--border-light)] pl-5 italic">
              {page.closing}
            </p>
          )}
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
                    <span className="text-base text-[color:var(--text-primary)] leading-relaxed">{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* What makes it work */}
      <section className="py-12 md:py-14 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-10 tracking-tight">
            {page.bulletsHeading || "What makes it work"}
          </h2>
          <ul className="space-y-7">
            {page.bullets.map((b, i) => (
              <li key={i} className="flex gap-4 items-start">
                <CheckCircle size={20} className="flex-shrink-0 mt-0.5 text-[color:var(--app-action)]" strokeWidth={2} />
                <p className="text-base text-[color:var(--text-primary)] leading-relaxed">
                  <strong className="font-semibold">{b.heading}</strong>{" "}
                  {b.body}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How it differs */}
      <section className="py-12 md:py-14 px-6 md:px-12">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-8 tracking-tight text-center">
            How virtual coworking is different
          </h2>
          <div className="grid sm:grid-cols-3 gap-5">
            {DIFFERS.map((d, i) => {
              const Icon = d.icon;
              return (
                <div key={i} className="rounded-2xl border border-[var(--border-light)] bg-white p-6">
                  <div className="bg-[var(--g-blue-tile)] w-11 h-11 rounded-xl flex items-center justify-center mb-4">
                    <Icon size={20} className="text-[color:var(--app-action)]" strokeWidth={2} />
                  </div>
                  <h3 className="text-base font-semibold text-[color:var(--text-primary)] mb-2">{d.title}</h3>
                  <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed">{d.body}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How to start */}
      <section className="py-12 md:py-14 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-8 tracking-tight">
            How to start virtual coworking
          </h2>
          <ol className="space-y-5">
            {HOW_TO.map((step, i) => (
              <li key={i} className="flex gap-4 items-start">
                <span className="flex-shrink-0 flex items-center justify-center w-7 h-7 rounded-full bg-[var(--accent)] text-[color:var(--ink)] text-sm font-medium">
                  {i + 1}
                </span>
                <span className="text-base text-[color:var(--text-primary)] leading-relaxed pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Cluster hub */}
      <section className="py-12 md:py-14 px-6 md:px-12">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-8 tracking-tight text-center">
            Explore virtual coworking
          </h2>
          <div className="grid sm:grid-cols-2 gap-4">
            {HUB.map((h) => (
              <Link
                key={h.to}
                to={h.to}
                className="group rounded-2xl border border-[var(--border-light)] bg-white p-5 hover:border-[var(--app-action)] hover:shadow-sm transition-all hover:no-underline"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-[color:var(--text-primary)] mb-1">{h.title}</h3>
                    <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed"><BrandText>{h.desc}</BrandText></p>
                  </div>
                  <ArrowRight size={18} className="flex-shrink-0 mt-0.5 text-[color:var(--app-action)] opacity-60 group-hover:opacity-100 transition-opacity" />
                </div>
              </Link>
            ))}
          </div>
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
                  {f.q}
                  <span className="text-[color:var(--text-secondary)] transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                </summary>
                <p className="mt-3 text-base text-[color:var(--text-secondary)] leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="py-14 md:py-16 px-6 md:px-12">
        <div className="max-w-xl mx-auto text-center">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] mb-4 tracking-tight">
            Stop working alone
          </h2>
          <p className="text-[color:var(--text-secondary)] mb-8 text-base">
            A meeting is people talking. Virtual coworking is people doing. Drop into a live room and feel the difference. Seven days free. No card required.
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
