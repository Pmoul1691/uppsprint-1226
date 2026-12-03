import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const SprintSuggestionToast = ({ suggestion, isVisible, onDismiss, onStartNextSprint, isDarkMode }) => {
  // Auto-dismiss after 10 seconds
  useEffect(() => {
    if (isVisible && suggestion) {
      const timer = setTimeout(() => {
        onDismiss();
      }, 10000);
      return () => clearTimeout(timer);
    }
  }, [isVisible, suggestion, onDismiss]);

  if (!suggestion) return null;

  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-700' : 'border-[var(--border-light)]';

  // Determine icon and color based on suggestion type
  const getIconAndColor = () => {
    switch (suggestion.suggestion_type) {
      case 'goal_complete':
        return { icon: '🎉', color: 'border-app-action', bg: 'bg-app-action/10' };
      case 'exceeding_goal':
        return { icon: '💪', color: 'border-app-action', bg: 'bg-app-action/10' };
      case 'program_complete':
        return { icon: '🏆', color: 'border-app-action', bg: 'bg-gradient-to-r from-app-action/10 to-[var(--section-tint)]' };
      case 'encouragement':
      default:
        return { icon: '✨', color: 'border-app-action', bg: 'bg-app-action/10' };
    }
  };

  const { icon, color, bg } = getIconAndColor();

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 0, y: 50, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.95 }}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 max-w-md w-full mx-4"
        >
          <div className={`${bgColor} ${bg} rounded-2xl shadow-2xl border-2 ${color} overflow-hidden`}>
            {/* Main content */}
            <div className="p-4">
              <div className="flex items-start gap-3">
                <span className="text-2xl">{icon}</span>
                <div className="flex-1">
                  <p className={`font-medium ${textPrimary}`}>{suggestion.message}</p>
                  
                  {/* Stats */}
                  <div className="flex items-center gap-4 mt-2">
                    <span className={`text-xs ${textSecondary}`}>
                      Week {suggestion.week_number}
                    </span>
                    <span className={`text-xs ${textSecondary}`}>
                      {suggestion.sprints_completed_today}/{suggestion.sprints_target_today} sprints today
                    </span>
                    {suggestion.current_streak > 0 && (
                      <span className="text-xs text-app-action">
                        🔥 {suggestion.current_streak} day streak
                      </span>
                    )}
                  </div>
                </div>
                
                {/* Close button */}
                <button
                  onClick={onDismiss}
                  className={`p-1 rounded-lg hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 ${textSecondary}`}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Action buttons */}
            {suggestion.show_next_sprint_prompt && (
              <div className={`px-4 pb-4 flex gap-2`}>
                <button
                  onClick={onDismiss}
                  className={`flex-1 py-2 px-4 rounded-xl text-sm font-medium ${textSecondary} hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 transition-colors`}
                >
                  Take a Break
                </button>
                <button
                  onClick={() => {
                    onStartNextSprint?.();
                    onDismiss();
                  }}
                  className="flex-1 py-2 px-4 rounded-xl text-sm font-medium bg-app-action text-[var(--app-on-action)] hover:opacity-90 transition-opacity shadow-lg shadow-app-action/20"
                >
                  Start Next Sprint →
                </button>
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default SprintSuggestionToast;
