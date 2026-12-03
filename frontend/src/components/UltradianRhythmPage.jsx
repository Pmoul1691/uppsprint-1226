import { motion } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import MetaDescription from './MetaDescription';
import JsonLd from './JsonLd';
import { BrandText, BrandWord, LogoMark } from './Logo';

export default function UltradianRhythmPage() {
  const navigate = useNavigate();

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://upsprint.io/' },
      { '@type': 'ListItem', position: 2, name: 'Ultradian Rhythm Productivity', item: 'https://upsprint.io/ultradian-rhythm-productivity' },
    ],
  };

  return (
    <div className="min-h-screen bg-[var(--bg-alt)]">
      <JsonLd data={breadcrumbSchema} />
      <MetaDescription
        title="Ultradian Rhythm Productivity | 90-Minute Cycles | UpSprint.io"
        description="Boost productivity with ultradian rhythms. Work in 90-minute cycles aligned to your brain's natural focus and recovery for sustainable output."
        url="/ultradian-rhythm-productivity"
        noSuffix
      />

      <nav className="fixed top-0 left-0 right-0 z-50 backdrop-blur-xl bg-[var(--section-tint)] border-b border-[var(--border-light)] shadow-sm h-16">
        <div className="max-w-5xl mx-auto px-6 h-full flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-8 h-8 text-base" />
            <BrandWord className="font-heading font-semibold text-lg" />
          </Link>
          <button onClick={() => navigate('/auth')} className="bg-[var(--accent)] text-[color:var(--ink)] px-5 py-2 rounded-full text-sm font-medium hover:bg-[var(--accent-hover)] transition-colors">
            Start your free trial
          </button>
        </div>
      </nav>

      <header className="pt-16 pb-16 md:pt-36 md:pb-14 px-6">
        <div className="max-w-3xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <p className="text-sm font-semibold text-[color:var(--app-action)] uppercase tracking-widest mb-4">The Science</p>
            <h1 className="font-display text-4xl sm:text-5xl font-normal text-[color:var(--text-primary)] leading-tight mb-6 tracking-tight">
              Ultradian Rhythm Productivity: How 90-Minute Cycles Change the Way You Work
            </h1>
            <p className="text-lg text-[color:var(--text-secondary)] leading-relaxed">
              Your attention changes throughout the day. UpSprint.io uses a 90-minute cycle with focused work and recovery to help you protect one useful block of time, then choose what comes next.
            </p>
            <p className="mt-6 text-base text-[color:var(--text-primary)] leading-relaxed bg-white border border-[var(--border-light)] rounded-xl p-5">
              <strong>Ultradian rhythm productivity</strong> is a way of structuring work around the body's natural ~90-minute cycles of focus and recovery, the Basic Rest-Activity Cycle identified by sleep scientist Nathaniel Kleitman. Instead of grinding for hours, you work in focused 90-minute sprints separated by short recovery breaks, sustaining peak output without burnout.
            </p>
          </motion.div>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-6 pb-14">
        <div className="prose prose-lg max-w-none">

          <div className="bg-white border border-[var(--border-light)] rounded-2xl p-6 mb-12">
            <h2 className="text-base font-heading font-semibold text-[color:var(--text-primary)] mb-3">Key Takeaways</h2>
            <ul className="space-y-2 text-sm text-[color:var(--text-secondary)]">
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">1.</span> Ultradian rhythms are 90-120 minute biological cycles governing focus, energy, and cognitive performance</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">2.</span> Working against these cycles causes cognitive fatigue, cortisol buildup, and diminishing returns</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">3.</span> Two hours of ultradian-aligned focus produces more than eight hours of scattered activity</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">4.</span> Recovery periods between sprints are not optional, they're where consolidation happens</li>
            </ul>
          </div>

          <Section title="What Are Ultradian Rhythms?">
            <p>Ultradian rhythms are biological cycles that repeat multiple times within a 24-hour period, typically lasting 90 to 120 minutes. Unlike circadian rhythms (your sleep-wake cycle), ultradian rhythms govern your cognitive performance, energy, and focus throughout the waking day.</p>
            <p>The research traces back to <strong>Nathaniel Kleitman</strong>, the pioneer of modern sleep science. In the 1950s and 60s, Kleitman discovered that the same 90-minute cycles he observed during sleep, known as the Basic Rest-Activity Cycle (BRAC), continued during waking hours.</p>
            <p>During each cycle, your brain moves through a <strong>peak performance phase</strong> (elevated focus, processing speed, and cognitive function) followed by a <strong>natural recovery phase</strong> where those systems reset and consolidate.</p>
          </Section>

          <Section title="The Science Behind 90-Minute Sprints">
            <p>Research from multiple fields supports the ultradian work pattern:</p>
            <ul className="space-y-3 text-[color:var(--text-secondary)]">
              <li><strong>Neuroscience:</strong> The prefrontal cortex, responsible for focus, decision-making, and complex thought, fatigues after approximately 90 minutes of sustained use. Pushing past this window activates stress hormones (cortisol, adrenaline) as compensation.</li>
              <li><strong>Performance studies:</strong> Anders Ericsson's research on expert performers found that top violinists, athletes, and chess masters practiced in sessions of approximately 90 minutes, rarely exceeding 4.5 hours of deep practice per day.</li>
              <li><strong>UC Irvine attention research:</strong> After every interruption, it takes an average of 23 minutes to fully refocus. Most knowledge workers are interrupted every 6 minutes, meaning they never reach peak cognitive output.</li>
            </ul>
          </Section>

          <Section title="How to Structure Your Day With Ultradian Rhythms">
            <p>The <Link to="/" className="hover:underline"><BrandText>UpSprint.io Method</BrandText></Link> structures your 8-hour day (8am to 4pm) into six sprints, each pairing focus with recovery:</p>
            <div className="bg-white border border-[var(--border-light)] rounded-xl overflow-hidden mt-4">
              {[
                { sprint: 'Sprint 1', time: '8:00 - 9:30 AM', focus: 'Revenue Generation', desc: 'Full battery. New outreach, warm leads, relationship activation.' },
                { sprint: 'Sprint 2', time: '9:30 - 11:00 AM', focus: 'Creative & Strategic Work', desc: 'Deep strategic work while capacity holds. Content, proposals, strategy.' },
                { sprint: 'Sprint 3', time: '11:00 AM - 12:00 PM', focus: 'Revenue Rhythm', desc: 'Shorter block, battery drawing down. Pipeline review, calls, contact logging.' },
                { sprint: 'Sprint 4', time: '12:30 - 2:00 PM', focus: 'Administrative', desc: 'Transactional work that runs fine on tired attention. Operations, email, systems.' },
                { sprint: 'Sprint 5', time: '2:00 - 3:00 PM', focus: 'Field & Development', desc: 'What you have left in the tank. Client meetings, research, development.' },
                { sprint: 'Sprint 6', time: '3:00 - 4:00 PM', focus: 'Close Loops', desc: 'Clarity, not fire. Close items, set tomorrow\'s intentions.' },
              ].map((s, i) => (
                <div key={i} className={`flex flex-col sm:flex-row gap-3 p-4 ${i < 5 ? 'border-b border-[var(--border-light)]' : ''}`}>
                  <div className="sm:w-32 flex-shrink-0">
                    <span className="text-xs font-semibold text-[color:var(--app-action)]">{s.sprint}</span>
                    <p className="text-xs text-[color:var(--text-light)]">{s.time}</p>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[color:var(--text-primary)]">{s.focus}</p>
                    <p className="text-xs text-[color:var(--text-secondary)]">{s.desc}</p>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-[color:var(--text-secondary)]">A 90-minute cycle contains up to 75 minutes of focused work and 15 minutes of recovery. Shorter Sprints adapt to the work and the time you have. Recovery gives you a clear stopping point before you decide what comes next.</p>
          </Section>

          <Section title="Frequently Asked Questions">
            <FAQItem q="What are ultradian rhythms?" a="Ultradian rhythms are 90-120 minute biological cycles that govern your brain's focus, energy, and cognitive performance throughout the day. They were first identified by sleep scientist Nathaniel Kleitman, who found these cycles continue during waking hours as the Basic Rest-Activity Cycle (BRAC)." />
            <FAQItem q="How long should a productivity sprint be?" a="UpSprint.io uses a 90-minute cycle with up to 75 minutes of focused work and 15 minutes of recovery. Shorter Sprints adapt to the work in front of you." />
            <FAQItem q="How many 90-minute sprints can you do per day?" a="There is no required number. Protect the Sprints that help you move important work, recover between them, and use your Results to decide what is realistic next." />
            <FAQItem q="What's the difference between ultradian sprints and Pomodoro?" a="Pomodoro commonly uses 25-minute intervals. UpSprint.io can protect a longer block when the work needs it, includes recovery inside the cycle, and lets you work privately or alongside others." />
          </Section>

          <div className="bg-[var(--text-primary)] text-white rounded-2xl p-8 mt-12 text-center">
            <h2 className="text-xl font-heading font-medium mb-3">Work With Your Biology, Not Against It</h2>
            <p className="text-[color:var(--text-light)] mb-6 text-sm"><BrandText>UpSprint.io structures your day around ultradian sprints with collaborative accountability built in.</BrandText></p>
            <button onClick={() => navigate('/auth')} className="bg-[var(--accent)] text-[color:var(--ink)] px-8 py-3 rounded-full font-medium hover:bg-[var(--accent-hover)] transition-colors">
              Start your free trial
            </button>
          </div>

          <div className="mt-12 pt-8 border-t border-[var(--border-light)]">
            <p className="text-sm font-semibold text-[color:var(--text-secondary)] uppercase tracking-wider mb-4">Related Reading</p>
            <div className="flex flex-col gap-3">
              <Link to="/collaborative-accountability" className="text-[color:var(--app-action)] hover:underline text-sm font-medium">Collaborative Accountability: The Complete Guide &rarr;</Link>
              <Link to="/team-accountability-software" className="text-[color:var(--app-action)] hover:underline text-sm font-medium">Team Accountability Software: What to Look For &rarr;</Link>
              <Link to="/about" className="text-[color:var(--app-action)] hover:underline text-sm font-medium"><BrandText>The Philosophy Behind UpSprint.io →</BrandText></Link>
            </div>
          </div>
        </div>
      </article>

      <footer className="border-t border-[var(--border-light)] bg-white py-10 px-6">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2"><LogoMark className="w-6 h-6 text-sm" /><BrandWord className="font-heading font-semibold text-sm" /></Link>
          <div className="flex gap-6 text-xs text-[color:var(--text-secondary)]">
            <Link to="/collaborative-accountability" className="hover:text-[color:var(--text-primary)]">Accountability</Link>
            <Link to="/team-accountability-software" className="hover:text-[color:var(--text-primary)]">Tools</Link>
            <Link to="/faq" className="hover:text-[color:var(--text-primary)]">FAQ</Link>
            <Link to="/privacy" className="hover:text-[color:var(--text-primary)]">Privacy</Link>
          </div>
          <p className="text-xs text-[color:var(--text-light)]">&copy; {new Date().getFullYear()} <BrandWord /></p>
        </div>
      </footer>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="mb-12">
      <h2 className="text-xl font-heading font-medium text-[color:var(--text-primary)] mb-4"><BrandText>{title}</BrandText></h2>
      <div className="space-y-4 text-[color:var(--text-secondary)] leading-relaxed text-base">{children}</div>
    </section>
  );
}

function FAQItem({ q, a }) {
  return (
    <div className="border-b border-[var(--border-light)] py-4 last:border-0">
      <h3 className="text-base font-heading font-semibold text-[color:var(--text-primary)] mb-2"><BrandText>{q}</BrandText></h3>
      <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed"><BrandText>{a}</BrandText></p>
    </div>
  );
}
