import { useState, useEffect } from 'react';
import { Check } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import MetaDescription from './MetaDescription';
import { BrandText, BrandWord, LogoMark } from './Logo';

// ---------- Inline mockups ----------

// 1. Sprint focus mockup
const SprintFocusMockup = () => (
  <div className="bg-white rounded-2xl border border-[var(--border-light)] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.08)] overflow-hidden">
    <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border-light)] bg-neutral-50/50">
      <div className="flex gap-1.5">
        <div className="w-3 h-3 rounded-full bg-red-400" />
        <div className="w-3 h-3 rounded-full bg-yellow-400" />
        <div className="w-3 h-3 rounded-full bg-green-400" />
      </div>
      <span className="text-xs text-neutral-400 ml-2 font-mono">upsprint.io/focus</span>
    </div>
    <div className="p-6">
          <p className="text-sm font-medium text-[var(--ink-2)] mb-2">Sprint 2 . Tuesday</p>
      <h4 className="text-xl leading-7 font-heading font-semibold text-[color:var(--text-primary)] mb-5">
        Write the Q3 project proposal
      </h4>

        <div className="bg-[var(--paper)] rounded-xl border border-[var(--line)] p-5 mb-5 flex items-center justify-between">
        <div>
          <p className="text-[28px] font-semibold leading-[34px] text-[var(--ink)] font-mono tabular-nums">52:14</p>
          <p className="text-[11px] text-neutral-500 mt-1">75 min focus . 15 min recover</p>
        </div>
        <div className="w-16 h-16 rounded-full border-4 border-[var(--app-action)] flex items-center justify-center">
          <span className="text-xs font-semibold text-[color:var(--ink)]">Focus</span>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-neutral-50">
          <div className="w-4 h-4 rounded-full bg-[var(--accent)] flex items-center justify-center">
            <Check className="h-2.5 w-2.5 text-white" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <span className="text-xs text-neutral-400 line-through">Finish the weekly reading and notes</span>
        </div>
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[var(--g-blue-tile)] border-l-4 border-[var(--app-action)]">
          <div className="w-4 h-4 rounded-full border-2 border-[var(--app-action)]" />
          <span className="text-xs text-[color:var(--text-primary)] font-medium">Write the Q3 project proposal</span>
        </div>
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-neutral-50">
          <div className="w-4 h-4 rounded-full border-2 border-neutral-300" />
          <span className="text-xs text-neutral-700">Reply to outstanding emails</span>
        </div>
        <div className="flex items-center gap-3 p-2.5 rounded-lg bg-neutral-50">
          <div className="w-4 h-4 rounded-full border-2 border-neutral-300" />
          <span className="text-xs text-neutral-700">Outline the presentation</span>
        </div>
      </div>
    </div>
  </div>
);

// 2. Community Sprint dashboard mockup
const CircleDashboardMockup = () => {
  const agents = [
    { initials: 'SM', name: 'Sarah M.', status: 'Sprint 4', task: 'Call back the new leads from the open house', pct: 92 },
    { initials: 'JK', name: 'James K.', status: 'Sprint 3', task: 'Build the slide deck for Thursday', pct: 85 },
    { initials: 'RT', name: 'Rachel T.', status: 'On break', task: 'Clear the inbox to zero', pct: 96 },
    { initials: 'MD', name: 'Mike D.', status: 'Sprint 2', task: 'Plan next week\'s priorities', pct: 78 },
  ];
  return (
    <div className="bg-white rounded-2xl border border-[var(--border-light)] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.08)] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border-light)] bg-neutral-50/50">
        <div className="flex gap-1.5"><div className="w-3 h-3 rounded-full bg-red-400" /><div className="w-3 h-3 rounded-full bg-yellow-400" /><div className="w-3 h-3 rounded-full bg-green-400" /></div>
        <span className="text-xs text-neutral-400 ml-2 font-mono">upsprint.io/community</span>
      </div>
      <div className="px-5 py-3 border-b border-[var(--border-light)] flex items-center justify-between">
        <div>
          <p className="font-semibold text-[color:var(--text-primary)] text-sm">Morning Focus Sprint</p>
          <p className="text-[10px] text-neutral-400">8 members . Tuesdays 9am CT</p>
        </div>
        <span className="text-[10px] bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">Active now</span>
      </div>
      <div className="divide-y divide-neutral-50">
        {agents.map((a, i) => (
          <div key={i} className="px-5 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-[var(--g-blue-tile)] flex items-center justify-center">
                <span className="text-[10px] font-semibold text-[color:var(--text-secondary)]">{a.initials}</span>
              </div>
              <div>
                <p className="text-xs font-medium text-[color:var(--text-primary)]">{a.name}</p>
                <p className="text-[10px] text-neutral-400 max-w-[220px] truncate">{a.task}</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold text-[color:var(--text-primary)]">{a.pct}%</p>
              <p className="text-[10px] text-neutral-400">{a.status}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// 3. Visible accountability feed
const VisibleAccountabilityMockup = () => {
  const items = [
    { ago: '12m ago', name: 'Sarah M.', text: 'Committed: Make 20 prospecting calls before noon.', type: 'commit' },
    { ago: '34m ago', name: 'James K.', text: 'Done: Shipped the new landing page.', type: 'done' },
    { ago: '1h ago', name: 'Rachel T.', text: 'Done: Cleared the inbox and replied to 12 messages.', type: 'done' },
    { ago: '2h ago', name: 'Mike D.', text: 'Skipped: Quarterly report. Moved to tomorrow.', type: 'skip' },
  ];
  const dot = (t) => t === 'done' ? 'bg-green-500' : t === 'commit' ? 'bg-[var(--accent)]' : 'bg-neutral-400';
  return (
    <div className="bg-white rounded-2xl border border-[var(--border-light)] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.08)] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border-light)] bg-neutral-50/50">
        <div className="flex gap-1.5"><div className="w-3 h-3 rounded-full bg-red-400" /><div className="w-3 h-3 rounded-full bg-yellow-400" /><div className="w-3 h-3 rounded-full bg-green-400" /></div>
        <span className="text-xs text-neutral-400 ml-2 font-mono">upsprint.io/feed</span>
      </div>
      <div className="px-5 py-3 border-b border-[var(--border-light)]">
        <p className="text-xs font-semibold text-[color:var(--text-primary)]">Today in Community Sprints</p>
      </div>
      <div className="p-5 space-y-4">
        {items.map((it, i) => (
          <div key={i} className="flex items-start gap-3">
            <div className={`w-2 h-2 rounded-full ${dot(it.type)} mt-1.5 flex-shrink-0`} />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-[color:var(--text-primary)]">
                <span className="font-semibold">{it.name}</span>{' '}
                <span className="text-neutral-600">{it.text}</span>
              </p>
              <p className="text-[10px] text-neutral-400 mt-0.5">{it.ago}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// 4. Calendar sync mockup
const CalendarSyncMockup = () => {
  const blocks = [
    { time: '8:00', label: 'Sprint 1 . Work the lead follow-up list', kind: 'sprint' },
    { time: '9:15', label: 'Recover (15m)', kind: 'break' },
    { time: '9:30', label: 'Sprint 2 . Draft the proposal', kind: 'sprint' },
    { time: '11:00', label: 'Sprint 3 . Revenue rhythm hour', kind: 'sprint' },
    { time: '12:00', label: 'Lunch (30m) . Away from the desk', kind: 'soft' },
    { time: '12:30', label: 'Sprint 4 . Clear the admin backlog', kind: 'sprint' },
  ];
  return (
    <div className="bg-white rounded-2xl border border-[var(--border-light)] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.08)] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border-light)] bg-neutral-50/50">
        <div className="flex gap-1.5"><div className="w-3 h-3 rounded-full bg-red-400" /><div className="w-3 h-3 rounded-full bg-yellow-400" /><div className="w-3 h-3 rounded-full bg-green-400" /></div>
        <span className="text-xs text-neutral-400 ml-2 font-mono">calendar.google.com</span>
      </div>
      <div className="px-5 py-3 border-b border-[var(--border-light)] flex items-center justify-between">
        <p className="text-xs font-semibold text-[color:var(--text-primary)]">Tuesday, March 18</p>
        <span className="text-[10px] bg-[var(--g-blue-tile)] px-2 py-0.5 rounded-full font-medium"><BrandText>Synced from UpSprint.io</BrandText></span>
      </div>
      <div className="p-5 space-y-2">
        {blocks.map((b, i) => (
          <div
            key={i}
            className={`flex items-center gap-3 px-3 py-2 rounded-lg border-l-4 ${
              b.kind === 'sprint'
                ? 'bg-[var(--g-blue-tile)] border-[var(--app-action)]'
                : b.kind === 'break'
                ? 'bg-green-50 border-green-400'
                : 'bg-neutral-50 border-neutral-300'
            }`}
          >
            <span className="text-[11px] font-mono text-neutral-500 w-12 flex-shrink-0">{b.time}</span>
            <span className="text-xs text-[color:var(--text-primary)] font-medium truncate">{b.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

// 5. Weekly stats mockup
const WeeklyStatsMockup = () => {
  const days = [
    { d: 'M', h: 72 }, { d: 'T', h: 88 }, { d: 'W', h: 64 }, { d: 'T', h: 96 }, { d: 'F', h: 80 }, { d: 'S', h: 50 }, { d: 'S', h: 0 }
  ];
  return (
    <div className="bg-white rounded-2xl border border-[var(--border-light)] shadow-[0_20px_60px_-10px_rgba(0,0,0,0.08)] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-[var(--border-light)] bg-neutral-50/50">
        <div className="flex gap-1.5"><div className="w-3 h-3 rounded-full bg-red-400" /><div className="w-3 h-3 rounded-full bg-yellow-400" /><div className="w-3 h-3 rounded-full bg-green-400" /></div>
        <span className="text-xs text-neutral-400 ml-2 font-mono">upsprint.io/dashboard</span>
      </div>
      <div className="p-5">
        <div className="grid grid-cols-3 gap-3 mb-5">
          <div className="bg-neutral-50 rounded-xl p-3 text-center">
            <p className="text-xl font-semibold text-[color:var(--text-primary)]">24</p>
            <p className="text-[10px] text-neutral-400">sprints this week</p>
          </div>
          <div className="bg-neutral-50 rounded-xl p-3 text-center">
            <p className="text-xl font-semibold text-[color:var(--ink)]">89%</p>
            <p className="text-[10px] text-neutral-400">completion rate</p>
          </div>
          <div className="bg-neutral-50 rounded-xl p-3 text-center">
            <p className="text-xl font-semibold text-[color:var(--ink)]">12</p>
            <p className="text-[10px] text-neutral-400">day streak</p>
          </div>
        </div>
        <p className="text-sm font-semibold mb-3">Sprints completed this week</p>
        <div className="flex items-end justify-between gap-2 h-24">
          {days.map((day, i) => (
            <div key={i} className="flex-1 flex flex-col items-center gap-1">
              <div
                className={`w-full rounded-t-md ${day.h > 0 ? 'bg-[var(--ink)]' : 'bg-neutral-200'}`}
                style={{ height: `${Math.max(day.h, 5)}%` }}
              />
              <span className="text-[10px] text-neutral-400">{day.d}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ---------- Navigation (matches site) ----------
const Navigation = ({ onAuthClick }) => {
  const [scrolled, setScrolled] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <nav
      data-testid="features-nav"
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        scrolled ? 'bg-white/90 backdrop-blur-lg shadow-sm' : 'bg-transparent'
      }`}
    >
      <div className="max-w-7xl mx-auto px-6 md:px-12 flex items-center justify-between h-16">
        <button onClick={() => navigate('/')} className="flex items-center gap-2">
          <LogoMark className="w-8 h-8 text-base" />
          <BrandWord className="text-sm font-heading font-semibold" />
        </button>
        <div className="hidden md:flex items-center gap-8">
          <a href="/method" className="text-sm text-neutral-600 hover:text-neutral-900 transition-colors">The Method</a>
          <span className="text-sm text-[color:var(--text-secondary)] font-medium cursor-default">Features</span>
          <a href="/community" className="text-sm text-neutral-600 hover:text-neutral-900 transition-colors">Community</a>
          <a href="/blog" className="text-sm text-neutral-600 hover:text-neutral-900 transition-colors">Blog</a>
          <a href="/about" className="text-sm text-neutral-600 hover:text-neutral-900 transition-colors">About</a>
        </div>
        <button
          onClick={onAuthClick}
          data-testid="features-cta-nav"
          className="min-h-11 rounded-full border border-[var(--line-strong)] bg-[var(--surface)] px-5 py-2 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)]"
        >
          Start your free trial
        </button>
      </div>
    </nav>
  );
};

// ---------- Feature row ----------
const FeatureRow = ({ eyebrow, title, body, bullets, mockup, reverse = false, idx = 0 }) => (
  <section className="px-6 md:px-12 py-14 md:py-16">
    <div className="max-w-content mx-auto">
      <div className={`grid lg:grid-cols-2 gap-12 lg:gap-20 items-center ${reverse ? 'lg:[&>*:first-child]:order-2' : ''}`}>
        <div>
          <p className="font-body text-xs font-semibold text-[color:var(--text-secondary)] mb-5">
            {eyebrow}
          </p>
          <h2
            data-testid={`feature-title-${idx}`}
            className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--text-primary)] mb-6"
          >
            {title}
          </h2>
          <p className="text-base leading-6 text-[color:var(--text-secondary)] mb-6"><BrandText>{body}</BrandText></p>
          {bullets && bullets.length > 0 && (
            <ul className="space-y-3">
              {bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-3 text-sm md:text-base text-[color:var(--text-primary)]">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[var(--ink-2)] flex-shrink-0" />
                  <span className="leading-5">{b}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          {mockup}
        </div>
      </div>
    </div>
  </section>
);

// ---------- Main page ----------
export default function FeaturesPage() {
  const navigate = useNavigate();
  const handleAuthClick = () => navigate('/auth');

  return (
    <div className="theme-warm public-page min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]" data-testid="features-page">
      <MetaDescription
        title="Features | Focus Sprints, Timers & Accountability | UpSprint.io"
        description="Start a Sprint, choose a Commitment, and work solo or optionally in a Room with Pro. Record focused work, recover, and repeat with UpSprint.io."
        url="/features"
        noSuffix
      />

      <Navigation onAuthClick={handleAuthClick} />

      {/* Hero */}
      <section className="pt-20 pb-16 md:pt-44 md:pb-16 px-6 md:px-12">
        <div className="max-w-content mx-auto text-center">
          <div>
            <p className="font-body text-xs font-semibold text-[color:var(--text-secondary)] mb-5">
              Features
            </p>
            <h1
              data-testid="features-hero-headline"
              className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] sm:text-[40px] sm:leading-[44px] text-[color:var(--text-primary)] mb-6 max-w-3xl mx-auto"
            >
              Everything you need to make the work visible.
            </h1>
            <p className="text-base leading-6 text-[color:var(--text-secondary)] max-w-2xl mx-auto">
              <BrandText>Start a Sprint. Choose a Commitment. Work solo, or join a Room or invite others with Pro. Execute, record, recover, repeat.</BrandText>
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center mt-10">
              <button
                onClick={handleAuthClick}
                data-testid="features-hero-cta"
                className="min-h-11 bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] rounded-full px-8 py-3 font-medium text-base transition-colors"
              >
                Start your free trial
              </button>
              <a
                href="#sprint-mode"
                onClick={(e) => { e.preventDefault(); document.getElementById('sprint-mode')?.scrollIntoView({ behavior: 'smooth' }); }}
                className="bg-white text-neutral-700 hover:bg-neutral-50 border border-[var(--border-light)] rounded-full px-8 py-4 font-semibold text-base transition-all"
              >
                Take the tour
              </a>
            </div>
            <p className="mt-5 text-sm text-[color:var(--text-light)]">Seven days free. No card required.</p>
          </div>
        </div>
      </section>

      <div id="sprint-mode" />
      <FeatureRow
        idx={0}
        eyebrow="01 . Sprint Mode"
        title="One Sprint. One Commitment. Time to focus."
        body="Start a Sprint, then choose a Commitment. Objectives are goals. Commitments are the concrete actions that move them forward. A 90-minute cycle contains up to 75 minutes of focused work and 15 minutes of recovery. Shorter Sprints adapt to the work in front of you."
        bullets={[
          'Six built-in sprint templates: deep work, admin, outreach, planning, creative, and review.',
          'Choose one concrete action to focus on, such as drafting the first section of a report.',
          'A focused timer and recovery reminders help you stop on purpose before choosing what comes next.',
        ]}
        mockup={<SprintFocusMockup />}
      />

      <FeatureRow
        idx={1}
        eyebrow="02 . Community Sprints"
        title="Focus alongside people who are ready to work."
        body="A Room is optional. Work solo, or use Pro to join a Room or invite others to one. Each member works on their own Commitment. Join live, save a preferred room, or schedule a future Sprint."
        bullets={[
          'See live and upcoming Community Sprints in one place.',
          'Save the room that best fits your preferred rhythm.',
          'Schedule a Sprint so your next focused block is already decided.',
        ]}
        mockup={<CircleDashboardMockup />}
        reverse
      />

      <FeatureRow
        idx={2}
        eyebrow="03 . Visible Accountability"
        title="See the time you focused and the actions you finished."
        body="Save the Sprint to record your focused work. Saving a Sprint does not mark the Commitment done. Mark it done only when the action is finished. Your record shows both focused work and finished actions."
        bullets={[
          'Completed Sprints and finished Commitments are separate records of progress.',
          'An unfinished Commitment can stay open for your next Sprint.',
          'Optional weekly digest emailed to you and to your coach if you have one.',
        ]}
        mockup={<VisibleAccountabilityMockup />}
      />

      <FeatureRow
        idx={3}
        eyebrow="04 . Calendar Sync"
        title="Sprints land on your Google Calendar. Recovery too."
        body="Your day is already on a calendar. We do not replace it. We layer on the Sprint blocks and recovery windows so the rest of your life sees them. After recording your Sprint, recover before you repeat."
        bullets={[
          'Two-way sync with Google Calendar and Google Tasks.',
          'Sprint blocks render with their committed outcome, not just "Focus".',
          'Recovery time is a real calendar event so other people stop booking over it.',
        ]}
        mockup={<CalendarSyncMockup />}
        reverse
      />

      <FeatureRow
        idx={4}
        eyebrow="05 . Weekly Reports"
        title="Twelve weeks from now, you will know exactly what changed."
        body="A simple report. Sprints completed. Completion rate. Streak. Where you skipped most. Which sprint type got the most done. Patterns are easier to see when the data is honest."
        bullets={[
          'Weekly email digest with completion rate, streak, and sprint mix.',
          'Quarterly review built around the same numbers.',
          'Export to PDF for accountability with your manager, coach, or business partner.',
        ]}
        mockup={<WeeklyStatsMockup />}
      />

      {/* Smaller capability strip */}
      <section className="px-6 md:px-12 py-14 md:py-16 bg-white border-t border-[var(--border-light)]">
        <div className="max-w-content mx-auto">
          <div className="text-center mb-10">
            <p className="font-body text-xs font-semibold text-[color:var(--text-secondary)] mb-4">
              And the small stuff
            </p>
            <h2 className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--text-primary)]">
              The details that keep the day running.
            </h2>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              { t: 'Voice-to-commitment', b: 'Talk into your phone between meetings. We turn it into a structured sprint commitment.' },
              { t: 'Distraction-light design', b: 'A calm workspace keeps the next Commitment and Sprint clear without adding another set of controls.' },
              { t: 'Work templates', b: 'Pre-built sprint blueprints for deep work, writing, study sessions, planning, and admin.' },
              { t: 'Streaks and milestones', b: 'A daily streak that resets at midnight in your timezone. Quiet, not gamified.' },
              { t: 'Mobile and desktop', b: 'Web app on phone and laptop. Start a sprint at the office, finish it from the car.' },
              { t: 'Privacy by default', b: 'Your private work stays private. Community Sprints provide shared presence without exposing your personal workspace.' },
            ].map((f, i) => (
              <div
                key={i}
                className="bg-[var(--surface)] border border-[var(--line)] rounded-2xl p-6"
                data-testid={`small-feature-${i}`}
              >
                <h3 className="font-heading text-xl leading-7 font-semibold text-[color:var(--text-primary)] mb-2">{f.t}</h3>
                <p className="text-sm text-[color:var(--text-secondary)] leading-5">{f.b}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-6 md:px-12 py-16 md:py-20">
        <div className="max-w-3xl mx-auto text-center">
          <div>
            <h2 className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--text-primary)] mb-6">
              Run a real day. Not a planned one.
            </h2>
            <p className="text-base leading-6 text-[color:var(--text-secondary)] mb-10 max-w-xl mx-auto">
              Seven days free. No card required. If it fits, choose $29 a month or $265 a year. If it does not, you will not be charged.
            </p>
            <button
              onClick={handleAuthClick}
              data-testid="features-final-cta"
              className="min-h-11 border border-[var(--line-strong)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--ink)] rounded-full px-10 py-3 font-medium text-base transition-colors"
            >
              Start your free trial
            </button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[var(--border-light)] bg-white py-12 px-6 md:px-12">
        <div className="max-w-content mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <LogoMark className="w-8 h-8 text-base" />
            <BrandWord className="font-heading font-semibold text-sm" />
          </div>
          <div className="flex flex-wrap gap-6 text-xs text-[color:var(--text-secondary)] justify-center">
            <a href="/" className="hover:text-[color:var(--text-primary)] transition-colors">Home</a>
            <a href="/why-ultradia" className="hover:text-[color:var(--text-primary)] transition-colors">The Method</a>
            <a href="/features" className="hover:text-[color:var(--text-primary)] transition-colors">Features</a>
            <a href="/community" className="hover:text-[color:var(--text-primary)] transition-colors">Community</a>
            <a href="/blog" className="hover:text-[color:var(--text-primary)] transition-colors">Blog</a>
            <a href="/about" className="hover:text-[color:var(--text-primary)] transition-colors">About</a>
          </div>
          <p className="text-xs text-[color:var(--text-light)]">&copy; {new Date().getFullYear()} <BrandWord /></p>
        </div>
      </footer>
    </div>
  );
}
