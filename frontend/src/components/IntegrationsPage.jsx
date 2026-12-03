import React from 'react';
import { TAB_LABELS } from './dashboard/Header';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import Navigation from './Navigation';
import JsonLd from './JsonLd';
import { BrandText } from './Logo';
import {
  GoogleCalendarLogo,
  GoogleTasksLogo,
  AnthropicClaudeLogo,
  FollowUpBossLogo,
} from './integrations/IntegrationLogos';

const API_URL = process.env.REACT_APP_BACKEND_URL;

/**
 * Public /integrations page, describes every third-party integration
 * Upsprint ships with, the purpose of each, and exactly how the user
 * interacts with it inside the product.
 */
const integrations = [
  {
    id: 'follow-up-boss',
    name: 'Follow Up Boss',
    Logo: FollowUpBossLogo,
    tagline: 'Your CRM, surfaced inside your daily focus sprint.',
    purpose:
       'Great work runs on relationships. UpSprint.io plugs directly into your Follow Up Boss CRM so the contacts you should reach out to today show up inside your first sprint of the day, automatically.',
    interactions: [
      {
        title: 'Tag your top contacts in FUB',
        body: 'Add a tag in Follow Up Boss (e.g. "Top 200") to the people you care about most. UpSprint.io uses that tag as your daily relationship roster.',
      },
      {
        title: 'Pick a 30 or 60-day touch cycle',
        body: "UpSprint.io divides your tagged roster into business-day buckets, alphabetical by last name. In 30 days (or 60), you've personally touched every name on your list at least once.",
      },
      {
        title: 'Show up for Sprint 1 every business day',
        body: "Each weekday morning, UpSprint.io shows you that day's slice of contacts, about 7 names if you have 200 on a 30-day cycle. You make calls, send texts, send emails, or note an in-person touch.",
      },
      {
        title: 'Two-way sync',
        body: "Every Called / Texted / Emailed action posts a Note back to that contact's FUB record. Calls or emails you make directly inside FUB also count toward today's outreach.",
      },
      {
        title: 'Hot leads streamed in real time',
        body: 'When FUB fires a peopleCreated or peopleStageChanged webhook, UpSprint.io surfaces that lead inside your Dashboard inbox instantly.',
      },
      {
        title: 'Keep your streak alive',
        body: 'A passive streak chip on your Dashboard tracks consecutive business days of outreach. No notifications. No nags. Just a quiet daily ritual that compounds.',
      },
    ],
    setupNote:
      'Connect under Settings → Integrations. Paste your personal FUB API key (Admin → API in FUB). It is encrypted at rest and never shown again after saving.',
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    Logo: GoogleCalendarLogo,
    tagline: 'Plan your day around 90-minute Ultradian sprints.',
    purpose:
       'Your real day already lives in Google Calendar. UpSprint.io reads it, shows you when your sprints can fit between meetings, and respects every existing block instead of fighting it.',
    interactions: [
      {
        title: 'Visual sprint overlay',
        body: 'See your Google Calendar events alongside UpSprint.io\'s recommended 75-minute focus + 15-minute break blocks, color-coded by cognitive load.',
      },
      {
        title: 'Smart sprint placement',
        body: 'UpSprint.io identifies open 90-minute windows in your day and suggests where to park your highest-priority commitments.',
      },
      {
        title: 'AI-powered analysis',
        body: 'Claude analyzes your week\'s calendar and reports back on protected focus time vs. meeting saturation, so you can negotiate your week before it negotiates you.',
      },
    ],
    setupNote:
       'One-click OAuth from Settings. Read-only by default. UpSprint.io never modifies your calendar without explicit action.',
  },
  {
    id: 'google-tasks',
    name: 'Google Tasks',
    Logo: GoogleTasksLogo,
    tagline: 'Pull your to-dos straight into Today\'s Commitments.',
    purpose:
       'If you live in Google Tasks, UpSprint.io reads them and lets you promote any task into a sprint commitment with one click. No double-entry, no copy-paste.',
    interactions: [
      {
        title: 'Auto-import open tasks',
        body: `Your incomplete Google Tasks appear in ${TAB_LABELS.Focus} labeled with their original list (e.g. "GOOGLE · Due 4/28") so you can scan and pick what deserves a Sprint today.`,
      },
      {
        title: 'One-tap to commit',
        body: 'Click the play icon next to any Google Task to turn it into an UpSprint.io sprint focus instantly.',
      },
      {
        title: 'Stay in sync',
        body: 'Mark a sprint complete in UpSprint.io and the underlying Google Task can be marked done too.',
      },
    ],
    setupNote:
      'Connect via Google OAuth in Settings. Same scope as Google Calendar. One consent screen covers both.',
  },
  {
    id: 'claude-ai',
    name: 'Claude AI',
    Logo: AnthropicClaudeLogo,
    tagline: 'Your honest, no-fluff cognitive strategist.',
    purpose:
       'Claude (Anthropic\'s flagship model) does the strategic thinking behind UpSprint.io: weekly calendar analysis, sprint coaching, task classification by cognitive load, and the AI Smart Planner that helps you sequence your day.',
    interactions: [
      {
        title: 'Weekly Progress Sprint',
        body: 'Once a week, Claude reads your last 7 days of sprints and calendar and writes you a candid debrief: what worked, what slipped, where your focus is leaking.',
      },
      {
        title: 'AI Sprint Coach',
        body: 'In real time during a sprint, Claude can reframe a stuck commitment, surface the next concrete action, or call out when you\'re hiding behind low-cognitive-load busywork.',
      },
      {
        title: 'Task classifier',
        body: 'Every commitment you add gets auto-tagged by cognitive load (deep / shallow / admin) so the day\'s sequencing matches your energy curve.',
      },
      {
        title: 'AI Smart Planner',
        body: 'Drop your raw task list and Claude returns a sequenced 8-hour plan that respects your Ultradian rhythm, your meetings, and your most important work.',
      },
    ],
    setupNote:
       'No setup required. Claude is built in and runs on UpSprint.io\'s account. It\'s included in your subscription.',
  },
];

const IntegrationsPage = () => {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": "UpSprint.io Integrations",
    "description": "Tools that connect to UpSprint.io: Follow Up Boss, Google Calendar, Google Tasks, Claude AI.",
    "itemListElement": integrations.map((it, idx) => ({
      "@type": "SoftwareApplication",
      "position": idx + 1,
      "name": `UpSprint.io × ${it.name}`,
      "applicationCategory": "ProductivityApplication",
      "operatingSystem": "Web",
      "description": it.purpose,
    })),
  };

  return (
    <div className="min-h-screen bg-[#ffffff]" data-testid="integrations-page">
      <JsonLd data={jsonLd} />
      <Navigation />

      {/* Hero */}
      <section className="max-w-5xl mx-auto px-6 md:px-12 pt-16 pb-10">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold tracking-wide uppercase mb-5 bg-white text-[color:var(--app-action)] border border-[var(--border-light)]">
            Integrations
          </div>
          <h1
            className="text-4xl sm:text-5xl lg:text-6xl font-display font-normal text-neutral-900 leading-[1.05] tracking-tight"
            data-testid="integrations-headline"
          >
            The tools you already use,<br />
            <span className="text-[color:var(--app-action)]">working with your day, not against it.</span>
          </h1>
          <p className="mt-5 text-lg text-neutral-600 max-w-2xl">
             <BrandText>UpSprint.io plugs directly into the four tools you already run your work on: your CRM, your calendar, your task list, and the AI that ties them together.</BrandText>
          </p>
        </motion.div>
      </section>

      {/* Integration cards */}
      <section className="max-w-5xl mx-auto px-6 md:px-12 pb-14 space-y-10">
        {integrations.map((it, idx) => (
          <motion.article
            key={it.id}
            id={it.id}
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.45, delay: idx * 0.05 }}
            className="bg-white rounded-3xl border border-[var(--border-light)] p-8 md:p-10 shadow-sm"
            data-testid={`integration-card-${it.id}`}
          >
            <header className="flex flex-col sm:flex-row sm:items-start gap-5 mb-6">
              <div className="
                w-16 h-16 rounded-2xl bg-white border border-[var(--border-light)]
                flex items-center justify-center shrink-0 shadow-sm p-2.5
                transition-all duration-300 ease-out
                hover:-translate-y-1
                hover:shadow-[0_12px_28px_-12px_rgba(26,115,232,0.5)]
                hover:border-[var(--app-action)]
              ">
                <it.Logo className="w-full h-full" />
              </div>
              <div className="flex-1">
                <h2 className="text-2xl font-heading font-semibold text-neutral-900 tracking-tight">
                  {it.name}
                </h2>
                <p className="text-base text-[color:var(--app-action)] font-medium mt-1">{it.tagline}</p>
              </div>
            </header>

            <p className="text-base text-neutral-700 mb-6 leading-relaxed"><BrandText>{it.purpose}</BrandText></p>

            <h3 className="text-sm font-semibold uppercase tracking-wide text-neutral-500 mb-4">
              How you'll use it
            </h3>
            <ul className="space-y-4 mb-6">
              {it.interactions.map((step, i) => (
                <li key={i} className="flex gap-4">
                  <div className="shrink-0 w-7 h-7 rounded-full bg-[#ffffff] border border-[var(--border-light)] flex items-center justify-center text-xs font-semibold text-[color:var(--app-action)]">
                    {i + 1}
                  </div>
                  <div>
                    <div className="font-semibold text-neutral-900">{step.title}</div>
                    <div className="text-sm text-neutral-600 mt-0.5 leading-relaxed"><BrandText>{step.body}</BrandText></div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="rounded-xl bg-[#ffffff] border border-[var(--border-light)] px-4 py-3 text-sm text-neutral-700">
              <span className="font-semibold text-neutral-900">Setup: </span><BrandText>{it.setupNote}</BrandText>
            </div>
          </motion.article>
        ))}
      </section>

      {/* Final CTA */}
      <section className="max-w-3xl mx-auto px-6 md:px-12 pb-16 text-center">
        <h2
          className="text-3xl sm:text-4xl font-display font-normal text-neutral-900 tracking-tight mb-4"
        >
          Connect in under two minutes.
        </h2>
        <p className="text-base text-neutral-600 mb-8">
          Start your 7-day free trial. Connect your tools from Settings → Integrations. We'll do the rest.
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-8 py-3.5 text-base font-medium transition-all duration-200 active:scale-95 shadow-md shadow-[var(--app-action)]"
          data-testid="integrations-cta"
        >
          Start your 7-day free trial
        </Link>
      </section>
    </div>
  );
};

export default IntegrationsPage;
