import React from 'react';

/* Load-more pager, extracted from RelationshipManagementPage (Phase 3). */
const LoadMoreButton = ({ loaded, batchSize, hasMore, onClick, busy, isDarkMode, position = "bottom" }) => {
  const disabled = !hasMore || busy;
  const cls = position === "top"
    ? `inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition disabled:opacity-40 ${
        "bg-[var(--app-action-dim)] text-[var(--app-action)] hover:bg-[var(--app-action-dim)] border border-[var(--app-action)]"
      }`
    : `w-full py-3 rounded-xl text-sm font-semibold transition disabled:opacity-40 ${
        "bg-[var(--app-action-dim)] text-[var(--app-action)] hover:bg-[var(--app-action-dim)] border border-[var(--app-action)]"
      }`;
  const label = !hasMore
    ? "✓ All due contacts loaded"
    : busy
      ? "Loading…"
      : position === "top"
        ? `+${batchSize || 0} more`
        : `Load next ${batchSize || 0} contacts (batch ${loaded + 1})`;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cls}
      data-testid={`rm-load-more-${position}`}
    >
      {label}
    </button>
  );
};


export default LoadMoreButton;
