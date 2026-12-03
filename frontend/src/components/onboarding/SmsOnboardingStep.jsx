import React, { useEffect, useRef, useState } from 'react';
import { smsOnboardingRequest } from './useSmsOnboarding';
import { toast } from '@/lib/toast';
import PopupCloseButton from '@/components/PopupCloseButton';

const TEXT_CHOICES = [
  ['sms_morning_enabled', 'Morning plan'],
  ['sms_session_reminders_enabled', 'Booked Sprint reminders'],
  ['sms_live_nudges_enabled', 'Live Room nudges'],
  ['sms_checkin_enabled', 'Evening check-in'],
];

// Mirrors the existing SMS preferences normalization. The server remains authoritative.
export function normalizeSmsPhone(raw) {
  const value = (raw || '').trim();
  let digits = value.replace(/\D/g, '');
  if (!value.startsWith('+') && digits.length === 10) digits = `1${digits}`;
  const phone = `+${digits}`;
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

export default function SmsOnboardingStep({ config, apiUrl, onContinue, variant = 'screen' }) {
  const asCard = variant === 'card';
  const [phone, setPhone] = useState(config.phone || '');
  const [consent, setConsent] = useState(false);
  const [categories, setCategories] = useState(() => Object.fromEntries(TEXT_CHOICES.map(([key]) => [key, false])));
  const [claim, setClaim] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pendingClaim = useRef(null);
  const mounted = useRef(true);
  const skipRequested = useRef(false);
  const normalized = normalizeSmsPhone(phone);
  const hasSelection = Object.values(categories).some(Boolean);
  const Wrapper = asCard ? 'section' : 'main';
  const Heading = asCard ? 'h2' : 'h1';

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    const promise = smsOnboardingRequest(apiUrl, '/shown', { attempt: config.attempt });
    pendingClaim.current = promise;
    promise.then((data) => {
      if (cancelled || skipRequested.current) return;
      if (!data.eligible) { onContinue(); return; }
      setClaim(data);
    }).catch(() => {
      if (!cancelled) setError("We couldn't load text preferences. You can choose Not now.");
    });
    return () => { cancelled = true; mounted.current = false; };
  }, [apiUrl, config.attempt, onContinue]);

  const skip = () => {
    if (skipRequested.current) return;
    skipRequested.current = true;
    // Leave immediately, even if the network or the save endpoint is unavailable.
    onContinue();
    void pendingClaim.current?.then((data) => data.prompt_id
      ? smsOnboardingRequest(apiUrl, '/not-now', { prompt_id: data.prompt_id })
      : undefined).catch(() => {});
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!normalized || !consent || !hasSelection || !claim || saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await smsOnboardingRequest(apiUrl, '/opt-in', {
        prompt_id: claim.prompt_id, phone: normalized, consent: true,
        ...categories,
      });
      if (mounted.current && !skipRequested.current) {
        if (!['queued', 'accepted', 'sending', 'sent', 'delivered'].includes(result.confirmation_status)) {
          toast.warning("Texts are on. We couldn't send the confirmation text.");
        }
        onContinue(result);
      }
    } catch (failure) {
      if (mounted.current) { setError(failure.message); setSaving(false); }
    }
  };

  return (
    <Wrapper className={asCard
      ? 'relative block rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 pr-14 sm:p-6 sm:pr-16'
      : 'relative flex min-h-screen items-center justify-center bg-[var(--bg-primary)] px-5 pb-10 pt-20'} data-testid={asCard ? 'today-sms-card' : 'sms-onboarding-step'}>
      <PopupCloseButton onClose={skip} label="Skip text reminders" />
      <form onSubmit={submit} className="w-full max-w-md" aria-labelledby="sms-onboarding-heading">
        <Heading id="sms-onboarding-heading" className={asCard ? 'text-xl font-semibold tracking-tight text-[var(--text-primary)]' : 'text-3xl font-semibold tracking-tight text-[var(--text-primary)]'}>
          Want text reminders?
        </Heading>
        <p className="mt-3 leading-relaxed text-[var(--text-secondary)]">
          Choose what you'd like. You can change this in Preferences.
        </p>
        <fieldset className="mt-6 space-y-3" disabled={!claim || saving}>
          <legend className="mb-3 text-sm font-medium text-[var(--text-primary)]">Text me about</legend>
          {TEXT_CHOICES.map(([key, label]) => (
            <label key={key} className="flex items-center gap-3 text-sm text-[var(--text-secondary)]">
              <input type="checkbox" name={key} checked={categories[key]}
                onChange={(event) => setCategories((current) => ({ ...current, [key]: event.target.checked }))}
                className="h-4 w-4 accent-[var(--app-action)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--app-action)]"
              />
              {label}
            </label>
          ))}
        </fieldset>
        <label htmlFor="sms-onboarding-phone" className="mt-7 block text-sm font-medium text-[var(--text-primary)]">
          Mobile number
        </label>
        <input id="sms-onboarding-phone" type="tel" inputMode="tel" autoComplete="tel"
          value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40}
          className="mt-2 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3 py-3 text-base text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--app-action)]"
        />
        <label className="mt-5 flex items-start gap-3 text-sm leading-6 text-[var(--text-secondary)]">
          <input type="checkbox" name="sms_consent" checked={consent} disabled={!claim || saving}
            onChange={(event) => setConsent(event.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--app-action)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--app-action)]"
          />
          <span>{claim?.consent_text || config.consent_text}</span>
        </label>
        {error && <p role="alert" className="mt-4 text-sm text-[var(--text-primary)]">{error}</p>}
        <button type="submit" disabled={!normalized || !consent || !hasSelection || !claim || saving} aria-busy={saving}
          className="mt-6 min-h-11 w-full rounded-full bg-app-action px-5 py-3 font-semibold text-[var(--app-on-action)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--app-action)]">
          Turn on texts
        </button>
        <button type="button" onClick={skip}
          className="mx-auto mt-4 block min-h-11 py-2 text-sm text-[var(--text-secondary)] underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--app-action)]">
          Not now
        </button>
      </form>
    </Wrapper>
  );
}
