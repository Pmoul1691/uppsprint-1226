// /app/frontend/src/components/ui/empty-states.jsx
/**
 * Empty State Components for Upsprint
 * Provides friendly, actionable empty states for first-time users
 */

import React from 'react';
import { motion } from 'framer-motion';

// Base empty state component
export const EmptyState = ({ 
  icon, 
  title, 
  description, 
  actionLabel, 
  onAction, 
  secondaryActionLabel,
  onSecondaryAction,
  isDarkMode = true,
  variant = 'default' // 'default', 'compact', 'large'
}) => {
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  
  const sizeClasses = {
    compact: 'p-6',
    default: 'p-8 md:p-12',
    large: 'p-12 md:p-16'
  };
  
  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`${cardBg} rounded-2xl ${sizeClasses[variant]} text-center border ${borderColor}`}
    >
      {icon && (
        <motion.div 
          className="text-5xl md:text-6xl mb-4"
          initial={{ scale: 0.8 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.1, type: 'spring' }}
        >
          {icon}
        </motion.div>
      )}
      
      <h3 className={`text-xl font-semibold mb-2 ${textPrimary}`}>{title}</h3>
      <p className={`${textSecondary} mb-6 max-w-md mx-auto`}>{description}</p>
      
      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        {actionLabel && onAction && (
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={onAction}
            className="px-6 py-2.5 rounded-full text-sm font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors shadow-lg shadow-app-action/20"
          >
            {actionLabel}
          </motion.button>
        )}
        
        {secondaryActionLabel && onSecondaryAction && (
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={onSecondaryAction}
            className={`px-6 py-2.5 rounded-full text-sm font-medium ${
              isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043]' : 'bg-gray-100 text-neutral-600 hover:bg-gray-200'
            } transition-colors`}
          >
            {secondaryActionLabel}
          </motion.button>
        )}
      </div>
    </motion.div>
  );
};

// Specific empty states
export const NoTasksEmpty = ({ onAddTask, isDarkMode }) => (
  <EmptyState
    icon="📝"
    title="Pick your first focus"
    description="Name one thing that matters today. That's all it takes to begin. The work feels lighter once it has a place to start."
    actionLabel="Add your first Commitment"
    onAction={onAddTask}
    isDarkMode={isDarkMode}
  />
);

export const NoSprintsEmpty = ({ onStartSprint, isDarkMode }) => (
  <EmptyState
    icon="⏱️"
    title="Start your first Sprint."
    description="A 90-minute block of focused work. Name the Commitment, start the timer. You won't be doing it alone."
    actionLabel="Start a Sprint"
    onAction={onStartSprint}
    isDarkMode={isDarkMode}
  />
);

export const NoCirclesEmpty = ({ onDiscover, onCreate, isDarkMode }) => (
  <EmptyState
    icon="🔵"
    title="Find your people"
    description="Join a circle for accountability, or start your own. It's a lot easier to keep showing up when someone's expecting you."
    actionLabel="Discover Circles"
    onAction={onDiscover}
    secondaryActionLabel="Start a Circle"
    onSecondaryAction={onCreate}
    isDarkMode={isDarkMode}
  />
);

export const NoCircleMembersEmpty = ({ onInvite, isDarkMode }) => (
  <EmptyState
    icon="👥"
    title="Invite Your First Members"
    description="Share your circle's invite link to bring in accountability partners."
    actionLabel="Copy Invite Link"
    onAction={onInvite}
    isDarkMode={isDarkMode}
    variant="compact"
  />
);

export const NoCalendarEventsEmpty = ({ onConnect, isDarkMode }) => (
  <EmptyState
    icon="📅"
    title="No Calendar Events"
    description="Connect your Google Calendar to see your schedule and plan sprints around your meetings."
    actionLabel="Connect Calendar"
    onAction={onConnect}
    isDarkMode={isDarkMode}
  />
);

export const NoSearchResultsEmpty = ({ searchQuery, onClear, isDarkMode }) => (
  <EmptyState
    icon="🔍"
    title="No Results Found"
    description={`We couldn't find anything matching "${searchQuery}". Try a different search term.`}
    actionLabel="Clear Search"
    onAction={onClear}
    isDarkMode={isDarkMode}
    variant="compact"
  />
);

export const NoActivityEmpty = ({ isDarkMode }) => (
  <EmptyState
    icon="📊"
    title="No Activity Yet"
    description="Complete Sprints and Commitments to see your activity and Progress here."
    isDarkMode={isDarkMode}
    variant="compact"
  />
);

export const ErrorState = ({ message, onRetry, isDarkMode }) => (
  <EmptyState
    icon="⚠️"
    title="Something Went Wrong"
    description={message || "We encountered an error loading this content. Please try again."}
    actionLabel="Try Again"
    onAction={onRetry}
    isDarkMode={isDarkMode}
  />
);

export const OfflineState = ({ isDarkMode }) => (
  <EmptyState
    icon="📡"
    title="You're Offline"
    description="Check your internet connection and try again."
    isDarkMode={isDarkMode}
    variant="compact"
  />
);

// Welcome state for new users
export const WelcomeState = ({ userName, onGetStarted, isDarkMode }) => {
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  
  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={`${cardBg} rounded-2xl p-8 md:p-12 border ${borderColor}`}
    >
      <div className="text-center max-w-lg mx-auto">
        <motion.div 
          className="text-6xl mb-4"
          animate={{ rotate: [0, 10, -10, 0] }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          👋
        </motion.div>
        
        <h2 className={`text-2xl md:text-3xl font-bold mb-3 ${textPrimary}`}>
          Welcome{userName ? `, ${userName.split(' ')[0]}` : ''}!
        </h2>
        
        <p className={`${textSecondary} mb-8`}>
          Your first sprint is waiting. Takes about 2 minutes to get going.
        </p>
        
        <div className="space-y-4 mb-8">
          {[
            { step: '1', text: 'Add your first Commitment', icon: '📝' },
            { step: '2', text: 'Start a Sprint', icon: '⏱️' },
            { step: '3', text: 'Join a circle for accountability', icon: '🔵' }
          ].map((item, i) => (
            <motion.div 
              key={item.step}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 + i * 0.1 }}
              className={`flex items-center gap-4 p-4 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-50'}`}
            >
              <span className="text-2xl">{item.icon}</span>
              <span className={textPrimary}>{item.text}</span>
            </motion.div>
          ))}
        </div>
        
        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={onGetStarted}
          className="w-full sm:w-auto px-8 py-3 rounded-full text-sm font-medium bg-[var(--status-error)] text-white hover:bg-[var(--status-error)] transition-colors shadow-lg shadow-[#ea4335]/25"
        >
          Get Started
        </motion.button>
      </div>
    </motion.div>
  );
};

export default EmptyState;
