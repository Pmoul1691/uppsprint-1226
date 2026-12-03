import React from 'react';
import PageLayout from './PageLayout';
import MetaDescription from './MetaDescription';
import { BrandWord } from './Logo';

const ConnectorUrl = () => (
  <code className="inline-flex max-w-full overflow-x-auto rounded-lg bg-[var(--bg-alt)] px-3 py-2 font-mono text-sm text-[var(--text-primary)]">
    https://upsprint.io/api/mcp
  </code>
);

const ClaudeConnectorPage = () => (
  <PageLayout
    title="Claude connector"
    subtitle="A clear, user-directed way to bring your UpSprint work into Claude."
    badge="Documentation · Not yet published"
    heroMarkSrc="/upsprint-logo-red-dots.svg"
    heroMarkAlt="UpSprint.io"
  >
    <MetaDescription
      title="Claude Connector | UpSprint.io"
      description="How the UpSprint Claude connector works, what Claude can access, and how to revoke access."
      url="/claude-connector"
      noSuffix
    />
    <div className="space-y-10">
      <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-white)] p-7 shadow-[var(--shadow-sm)] md:p-10">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">At a glance</p>
        <h2 className="mb-4 font-display text-2xl font-medium text-[var(--text-primary)]">Claude can help you work with your UpSprint context.</h2>
        <p className="max-w-2xl text-lg leading-8 text-[var(--text-secondary)]">
          The connector lets you ask Claude to read and, when you explicitly request it, update selected work in your own UpSprint account. It is an assistant connection, not a monitoring system: nothing is read or changed just because you connected it.
        </p>
        <div className="mt-7 border-l-2 border-[var(--accent)] pl-4 text-sm leading-6 text-[var(--text-secondary)]">
          This page documents the intended connector configuration. The URL below is reserved for the connector and is shown for setup clarity; it is <strong className="text-[var(--text-primary)]">not a claim that the endpoint is live before publication.</strong>
        </div>
      </section>

      <section>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">01 · Connect</p>
        <h2 className="mb-4 font-display text-2xl font-medium text-[var(--text-primary)]">Exact setup path in Claude</h2>
        <ol className="space-y-4 text-[var(--text-secondary)]">
          {[
            ['Open Claude', 'Sign in to Claude on the web or in the Claude desktop app.'],
            ['Open Settings', 'Choose Settings from your Claude account menu.'],
            ['Choose Connectors', 'In Settings, open Connectors. Select the option to add a connector.'],
            ['Enter the URL', <>Use this HTTPS connector URL: <ConnectorUrl /></>],
            ['Authorize UpSprint', 'Follow Claude’s authorization screen, review the requested access, and approve only if it matches your intent.'],
          ].map(([title, copy], index) => (
            <li key={title} className="flex gap-4 rounded-xl border border-[var(--border-light)] bg-[var(--bg-white)] p-4">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-dim)] text-sm font-semibold text-[var(--accent-hover)]">{index + 1}</span>
              <span><strong className="mr-1 text-[var(--text-primary)]">{title}.</strong> {copy}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-white)] p-7">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--status-success)]">Available with your direction</p>
          <h2 className="mb-4 font-display text-xl font-medium text-[var(--text-primary)]">What Claude can access</h2>
          <ul className="space-y-3 text-sm leading-6 text-[var(--text-secondary)]">
            <li><strong className="text-[var(--text-primary)]">Your commitments:</strong> commitment identifier, title, description, completion status, priority, due and scheduled dates, and sprint slot.</li>
            <li><strong className="text-[var(--text-primary)]">Your today plan:</strong> plan identifier, name and status, daily action, and incomplete commitments grouped by sprint slot.</li>
            <li><strong className="text-[var(--text-primary)]">Your sprint-plan objectives:</strong> objective identifier, title, date, status, and urgency, only when you ask Claude to list them.</li>
          </ul>
          <p className="mt-4 text-sm leading-6 text-[var(--text-secondary)]">If you enabled Google Tasks sync, commitment changes are queued for the existing sync process. A queued result does not guarantee that Google has delivered the change yet.</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] p-7">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">Explicit exclusions</p>
          <h2 className="mb-4 font-display text-xl font-medium text-[var(--text-primary)]">What Claude cannot access</h2>
          <ul className="space-y-3 text-sm leading-6 text-[var(--text-secondary)]">
            <li>Billing, subscription, or payment details.</li>
            <li>Admin controls or organization-wide management data.</li>
            <li>Your password, password-reset credentials, or authentication secrets.</li>
            <li>Another member’s private account or private work.</li>
            <li>Anything outside the connector’s defined UpSprint tools.</li>
          </ul>
        </div>
      </section>

      <section>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">02 · Try it</p>
        <h2 className="mb-4 font-display text-2xl font-medium text-[var(--text-primary)]">Example prompts</h2>
        <p className="mb-5 text-[var(--text-secondary)]">These prompts show the difference between reading context and asking for a deliberate change.</p>
        <div className="space-y-3">
          {[
            ['Today’s plan', '“What did I commit to today, and what is my next action?”', 'get_today_plan'],
            ['Commitment list', '“Show my pending high-priority commitments due this week.”', 'list_commitments'],
            ['Create a commitment', '“Create a commitment called ‘Send the proposal’ for tomorrow, high priority.”', 'create_commitment'],
            ['Finish a commitment', '“Mark my website copy commitment complete.”', 'complete_commitment'],
            ['Sprint Plan Commitments', '“Show me my active Sprint Plan Commitments.”', 'list_sprint_plan_objectives'],
          ].map(([title, prompt, tool]) => (
            <div key={title} className="flex flex-col gap-3 rounded-xl border border-[var(--border-light)] bg-[var(--bg-white)] p-5 md:flex-row md:items-start md:justify-between">
              <div><h3 className="font-medium text-[var(--text-primary)]">{title}</h3><p className="mt-1 text-[var(--text-secondary)]">{prompt}</p></div>
              <span className="shrink-0 rounded-full bg-[var(--bg-alt)] px-3 py-1 text-xs font-medium text-[var(--text-secondary)]">{tool}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--bg-white)] p-7 md:p-9">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--accent)]">03 · Control</p>
        <h2 className="mb-3 font-display text-2xl font-medium text-[var(--text-primary)]">Revoke access any time</h2>
        <p className="leading-7 text-[var(--text-secondary)]">
          In UpSprint, open <strong className="text-[var(--text-primary)]">Settings → Notifications → Connected Apps</strong>, find Claude, and choose <strong className="text-[var(--text-primary)]">Revoke access</strong>. Revocation stops future connector requests. UpSprint stores the authorization record and audit entries needed to operate and secure the connection; tokens are handled as sensitive credentials and are not displayed back to you.
        </p>
        <p className="mt-5 text-sm text-[var(--text-secondary)]">Questions about data or access? Read our <a href="/privacy" className="font-medium text-[var(--accent-hover)] underline underline-offset-4">Privacy Policy</a> or email <a href="mailto:privacy@upsprint.io" className="font-medium text-[var(--accent-hover)] underline underline-offset-4">privacy@upsprint.io</a>.</p>
      </section>

      <p className="text-center text-sm text-[var(--text-light)]">Built for members who want useful assistance without surveillance. <BrandWord /> only acts on work you direct it to act on.</p>
    </div>
  </PageLayout>
);

export default ClaudeConnectorPage;