import { useRef } from 'react';
import { X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';

const SWIPE_CLOSE_PX = 80;

/**
 * Side sheet over Today. Slides in from the right on desktop and up from the
 * bottom on phones. It's a labelled modal dialog: focus stays inside, Escape
 * closes it, and a swipe (down on phones, right on desktop) closes it too.
 * Today stays mounted underneath the whole time.
 */
export default function SideSheet({ open, onClose, title, description, children, testId = 'side-sheet', wide = false, style }) {
  const touch = useRef(null);
  const openingElement = useRef(null);
  const restoreFocus = (event) => {
    event.preventDefault();
    requestAnimationFrame(() => {
      if (openingElement.current?.isConnected) {
        openingElement.current.focus({ preventScroll: true });
        return;
      }
      const accountMenuTrigger = Array.from(document.querySelectorAll(
        'button[aria-label="Account menu"], button[aria-label="More navigation and account"], [data-testid="mobile-more-btn"]'
      )).find((candidate) => {
        const style = window.getComputedStyle(candidate);
        return candidate.isConnected && !candidate.disabled
          && style.display !== 'none' && style.visibility !== 'hidden';
      });
      if (accountMenuTrigger) {
        accountMenuTrigger.focus({ preventScroll: true });
        return;
      }
      const main = document.querySelector('main');
      if (main) {
        if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
        main.focus({ preventScroll: true });
      }
    });
  };
  const onTouchStart = (event) => {
    const point = event.touches?.[0];
    if (point) touch.current = { x: point.clientX, y: point.clientY };
  };
  const onTouchEnd = (event) => {
    const start = touch.current;
    touch.current = null;
    const point = event.changedTouches?.[0];
    if (!start || !point) return;
    const dx = point.clientX - start.x;
    const dy = point.clientY - start.y;
    const phone = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 639px)').matches;
    if (phone ? dy > SWIPE_CLOSE_PX && Math.abs(dy) > Math.abs(dx) : dx > SWIPE_CLOSE_PX && Math.abs(dx) > Math.abs(dy)) onClose();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/30" data-testid={`${testId}-overlay`} />
        <Dialog.Content
          aria-modal="true"
          data-testid={testId}
          style={style}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onOpenAutoFocus={() => { openingElement.current = document.activeElement === document.body ? null : document.activeElement; }}
          onCloseAutoFocus={restoreFocus}
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={`theme-app-warm fixed inset-x-0 bottom-0 z-[91] flex max-h-[88dvh] flex-col overflow-hidden rounded-t-2xl border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] shadow-sheet outline-none motion-safe:animate-[sheet-up_240ms_ease-out] sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none ${wide ? 'sm:w-[min(52rem,100vw)]' : 'sm:w-[min(30rem,100vw)]'} sm:rounded-none sm:rounded-l-2xl sm:motion-safe:animate-[sheet-left_240ms_ease-out]`}
        >
          <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-[var(--border-light)] sm:hidden" aria-hidden="true" />
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-light)] px-6 py-3">
            <Dialog.Title className="font-heading text-xl font-semibold leading-7">{title}</Dialog.Title>
            <Dialog.Close
              className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-action"
              aria-label={`Close ${title}`}
              data-testid={`${testId}-close`}
            >
              <X size={20} strokeWidth={1.5} aria-hidden="true" />
            </Dialog.Close>
          </div>
          {description && <Dialog.Description className="px-6 pt-3 text-sm text-[var(--text-secondary)]">{description}</Dialog.Description>}
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 py-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
