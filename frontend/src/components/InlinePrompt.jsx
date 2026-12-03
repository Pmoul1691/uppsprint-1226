import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';

/**
 * InlinePrompt - Subtle inline hints for onboarding
 * Shows contextual prompts based on user state
 */
const InlinePrompt = ({ 
  show, 
  message, 
  isDarkMode, 
  position = 'bottom', 
  variant = 'default',
  onDismiss,
  actionText,
  onAction
}) => {
  if (!show) return null;

  const positionClasses = {
    top: 'bottom-full mb-2',
    bottom: 'top-full mt-2',
    left: 'right-full mr-2',
    right: 'left-full ml-2'
  };

  const variantStyles = {
    default: isDarkMode 
      ? 'bg-app-action/20 border-app-action/40 text-app-action'
      : 'bg-app-action/10 border-app-action/30 text-app-action',
    success: isDarkMode 
      ? 'bg-green-500/20 border-green-500/40 text-green-400' 
      : 'bg-green-500/10 border-green-500/30 text-green-600',
    info: isDarkMode 
      ? 'bg-app-action/20 border-app-action/40 text-app-action'
      : 'bg-app-action/10 border-app-action/30 text-app-action'
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: position === 'top' ? 10 : -10, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: position === 'top' ? 10 : -10, scale: 0.95 }}
        transition={{ duration: 0.2 }}
        className={`absolute ${positionClasses[position]} z-40 w-max max-w-[280px]`}
        data-testid="inline-prompt"
      >
        <div className={`px-4 py-3 rounded-xl border-2 border-dashed ${variantStyles[variant]} shadow-lg`}>
          <div className="flex items-start gap-3">
            {/* Pulsing indicator */}
            <div className="flex-shrink-0 mt-0.5">
              <span className="relative flex h-3 w-3">
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  variant === 'default' ? 'bg-app-action' : variant === 'success' ? 'bg-green-400' : 'bg-app-action'
                }`}></span>
                <span className={`relative inline-flex rounded-full h-3 w-3 ${
                  variant === 'default' ? 'bg-app-action' : variant === 'success' ? 'bg-green-500' : 'bg-app-action'
                }`}></span>
              </span>
            </div>
            
            <div className="flex-1">
              <p className="text-sm font-medium">{message}</p>
              
              {(actionText || onDismiss) && (
                <div className="flex items-center gap-2 mt-2">
                  {actionText && onAction && (
                    <button
                      onClick={onAction}
                      className={`text-xs font-semibold px-2 py-1 rounded-lg transition-colors ${
                        'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'
                      }`}
                    >
                      {actionText}
                    </button>
                  )}
                  {onDismiss && (
                    <button
                      onClick={onDismiss}
                      className={`text-xs font-medium transition-colors ${
                        isDarkMode ? 'text-neutral-400 hover:text-white' : 'text-[var(--text-secondary)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Got it
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        
        {/* Arrow */}
        <div className={`absolute ${
          position === 'bottom' ? '-top-2 left-6' : '-bottom-2 left-6'
        } w-0 h-0 border-l-8 border-r-8 border-transparent ${
          position === 'bottom' 
            ? 'border-b-8 border-b-app-action/40'
            : 'border-t-8 border-t-app-action/30'
        }`} />
      </motion.div>
    </AnimatePresence>
  );
};

/**
 * PulsingHighlight - Draws attention to important UI elements
 * Wraps around a button or element to add a pulsing ring effect
 */
export const PulsingHighlight = ({ show, children, color = 'var(--app-action)' }) => {
  if (!show) return children;

  return (
    <div className="relative inline-block">
      {/* Pulsing ring */}
      <div 
        className="absolute -inset-1 rounded-xl animate-pulse"
        style={{ 
          boxShadow: `0 0 0 2px ${color}40, 0 0 20px ${color}30`,
          animation: 'pulse-ring 2s ease-in-out infinite'
        }}
      />
      {children}
      <style>{`
        @keyframes pulse-ring {
          0%, 100% { opacity: 0.6; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.02); }
        }
      `}</style>
    </div>
  );
};

/**
 * OnboardingTooltip - Persistent tooltip that points to UI elements
 */
export const OnboardingTooltip = ({ 
  show, 
  target, 
  message, 
  step,
  totalSteps,
  isDarkMode,
  onNext,
  onSkip
}) => {
  if (!show) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      className={`absolute z-50 w-72 p-4 rounded-xl shadow-xl ${
        isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-[var(--surface)] border border-[var(--border-light)]'
      }`}
      style={{ top: target?.bottom + 10, left: target?.left }}
      data-testid="onboarding-tooltip"
    >
      {/* Step indicator */}
      {step && totalSteps && (
        <div className={`text-xs mb-2 ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
          Step {step} of {totalSteps}
        </div>
      )}
      
      <p className={`text-sm ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
        {message}
      </p>
      
      <div className="flex items-center justify-between mt-3">
        <button
          onClick={onSkip}
          className={`text-xs ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}
        >
          Skip tour
        </button>
        <button
          onClick={onNext}
          className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover"
        >
          {step === totalSteps ? 'Finish' : 'Next'}
        </button>
      </div>
    </motion.div>
  );
};

export default InlinePrompt;
