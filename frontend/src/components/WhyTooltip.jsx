import React, { useState } from 'react';

/**
 * WhyTooltip - Small (?) icon with hover tooltip explaining the "why" behind features
 * Follows the core Upsprint principle: info is available when needed, invisible otherwise
 */
const WhyTooltip = ({ content, isDarkMode, position = 'top', size = 'sm' }) => {
  const [isVisible, setIsVisible] = useState(false);

  const sizeClasses = {
    sm: 'w-4 h-4 text-xs',
    md: 'w-5 h-5 text-sm',
    lg: 'w-6 h-6 text-base'
  };

  const positionClasses = {
    top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
    bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
    left: 'right-full top-1/2 -translate-y-1/2 mr-2',
    right: 'left-full top-1/2 -translate-y-1/2 ml-2'
  };

  const arrowClasses = {
    top: 'top-full left-1/2 -translate-x-1/2 border-l-transparent border-r-transparent border-b-transparent',
    bottom: 'bottom-full left-1/2 -translate-x-1/2 border-l-transparent border-r-transparent border-t-transparent',
    left: 'left-full top-1/2 -translate-y-1/2 border-t-transparent border-b-transparent border-r-transparent',
    right: 'right-full top-1/2 -translate-y-1/2 border-t-transparent border-b-transparent border-l-transparent'
  };

  return (
    <div 
      className="relative inline-flex"
      onMouseEnter={() => setIsVisible(true)}
      onMouseLeave={() => setIsVisible(false)}
      onFocus={() => setIsVisible(true)}
      onBlur={() => setIsVisible(false)}
    >
      {/* Question mark icon */}
      <button
        type="button"
        className={`${sizeClasses[size]} rounded-full flex items-center justify-center transition-all cursor-help ${
          isDarkMode 
            ? 'bg-[#3c4043] text-neutral-400 hover:bg-app-action/30 hover:text-app-action'
            : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-app-action/20 hover:text-app-action'
        }`}
        aria-label="Why this feature?"
        data-testid="why-tooltip-trigger"
      >
        ?
      </button>

      {/* Tooltip */}
      {isVisible && (
        <div 
          className={`absolute z-50 ${positionClasses[position]}`}
          role="tooltip"
          data-testid="why-tooltip-content"
        >
          <div className={`px-3 py-2 rounded-lg text-xs max-w-[250px] whitespace-normal shadow-lg ${
            isDarkMode 
              ? 'bg-[#292a2d] text-white border border-[#3c4043]' 
              : 'bg-[var(--ink)] text-[var(--surface)]'
          }`}>
            {content}
          </div>
          {/* Arrow */}
          <div className={`absolute w-0 h-0 border-4 ${arrowClasses[position]} ${
            isDarkMode ? 'border-t-[#292a2d]' : 'border-t-[var(--ink)]'
          }`} />
        </div>
      )}
    </div>
  );
};

// Pre-defined "Why" content for common features
export const WHY_CONTENT = {
  // Timer & Sprints
  ninetyMinutes: "Your brain operates in ~90-minute ultradian cycles. This matches your natural focus rhythm, maximizing cognitive performance without burnout.",
  fifteenMinBreak: "Recovery isn't optional. It is neuroscience. Your prefrontal cortex needs this reset to consolidate learning and restore focus capacity.",
  sixSprints: "6 sprints x 90 minutes = 9 hours of potential peak performance. Most people only achieve 2-3 hours of real focus work per day.",
  nonNegotiable: "Morning sprints (1-3) align with peak cortisol levels. Protect these for your highest-value work. Your brain is literally wired for it.",
  flexible: "Afternoon sprints (4-6) are for important but less cognitively demanding work. Energy naturally dips. Work with your biology, not against it.",
  
  // Community
  circles: "Accountability increases goal completion by 65% (ASTD study). Circles provide social proof and gentle peer pressure that drives execution.",
  circleSize: "Small groups (4-8 people) create stronger accountability than large ones. You can't hide in a crowd of 5.",
  dailyDigest: "A single morning digest (7 AM by default, you pick the time) prevents notification overload while keeping you connected. Check when you choose, not when your phone buzzes.",
  
  // Commitments
  publicCommitment: "Public commitments are 2x more likely to be completed. Your circle sees what you promise. That's a real forcing function.",
  sprintSlot: "Assigning tasks to specific sprints prevents decision fatigue. You've already decided WHEN. Now just execute.",
  
  // Progress
  streak: "Streaks create psychological investment. Breaking a streak feels worse than missing a single day. Use this to your advantage.",
  completionRate: "Tracking completion builds self-awareness. You can't improve what you don't measure.",
  
  // AI Features
  aiCoach: "AI analyzes your actual patterns. Not generic advice. It sees when YOU perform best and tailors recommendations accordingly.",
  voiceInput: "Speaking tasks reduces friction by 3x compared to typing. Lower the barrier to capture your commitments.",
};

export default WhyTooltip;
