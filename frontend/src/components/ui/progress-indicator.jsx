// /app/frontend/src/components/ui/progress-indicator.jsx
/**
 * Progress Indicator Components for Upsprint
 * Shows daily sprint progress and other metrics
 */

import React from 'react';
import { motion } from 'framer-motion';

// Daily Sprint Progress Ring
export const DailySprintProgress = ({ 
  completed = 0, 
  total = 6, 
  isDarkMode = true,
  size = 'md',
  showLabel = true 
}) => {
  const progress = Math.min(100, (completed / total) * 100);
  
  const sizeConfig = {
    sm: { width: 48, stroke: 4, fontSize: 'text-sm' },
    md: { width: 64, stroke: 5, fontSize: 'text-base' },
    lg: { width: 80, stroke: 6, fontSize: 'text-lg' },
    xl: { width: 100, stroke: 7, fontSize: 'text-xl' }
  };
  
  const config = sizeConfig[size];
  const radius = (config.width - config.stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progress / 100) * circumference;
  
  // Color based on progress
  const getColor = () => {
    if (progress >= 100) return '#0F9D58'; // Complete
    if (progress >= 66) return 'var(--app-action)';  // Good
    if (progress >= 33) return 'var(--status-warning)';  // Moderate
    return isDarkMode ? '#5F6368' : 'var(--border-light)'; // Just starting
  };
  
  return (
    <div className="flex items-center gap-3">
      <div className="relative" style={{ width: config.width, height: config.width }}>
        {/* Background circle */}
        <svg className="transform -rotate-90" width={config.width} height={config.width}>
          <circle
            cx={config.width / 2}
            cy={config.width / 2}
            r={radius}
            fill="none"
            stroke={isDarkMode ? '#292a2d' : 'var(--border-light)'}
            strokeWidth={config.stroke}
          />
          <motion.circle
            cx={config.width / 2}
            cy={config.width / 2}
            r={radius}
            fill="none"
            stroke={getColor()}
            strokeWidth={config.stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset }}
            transition={{ duration: 0.8, ease: "easeOut" }}
          />
        </svg>
        
        {/* Center text */}
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={`font-bold ${config.fontSize} ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
            {completed}/{total}
          </span>
        </div>
      </div>
      
      {showLabel && (
        <div>
          <p className={`font-medium ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
            {completed === total ? 'All done!' : `${completed} of ${total}`}
          </p>
          <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
            sprints today
          </p>
        </div>
      )}
    </div>
  );
};

// Linear Progress Bar
export const ProgressBar = ({
  value = 0,
  max = 100,
  label,
  showPercentage = true,
  color = 'var(--app-action)',
  isDarkMode = true,
  size = 'md'
}) => {
  const percentage = Math.min(100, (value / max) * 100);
  
  const heightConfig = {
    sm: 'h-1.5',
    md: 'h-2',
    lg: 'h-3'
  };
  
  return (
    <div className="w-full">
      {(label || showPercentage) && (
        <div className="flex justify-between items-center mb-1.5">
          {label && (
            <span className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
              {label}
            </span>
          )}
          {showPercentage && (
            <span className={`text-sm font-medium ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
              {Math.round(percentage)}%
            </span>
          )}
        </div>
      )}
      <div className={`w-full ${heightConfig[size]} rounded-full overflow-hidden ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--border-light)]'}`}>
        <motion.div
          className="h-full rounded-full"
          style={{ backgroundColor: color }}
          initial={{ width: 0 }}
          animate={{ width: `${percentage}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>
    </div>
  );
};

// Step Progress (for multi-step flows)
export const StepProgress = ({
  currentStep = 1,
  totalSteps = 5,
  labels = [],
  isDarkMode = true
}) => {
  return (
    <div className="w-full">
      <div className="flex items-center justify-between">
        {Array.from({ length: totalSteps }).map((_, idx) => {
          const isComplete = idx < currentStep;
          const isCurrent = idx === currentStep - 1;
          
          return (
            <React.Fragment key={idx}>
              {/* Step circle */}
              <div className="flex flex-col items-center">
                <motion.div
                  initial={false}
                  animate={{
                    backgroundColor: isComplete || isCurrent 
                      ? 'var(--app-action)'
                      : (isDarkMode ? '#292a2d' : 'var(--border-light)'),
                    scale: isCurrent ? 1.1 : 1
                  }}
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                    isComplete || isCurrent ? 'text-white' : (isDarkMode ? 'text-neutral-500' : 'text-[var(--text-light)]')
                  }`}
                >
                  {isComplete ? '✓' : idx + 1}
                </motion.div>
                {labels[idx] && (
                  <span className={`text-xs mt-1 ${
                    isCurrent 
                      ? 'text-app-action font-medium'
                      : (isDarkMode ? 'text-neutral-500' : 'text-[var(--text-light)]')
                  }`}>
                    {labels[idx]}
                  </span>
                )}
              </div>
              
              {/* Connector line */}
              {idx < totalSteps - 1 && (
                <div className={`flex-1 h-0.5 mx-2 ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--border-light)]'}`}>
                  <motion.div
                    className="h-full bg-app-action"
                    initial={{ width: 0 }}
                    animate={{ width: isComplete ? '100%' : '0%' }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

// Compact Daily Progress Badge
export const DailyProgressBadge = ({
  completed = 0,
  total = 6,
  isDarkMode = true
}) => {
  const isComplete = completed >= total;
  
  return (
    <motion.div
      initial={{ scale: 0.9 }}
      animate={{ scale: 1 }}
      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-app-action/15 text-app-action"
    >
      <span className="text-sm font-medium">{completed}/{total}</span>
      <span className="text-xs">sprints</span>
      {isComplete && <span className="text-sm text-[#0F9D58]">✓</span>}
    </motion.div>
  );
};

// Weekly Progress Grid
export const WeeklyProgressGrid = ({
  data = [], // [{ day: 'Mon', completed: 4, total: 6 }, ...]
  isDarkMode = true
}) => {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  
  return (
    <div className="flex gap-1">
      {days.map((day, idx) => {
        const dayData = data.find(d => d.day === day) || { completed: 0, total: 6 };
        const percentage = (dayData.completed / dayData.total) * 100;
        
        return (
          <div key={day} className="flex flex-col items-center gap-1">
            <div 
              className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-medium ${
                percentage >= 100 
                  ? 'bg-[#0F9D58] text-white' 
                  : percentage > 0 
                    ? 'bg-app-action/30 text-app-action'
                    : (isDarkMode ? 'bg-[#292a2d] text-neutral-500' : 'bg-[var(--section-tint)] text-[var(--text-light)]')
              }`}
            >
              {dayData.completed}
            </div>
            <span className={`text-xs ${isDarkMode ? 'text-neutral-500' : 'text-[var(--text-light)]'}`}>
              {day}
            </span>
          </div>
        );
      })}
    </div>
  );
};

export default DailySprintProgress;
