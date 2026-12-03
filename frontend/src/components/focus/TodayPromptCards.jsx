import React, { lazy, Suspense } from 'react';
import PopupCloseButton from '@/components/PopupCloseButton';
import { usePromptSlot } from '@/context/promptQueueSlots';

const FocusPriceInterestPrompt = lazy(() => import('@/components/onboarding/FocusPriceInterestPrompt'));
const SmsOnboardingStep = lazy(() => import('@/components/onboarding/SmsOnboardingStep'));

// One-screen Today: first-run, text reminders and the price question appear as
// single dismissible cards at the top of Today. The prompt queue decides which
// one (if any) is showing, so they never stack.
export function FirstRunTodayCard({ onDismiss }) {
  return (
    <section className="relative rounded-2xl border border-[var(--app-action)]/25 bg-[var(--app-action-dim)] p-5 pr-14 sm:p-6 sm:pr-16" aria-labelledby="today-first-run-title" data-testid="today-first-run-card">
      <PopupCloseButton onClose={onDismiss} label="Close first Sprint tips" />
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-app-action">Your first Sprint</p>
      <h2 id="today-first-run-title" className="mt-1 text-lg font-semibold text-[var(--ink)] sm:text-xl">Pick one Commitment and press Start</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
        Type what you want to get done below, or just start. You focus, then take 15 minutes to recover. Your Sprint saves right here on Today.
      </p>
      <button type="button" onClick={onDismiss} className="mt-4 min-h-10 rounded-full bg-app-action px-4 py-2 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover" data-testid="today-first-run-got-it">
        Got it
      </button>
    </section>
  );
}

export default function TodayPromptCards({
  ready, firstRunWanted, onFirstRunDismiss,
  priceWanted, onPriceAnswer, onPriceDismiss,
  smsConfig, apiUrl, onSmsDone,
}) {
  const firstRun = usePromptSlot('first-run', Boolean(ready && firstRunWanted));
  const price = usePromptSlot('price-interest', Boolean(ready && priceWanted));
  const sms = usePromptSlot('sms-opt-in', Boolean(ready && smsConfig?.eligible));

  let card = null;
  if (firstRun.active) {
    card = <FirstRunTodayCard onDismiss={() => { firstRun.dismiss(); onFirstRunDismiss?.(); }} />;
  } else if (price.active) {
    card = (
      <FocusPriceInterestPrompt
        variant="card"
        onAnswer={async (answer) => { await onPriceAnswer(answer); price.dismiss(); }}
        onDismiss={() => { price.dismiss(); onPriceDismiss?.(); }}
      />
    );
  } else if (sms.active) {
    card = (
      <SmsOnboardingStep
        variant="card"
        config={smsConfig}
        apiUrl={apiUrl}
        onContinue={(result) => { sms.dismiss(); onSmsDone?.(result); }}
      />
    );
  }
  if (!card) return null;
  return (
    <div className="mb-4 lg:mb-5" data-testid="today-prompt-card">
      <Suspense fallback={null}>{card}</Suspense>
    </div>
  );
}
