import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import MetaDescription from './MetaDescription';
import JsonLd from './JsonLd';
import { BrandText, BrandWord, LogoMark } from './Logo';

const faqData = [
  {
    category: "The Method",
    questions: [
      {
        q: "What is the Ultradian Method©?",
        a: "The Ultradian Method© is built on Nathaniel Kleitman's Basic Rest-Activity Cycle research from the 1950s. Your brain works in 90-minute cycles: 75 minutes of high cognitive capacity followed by 15 minutes of natural decline. Six sprints fills a full day, 8am to 4pm: six hours of focused execution across a mix of 90 and 60 minute cycles. The method has been refined by Peter Moulton over 28 years of helping people and teams do their most focused work."
      },
      {
        q: "Why 90 minutes and not 25 minutes like Pomodoro?",
        a: "Pomodoro intervals are arbitrary. They interrupt you mid-flow. Ultradian rhythms are biological. Your brain naturally cycles through 90-minute periods of high focus. Working with your biology produces better results with less fatigue. Most members report that 75 minutes of focused sprint time is where the real work happens: the deep work, the follow-ups, the writing."
      },
      {
        q: "Do I have to do all six sprints every day?",
        a: "No. Most members start with two sprints and add one each week. By week six, you are at full capacity. The method works at any volume. Two sprints a day is still 2.5 hours of focused execution, which is more real work than most people do in an 8-hour day."
      }
    ]
  },
  {
    category: "Virtual Coworking",
    questions: [
      {
        q: "What is virtual coworking?",
        a: "Virtual coworking is doing your real work alongside other people in a live online room. You join a focus sprint, see who else is working, share what you're about to tackle, then put your head down and execute together. The room is the accountability: when real people are in it doing the work, you do the work too. Never focus alone again."
      },
      {
        q: "What happens in a virtual coworking room?",
        a: "You drop into a live room with real people, set your intention for the sprint (what you're going to get done in the next 90 minutes), then work in focused silence alongside everyone else doing the same. At the end of the sprint you check back in on what you finished. You control your own camera and mic the whole time. No presentations, no meetings, no small talk, just shared, focused execution with people who are serious about their work."
      },
      {
        q: "Who do I cowork with?",
        a: "Real people working on real work, many at a similar stage to you. These are not strangers killing time. They are agents, closers, students, solo operators, and founders who are serious about getting their work done and want other people in the room while they do it."
      }
    ]
  },
  {
    category: "Collaborative Accountability & Transparent Execution",
    questions: [
      {
        q: "What is collaborative accountability?",
        a: "Collaborative accountability is mutual, not top-down. Instead of reporting to a boss, you make your commitments visible to peers who are doing the same work, and you see theirs. Nobody tells you what to do, the visibility itself is what makes follow-through the default. People are far more likely to finish what they said they would when peers they respect can see it."
      },
      {
        q: "What is transparent execution?",
        a: "Transparent execution means your work is visible as it happens, not just described after the fact. Sprint counts, completion rates, streaks, and a daily recap email show what actually got done. The difference between telling someone what you did and having it tracked in real time is the difference between good intentions and consistent results."
      },
      {
        q: "Can I see what other people are working on?",
        a: "Yes, and that visibility is the point. Dashboards update in real time, so you can see sprint activity, completion rates, and streaks at any time. You also get a daily recap email showing who ran their sprints and who completed their commitments. The work is visible, and that visibility is the accountability."
      }
    ]
  },
  {
    category: "Who This Is For",
    questions: [
      {
        q: "Who is UpSprint.io for?",
        a: "UpSprint.io is for anyone who wants support focusing and getting their work done alongside real people. If you do your most important work on your own and find it hard to stay focused or follow through, coworking with others who are executing at the same time makes it dramatically easier. It works especially well for agents, sales pros, students, solo operators, and small-business owners, anyone whose results depend on consistently doing the work, but you do not need a particular job or title. If you want real people in the room while you focus and execute, this is for you."
      },
      {
        q: "What experience level do I need?",
        a: "No particular level. UpSprint.io works for anyone with real work to execute on: a business to run, a quota to hit, a team to lead, a project to ship. You know what needs to get done; the hard part is consistently doing it. It is not a training course or a passive to-do list. It is the accountability and rhythm for the work you already have."
      },
      {
        q: "I already have an accountability partner. Why do I need this?",
        a: "An accountability partner sees what you tell them. Virtual coworking shows what you actually do: sprint counts, completion rates, streaks, and daily recaps, visible in real time. The difference between reporting what happened and having it tracked as it happens is the difference between good intentions and consistent execution."
      }
    ]
  },
  {
    category: "Focus, ADHD, and Body Doubling",
    questions: [
      {
        q: "Does virtual coworking help with ADHD?",
        a: "Many adults with ADHD find body doubling, working alongside someone else, one of the most effective focus tools they have. The hardest part for most ADHD brains is not sustaining effort, it is starting. A live room of people already heads-down makes beginning feel like joining rather than forcing yourself. A live UpSprint.io room gives you that presence on demand: you name one task, see other people already working, and the hardest part, starting, gets easier. It is a focus strategy, not a medical treatment."
      },
      {
        q: "Why is starting a task so hard, and how does body doubling help?",
        a: "For a lot of people, and especially ADHD brains, the friction is in task initiation, not effort. Once you are moving you are fine; getting moving is the wall. Body doubling lowers that wall because someone else is already heads-down, so beginning feels like joining rather than forcing yourself. UpSprint.io's 90-minute cycle adds a clear start time and a finish line, so there is a defined moment to begin and a built-in recovery break."
      },
      {
        q: "Is UpSprint.io a treatment for ADHD?",
        a: "No. UpSprint.io is a focus and coworking tool, not a medical treatment. It does not diagnose, treat, or cure ADHD or any condition, and it complements rather than replaces clinical care. If you are struggling, talk to a qualified professional. Many people simply find that working alongside others makes focus and follow-through easier."
      },
      {
        q: "What if I get distracted mid-sprint?",
        a: "That is normal. Research by Gloria Mark at UC Irvine found it takes about 23 minutes to fully refocus after an interruption, which is exactly why a quiet room of people doing the same work helps. When you look up, everyone is still working, so it is easier to drop back in instead of drifting off. The 90-minute structure also gives distractions a natural reset point."
      }
    ]
  },
  {
    category: "Pricing and Getting Started",
    questions: [
      {
        q: "How much does UpSprint.io cost?",
        a: "$29/month or $265/year (save $83). There is a 7-day free trial with no card required to start. Add payment when you are ready, and cancel anytime inside the app, you will not be charged during the trial. UpSprint.io is also included free with every Ultradian Partners coaching tier."
      },
      {
        q: "What is Ultradian Partners?",
        a: "Ultradian Partners is Peter Moulton's coaching practice. Group Coaching starts at $300/month (a hand-picked peer group plus Pete). Foundation coaching is $650/month (1-on-1 with Pete). Every coaching tier includes UpSprint.io access plus introductions to Pete's vetted network of accounting, legal, and marketing providers."
      },
      {
        q: "Can I cancel anytime?",
        a: "Yes. Monthly subscriptions can be canceled at any time. Annual subscriptions are billed once and include a 24% discount."
      }
    ]
  }
];

// Sources for the ADHD focus-strategy answers, shown for transparency.
// Mirrors the sources on /body-doubling-for-adhd.
const SOURCES = [
  {
    claim: "It takes about 23 minutes to refocus after an interruption.",
    attribution: "Gloria Mark, UC Irvine",
    href: "https://www.ics.uci.edu/~gmark/",
  },
  {
    claim: "Your brain runs on roughly 90-minute cycles of activity and rest (the Basic Rest-Activity Cycle).",
    attribution: "Nathaniel Kleitman",
    href: "https://en.wikipedia.org/wiki/Basic_rest%E2%80%93activity_cycle",
  },
];

// FAQPage schema built from the exact visible faqData above (visible == schema by
// construction). Captured in the prerendered island HTML, so crawlers and AI
// engines see it without running JS. The backend intentionally does NOT inject a
// FAQPage block for /faq (would double-emit).
const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqData.flatMap((cat) =>
    cat.questions.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    }))
  ),
};

const FAQItem = ({ question, answer }) => {
  return (
    <details className="border-b border-[var(--border-light)] last:border-0 group/details" data-testid={`faq-${question.slice(0, 20)}`}>
      <summary className="w-full py-5 flex items-center justify-between text-left cursor-pointer list-none group hover:text-[color:var(--app-action)]">
        <span className="text-[color:var(--text-primary)] font-medium text-sm pr-8 group-hover:text-[color:var(--app-action)] transition-colors"><BrandText>{question}</BrandText></span>
        <svg className="w-4 h-4 text-neutral-400 flex-shrink-0 transition-transform group-open/details:rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </summary>
      <p className="pb-5 text-sm text-[color:var(--text-secondary)] leading-relaxed pr-8"><BrandText>{answer}</BrandText></p>
    </details>
  );
};

export default function FAQPage() {
  return (
    <div className="min-h-screen bg-[#ffffff]">
      <MetaDescription title="FAQ | Ultradian Rhythms & How UpSprint.io Works" description="Answers to common questions about UpSprint.io: virtual coworking, collaborative accountability, transparent execution, the Ultradian Method©, and who it's for." url="/faq" noSuffix />
      <JsonLd data={faqSchema} />
      
      <nav className="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-lg shadow-sm">
        <div className="max-w-7xl mx-auto px-6 md:px-12 flex items-center justify-between h-16">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-8 h-8 text-base" />
            <span className="text-lg font-heading font-semibold text-[color:var(--text-primary)]"><BrandWord>UpSprint.io</BrandWord></span>
          </Link>
          <Link to="/auth" className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-5 py-2 text-sm font-medium transition-all">
            Start your free trial
          </Link>
        </div>
      </nav>

      <section className="pt-20 pb-12 md:pt-40 md:pb-16 px-6 md:px-12">
        <div className="max-w-3xl mx-auto text-center">
          <p className="text-sm font-body text-[11px] uppercase tracking-[0.25em] text-[color:var(--app-action)] mb-4">FAQ</p>
          <h1 className="text-4xl md:text-5xl font-display font-normal text-[color:var(--text-primary)] tracking-tight mb-4">
            Questions we hear from members
          </h1>
        </div>
      </section>

      <section className="pb-16 px-6 md:px-12">
        <div className="max-w-3xl mx-auto space-y-10">
          {faqData.map((cat, i) => (
            <div key={i}>
              <h2 className="text-lg font-semibold text-[color:var(--text-primary)] mb-4">{cat.category}</h2>
              <div className="bg-white rounded-xl border border-[var(--border-light)] px-6">
                {cat.questions.map((q, j) => (
                  <FAQItem key={j} question={q.q} answer={q.a} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Focus & ADHD: non-clinical note + sources for the ADHD answers above */}
      <section className="pb-12 px-6 md:px-12">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-6 md:p-7">
            <div className="flex gap-3 items-start">
              <ShieldCheck size={20} className="flex-shrink-0 mt-0.5 text-[color:var(--status-success)]" strokeWidth={2} />
              <div>
                <p className="text-sm font-semibold text-[color:var(--text-primary)] mb-1">A note on ADHD</p>
                <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed">
                   Body doubling is a focus strategy, not a medical treatment. <BrandText>UpSprint.io</BrandText> does not
                  diagnose, treat, or cure ADHD or any condition. It complements, rather than
                  replaces, clinical care. If you are struggling, talk to a qualified professional.
                </p>
              </div>
            </div>
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[color:var(--text-primary)] mb-3">Sources</h2>
            <ul className="space-y-3">
              {SOURCES.map((src, i) => (
                <li key={i} className="text-sm text-[color:var(--text-secondary)] leading-relaxed">
                  {src.claim}{" "}
                  {src.href ? (
                    <a href={src.href} target="_blank" rel="noopener noreferrer nofollow" className="text-[color:var(--app-action)] hover:underline">{src.attribution}</a>
                  ) : (
                    <span className="text-[color:var(--text-muted)]">, {src.attribution}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="pb-12 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--text-secondary)] mb-4">Keep reading</p>
          <div className="flex flex-wrap gap-3">
            <Link to="/what-is-virtual-coworking" className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">What is virtual coworking?</Link>
            <Link to="/what-is-body-doubling" className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">What is body doubling?</Link>
            <Link to="/the-90-minute-cycle" className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">The 90-minute cycle</Link>
            <Link to="/why-ultradia" className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">The Method</Link>
            <Link to="/pricing" className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">Pricing</Link>
          </div>
        </div>
      </section>

      <section className="py-16 px-6 md:px-12 bg-white">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-2xl font-normal text-[color:var(--text-primary)] font-display tracking-tight mb-4">Still have questions?</h2>
          <p className="text-[color:var(--text-secondary)] mb-6">Email us at <a href="mailto:support@upsprint.io" className="text-[color:var(--app-action)] font-medium">support@upsprint.io</a>. We respond within 24 hours.</p>
          <Link to="/auth" className="inline-block bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-8 py-3 font-medium transition-all">
            Start your free trial
          </Link>
        </div>
      </section>

      <footer className="py-10 px-6 md:px-12 border-t border-[var(--border-light)] bg-[#ffffff]">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <span className="font-heading font-medium text-neutral-900 text-sm"><BrandWord>UpSprint.io</BrandWord></span>
          <div className="flex items-center gap-6 text-xs text-neutral-500">
            <Link to="/" className="hover:text-neutral-900">Home</Link>
            <Link to="/about" className="hover:text-neutral-900">About</Link>
            <Link to="/why-ultradia" className="hover:text-neutral-900">The Method</Link>
            <Link to="/community" className="hover:text-neutral-900">Community</Link>
            <Link to="/pricing" className="hover:text-neutral-900">Pricing</Link>
            <Link to="/privacy" className="hover:text-neutral-900">Privacy</Link>
          </div>
          <p className="text-xs text-neutral-400">2026 <BrandText>UpSprint.io</BrandText></p>
        </div>
      </footer>
    </div>
  );
}
