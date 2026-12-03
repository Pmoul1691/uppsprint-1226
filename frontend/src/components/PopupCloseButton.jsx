import React from 'react';
import { cn } from '@/lib/utils';

/** Dismisses a popup without submitting its form or clicking its backdrop. */
export default function PopupCloseButton({ onClose, label = 'Close popup', className = '', ...props }) {
  return (
    <button
      {...props}
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
      className={cn('absolute right-3 top-3 z-10 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]', className)}
    >
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    </button>
  );
}
