import React from 'react';
import PageLayout from './PageLayout';
import MetaDescription from './MetaDescription';
import { BrandText, BrandWord } from './Logo';

const TermsOfService = () => {
  return (
    <PageLayout 
      title="Terms of Service"
      subtitle={<BrandText>The rules that govern your use of UpSprint.io.</BrandText>}
      badge="Effective February 2026"
    >
      <MetaDescription
        title="Terms of Service | UpSprint.io"
        description="The terms governing your use of UpSprint.io."
        url="/terms"
        noSuffix
      />
      <div className="prose prose-lg max-w-none">
        <div className="bg-white rounded-2xl border border-neutral-200 p-8 md:p-10 space-y-8">
          <p className="text-lg text-neutral-600 leading-relaxed">
            These Terms of Service govern your use of <BrandWord className="font-medium" /> and all related services offered by 1691 Inc ("we," "us," "our"). By creating an account or using the platform, you agree to these terms. If you don't agree, don't use the platform.
          </p>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">1. The Platform</h2>
            <p className="text-neutral-600">
              <BrandWord className="font-medium" /> is a collaborative productivity platform built on the Ultradian Method©, a system for optimizing work performance using 90-minute cognitive cycles. The platform includes task management, accountability tracking, collaboration tools, and performance analytics.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">2. Your Account</h2>
            <ul className="list-disc pl-6 space-y-2 text-neutral-600">
              <li>You must be 16 years of age or older to use this platform.</li>
              <li>You are responsible for maintaining the confidentiality of your login credentials.</li>
              <li>You are responsible for all activity that occurs under your account.</li>
              <li>Notify us immediately at <a href="mailto:support@upsprint.io" className="text-ink hover:underline">support@upsprint.io</a> if you suspect unauthorized access.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">3. Acceptable Use</h2>
            <ul className="list-disc pl-6 space-y-2 text-neutral-600">
              <li>Use the platform for its intended purpose: productivity, collaboration, and performance improvement.</li>
              <li>Do not use the platform to harass, harm, or defraud others.</li>
              <li>Do not attempt to reverse-engineer, hack, or disrupt the platform.</li>
              <li>Do not use automated tools to scrape or extract data without our written permission.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">4. Subscriptions and Payment</h2>
            <ul className="list-disc pl-6 space-y-2 text-neutral-600">
              <li><BrandWord className="font-medium" /> offers subscription-based access.</li>
              <li>Pricing is listed on the platform and subject to change with 30 days notice.</li>
              <li>All payments are processed securely by Stripe, Inc. By subscribing, you agree to Stripe's Terms of Service (<a href="https://stripe.com/legal" target="_blank" rel="noopener noreferrer" className="text-ink hover:underline">stripe.com/legal</a>).</li>
              <li>Subscriptions renew automatically unless you cancel before the renewal date.</li>
              <li>You can cancel anytime inside the app. If your focus and execution have not improved after your first 30 days, request a full refund within your first 45 days of using UpSprint by contacting <a href="mailto:billing@upsprint.io" className="text-ink hover:underline">billing@upsprint.io</a>.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">5. Your Content</h2>
            <p className="text-neutral-600">
              You own the data and content you create on the platform. You grant us a limited license to store and process your content solely to provide the service to you. We do not claim ownership of your work.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">6. Our Intellectual Property</h2>
            <p className="text-neutral-600">
              The Ultradian Method©, the <BrandWord className="font-medium" /> platform, its design, code, and methodology belong to 1691 Inc. You may not copy, reproduce, or distribute our proprietary content without written permission.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">7. Availability</h2>
            <p className="text-neutral-600">
              We work hard to keep the platform available around the clock, but we do not guarantee uninterrupted access. We may take the platform offline for maintenance with reasonable notice when possible.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">8. Limitation of Liability</h2>
            <p className="text-neutral-600">
              The platform is provided "as is." We make no guarantees about productivity outcomes or business results. To the maximum extent permitted by law, we are not liable for any indirect, incidental, or consequential damages arising from your use of the platform.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">9. Termination</h2>
            <p className="text-neutral-600">
              You may cancel your account at any time. We reserve the right to suspend or terminate accounts that violate these terms. Upon termination, your right to use the platform ends immediately.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">10. Changes to Terms</h2>
            <p className="text-neutral-600">
              We may update these terms from time to time. If we make material changes, we'll notify you by email or through the platform. Continued use of the platform after changes constitutes acceptance of the new terms.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">11. Governing Law</h2>
            <p className="text-neutral-600">
              These terms are governed by the laws of the State of Delaware, United States. Any disputes will be resolved in the courts of Delaware.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">12. Contact</h2>
            <p className="text-neutral-600">
              Questions about these terms? Email us at <a href="mailto:legal@upsprint.io" className="text-ink hover:underline">legal@upsprint.io</a>.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-neutral-900 mb-4">13. SMS Notifications</h2>
            <p className="text-neutral-600">
              <BrandText>UpSprint.io (1691 Inc) sends Sprint reminders, live Room nudges and evening check-ins to people who opt in at</BrandText>{' '}
              <a href="https://upsprint.io/sms" className="text-ink hover:underline">upsprint.io/sms</a>.
              {' '}Members choose their text types in Preferences. Up to 10 messages per week. Message and data rates may apply. Consent is not required to use UpSprint.io.{' '}
              <strong className="text-neutral-900">Reply STOP to stop. Reply HELP for help</strong>
              {' '}or contact support@upsprint.io. Carriers are not liable for any delayed or undelivered messages. See our{' '}
              <a href="https://upsprint.io/privacy" className="text-ink hover:underline">Privacy Policy</a>
              {' '}for details on how your mobile information is collected and handled.
            </p>
          </section>
        </div>
      </div>
    </PageLayout>
  );
};

export default TermsOfService;
