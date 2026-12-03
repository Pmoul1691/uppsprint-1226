// Method-explainer pop-up (spec: "Method explainer pop-up (first run)").
//
// Shows the verbatim METHOD_EXPLAINER copy once on first run, at the start of
// onboarding, and is re-openable from the About page. Static copy only, imported
// from data/methodExplainer.js so a single source drives both the UI and the
// snapshot test. The tagline renders on its own line, larger, as the close.
//
// Controlled component: render only when `isOpen`, call `onClose` to dismiss.

import React from 'react';
import { METHOD_EXPLAINER } from '../../data/methodExplainer';
import PopupCloseButton from '../PopupCloseButton';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const MethodExplainerModal = ({ isOpen, onClose, isDarkMode = false, ctaLabel = 'Continue' }) => {
  if (!isOpen) return null;

  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-300' : 'text-[var(--text-secondary)]';

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose?.(); }}
      title={METHOD_EXPLAINER.title}
      description={METHOD_EXPLAINER.tagline}
      overlayClassName="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      className={`relative w-full max-w-xl ${bgColor} rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-2rem)]`}
      overlayTestId="method-explainer-modal"
      style={{ fontFamily: 'Roboto, sans-serif' }}
    >
          <PopupCloseButton onClose={onClose} label="Close Method explanation" />
          <div className="p-8 sm:p-10 overflow-y-auto">
            <div aria-hidden="true" className="h-12 w-12 mb-7 rounded-full bg-app-action/15 ring-1 ring-app-action/30" />

            <h2 className={`text-2xl sm:text-3xl font-semibold leading-tight ${textPrimary}`} data-testid="method-explainer-title">
              {METHOD_EXPLAINER.title}
            </h2>

            <div className="mt-6 space-y-5">
              {METHOD_EXPLAINER.paragraphs.map((para, idx) => (
                <p
                  key={idx}
                  className={`text-base leading-[1.7] ${textSecondary}`}
                  data-testid={`method-explainer-para-${idx}`}
                >
                  {para}
                </p>
              ))}
            </div>

            {/* The tagline is the close: its own line, larger. */}
            <p
              className={`mt-8 text-2xl sm:text-3xl font-semibold tracking-tight ${textPrimary}`}
              data-testid="method-explainer-tagline"
            >
              {METHOD_EXPLAINER.tagline}
            </p>

            <button
              onClick={onClose}
              className="mt-9 w-full sm:w-auto px-8 py-4 rounded-full bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)] font-medium text-base transition shadow-[0_1px_2px_0_rgba(60,64,67,0.08),0_1px_3px_1px_rgba(60,64,67,0.06)]"
              data-testid="method-explainer-close"
            >
              {ctaLabel}
            </button>
          </div>
    </AccessibleDialog>
  );
};

export default MethodExplainerModal;
