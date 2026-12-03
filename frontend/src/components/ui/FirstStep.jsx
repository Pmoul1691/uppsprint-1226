import React from 'react';

/**
 * <FirstStep>, system-wide "First Step" pattern (BJ-Fogg-style activation-
 * energy reducer). Extracted from the Coach Suggestion card so every surface
 * that faces the user with a big or ambiguous action can hand them a specific
 * micro-action instead.
 *
 * Renders a mist (section-tint) card with a coral "FIRST STEP" eyebrow.
 * Children are the micro-action copy. Optional onClick makes the whole card
 * clickable (e.g. "name today's one thing" opening the Add Commitment modal).
 */
const FirstStep = ({ children, onClick, className = '', 'data-testid': testId = 'first-step' }) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      onClick={onClick}
      data-testid={testId}
      className={`flex items-start gap-2.5 rounded-xl bg-[var(--section-tint)] px-3.5 py-3 text-left w-full ${
        onClick ? 'hover:bg-theme-section-tint/70 transition-colors cursor-pointer' : ''
      } ${className}`}
    >
      <span className="mt-0.5 font-sans text-[10px] font-bold tracking-[0.15em] uppercase text-app-action whitespace-nowrap">
        First step
      </span>
      <span className="font-sans text-sm text-theme-ink/80 leading-snug">{children}</span>
    </Tag>
  );
};

export default FirstStep;
