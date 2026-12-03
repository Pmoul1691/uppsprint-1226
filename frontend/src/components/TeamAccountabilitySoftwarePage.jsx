import { motion } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import MetaDescription from './MetaDescription';
import { BrandText, BrandWord, LogoMark } from './Logo';

export default function TeamAccountabilitySoftwarePage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[var(--bg-alt)]">
      <MetaDescription
        title="Team Accountability Software | UpSprint.io for Teams"
        description="Team accountability software built on ultradian rhythms. Give remote teams transparent execution, shared focus sprints, and real-time presence."
        url="/team-accountability-software"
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
            <p className="text-sm font-semibold text-[color:var(--app-action)] uppercase tracking-widest mb-4">Buyer's Guide</p>
            <h1 className="font-display text-4xl sm:text-5xl font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
              Team Accountability Software: What Actually Drives Execution
            </h1>
            <p className="text-lg text-[color:var(--text-secondary)] leading-relaxed">
              Most productivity tools help you build longer lists of things you're not doing. The best accountability software doesn't just track tasks, it changes how you work through visibility, structure, and community.
            </p>
          </motion.div>
        </div>
      </header>

      <article className="max-w-3xl mx-auto px-6 pb-14">
        <div className="prose prose-lg max-w-none">

          <div className="bg-white border border-[var(--border-light)] rounded-2xl p-6 mb-12">
            <h2 className="text-base font-heading font-semibold text-[color:var(--text-primary)] mb-3">Key Takeaways</h2>
            <ul className="space-y-2 text-sm text-[color:var(--text-secondary)]">
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">1.</span> The best accountability tools combine visibility, time structure, and community, not just task lists</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">2.</span> Look for systems that align with cognitive science (90-minute cycles, not arbitrary time blocks)</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">3.</span> Peer accountability outperforms top-down oversight for sustained behavior change</li>
              <li className="flex gap-2"><span className="text-[color:var(--app-action)] font-bold">4.</span> Integration with existing tools (Google Calendar, Google Tasks) makes it easier to get started</li>
            </ul>
          </div>

          <Section title="Why Most Productivity Tools Don't Create Accountability">
            <p>There's no shortage of project management and productivity software. Asana, Notion, Monday.com, Todoist, they all help you organize work. But organizing work isn't the same as executing it.</p>
            <p>The gap between planning and execution is an <strong>accountability gap</strong>. No amount of task organization solves the real problem: when nobody sees whether you actually did what you said you'd do, your follow-through slips.</p>
            <p>True team accountability software doesn't just organize, it creates <Link to="/collaborative-accountability" className="text-[color:var(--app-action)] hover:underline">collaborative accountability</Link> through visible commitments and structured execution.</p>
          </Section>

          <Section title="What to Look For in Accountability Software">
            <div className="space-y-6 mt-4">
              {[
                { name: 'Commitment Visibility', desc: 'Team members can see what each person committed to doing today, not just their task backlog, but their specific daily execution plan.', essential: true },
                { name: 'Structured Time Blocks', desc: 'Built-in timer aligned with cognitive science. 90-minute ultradian sprints outperform arbitrary time blocks or Pomodoro intervals.', essential: true },
                { name: 'Real-Time Execution Status', desc: 'See who\'s currently in a focus sprint, who\'s on break, and who\'s completed their commitments.', essential: true },
                { name: 'Community Circles', desc: 'Small accountability groups (3-8 people) for peer support. More effective than company-wide dashboards.', essential: true },
                { name: 'Progress Analytics', desc: 'Track streaks, completion rates, focus time, and sprint patterns over time.', essential: false },
                { name: 'Calendar Integration', desc: 'Sync with Google Calendar and Google Tasks so your tools work together.', essential: false },
                { name: 'AI Task Classification', desc: 'Tasks get prioritized based on cognitive load, energy levels, and sprint scheduling.', essential: false },
              ].map((f, i) => (
                <div key={i} className="flex gap-4 items-start">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${f.essential ? 'bg-[var(--g-blue-tile)] text-[color:var(--app-action)]' : 'bg-[var(--border-light)] text-[color:var(--text-secondary)]'}`}>
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[color:var(--text-primary)]">{f.name} {f.essential && <span className="text-xs text-[color:var(--app-action)]">(Essential)</span>}</p>
                    <p className="text-sm text-[color:var(--text-secondary)]">{f.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title="How UpSprint.io Approaches Team Accountability">
            <p><Link to="/" className="hover:underline"><BrandWord /></Link> was built specifically for team accountability through <Link to="/collaborative-accountability" className="text-[color:var(--app-action)] hover:underline">collaborative accountability</Link> and <Link to="/ultradian-rhythm-productivity" className="text-[color:var(--app-action)] hover:underline">ultradian rhythm science</Link>:</p>
            <ul className="space-y-2 text-[color:var(--text-secondary)]">
              <li><strong>Sprint-based execution:</strong> 90-minute focus timers aligned with your brain's natural cycles</li>
              <li><strong>Ultradian Circles:</strong> Small peer groups (3-8 members) with visible daily commitments</li>
              <li><strong>Transparent execution:</strong> See who's sprinting, who's completed, and what's been accomplished</li>
              <li><strong>Google integration:</strong> Two-way sync with Google Calendar and Google Tasks</li>
              <li><strong>AI task classification:</strong> Tasks get prioritized automatically based on cognitive load and your energy</li>
              <li><strong>Free to start:</strong> Core features available at no cost, Pro tier at $12/month</li>
            </ul>
          </Section>

          <Section title="Frequently Asked Questions">
            <FAQItem q="What is team accountability software?" a="Team accountability software is a tool that makes work commitments visible across a team, tracks execution in real-time, and creates shared responsibility for follow-through. The best tools combine commitment tracking with structured work sessions and peer accountability groups." />
            <FAQItem q="What's the best accountability app for entrepreneurs?" a="For entrepreneurs and small teams, look for tools that combine structured time blocks (90-minute sprints), peer accountability circles, and daily commitments out in the open. UpSprint.io is built for exactly this, combining ultradian rhythm science with collaborative accountability." />
            <FAQItem q="How is UpSprint.io different from Asana or Notion?" a="Asana and Notion are project management tools, they organize work but don't drive execution. UpSprint.io is an accountability platform that structures your day around 90-minute sprints, makes commitments visible to your circle, and uses the psychology of collaborative accountability to increase follow-through." />
            <FAQItem q="Does UpSprint.io integrate with other tools?" a="Yes. UpSprint.io integrates with Google Calendar (two-way sync for sprint scheduling) and Google Tasks (import and sync tasks). This means you can keep your existing workflow while adding the accountability and time-structure layer that drives execution." />
          </Section>

          <div className="bg-[var(--text-primary)] text-white rounded-2xl p-8 mt-12 text-center">
            <h2 className="text-xl font-heading font-medium mb-3">The Accountability Platform Built for Execution</h2>
            <p className="text-[color:var(--text-light)] mb-6 text-sm">90-minute sprints. Visible commitments. Community accountability. Free to start.</p>
            <div className="flex gap-4 justify-center flex-wrap">
              <button onClick={() => navigate('/auth')} className="bg-[var(--accent)] text-[color:var(--ink)] px-8 py-3 rounded-full font-medium hover:bg-[var(--accent-hover)] transition-colors">
                Start your free trial
              </button>
            </div>
          </div>

          <div className="mt-12 pt-8 border-t border-[var(--border-light)]">
            <p className="text-sm font-semibold text-[color:var(--text-secondary)] uppercase tracking-wider mb-4">Related Reading</p>
            <div className="flex flex-col gap-3">
              <Link to="/collaborative-accountability" className="text-[color:var(--app-action)] hover:underline text-sm font-medium">Collaborative Accountability: The Complete Guide &rarr;</Link>
              <Link to="/ultradian-rhythm-productivity" className="text-[color:var(--app-action)] hover:underline text-sm font-medium">The Science of Ultradian Rhythm Productivity &rarr;</Link>
              <Link to="/why-ultradia" className="text-[color:var(--app-action)] hover:underline text-sm font-medium"><BrandText>The Research Behind UpSprint.io →</BrandText></Link>
            </div>
          </div>
        </div>
      </article>

      <footer className="border-t border-[var(--border-light)] bg-white py-10 px-6">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2"><LogoMark className="w-6 h-6 text-sm" /><BrandWord className="font-heading font-semibold text-sm" /></Link>
          <div className="flex gap-6 text-xs text-[color:var(--text-secondary)]">
            <Link to="/collaborative-accountability" className="hover:text-[color:var(--text-primary)]">Accountability</Link>
            <Link to="/ultradian-rhythm-productivity" className="hover:text-[color:var(--text-primary)]">Ultradian Science</Link>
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
