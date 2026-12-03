import React from 'react';
import PageLayout from './PageLayout';
import MetaDescription from './MetaDescription';
import { BrandText, BrandWord } from './Logo';

const PrivacyPolicy = () => {
  return (
    <PageLayout 
      title="Privacy Policy"
      subtitle="How we collect, use, and protect your data."
      badge="Updated September 2026"
    >
      <MetaDescription
        title="Privacy Policy | UpSprint.io"
        description="How UpSprint.io collects, uses, and protects your data."
        url="/privacy"
        noSuffix
      />
      <div className="prose prose-lg max-w-none">
        <div className="bg-white rounded-2xl border border-neutral-200 p-8 md:p-10 space-y-8">
          <p className="text-lg text-neutral-600 leading-relaxed">
            <BrandWord className="font-medium" /> is a collaborative productivity platform built around the Ultradian Method©. We take your privacy seriously. This policy explains what data we collect, why we collect it, and how we protect it. No legal jargon designed to confuse you. Just straight talk.
          </p>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">1. Who We Are</h2>
            <p className="text-neutral-600">
              <BrandText>UpSprint.io is operated by Ultradian Partners. Our registered address and contact information: </BrandText><a href="mailto:privacy@upsprint.io" className="text-ink hover:underline">privacy@upsprint.io</a>
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">2. What We Collect</h2>
            <ul className="list-disc pl-6 space-y-3 text-neutral-600">
              <li><strong className="text-neutral-900">Account information:</strong> your name, email address, and password when you register.</li>
              <li><strong className="text-neutral-900">Usage data:</strong> how you interact with the platform, including session timing, task completion data, and collaboration activity. This data powers the core functionality of the Ultradian Method©.</li>
              <li><strong className="text-neutral-900">Payment information:</strong> billing and subscription payments are processed by Stripe, Inc. We do not store your credit card or banking details on our servers. Stripe's privacy policy is available at <a href="https://stripe.com/privacy" target="_blank" rel="noopener noreferrer" className="text-ink hover:underline">stripe.com/privacy</a>.</li>
              <li><strong className="text-neutral-900">Communications:</strong> if you contact us for support, we retain those records to resolve your issue.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">3. What We Do Not Collect</h2>
            <p className="text-neutral-600">
              We do not sell your data. We do not share your personal information with advertisers. We do not use your productivity data to build advertising profiles.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">4. How We Use Your Data</h2>
            <ul className="list-disc pl-6 space-y-2 text-neutral-600">
              <li>To operate and improve the platform.</li>
              <li>To send you account-related communications (updates, security alerts, billing).</li>
              <li>To provide customer support.</li>
              <li>To analyze aggregated, anonymized usage trends that help us build a better product.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">5. Data Sharing</h2>
            <p className="text-neutral-600 mb-3">
              We share data only with vendors who help us operate the platform, including Stripe for payment processing, and hosting and analytics providers. These vendors are contractually required to protect your data and may not use it for their own purposes. Stripe handles all payment transactions and has its own privacy and security certifications (PCI-DSS Level 1).
            </p>
            <p className="text-neutral-600">
              We will disclose data if required by law or to protect the rights and safety of our users and company.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">6. Claude Connector Data</h2>
            <p className="text-neutral-600 mb-3">
              If you authorize the UpSprint Claude connector through OAuth, Claude may request access to your commitments, today plan, and sprint-plan objectives through six defined connector tools. That access is user-directed. Claude may create, update, or complete only your own commitments, and only when you direct it to do so.
            </p>
            <p className="text-neutral-600 mb-3">
              The connector does not provide access to billing or payment information, subscription administration, admin controls, your password or authentication secrets, or another member’s private account or work. Anthropic operates Claude as a separate service under its own terms and privacy policy; this policy describes what UpSprint makes available through the connector.
            </p>
            <p className="text-neutral-600 mb-3">
              If you enabled Google Tasks sync, a connector change to a commitment may be queued for that existing sync process. A queued status means UpSprint scheduled the sync attempt; it is not confirmation that Google delivered the change.
            </p>
            <p className="text-neutral-600">
              UpSprint records authorization, token lifecycle, revocation, and connector tool activity needed for security, troubleshooting, and audit purposes. OAuth tokens are stored as one-way hashes and are not displayed as plain text. You can revoke the connector under Settings → Notifications → Connected Apps at any time; revocation stops future access requests. For questions or access requests, contact <a href="mailto:privacy@upsprint.io" className="text-ink hover:underline">privacy@upsprint.io</a>.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">7. Data Retention</h2>
            <p className="text-neutral-600">
              We retain your data for as long as your account is active. If you delete your account, we will remove your personal data within 30 days, except where we are legally required to retain it.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">8. Your Rights</h2>
            <p className="text-neutral-600">
              You have the right to access, correct, or delete your personal data at any time. You can export your data from within your account settings. To exercise these rights, contact us at <a href="mailto:privacy@upsprint.io" className="text-ink hover:underline">privacy@upsprint.io</a>.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">9. Security</h2>
            <p className="text-neutral-600">
              We use industry-standard encryption (TLS) to protect your data in transit, and encrypt sensitive data at rest. We conduct regular security audits and follow best practices for secure application development.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">10. Cookies</h2>
            <p className="text-neutral-600">
              We use essential cookies to keep you logged in and to remember your preferences. We use analytics cookies (which you can opt out of) to understand how people use the platform.
            </p>
            <p className="text-neutral-600 mt-3">
              We use Apollo.io to identify the companies visiting our site for business-to-business marketing. If you have questions about this, contact <a href="mailto:peter@1691inc.com" className="text-ink hover:underline">peter@1691inc.com</a>.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">11. Changes to This Policy</h2>
            <p className="text-neutral-600">
              We may update this policy from time to time. If we make material changes, we'll notify you by email or through the platform. The effective date at the top of this page will always reflect the latest version.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">12. SMS Communications</h2>
            <p className="text-neutral-600 mb-3">
              <BrandText>We collect your mobile number when you choose to receive texts from UpSprint.io (1691 Inc). We use it to send the Sprint reminders, live Room nudges and evening check-ins you select in Preferences. Consent is not required to use UpSprint.io.</BrandText>
            </p>
            <p className="text-neutral-600 mb-3">
              No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. Information sharing with subcontractors in support services, such as customer service, is permitted. All other use case categories exclude text messaging originator opt-in data and consent; this information will not be shared with any third parties.
            </p>
            <p className="text-neutral-600 mb-3">
              Up to 10 messages per week. Message and data rates may apply. Reply STOP to stop or HELP for help. Carriers are not liable for delayed or undelivered messages.
            </p>
            <p className="text-neutral-600">
              To revoke consent, reply STOP to any message or email <a href="mailto:growth@ultradianpartners.com" className="text-ink hover:underline">growth@ultradianpartners.com</a>.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">13. Contact Us</h2>
            <p className="text-neutral-600">
              Questions about this policy? Reach us at <a href="mailto:privacy@upsprint.io" className="text-ink hover:underline">privacy@upsprint.io</a>.
            </p>
          </section>
        </div>
      </div>
    </PageLayout>
  );
};

export default PrivacyPolicy;
