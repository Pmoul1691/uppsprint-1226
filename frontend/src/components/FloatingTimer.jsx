import React, { useState, useRef, useLayoutEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useTimer, useTimerTick } from '../context/TimerContext';
import { setPillHeight, clearPillHeight } from '../lib/dockStack';

const FloatingTimer = ({ isDarkMode, aboveMobileNav = false }) => {
  const navigate = useNavigate();
  const [isExpanded, setIsExpanded] = useState(false);
  // Publish this pill's live height so the persistent Sprint Room dock can stack
  // above it when both are visible bottom-right (see lib/dockStack.js).
  const cardRef = useRef(null);
  const {
    activeTask,
    isTimerRunning,
    timerPhase,
    selectedDuration,
    selectedBreak,
    formatTime,
    toggleTimer,
    completeTask,
    sprintCompletion,
  } = useTimer();
  const { timeRemaining, getProgress } = useTimerTick();

  // Measure this pill and publish its height to the shared dock-stack channel so
  // the Sprint Room dock (mounted in a separate tree) can float above it. Re-runs
  // when the pill mounts/unmounts, expands/collapses, or the active task clears.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!activeTask || !el) {
      clearPillHeight();
      return undefined;
    }
    const publish = () => setPillHeight(el.getBoundingClientRect().height);
    publish();
    let ro;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(publish);
      ro.observe(el);
    }
    return () => {
      if (ro) ro.disconnect();
      clearPillHeight();
    };
  }, [activeTask, isExpanded]);

  // Don't render if no active task
  if (!activeTask) return null;

  const progress = getProgress();
  const isBreak = timerPhase === 'recovery';
  
  // Semantic phase colors via theme tokens: identical to Material (#EA4335 / #0F9D58)
  // under :root, and warm (#B4503C / #5E7A5B) inside the `.theme-app-warm` scope that
  // App.js wraps this floater in on warm tabs. Consumed through inline `style` (CSS
  // context) so the var() actually resolves, SVG presentation attributes can't parse it.
  const executionColor = 'var(--status-error)';
  const breakColor = 'var(--status-success)';
  const activeColor = isBreak ? breakColor : executionColor;

  // Theme colors
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';

  const handleGoToFocus = () => {
    navigate('/focus');
    setIsExpanded(false);
  };

  // Focus Mode indicator, read the same flag the Header toggle persists.
  const focusModeOn = typeof window !== 'undefined' && localStorage.getItem('ultradia-focus-mode') === 'true';

  return (
    <AnimatePresence>
      <motion.div
        ref={cardRef}
        initial={{ opacity: 0, y: 100, scale: 0.8 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 100, scale: 0.8 }}
        className={`fixed right-4 md:right-6 md:bottom-6 z-50 ${
          aboveMobileNav
            ? "bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))]"
            : "bottom-6"
        } ${bgColor} rounded-2xl shadow-2xl border ${borderColor} overflow-hidden`}
        role="timer"
        aria-label={`${isBreak ? 'Recovery break' : 'Focus sprint'} timer, ${formatTime(timeRemaining)} remaining${activeTask?.title ? ` on ${activeTask.title}` : ''}${focusModeOn ? '. Focus Mode is on' : ''}`}
        style={{ 
          boxShadow: isBreak 
            ? '0 10px 40px rgba(34, 197, 94, 0.3)' 
            : '0 10px 40px rgba(234, 67, 53, 0.2)' 
        }}
      >
        {/* Collapsed View - Mini Timer */}
        {!isExpanded ? (
          <motion.div
            className="flex items-center gap-3 p-3 cursor-pointer"
            onClick={() => setIsExpanded(true)}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
          >
            {/* Progress Ring */}
            <div className="relative w-12 h-12">
              <svg className="w-12 h-12 -rotate-90" viewBox="0 0 48 48">
                {/* Background circle */}
                <circle
                  cx="24"
                  cy="24"
                  r="20"
                  fill="none"
                  stroke={isDarkMode ? '#292a2d' : '#E8EAED'}
                  strokeWidth="4"
                />
                {/* Progress circle */}
                <circle
                  cx="24"
                  cy="24"
                  r="20"
                  fill="none"
                  style={{ stroke: activeColor }}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={`${(progress / 100) * 125.6} 125.6`}
                />
              </svg>
              {/* Timer display in center */}
              <div className="absolute inset-0 flex items-center justify-center">
                <span className={`text-xs font-bold ${textPrimary}`}>
                  {formatTime(timeRemaining).split(':')[0]}
                </span>
              </div>
            </div>

            {/* Task info */}
            <div className="max-w-[150px]">
              <p className={`text-xs font-medium flex items-center gap-1`} style={{ color: activeColor }}>
                {isBreak ? 'Break' : 'Focus'}
                {focusModeOn && (
                  <svg className="w-3 h-3 opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                    <title>Focus Mode on. The app brings you back during sprints.</title>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                )}
              </p>
              <p className={`text-sm font-semibold truncate ${textPrimary}`}>
                {activeTask.title}
              </p>
            </div>

            {/* Play/Pause indicator */}
            <div className={`w-8 h-8 rounded-full flex items-center justify-center`}
              style={{ backgroundColor: isTimerRunning ? activeColor : (isDarkMode ? '#292a2d' : '#F1F3F4') }}
            >
              {isTimerRunning ? (
                <div className="w-2 h-2 bg-white rounded-full animate-pulse" />
              ) : (
                <svg className={`w-4 h-4 ${textSecondary}`} fill="currentColor" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </div>
          </motion.div>
        ) : (
          /* Expanded View */
          <motion.div
            initial={{ width: 250 }}
            animate={{ width: 320 }}
            className="p-4"
          >
            {/* Header with close button */}
            <div className="flex items-center justify-between mb-3">
              <span className={`text-xs font-medium uppercase tracking-wider`}
                style={{ color: activeColor }}
              >
                {isBreak ? 'Recovery Break' : 'Focus Sprint'}
              </span>
              <button
                onClick={() => setIsExpanded(false)}
                className={`p-1 rounded-full hover:bg-gray-100 ${isDarkMode ? 'hover:bg-[#292a2d]' : ''}`}
              >
                <svg className={`w-4 h-4 ${textSecondary}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Task Title */}
            <h3 className={`font-semibold text-lg mb-2 ${textPrimary}`}>
              {activeTask.title}
            </h3>

            {/* Large Timer Display */}
            <div className="flex items-center justify-center my-4">
              <div className="relative w-24 h-24">
                <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96">
                  <circle
                    cx="48"
                    cy="48"
                    r="42"
                    fill="none"
                    stroke={isDarkMode ? '#292a2d' : '#E8EAED'}
                    strokeWidth="6"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r="42"
                    fill="none"
                    style={{ stroke: activeColor }}
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={`${(progress / 100) * 263.9} 263.9`}
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className={`text-2xl font-bold ${textPrimary}`}>
                    {formatTime(timeRemaining)}
                  </span>
                </div>
              </div>
            </div>

            {/* Control Buttons */}
            <div className="flex items-center gap-2">
              {/* Play/Pause Button */}
              <button
                onClick={toggleTimer}
                disabled={!!sprintCompletion}
                className={`flex-1 py-2 rounded-xl font-medium transition-all`}
                style={{ 
                  backgroundColor: isTimerRunning 
                    ? (isDarkMode ? '#292a2d' : '#F1F3F4')
                    : activeColor,
                  color: isTimerRunning 
                    ? (isDarkMode ? 'white' : '#3C4043')
                    : 'white'
                }}
              >
                {sprintCompletion ? 'Sprint paused' : isTimerRunning ? 'Pause' : 'Resume'}
              </button>

              {/* Go to Focus Page Button */}
              <button
                onClick={handleGoToFocus}
                className={`flex-1 py-2 rounded-xl font-medium border ${borderColor} ${textPrimary} hover:border-[var(--status-error)] transition-all`}
              >
                {sprintCompletion?.error ? 'Retry saving' : 'Focus Page'}
              </button>
            </div>

            {/* What's Next Quick Action */}
            {!isBreak && (
              <button
                onClick={handleGoToFocus}
                className="w-full mt-3 py-2 rounded-xl bg-[var(--status-error)] text-white font-bold text-sm hover:bg-[var(--status-error)] transition-all"
                data-testid="floating-whats-next-btn"
              >
                What's Next?
              </button>
            )}
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
};

export default FloatingTimer;
