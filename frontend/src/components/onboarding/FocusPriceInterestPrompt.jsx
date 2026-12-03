import { useEffect, useRef, useState } from 'react';
import PopupCloseButton from '@/components/PopupCloseButton';

export default function FocusPriceInterestPrompt({ onAnswer, onDismiss, variant = 'modal' }) {
  const asCard = variant === 'card';
  const yesButton = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // A Today card never takes focus away from the member's work.
    if (asCard) return undefined;
    const previous = document.activeElement;
    yesButton.current?.focus();
    return () => {
      if (previous?.isConnected && typeof previous.focus === 'function') {
        previous.focus({ preventScroll: true });
        return;
      }
      const main = document.querySelector('main');
      if (main) {
        if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
        main.focus({ preventScroll: true });
      }
    };
  }, [asCard]);

  const answer = async (value) => {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await onAnswer(value);
    } catch {
      setError("We couldn't save your answer. Please try again.");
      setSaving(false);
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (onDismiss) onDismiss();
      else answer('not_now');
    }
    if (event.key === 'Tab' && !asCard) {
      const buttons = Array.from(event.currentTarget.querySelectorAll('button:not(:disabled)'));
      if (!buttons.length) return;
      if (event.shiftKey && document.activeElement === buttons[0]) {
        event.preventDefault();
        buttons[buttons.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) {
        event.preventDefault();
        buttons[0].focus();
      }
    }
  };

  return (
    <div className={asCard ? '' : 'fixed inset-0 z-[120] flex items-center justify-center bg-black/55 px-4 py-6'} onKeyDown={onKeyDown} data-testid={asCard ? 'today-price-card' : undefined}>
      <div
        role={asCard ? 'region' : 'dialog'}
        aria-modal={asCard ? undefined : 'true'}
        aria-labelledby="focus-interest-title"
        aria-describedby="focus-interest-description"
        className={asCard
          ? 'relative w-full rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 pr-14 text-[var(--ink)] sm:p-6 sm:pr-16'
          : 'relative w-full max-w-md rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6 pr-16 text-[var(--ink)] shadow-2xl sm:p-8 sm:pr-16'}
      >
        <PopupCloseButton onClose={onDismiss || (() => answer('not_now'))} label="Close price question" />
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-app-action">One quick question</p>
        <h2 id="focus-interest-title" className={asCard ? 'text-lg font-semibold leading-snug sm:text-xl' : 'text-2xl font-semibold leading-snug'}>
          Just out of curiosity... Would you pay $0.95 per day to reclaim your ability to focus on a daily basis?
        </h2>
        <p id="focus-interest-description" className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">
          This is just a question. Your answer won't change your plan or start a payment.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button ref={yesButton} type="button" disabled={saving} onClick={() => answer('yes')}
            className="rounded-xl bg-[var(--accent)] px-5 py-3 font-semibold text-white hover:opacity-90 disabled:opacity-50">
            Yes, I would
          </button>
          <button type="button" disabled={saving} onClick={() => answer('no')}
            className="rounded-xl border border-[var(--border-light)] px-5 py-3 font-semibold hover:bg-[var(--section-tint)] disabled:opacity-50">
            No, I wouldn't
          </button>
        </div>
        <button type="button" disabled={saving} onClick={() => answer('not_now')}
          className="mt-4 text-sm text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--ink)] disabled:opacity-50">
          Skip this question
        </button>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      </div>
    </div>
  );
}