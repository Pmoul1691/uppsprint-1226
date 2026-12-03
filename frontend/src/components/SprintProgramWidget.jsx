import React from 'react';
import { motion } from 'framer-motion';
import { useSprintProgram } from '../context/SprintProgramContext';

const SprintProgramWidget = ({ isDarkMode, onEnrollClick }) => {
  const {
    programStatus,
    isEnrolled,
    currentWeek,
    sprintsTargetToday,
    sprintsCompletedToday,
    preferredDuration,
  } = useSprintProgram();

  // Theme
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-600';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';

  // If not enrolled, show enrollment prompt
  if (!isEnrolled) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className={`${cardBg} rounded-2xl p-6 border ${borderColor} shadow-sm`}
      >
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-app-action to-app-action-hover flex items-center justify-center flex-shrink-0">
            <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <div className="flex-1">
            <h3 className={`font-semibold ${textPrimary} mb-1`}>6-Week Sprint Integration Program</h3>
            <p className={`text-sm ${textSecondary} mb-2`}>
              <span className="font-medium text-app-action">Add one sprint per week</span> until you master 6 daily sprints.
            </p>
            <p className={`text-xs ${textSecondary} mb-3`}>
              Week 1: 1 sprint → Week 2: 2 sprints → ... → Week 6: 6 sprints
            </p>
            <button
              onClick={onEnrollClick}
              className="px-4 py-2 bg-app-action text-[var(--app-on-action)] rounded-lg text-sm font-medium hover:bg-app-action-hover transition-colors shadow-lg shadow-app-action/20"
            >
              Start Your Journey
            </button>
          </div>
        </div>
      </motion.div>
    );
  }

  // Calculate progress
  const todayProgress = Math.min(100, (sprintsCompletedToday / sprintsTargetToday) * 100);
  const weekProgress = programStatus?.week_progress?.[`week_${currentWeek}`] || {};
  const daysCompleted = weekProgress.days_completed || 0;
  const isGoalMet = sprintsCompletedToday >= sprintsTargetToday;

  // Program completed state
  if (programStatus?.program_completed) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className={`${cardBg} rounded-2xl p-6 border-2 border-[#0F9D58] shadow-sm bg-gradient-to-br from-green-50 to-white dark:from-green-900/20 dark:to-neutral-900`}
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 rounded-full bg-[#0F9D58] flex items-center justify-center">
            <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <h3 className={`font-semibold ${textPrimary}`}>Program Complete! 🎉</h3>
            <p className={`text-sm ${textSecondary}`}>You've mastered the Ultradian Method©</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4 text-center">
          <div>
            <p className="text-2xl font-bold text-[#0F9D58]">{programStatus.total_sprints_completed}</p>
            <p className={`text-xs ${textSecondary}`}>Total Sprints</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-app-action">{programStatus.longest_streak_days}</p>
            <p className={`text-xs ${textSecondary}`}>Best Streak</p>
          </div>
          <div>
            <p className="text-2xl font-bold text-app-action">6</p>
            <p className={`text-xs ${textSecondary}`}>Weeks Done</p>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`${cardBg} rounded-2xl p-6 border ${borderColor} shadow-sm`}
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className={`font-semibold ${textPrimary}`}>Week {currentWeek} of 6</h3>
          <p className={`text-sm ${textSecondary}`}>
            {sprintsTargetToday} sprint{sprintsTargetToday > 1 ? 's' : ''}/day target
          </p>
        </div>
        <div className={`px-3 py-1 rounded-full text-xs font-medium ${
          isGoalMet 
            ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
            : 'bg-app-action/10 text-app-action'
        }`}>
          {isGoalMet ? '✓ Goal Met' : `${sprintsTargetToday - sprintsCompletedToday} to go`}
        </div>
      </div>

      {/* Today's Progress */}
      <div className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <span className={`text-xs ${textSecondary}`}>Today's Progress</span>
          <span className={`text-xs font-medium ${textPrimary}`}>
            {sprintsCompletedToday}/{sprintsTargetToday} sprints
          </span>
        </div>
        <div className="h-3 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${todayProgress}%` }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
            className={`h-full rounded-full ${isGoalMet ? 'bg-[var(--status-success)]' : 'bg-app-action'}`}
          />
        </div>
      </div>

      {/* Week Progress */}
      <div className="grid grid-cols-6 gap-1 mb-4">
        {[1, 2, 3, 4, 5, 6].map((week) => {
          const isCurrentWeek = week === currentWeek;
          const isPastWeek = week < currentWeek;
          const weekData = programStatus?.week_progress?.[`week_${week}`] || {};
          
          return (
            <div
              key={week}
              className={`rounded-lg p-2 text-center transition-all ${
                isCurrentWeek
                  ? 'bg-app-action text-[var(--app-on-action)]'
                  : isPastWeek
                  ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-400'
              }`}
            >
              <p className="text-[10px] font-medium">W{week}</p>
              <p className="text-sm font-bold">{week}</p>
              {isPastWeek && (
                <svg className="w-3 h-3 mx-auto mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                </svg>
              )}
            </div>
          );
        })}
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-3 gap-4 pt-4 border-t border-neutral-100 dark:border-neutral-800">
        <div className="text-center">
          <p className={`text-lg font-bold ${textPrimary}`}>{programStatus?.total_sprints_completed || 0}</p>
          <p className={`text-[10px] ${textSecondary}`}>Total Sprints</p>
        </div>
        <div className="text-center">
          <p className={`text-lg font-bold ${textPrimary}`}>{programStatus?.current_streak_days || 0}</p>
          <p className={`text-[10px] ${textSecondary}`}>Day Streak</p>
        </div>
        <div className="text-center">
          <p className={`text-lg font-bold ${textPrimary}`}>{daysCompleted}/7</p>
          <p className={`text-[10px] ${textSecondary}`}>Week Days</p>
        </div>
      </div>

      {/* Gentle suggestion */}
      {!isGoalMet && sprintsCompletedToday > 0 && (
        <div className="mt-4 p-3 bg-app-action/10 rounded-lg border border-app-action/20">
          <p className="text-xs text-app-action">
            💪 Great progress! Just {sprintsTargetToday - sprintsCompletedToday} more sprint{sprintsTargetToday - sprintsCompletedToday > 1 ? 's' : ''} to hit your Week {currentWeek} goal.
          </p>
        </div>
      )}
    </motion.div>
  );
};

export default SprintProgramWidget;
