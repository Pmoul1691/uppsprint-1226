import React, { useState } from 'react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const SprintProgramEnrollModal = ({ isOpen, onClose, onEnroll, isDarkMode }) => {
  const [sprintDuration, setSprintDuration] = useState(75);
  const [breakDuration, setBreakDuration] = useState(15);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const sprintOptions = [
    { value: 20, label: '20 min', desc: 'Quick focus' },
    { value: 45, label: '45 min', desc: 'Half sprint' },
    { value: 60, label: '60 min', desc: 'One hour' },
    { value: 75, label: '75 min', desc: 'Recommended', recommended: true },
    { value: 90, label: '90 min', desc: 'Extended' },
  ];

  const breakOptions = [
    { value: 10, label: '10 min', desc: 'Quick reset' },
    { value: 15, label: '15 min', desc: 'Recommended', recommended: true },
    { value: 20, label: '20 min', desc: 'Full recovery' },
  ];

  const weeklyPlan = [
    { week: 1, sprints: 1, focus: 'Build the habit' },
    { week: 2, sprints: 2, focus: 'Morning + Afternoon' },
    { week: 3, sprints: 3, focus: 'Half-day coverage' },
    { week: 4, sprints: 4, focus: 'Core work hours' },
    { week: 5, sprints: 5, focus: 'Near full capacity' },
    { week: 6, sprints: 6, focus: 'Full Ultradian Method©' },
  ];

  const handleEnroll = async () => {
    setIsSubmitting(true);
    const result = await onEnroll({
      preferred_sprint_duration: sprintDuration,
      preferred_break_duration: breakDuration,
    });
    setIsSubmitting(false);
    if (result.success) {
      // Show success feedback
      if (result.data?.calendar_events_created) {
        alert('🎉 You\'re enrolled! Week 1 sprint events have been added to your Google Calendar.');
      } else {
        alert('🎉 You\'re enrolled in the 6-Week Sprint Program! Connect Google Calendar to auto-schedule your sprints.');
      }
      onClose();
    } else {
      alert(result.error || 'Enrollment failed. Please try again.');
    }
  };

  // Theme
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  const cardBg = isDarkMode ? 'bg-neutral-800/50' : 'bg-[var(--section-tint)]';

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="6-Week Sprint Integration Program"
      description="Build your focus habit progressively."
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      className={`${bgColor} rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl`}
    >
          {/* Header */}
          <div className="border-b border-[var(--border-light)] p-6 dark:border-neutral-800">
            <div className="flex items-center justify-between">
              <div>
                <h2 className={`text-2xl font-semibold ${textPrimary}`}>
                  6-Week Sprint Integration Program
                </h2>
                <p className={`${textSecondary} mt-1`}>
                  Build your focus habit progressively
                </p>
              </div>
              <button
                onClick={onClose}
                aria-label="Close Sprint program enrollment"
                className={`rounded-lg p-2 hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 ${textSecondary}`}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Content */}
          <div className="p-6 space-y-6">
            {/* Key Message */}
            <div className={`bg-gradient-to-r from-app-action/10 to-[var(--section-tint)] rounded-xl p-4 border border-app-action/20`}>
              <p className={`text-center text-lg font-semibold ${textPrimary}`}>
                Add <span className="text-app-action">one sprint per week</span> until you reach 6
              </p>
              <p className={`text-center text-sm ${textSecondary} mt-1`}>
                  Start small, build momentum, master the Ultradian Method©
              </p>
            </div>
            
            {/* Weekly Plan Overview */}
            <div>
              <h3 className={`text-sm font-semibold ${textPrimary} mb-3`}>Your 6-Week Journey</h3>
              <div className="grid grid-cols-6 gap-2">
                {weeklyPlan.map((week, index) => (
                  <div 
                    key={week.week}
                    className={`${cardBg} rounded-lg p-3 text-center border ${borderColor} relative`}
                  >
                    {index > 0 && (
                      <div className="absolute -left-2 top-1/2 -translate-y-1/2 text-app-action font-bold text-xs">+1</div>
                    )}
                    <p className={`mb-1 text-xs ${textSecondary}`}>Week {week.week}</p>
                    <p className="text-2xl font-bold text-app-action">{week.sprints}</p>
                    <p className={`mt-1 text-[9px] leading-tight ${textSecondary}`}>{week.focus}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Sprint Duration Selection */}
            <div>
              <h3 className={`text-sm font-semibold ${textPrimary} mb-3`}>Choose Your Sprint Duration</h3>
              <div className="grid grid-cols-5 gap-2">
                {sprintOptions.map((option) => (
                  <button
                    key={option.value}
                    onClick={() => setSprintDuration(option.value)}
                    className={`p-3 rounded-xl text-center transition-all ${
                      sprintDuration === option.value
                        ? 'bg-app-action text-[var(--app-on-action)] shadow-lg shadow-app-action/30'
                        : `${cardBg} ${textSecondary} border ${borderColor} hover:border-app-action`
                    }`}
                  >
                    <p className="text-lg font-bold">{option.label}</p>
                    <p className="text-[10px] mt-1 opacity-80">{option.desc}</p>
                    {option.recommended && sprintDuration !== option.value && (
                      <span className="text-[9px] text-app-action font-medium">★</span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Break Duration Selection */}
            <div>
              <h3 className={`text-sm font-semibold ${textPrimary} mb-3`}>Choose Your Break Duration</h3>
              <div className="grid grid-cols-3 gap-2">
                {breakOptions.map((option) => (
                  <button
                    key={option.value}
                    onClick={() => setBreakDuration(option.value)}
                    className={`p-3 rounded-xl text-center transition-all ${
                      breakDuration === option.value
                        ? 'bg-status-success text-white shadow-lg shadow-status-success/30'
                        : `${cardBg} ${textSecondary} border ${borderColor} hover:border-status-success`
                    }`}
                  >
                    <p className="text-lg font-bold">{option.label}</p>
                    <p className="text-[10px] mt-1 opacity-80">{option.desc}</p>
                    {option.recommended && breakDuration !== option.value && (
                      <span className="text-[9px] text-[var(--status-success)] font-medium">★</span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Summary */}
            <div className={`${cardBg} rounded-xl p-4 border ${borderColor}`}>
              <p className={`text-sm font-medium ${textPrimary} mb-3`}>Your Sprint Cycle</p>
              <div className="flex items-center justify-center gap-4">
                <div className="text-center">
                  <p className="text-3xl font-bold text-app-action">{sprintDuration}</p>
                  <p className={`text-xs ${textSecondary}`}>min focus</p>
                </div>
                <span className={`text-2xl ${textSecondary}`}>+</span>
                <div className="text-center">
                  <p className="text-3xl font-bold text-[var(--status-success)]">{breakDuration}</p>
                  <p className={`text-xs ${textSecondary}`}>min break</p>
                </div>
                <span className={`text-2xl ${textSecondary}`}>=</span>
                <div className="text-center">
                  <p className={`text-3xl font-bold ${textPrimary}`}>{sprintDuration + breakDuration}</p>
                  <p className={`text-xs ${textSecondary}`}>min total</p>
                </div>
              </div>
            </div>

            {/* What to Expect */}
            <div className={`bg-app-action/10 rounded-xl p-4 border border-app-action/25`}>
              <h4 className="text-sm font-semibold text-app-action mb-2">What to Expect</h4>
              <ul className="text-xs text-app-action space-y-1">
                <li>• Week 1: Start with just 1 Sprint per day to build the habit</li>
                <li>• Each week adds one more Sprint to your daily target</li>
                <li>• Flexible recovery - miss a day? Pick up where you left off</li>
                <li>• By Week 6, you'll be doing 6 Sprints (7.5+ hours of deep work!)</li>
              </ul>
            </div>
          </div>

          {/* Footer */}
          <div className={`p-6 border-t ${borderColor} flex gap-3`}>
            <button
              onClick={onClose}
              className={`flex-1 py-3 rounded-xl font-medium ${cardBg} ${textSecondary} border ${borderColor} hover:border-app-action transition-colors`}
            >
              Maybe Later
            </button>
            <button
              onClick={handleEnroll}
              disabled={isSubmitting}
              className="flex-1 py-3 rounded-xl font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-app-action/30"
            >
              {isSubmitting ? 'Enrolling...' : 'Start My 6-Week Journey'}
            </button>
          </div>
    </AccessibleDialog>
  );
};

export default SprintProgramEnrollModal;
