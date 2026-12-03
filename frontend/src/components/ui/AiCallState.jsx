import React from 'react';

/**
 * Shared AI-call state UI, pairs with hooks/useAiCall.js. Used by the Coach
 * tab and Sprint Plans; available to every other AI surface.
 *
 *  - <AiLoadingState>: spinner + progressive messages that advance with
 *    elapsed seconds; after the timeout (slow=true) it says so honestly and
 *    offers [Try again] instead of spinning forever.
 *  - <AiErrorState>: plain error + [Try again]; renders `lastGood` children
 *    below so the user keeps their last known-good content.
 *  - <AiSkeleton>: simple block skeleton for initial loads.
 */

export function AiLoadingState({ elapsed = 0, slow = false, messages, onRetry, testId = 'ai-loading' }) {
  const msgs = messages && messages.length
    ? messages
    : ['Thinking…', 'Reading your rhythm and commitments…', 'Almost there…'];
  const idx = Math.min(Math.floor(elapsed / 5), msgs.length - 1);
  return (
    <div className="flex flex-col items-center justify-center text-center py-10" data-testid={testId}>
      <div className="w-10 h-10 border-[3px] border-app-action border-t-transparent rounded-full animate-spin" />
      <p className="mt-4 text-sm font-medium text-[var(--ink)]">{msgs[idx]}</p>
      {slow && (
        <div className="mt-3">
          <p className="text-xs text-[var(--text-light)]">
            This is taking longer than it should.
          </p>
          {onRetry && (
            <button
              onClick={onRetry}
              data-testid={`${testId}-retry`}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-app-action px-4 py-1.5 text-xs font-semibold text-app-action hover:bg-[var(--section-tint)] transition-colors"
            >
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function AiErrorState({ error, onRetry, children, testId = 'ai-error' }) {
  return (
    <div data-testid={testId}>
      <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 text-center">
        <p className="text-sm text-[var(--ink)]">{error || "That didn't work."}</p>
        {onRetry && (
          <button
            onClick={onRetry}
            data-testid={`${testId}-retry`}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-app-action px-5 py-2 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
          >
            Try again
          </button>
        )}
      </div>
      {children && (
        <div className="mt-4">
          <p className="mb-2 text-[10px] font-bold tracking-[0.18em] uppercase text-[var(--text-light)]">
            Last known good
          </p>
          {children}
        </div>
      )}
    </div>
  );
}

export function AiSkeleton({ rows = 3, testId = 'ai-skeleton' }) {
  return (
    <div className="space-y-3 animate-pulse" data-testid={testId}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="rounded-2xl bg-[var(--section-tint)] border border-[var(--border-light)] h-20" />
      ))}
    </div>
  );
}
