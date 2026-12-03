import { motion } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import MetaDescription from './MetaDescription';
import JsonLd from './JsonLd';
import { BrandText, BrandWord, LogoMark } from './Logo';

const WHY_FAQS = [
  { q: "What is the Ultradian Method©?", a: "The Ultradian Method© is a way of working built on Nathaniel Kleitman's Basic Rest-Activity Cycle. Your brain runs in roughly 90-minute cycles: about 75 minutes of high focus, then 15 minutes of natural decline and recovery. The method works with that rhythm instead of against it, and pairs it with peer accountability so the work actually gets done." },
  { q: "Why 90 minutes instead of a 25-minute timer?", a: "A 25-minute interval is arbitrary and often pulls you out just as you reach deep focus. The 90-minute cycle follows your brain's natural ultradian rhythm, so you get a full block of real work and then a real break." },
  { q: "Do I have to do all six sprints a day?", a: "No. Most people start with two sprints and add one each week. Two sprints is still about 2.5 hours of focused execution, which is more real work than most people manage in a full day." },
  { q: "How does the accountability part work?", a: "You run the method inside a Circle of peers who can see your sprint count, completion rate, and weekly commitments, and you can see theirs. The work becomes visible, and visible work becomes consistent work." },
];

export default function WhyUltradiaPage() {
  const navigate = useNavigate();
  const handleAuthClick = () => navigate('/auth');

  return (
    <div className="min-h-screen bg-[#ffffff]">
      <MetaDescription
        title="Why UpSprint.io | Stop Executing in Isolation"
        description="Solo productivity tools leave you isolated. UpSprint.io adds community accountability to 90-minute ultradian cycles so you actually follow through."
        url="/why-ultradia"
        noSuffix
      />

      {/* Nav */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-lg shadow-sm">
        <div className="max-w-7xl mx-auto px-6 md:px-12 flex items-center justify-between h-16">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-8 h-8 text-base" />
            <BrandWord className="text-lg font-heading font-semibold" />
          </Link>
          <div className="hidden md:flex items-center gap-8">
            <a href="#the-science" onClick={(e) => { e.preventDefault(); document.getElementById('the-science')?.scrollIntoView({ behavior: 'smooth' }); }} className="text-sm text-neutral-600 hover:text-neutral-900 transition-colors">The Science</a>
            <a href="#the-sprint" onClick={(e) => { e.preventDefault(); document.getElementById('the-sprint')?.scrollIntoView({ behavior: 'smooth' }); }} className="text-sm text-neutral-600 hover:text-neutral-900 transition-colors">The Sprint</a>
            <a href="#accountability" onClick={(e) => { e.preventDefault(); document.getElementById('accountability')?.scrollIntoView({ behavior: 'smooth' }); }} className="text-sm text-neutral-600 hover:text-neutral-900 transition-colors">Accountability</a>
            <Link to="/about" className="text-sm text-neutral-600 hover:text-neutral-900 transition-colors">About Pete</Link>
          </div>
          <button onClick={handleAuthClick} className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-5 py-2 text-sm font-medium transition-all">
            Start your free trial
          </button>
        </div>
      </nav>

      {/* Hero */}
      <section className="pt-20 pb-16 md:pt-40 md:pb-14 px-6 md:px-12">
        <div className="max-w-3xl mx-auto text-center">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <p className="text-sm font-body text-[11px] uppercase tracking-[0.25em] text-[color:var(--app-action)] mb-4">The Method</p>
            <h1 className="text-4xl md:text-5xl font-display font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
              Your brain runs on 90-minute cycles. We built a system around them.
            </h1>
            <p className="text-sm text-[color:var(--text-light)] mb-6">
              By <Link to="/about" className="text-[color:var(--app-action)] hover:underline">Pete Moulton</Link>, founder of <BrandText>UpSprint.io. Teaching the Ultradian Method© since 2006.</BrandText>
            </p>
            <p className="text-lg text-[color:var(--text-secondary)] max-w-xl mx-auto">
              The Ultradian Method© is not a productivity hack. It is how your brain already works. We just stopped ignoring it.
            </p>
            <div className="mt-8 max-w-2xl mx-auto text-left rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-5 md:p-6">
              <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--app-action)] font-medium mb-2">In short</p>
              <p className="text-base text-[color:var(--text-primary)] leading-relaxed">
                The Ultradian Method© is a way of working built on your brain's natural 90-minute cycle of focus and recovery, first documented by sleep researcher Nathaniel Kleitman. You work in about 75 minutes of focus, then 15 minutes of real recovery, and you do it alongside peers so accountability keeps you consistent.
              </p>
            </div>
          </motion.div>
        </div>
      </section>

      {/* The Science */}
      <section id="the-science" className="py-14 md:py-16 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-4xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <p className="text-sm font-body text-[11px] uppercase tracking-[0.25em] text-[color:var(--app-action)] mb-4">The Science</p>
            <h2 className="text-3xl md:text-4xl font-normal text-[color:var(--text-primary)] tracking-tight font-display mb-8">
              Nathaniel Kleitman found the pattern in the 1950s.
            </h2>
            
            <div className="space-y-6 text-lg text-[color:var(--text-secondary)] leading-relaxed mb-12">
              <p>
                Kleitman was a sleep researcher at the University of Chicago. He discovered that our brains cycle through distinct phases every 90 to 120 minutes during sleep. He called it the Basic Rest-Activity Cycle.
              </p>
              <p>
                What he found next changed everything: these same cycles continue throughout your waking day. Every 90 minutes, your brain moves through a period of high cognitive capacity followed by a period of natural decline.
              </p>
              <p className="font-semibold text-[color:var(--text-primary)]">
                Most people fight this cycle. They push through the decline with caffeine and willpower. The Ultradian Method© works with it.
              </p>
              <p className="text-sm text-[color:var(--text-light)]">
                Source: <a href="https://en.wikipedia.org/wiki/Basic_rest%E2%80%93activity_cycle" target="_blank" rel="noopener noreferrer nofollow" className="text-[color:var(--app-action)] hover:underline">Nathaniel Kleitman, the Basic Rest-Activity Cycle</a>.
              </p>
            </div>

            {/* The 90-minute breakdown */}
            <div className="grid md:grid-cols-3 gap-6">
              <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="bg-white rounded-2xl p-6 border border-[var(--border-light)]">
                <div className="mb-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-semibold text-[color:var(--app-action)]">0 to 20</span>
                    <span className="text-sm text-neutral-500">minutes</span>
                  </div>
                </div>
                <h3 className="text-base font-semibold text-[color:var(--text-primary)] mb-2">Warming up</h3>
                <p className="text-sm text-[color:var(--text-secondary)]">
                  Your prefrontal cortex is engaging. Neural pathways are activating. You are building momentum toward peak focus.
                </p>
              </motion.div>
              
              <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: 0.1 }} className="bg-[var(--g-blue-tile)] rounded-2xl p-6 border border-ink/30">
                <div className="mb-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-semibold text-[color:var(--app-action)]">20 to 75</span>
                    <span className="text-sm text-[color:var(--app-action)]">minutes</span>
                  </div>
                </div>
                <h3 className="text-base font-semibold text-[color:var(--app-action)] mb-2">Peak performance</h3>
                <p className="text-sm text-[color:var(--text-secondary)]">
                  Working memory at full capacity. Executive function firing. This is when the calls get made, the proposals get written, the reports get finished. This is what your brain was built to do.
                </p>
              </motion.div>
              
              <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: 0.2 }} className="bg-white rounded-2xl p-6 border border-[var(--border-light)]">
                <div className="mb-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-semibold text-neutral-400">75 to 90</span>
                    <span className="text-sm text-neutral-400">minutes</span>
                  </div>
                </div>
                <h3 className="text-base font-semibold text-[color:var(--text-primary)] mb-2">Natural decline</h3>
                <p className="text-sm text-[color:var(--text-secondary)]">
                  Cortisol shifts. Glucose depletes. Your brain is signaling that it needs recovery. This is biology, not weakness.
                </p>
              </motion.div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Recovery */}
      <section className="py-16 px-6 md:px-12 bg-white">
        <div className="max-w-3xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="bg-[var(--g-green-tile)] rounded-2xl p-8 border border-[var(--border-light)]">
            <h3 className="text-xl font-semibold text-[color:var(--text-primary)] mb-3">The 15-minute break is not optional.</h3>
            <p className="text-[color:var(--text-secondary)] leading-relaxed mb-3">
              After 75 minutes, your body needs 15 minutes of genuine recovery. Clear stress hormones. Replenish glucose. Reset neural pathways. Consolidate what you just learned.
            </p>
            <p className="text-sm text-[color:var(--status-success)] font-medium">
              This is when the best ideas crystallize. Stop trying to think harder. Give your brain room to think at all.
            </p>
          </motion.div>
        </div>
      </section>

      {/* The Sprint */}
      <section id="the-sprint" className="py-14 md:py-16 px-6 md:px-12 bg-[#ffffff]">
        <div className="max-w-4xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <p className="text-sm font-medium text-[color:var(--app-action)] uppercase tracking-wider mb-4">The Sprint</p>
            <h2 className="text-3xl md:text-4xl font-normal text-[color:var(--text-primary)] tracking-tight font-display mb-8">
              Six sprints. One day. Six hours of real work.
            </h2>
            
            <div className="space-y-6 text-lg text-[color:var(--text-secondary)] leading-relaxed mb-12">
              <p>
                Microsoft studied 18 million work hours and found the average employee does 2 hours and 53 minutes of actual work in an 8-hour day. The rest is context switching, meetings, and distraction.
              </p>
              <p>
                Six ultradian sprints is six hours of focused execution inside an eight-hour day, 8am to 4pm. Most people start with two sprints and add one each week. By week six, you are operating at a level most people cannot sustain because they are fighting their biology instead of working with it.
              </p>
            </div>

            {/* What a sprint day looks like */}
            <div className="bg-white rounded-2xl p-6 md:p-8 border border-[var(--border-light)]">
              <h3 className="text-lg font-semibold text-[color:var(--text-primary)] mb-6">A focused sprint day</h3>
              <div className="space-y-4">
                {[
                  { time: '8:00 AM', sprint: 'Sprint 1', task: 'Revenue generation on a full battery. Protect it.', color: 'bg-[var(--accent)]' },
                  { time: '9:15 AM', sprint: 'Recovery', task: '15 minutes. Move. No input. Phone in the drawer.', color: 'bg-[var(--status-success)]' },
                  { time: '9:30 AM', sprint: 'Sprint 2', task: 'Creative and strategic work while capacity holds', color: 'bg-[var(--accent)]' },
                  { time: '10:45 AM', sprint: 'Recovery', task: '15 minutes. Move. No input.', color: 'bg-[var(--status-success)]' },
                  { time: '11:00 AM', sprint: 'Sprint 3', task: 'Revenue rhythm: calls, follow-through, relationships', color: 'bg-[var(--accent)]' },
                  { time: '11:45 AM', sprint: 'Recovery', task: '15 minutes. Move. No input.', color: 'bg-[var(--status-success)]' },
                  { time: '12:00 PM', sprint: 'Lunch', task: '30 minutes. Eat away from the desk.', color: 'bg-neutral-300' },
                  { time: '12:30 PM', sprint: 'Sprint 4', task: 'Administrative: admin runs fine on tired attention', color: 'bg-[var(--accent)]' },
                  { time: '1:45 PM', sprint: 'Recovery', task: '15 minutes. Move. No input.', color: 'bg-[var(--status-success)]' },
                  { time: '2:00 PM', sprint: 'Sprint 5', task: 'Field and development: what you have left in the tank', color: 'bg-[var(--accent)]' },
                  { time: '2:45 PM', sprint: 'Recovery', task: '15 minutes. Move. No input.', color: 'bg-[var(--status-success)]' },
                  { time: '3:00 PM', sprint: 'Sprint 6', task: 'Close loops: clarity, not fire. Plan tomorrow.', color: 'bg-[var(--accent)]' },
                ].map((item, i) => (
                  <div key={i} className="flex items-center gap-4">
                    <span className="text-xs text-neutral-400 w-16 flex-shrink-0 font-mono">{item.time}</span>
                    <div className={`w-2 h-2 rounded-full ${item.color} flex-shrink-0`} />
                    <span className="text-sm font-medium text-neutral-700 w-20 flex-shrink-0">{item.sprint}</span>
                    <span className="text-sm text-[color:var(--text-secondary)]">{item.task}</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Accountability */}
      <section id="accountability" className="py-14 md:py-16 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <p className="text-sm font-body text-[11px] uppercase tracking-[0.25em] text-[color:var(--app-action)] mb-4">Accountability</p>
            <h2 className="text-3xl md:text-4xl font-normal text-[color:var(--text-primary)] tracking-tight font-display mb-8">
              The method works. The method plus a Circle works better.
            </h2>
            
            <div className="space-y-6 text-lg text-[color:var(--text-secondary)] leading-relaxed mb-8">
              <p>
                I have been teaching the Ultradian Method© since 2006. The people who stick with it do well. The people who stick with it inside a peer group do significantly better.
              </p>
              <p>
                The reason is simple. When your Circle sees your sprint count, your completion rate, and your weekly commitments, you show up differently. Not because someone is watching over your shoulder. Because your peers are running the same method, and you can see their work too.
              </p>
              <p className="font-semibold text-[color:var(--text-primary)]">
                That is accountability in the open. The work becomes visible. Visible work becomes consistent work. Consistent work compounds.
              </p>
            </div>
          </motion.div>
        </div>
      </section>

      {/* The Book */}
      <section className="py-16 px-6 md:px-12 bg-white">
        <div className="max-w-3xl mx-auto text-center">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <h3 className="text-2xl font-normal text-[color:var(--text-primary)] font-display tracking-tight mb-3">Read the full method</h3>
            <p className="text-[color:var(--text-secondary)] mb-6">
              The Ultradian Method© is documented in <em>UP: A Journey of Intention, Focus and Execution</em> by Peter Moulton. The book covers the science, the daily practice, and the accountability framework in full detail.
            </p>
            <a href="/blog" className="text-[color:var(--app-action)] font-medium hover:underline text-sm">
              Listen to Pete discuss the method on the podcast &rarr;
            </a>
          </motion.div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-14 md:py-16 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          <JsonLd
            data={{
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: WHY_FAQS.map((f) => ({
                "@type": "Question",
                name: f.q,
                acceptedAnswer: { "@type": "Answer", text: f.a },
              })),
            }}
          />
          <h2 className="text-3xl md:text-4xl font-normal text-[color:var(--text-primary)] tracking-tight font-display mb-8">
            Common questions
          </h2>
          <div className="space-y-3">
            {WHY_FAQS.map((f, i) => (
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

      {/* CTA */}
      <section className="py-16 px-6 md:px-12 bg-[#ffffff]">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-3xl font-normal text-[color:var(--text-primary)] font-display tracking-tight mb-4">
            Stop fighting your biology. Start working with it.
          </h2>
          <p className="text-lg text-[color:var(--text-secondary)] mb-8">
            Join a Circle of peers running the Ultradian Method© together. Seven days free. No card required.
          </p>
          <button onClick={handleAuthClick} className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-10 py-4 text-lg font-medium transition-all shadow-lg shadow-[var(--app-action)] hover:-translate-y-0.5" data-testid="method-cta">
            Start your free trial
          </button>
          <p className="mt-4 text-sm text-neutral-400">Cancel anytime. $29/month after trial.</p>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-10 px-6 md:px-12 border-t border-[var(--border-light)] bg-[#ffffff]">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <BrandWord className="font-heading font-medium text-sm" />
          <div className="flex items-center gap-6 text-xs text-neutral-500">
            <Link to="/" className="hover:text-neutral-900">Home</Link>
            <Link to="/about" className="hover:text-neutral-900">About</Link>
            <Link to="/community" className="hover:text-neutral-900">Community</Link>
            <Link to="/pricing" className="hover:text-neutral-900">Pricing</Link>
            <Link to="/privacy" className="hover:text-neutral-900">Privacy</Link>
          </div>
          <p className="text-xs text-neutral-400">2026 <BrandWord /></p>
        </div>
      </footer>
    </div>
  );
}
