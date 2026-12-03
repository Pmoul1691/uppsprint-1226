import { motion } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import MetaDescription from './MetaDescription';
import { BrandText, BrandWord, LogoMark } from './Logo';

export default function CollaborativeAccountabilityPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[var(--bg-alt)]">
      <MetaDescription
        title="Collaborative Accountability Software | UpSprint.io"
        description="Collaborative accountability software for focused work. See and be seen as you execute 90-minute ultradian sprints alongside your community."
        url="/collaborative-accountability"
        noSuffix
      />

      {/* Nav */}
      <nav className="fixed top-0 left-0 right-0 z-50 backdrop-blur-xl bg-[var(--section-tint)] border-b border-[var(--border-light)] shadow-sm h-16">
        <div className="max-w-5xl mx-auto px-6 h-full flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-8 h-8 text-base" />
            <BrandWord className="font-heading font-semibold text-lg" />
          </Link>
          <button onClick={() => navigate('/auth')} className="bg-[var(--accent)] text-[color:var(--ink)] px-5 py-2 rounded-full text-sm font-medium hover:bg-[var(--accent-hover)] transition-colors" data-testid="cta-start">
          Start your free trial
          </button>
        </div>
      </nav>

      {/* Hero */}
      <header className="pt-16 pb-16 md:pt-36 md:pb-14 px-6">
        <div className="max-w-3xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            <p className="text-sm font-semibold text-[color:var(--app-action)] uppercase tracking-widest mb-4">The Complete Guide</p>
            <h1 className="font-display text-4xl sm:text-5xl font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
              Collaborative Accountability: Why Teams That Execute Together Win
            </h1>
            <p className="text-lg text-[color:var(--text-secondary)] leading-relaxed">
              Individual accountability fails because you can lie to yourself. Collaborative accountability is different: when your commitments are visible to people you respect, follow-through becomes the default.
            </p>
          </motion.div>
        </div>
      </header>

      {/* Content */}
      <article className="max-w-3xl mx-auto px-6 pb-14">
        <div className="prose prose-lg max-w-none">

          {/* Summary box for AI/LLM parsing */}
          <div className="bg-white border border-[var(--border-light)] rounded-2xl p-6 mb-12" data-testid="summary-box">
            <h2 className="text-base font-heading font-semibold text-[color:var(--text-primary)] mb-3">Key Takeaways</h2>
            <ul className="space-y-2 text-sm text-[color:var(--text-secondary)]">
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">1.</span> Collaborative accountability increases goal achievement by 95% compared to solo commitments</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">2.</span> Transparency, not surveillance, is what makes people follow through in high-performing teams</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">3.</span> The most effective accountability systems combine visibility with structured time blocks</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">4.</span> Group norms set the bar higher than the goals you'd set on your own</li>
            </ul>
          </div>

          <Section title="What Is Collaborative Accountability?">
            <p>Collaborative accountability is a way of working where team members make their commitments visible to each other and track execution transparently. Unlike traditional accountability (one person reporting to another), collaborative accountability is mutual, everyone in the group both commits and witnesses.</p>
            <p>The research is clear: a study by the American Society of Training and Development found that people have a <strong>65% chance of completing a goal</strong> when they commit to someone else, and a <strong>95% chance</strong> when they have specific accountability appointments.</p>
            <p>This is the principle behind <Link to="/" className="hover:underline"><BrandWord /></Link>: structure your work around <Link to="/ultradian-rhythm-productivity" className="text-[color:var(--app-action)] hover:underline">90-minute ultradian sprints</Link>, make your commitments visible, and execute alongside a community doing the same work.</p>
          </Section>

          <Section title="Why Individual Accountability Fails">
            <p>Most productivity systems are designed for one person. You set goals, track habits, check boxes. The problem? You grade yourself on a curve. When nobody sees your commitments, the gap between intention and action is invisible.</p>
            <p>Here's what 28 years of coaching entrepreneurs has made undeniably clear: <strong>the people who execute at the highest level over the longest period of time do not do it alone.</strong> They do it in front of other people.</p>
            <p>Not because they need an audience. Because accountability without visibility is just good intentions.</p>
          </Section>

          {/* FAQ section for GEO */}
          <Section title="Frequently Asked Questions">
            <FAQItem
              q="What is collaborative accountability?"
              a="Collaborative accountability is a way of working where team members share their commitments, execution status, and results transparently. Unlike one-way reporting, it's mutual, everyone both commits and observes, creating a culture of follow-through."
            />
            <FAQItem
              q="How is collaborative accountability different from micromanagement?"
              a="Micromanagement is top-down control. Collaborative accountability is openness among peers. Nobody tells you what to do, you decide your commitments. The group simply makes those commitments visible, which taps into our natural urge to honor promises made to people you respect."
            />
            <FAQItem
              q="What tools support collaborative accountability?"
              a="The best collaborative accountability tools combine Commitment tracking, shared focus, and structured time blocks. UpSprint.io is built for exactly this, using Community Sprint rooms where members focus alongside one another."
            />
            <FAQItem
              q="Does collaborative accountability work for remote teams?"
              a="Yes, remote teams benefit the most. Without a physical office, isolation and distraction increase. Collaborative accountability creates the shared execution environment that remote work removes, connecting people who work apart through visible daily commitments and sprint progress."
            />
          </Section>

          <Section title="The Three Effects of Community on Execution">
            <h3 className="text-base font-heading font-semibold text-[color:var(--text-primary)] mt-6 mb-2">1. The Drag Reduction Effect</h3>
            <p>When you're surrounded by people executing at a high level, the psychological effort of executing decreases. You stop fighting to be disciplined. You draw from the energy of the group.</p>

            <h3 className="text-base font-heading font-semibold text-[color:var(--text-primary)] mt-6 mb-2">2. The Standard-Setting Effect</h3>
            <p>Communities establish norms. When the norm is daily sprint completion and honest reporting, that becomes your baseline expectation. You don't rise to your private aspirations. You rise to the standards of the community you're in.</p>

            <h3 className="text-base font-heading font-semibold text-[color:var(--text-primary)] mt-6 mb-2">3. The Compounding Testimony Effect</h3>
            <p>Inside a collaborative accountability community, people share results. The consultant who protected her morning creative block for eight weeks and tripled output. These aren't motivational stories, they're proof that adds up over time.</p>
          </Section>

          <Section title="How to Set Up Collaborative Accountability">
            <ol className="space-y-4 text-[color:var(--text-secondary)]">
              <li><strong>1. Choose a Community Sprint</strong> that fits your schedule and preferred focus rhythm.</li>
              <li><strong>2. Set daily commitments visibly</strong>, each member states what they'll accomplish before starting work.</li>
              <li><strong>3. Execute in structured time blocks</strong>, use <Link to="/ultradian-rhythm-productivity" className="text-[color:var(--app-action)] hover:underline">90-minute ultradian sprints</Link> for maximum cognitive performance.</li>
              <li><strong>4. Report your results openly</strong>, share what you completed, what you didn't, and why.</li>
              <li><strong>5. Review weekly</strong>, identify patterns, celebrate wins, adjust approach.</li>
            </ol>
          </Section>

          {/* CTA */}
          <div className="bg-[var(--text-primary)] text-white rounded-2xl p-8 mt-12 text-center">
            <h2 className="text-xl font-heading font-medium mb-3">Ready to Stop Executing in Isolation?</h2>
            <p className="text-[color:var(--text-light)] mb-6 text-sm"><BrandText>Join UpSprint.io, the collaborative accountability platform built on the science of ultradian rhythms.</BrandText></p>
            <button onClick={() => navigate('/auth')} className="bg-[var(--accent)] text-[color:var(--ink)] px-8 py-3 rounded-full font-medium hover:bg-[var(--accent-hover)] transition-colors">
            Start your free trial
            </button>
          </div>

          {/* Related links */}
          <div className="mt-12 pt-8 border-t border-[var(--border-light)]">
            <p className="text-sm font-semibold text-[color:var(--text-secondary)] uppercase tracking-wider mb-4">Related Reading</p>
            <div className="flex flex-col gap-3">
              <Link to="/ultradian-rhythm-productivity" className="text-[color:var(--app-action)] hover:underline text-sm font-medium">The Science of Ultradian Rhythm Productivity &rarr;</Link>
              <Link to="/team-accountability-software" className="text-[color:var(--app-action)] hover:underline text-sm font-medium">Team Accountability Software: What to Look For &rarr;</Link>
              <Link to="/why-ultradia" className="text-[color:var(--app-action)] hover:underline text-sm font-medium"><BrandText>The Research Behind UpSprint.io →</BrandText></Link>
              <Link to="/about" className="text-[color:var(--app-action)] hover:underline text-sm font-medium"><BrandText>About UpSprint.io →</BrandText></Link>
            </div>
          </div>
        </div>
      </article>

      {/* Footer */}
      <footer className="border-t border-[var(--border-light)] bg-white py-10 px-6">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-6 h-6 text-sm" />
            <BrandWord className="font-heading font-semibold text-sm" />
          </Link>
          <div className="flex gap-6 text-xs text-[color:var(--text-secondary)]">
            <Link to="/ultradian-rhythm-productivity" className="hover:text-[color:var(--text-primary)]">Ultradian Science</Link>
            <Link to="/team-accountability-software" className="hover:text-[color:var(--text-primary)]">Accountability Tools</Link>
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
