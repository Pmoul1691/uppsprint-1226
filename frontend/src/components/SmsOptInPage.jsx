import React from 'react';
import PageLayout from './PageLayout';
import MetaDescription from './MetaDescription';
import { BrandText } from './Logo';

// A2P 10DLC compliance page. Must be fully server-rendered (prerendered by the
// marketing island) and fully functional with JavaScript disabled: the opt-in
// form below is a NATIVE HTML form that POSTs directly to the backend, which
// responds with a server-rendered confirmation page. Do not convert this to a
// fetch/onSubmit form.
const SMS_CONSENT_LABEL =
  'Text me Sprint reminders, nudges and check-ins from UpSprint.io (1691 Inc). Up to 10 messages per week. Message and data rates may apply. Reply STOP to stop, HELP for help. Consent is not required to use UpSprint.io.';

const SmsOptInPage = () => {
  return (
    <PageLayout
      title="Want text reminders?"
      subtitle="Sprint reminders, live Room nudges and evening check-ins. Texts are optional."
    >
      <MetaDescription
        title="SMS Notifications | Text Message Opt-In | UpSprint.io"
        description="Opt in to Sprint reminders, live Room nudges and evening check-ins from UpSprint.io (1691 Inc). Up to 10 messages per week. Reply STOP to stop, HELP for help."
        url="/sms"
        noSuffix
      />
      <div className="max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-neutral-200 p-8 md:p-10">
          <p className="text-neutral-600 leading-relaxed mb-8">
            <BrandText>Save your permission to receive texts from UpSprint.io (1691 Inc). Members choose which texts to receive in Preferences. You can use UpSprint.io without texts.</BrandText>
          </p>

          <form method="POST" action="/api/sms/opt-in" className="space-y-6" data-testid="sms-optin-form">
            <div>
              <label htmlFor="sms-name" className="block text-sm font-medium text-neutral-900 mb-2">
                Name
              </label>
              <input
                id="sms-name"
                name="name"
                type="text"
                required
                autoComplete="name"
                className="w-full rounded-lg border border-neutral-300 px-4 py-3 text-neutral-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                data-testid="sms-optin-name"
              />
            </div>

            <div>
              <label htmlFor="sms-email" className="block text-sm font-medium text-neutral-900 mb-2">
                Email
              </label>
              <input
                id="sms-email"
                name="email"
                type="email"
                required
                autoComplete="email"
                className="w-full rounded-lg border border-neutral-300 px-4 py-3 text-neutral-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                data-testid="sms-optin-email"
              />
            </div>

            <div>
              <label htmlFor="sms-phone" className="block text-sm font-medium text-neutral-900 mb-2">
                Mobile number
              </label>
              <input
                id="sms-phone"
                name="phone"
                type="tel"
                required
                autoComplete="tel"
                placeholder="(555) 555-0123"
                className="w-full rounded-lg border border-neutral-300 px-4 py-3 text-neutral-900 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-amber-500"
                data-testid="sms-optin-phone"
              />
            </div>

            <div className="flex items-start gap-3">
              <input
                id="sms-consent"
                name="consent"
                type="checkbox"
                value="yes"
                required
                className="mt-1 h-5 w-5 shrink-0 rounded border-neutral-300 text-amber-600 focus:ring-amber-500"
                data-testid="sms-optin-consent"
              />
              <label htmlFor="sms-consent" className="text-sm text-neutral-600 leading-relaxed">
                <BrandText>{SMS_CONSENT_LABEL}</BrandText>
              </label>
            </div>

            <p className="text-sm text-neutral-500">
              Consent to receive SMS messages is not a condition of any
              purchase. See our{' '}
              <a href="/privacy" className="text-ink hover:underline">Privacy Policy</a>{' '}
              and{' '}
              <a href="/terms" className="text-ink hover:underline">Terms of Service</a>.
            </p>

            <button
              type="submit"
              className="w-full rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[color:var(--action-text)] font-semibold px-6 py-3 transition-colors"
              data-testid="sms-optin-submit"
            >
              Save text permission
            </button>
          </form>
        </div>
      </div>
    </PageLayout>
  );
};

export default SmsOptInPage;
