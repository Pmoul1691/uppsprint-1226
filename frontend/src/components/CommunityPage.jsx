import { motion } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import MetaDescription from './MetaDescription';
import { BrandWord, LogoMark } from './Logo';

export default function CommunityPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-[#ffffff]">
      <MetaDescription
        title="Community | Collaborative Accountability | UpSprint.io"
        description="Join a community of real-estate agents, sales pros, solo founders, and self-driven professionals, using the ultradian rhythm to execute together with real accountability."
        url="/community"
        noSuffix
      />

      {/* Nav */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-lg shadow-sm">
        <div className="max-w-7xl mx-auto px-6 md:px-12 flex items-center justify-between h-16">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-7 h-7 text-sm" />
            <BrandWord className="text-lg font-heading font-semibold" />
          </Link>
          <button onClick={() => navigate('/auth')} className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-5 py-2 text-sm font-medium transition-all">
          Start your free trial
          </button>
        </div>
      </nav>

      {/* Hero */}
      <section className="pt-20 pb-16 md:pt-40 md:pb-14 px-6 md:px-12">
        <div className="max-w-3xl mx-auto text-center">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <p className="text-sm font-body text-[11px] uppercase tracking-[0.25em] text-[color:var(--app-action)] mb-4">Community</p>
            <h1 className="text-4xl md:text-5xl font-display font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
              Focus is easier when you are not doing it alone.
            </h1>
            <p className="text-lg text-[color:var(--text-secondary)] max-w-xl mx-auto">
              Join live Community Sprints, choose your own Commitment, and focus alongside members who are doing the same.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Sample Community Sprint activity */}
      <section className="pb-16 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="bg-white rounded-2xl border border-[var(--border-light)] shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-light)] bg-[var(--bg-alt)]">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-[color:var(--text-primary)] text-sm">Morning Focus Sprint</h3>
                  <p className="text-xs text-neutral-500">A shared 75-minute focus session</p>
                </div>
                <span className="text-xs bg-[var(--g-green-tile)] text-[color:var(--status-success)] px-2.5 py-1 rounded-full font-medium">Active now</span>
              </div>
            </div>
            
            <div className="divide-y divide-neutral-100">
              {[
                { name: 'Sarah M.', status: 'Sprint 4 of 6', task: 'Finish the problem set and review two lectures for Friday\'s exam', sprints: 4, completion: 92 },
                { name: 'James K.', status: 'Sprint 3 of 6', task: 'Build the slide deck for Thursday\'s presentation', sprints: 3, completion: 85 },
                { name: 'Rachel T.', status: 'On break', task: 'Completed: Clear the inbox to zero', sprints: 5, completion: 96 },
                { name: 'Mike D.', status: 'Sprint 2 of 6', task: 'Draft the quarterly update email for the team', sprints: 2, completion: 78 },
                { name: 'Lisa W.', status: 'Sprint 5 of 6', task: 'Outline the project proposal for this week', sprints: 5, completion: 91 },
              ].map((agent, i) => (
                <motion.div key={i} initial={{ opacity: 0, x: -10 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.08 }} className="px-6 py-4">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-[var(--g-blue-tile)] flex items-center justify-center">
                        <span className="text-xs font-semibold text-[color:var(--app-action)]">{agent.name.split(' ').map(n => n[0]).join('')}</span>
                      </div>
                      <div>
                        <p className="text-sm font-medium text-[color:var(--text-primary)]">{agent.name}</p>
                        <p className="text-[10px] text-neutral-400">{agent.status}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-medium text-[color:var(--app-action)]">{agent.completion}% this week</p>
                      <p className="text-[10px] text-neutral-400">{agent.sprints} sprints today</p>
                    </div>
                  </div>
                  <p className="text-xs text-[color:var(--text-secondary)] pl-11">{agent.task}</p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>
      </section>

      {/* How Community Sprints work */}
      <section className="py-14 md:py-16 px-6 md:px-12 bg-[var(--bg-alt)]">
        <div className="max-w-4xl mx-auto">
          <motion.div className="text-center mb-12" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <h2 className="text-3xl md:text-4xl font-normal text-[color:var(--text-primary)] tracking-tight font-display">
              A simple shared rhythm
            </h2>
          </motion.div>

          <div className="grid md:grid-cols-2 gap-6">
            {[
              { day: 'Access a room', desc: 'See which Community Sprints are live or coming up, then join the session that fits your day.' },
              { day: 'Choose your Commitment', desc: 'Bring one concrete action into the room. Other members focus on their own work alongside you.' },
              { day: 'Save a preferred room', desc: 'Keep the room that fits your rhythm close so it is easy to return.' },
              { day: 'Schedule your Sprint', desc: 'Add yourself to an upcoming session and turn your intention into a clear plan.' },
            ].map((item, i) => (
              <motion.div key={i} initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.08 }} className="bg-white rounded-xl p-6 border border-[var(--border-light)]">
                <h3 className="text-base font-semibold text-[color:var(--text-primary)] mb-2">{item.day}</h3>
                <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed">{item.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Sample commitments */}
      <section className="py-14 md:py-16 px-6 md:px-12 bg-white">
        <div className="max-w-3xl mx-auto">
          <motion.div className="text-center mb-12" initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <h2 className="text-2xl md:text-3xl font-normal text-[color:var(--text-primary)] tracking-tight font-display">
              Real commitments from real members
            </h2>
            <p className="text-neutral-500 mt-2">These are the kinds of Commitments members bring into Community Sprints.</p>
          </motion.div>

          <div className="space-y-3">
            {[
              '"Call back every lead from this week and book three appointments."',
              '"Ship the new pricing page and email my waitlist about it."',
              '"Draft 2,000 words of my book, one sprint every morning."',
              '"Onboard our two new hires and document the process by Thursday."',
              '"Complete my quarterly business plan draft. Six sprints dedicated to it."',
              '"Reach out to five people in my network and set up one call each."',
            ].map((c, i) => (
              <motion.div key={i} initial={{ opacity: 0, x: -10 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.05 }} className="bg-[var(--bg-alt)] rounded-lg px-5 py-3 border border-[var(--border-light)]">
                <p className="text-sm text-[color:var(--text-secondary)] italic">{c}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-14 px-6 md:px-12 bg-[#ffffff]">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-3xl font-normal text-[color:var(--text-primary)] font-display tracking-tight mb-4">Your next Community Sprint is waiting.</h2>
          <p className="text-lg text-[color:var(--text-secondary)] mb-8">Focus alongside other members using the Ultradian Method©. Seven days free. No card required.</p>
          <button onClick={() => navigate('/auth')} className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-10 py-4 text-lg font-medium transition-all shadow-lg shadow-[var(--app-action)] hover:-translate-y-0.5" data-testid="community-cta">
            Start your free trial
          </button>
          <p className="mt-4 text-sm text-neutral-400">Cancel anytime.</p>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-10 px-6 md:px-12 border-t border-[var(--border-light)] bg-[#ffffff]">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <BrandWord className="font-heading font-medium text-sm" />
          <div className="flex items-center gap-6 text-xs text-neutral-500">
            <Link to="/" className="hover:text-neutral-900">Home</Link>
            <Link to="/about" className="hover:text-neutral-900">About</Link>
            <Link to="/why-ultradia" className="hover:text-neutral-900">The Method</Link>
            <Link to="/about" className="hover:text-neutral-900">About</Link>
            <Link to="/privacy" className="hover:text-neutral-900">Privacy</Link>
          </div>
          <p className="text-xs text-neutral-400">2026 <BrandWord /></p>
        </div>
      </footer>
    </div>
  );
}
