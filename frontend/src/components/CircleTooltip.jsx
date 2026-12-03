import React, { useState } from 'react';

/**
 * CircleTooltip, wraps the user-facing word "Circle" (or "Circles") with a
 * hover/tap tooltip that explains the Circle vs Room distinction. Pattern
 * matches WhyTooltip.jsx, but keeps the underlined word inline instead of a
 * standalone (?) bubble so the explanation reads naturally in a sentence.
 *
 * The word gets a subtle dotted underline plus a small [?] marker so members
 * always know there's an explanation available. No one-time-only logic, the
 * reveal is purely hover/tap.
 *
 * Brand: Coral app-action accent for the [?] marker and underline; the
 * tooltip body stays dark ink for legibility, matching WhyTooltip.
 */
const CIRCLE_COPY =
  "A Circle is your persistent accountability group. A Room is a specific live session. Your Circle sees when you show up.";

const CircleTooltip = ({ children = "Circle", isDarkMode, position = 'top' }) => {
  const [isVisible, setIsVisible] = useState(false);

  const positionClasses = {
    top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
    bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
    left: 'right-full top-1/2 -translate-y-1/2 mr-2',
    right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  };

  const arrowClasses = {
    top: 'top-full left-1/2 -translate-x-1/2 border-l-transparent border-r-transparent border-b-transparent',
    bottom: 'bottom-full left-1/2 -translate-x-1/2 border-l-transparent border-r-transparent border-t-transparent',
    left: 'left-full top-1/2 -translate-y-1/2 border-t-transparent border-b-transparent border-r-transparent',
    right: 'right-full top-1/2 -translate-y-1/2 border-t-transparent border-b-transparent border-l-transparent',
  };

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setIsVisible(true)}
      onMouseLeave={() => setIsVisible(false)}
    >
      <button
        type="button"
        onClick={() => setIsVisible((v) => !v)}
        onFocus={() => setIsVisible(true)}
        onBlur={() => setIsVisible(false)}
        className="inline-flex items-center gap-0.5 cursor-help border-b border-dotted border-app-action/60 hover:border-app-action transition-colors leading-tight"
        aria-label="What is a Circle?"
        data-testid="circle-tooltip-trigger"
      >
        {children}
        <span className="text-app-action text-[0.7em] font-semibold align-super">?</span>
      </button>

      {isVisible && (
        <span
          className={`absolute z-50 ${positionClasses[position]}`}
          role="tooltip"
          data-testid="circle-tooltip-content"
        >
          <span
            className={`block px-3 py-2 rounded-lg text-xs max-w-[250px] whitespace-normal text-left font-normal shadow-lg ${
              isDarkMode ? 'bg-[#292a2d] text-white border border-[#3c4043]' : 'bg-[var(--ink)] text-white'
            }`}
          >
            {CIRCLE_COPY}
          </span>
          <span
            className={`absolute w-0 h-0 border-4 ${arrowClasses[position]} ${
              isDarkMode ? 'border-t-[#292a2d]' : 'border-t-[var(--ink)]'
            }`}
          />
        </span>
      )}
    </span>
  );
};

export default CircleTooltip;
