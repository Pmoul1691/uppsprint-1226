import React, { useState, useEffect } from 'react';
import PopupCloseButton from './PopupCloseButton';
import { SPRINT_DURATION_OPTIONS, BREAK_DURATION_OPTIONS, FOCUS_MINUTES, RECOVERY_MINUTES } from '../utils/constants';
import { LogoMark } from './Logo';
import ProFeatureGate from './ProFeatureGate';
import { formatCommitmentAllowance, hasProAccess } from '@/lib/planAccess';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const SprintSetupModal = ({ 
  isOpen, 
  onClose, 
  onStart, 
  task,
  isDarkMode = false,
  defaultDuration = 75,
  defaultBreak = 15,
  user,
  allowance,
}) => {
  const [sprintDuration, setSprintDuration] = useState(defaultDuration);
  const [breakDuration, setBreakDuration] = useState(defaultBreak);
  const [commitments, setCommitments] = useState(['', '', '']);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Reset to defaults when modal opens; pre-fill commitment #1 with the task.
  useEffect(() => {
    if (isOpen) {
      setSprintDuration(FOCUS_MINUTES);
      setBreakDuration(RECOVERY_MINUTES);
      setCommitments([task?.title || '', '', '']);
       setShowAdvanced(false);
    }
  }, [isOpen, defaultDuration, defaultBreak, task]);

  // Keep the common choices visible in the popup. The 45/75-minute options are
  // the schedule-aligned choices; 30/60 are useful shorter alternatives.
  const PRIMARY_DURATIONS = [
    { minutes: FOCUS_MINUTES, label: `${FOCUS_MINUTES} min`, hint: 'Focused work' },
  ];
  const ADVANCED_DURATIONS = [];
  const isUltradian = (sprintDuration === 45 || sprintDuration === 75) && breakDuration === 15;
  const isPro = hasProAccess(user);

  // Theme
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = isDarkMode ? 'border-[#333]' : 'border-neutral-200';
  const cardBg = isDarkMode ? 'bg-[#292a2d]' : 'bg-neutral-50';

  // No-untitled-sprints guardrail: a sprint can never start without a named
  // task. Commitment #1 is the task name and is required.
  const named = !!(commitments[0] || '').trim();

  const handleStart = () => {
    if (!named) return;
    const title = commitments[0].trim();
    // Whatever task object arrived (or none), the sprint runs under the name
    // the user just committed to, "(untitled)" can never reach the timer.
    const namedTask = task && (task.title || '').trim()
      ? task
      : { ...(task || { id: null, priority: 'high', sprintSlot: 1 }), title };
    onStart(namedTask, sprintDuration, breakDuration, commitments);
    onClose();
  };

  const setCommit = (i, v) => {
    setCommitments((prev) => {
      const next = [...prev];
      next[i] = v;
      return next;
    });
  };

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Start Sprint"
      description={task?.title || "Choose a focus duration and commitments for this Sprint."}
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      className={`relative ${bgColor} rounded-2xl w-full max-w-md overflow-hidden shadow-2xl`}
    >
          <PopupCloseButton onClose={onClose} label="Close Sprint setup" />
          {/* Header */}
          <div className={`p-6 pr-16 border-b ${borderColor}`}>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-app-action/15 flex items-center justify-center">
                <LogoMark className="w-7 h-7 text-app-action" />
              </div>
              <div>
                <h2 className={`text-xl font-semibold ${textPrimary}`}>Start Sprint</h2>
                <p className={`text-sm ${textSecondary} truncate max-w-[250px]`}>{task?.title}</p>
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="p-6 space-y-6 max-h-[70vh] overflow-auto">
             {/* Sprint Duration, common choices first; 20/90 sit behind an
                 [Advanced] toggle. */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <label className={`block text-sm font-medium ${textPrimary}`}>
                  Focus Duration
                </label>
                 {false && isPro ? (
                   <button
                     type="button"
                     onClick={() => setShowAdvanced((v) => !v)}
                     className={`text-xs font-medium ${textSecondary} hover:text-app-action transition-colors`}
                     data-testid="sprint-setup-advanced-toggle"
                   >
                     {showAdvanced ? 'Hide advanced' : 'Advanced'}
                   </button>
                 ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {PRIMARY_DURATIONS.map((opt) => (
                  <button
                    key={opt.minutes}
                    onClick={() => setSprintDuration(opt.minutes)}
                     aria-pressed={sprintDuration === opt.minutes}
                     data-testid={`sprint-setup-duration-${opt.minutes}`}
                    className={`py-3 px-2 rounded-xl font-medium transition-all text-center ${
                      sprintDuration === opt.minutes
                        ? 'bg-app-action text-[var(--app-on-action)] shadow-sm'
                        : `${cardBg} ${textSecondary} hover:border-app-action border ${borderColor}`
                    }`}
                  >
                    <span className="block text-base leading-tight">{opt.label}</span>
                    <span className={`block text-[11px] leading-tight ${sprintDuration === opt.minutes ? 'text-white/85' : textSecondary}`}>{opt.hint}</span>
                  </button>
                ))}
              </div>
              {showAdvanced && isPro && (
                <div className="grid grid-cols-3 gap-2 mt-2" data-testid="sprint-setup-advanced-durations">
                  {ADVANCED_DURATIONS.map((mins) => (
                    <button
                      key={mins}
                      onClick={() => setSprintDuration(mins)}
                       aria-pressed={sprintDuration === mins}
                       data-testid={`sprint-setup-duration-${mins}`}
                      className={`py-3 rounded-xl font-medium transition-all ${
                        sprintDuration === mins
                          ? 'bg-app-action text-[var(--app-on-action)] shadow-sm'
                          : `${cardBg} ${textSecondary} hover:border-app-action border ${borderColor}`
                      }`}
                    >
                      {mins}m
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Break Duration */}
            <div>
              <label className={`block text-sm font-medium mb-3 ${textPrimary}`}>
                Break Duration
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[10, 15, 20].map((mins) => (
                  <button
                    key={mins}
                    onClick={() => setBreakDuration(mins)}
                    className={`py-3 rounded-xl font-medium transition-all ${
                      breakDuration === mins
                        ? 'bg-app-action text-[var(--app-on-action)] shadow-sm'
                        : `${cardBg} ${textSecondary} hover:border-app-action border ${borderColor}`
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>

            {/* Commitments, what will you execute on this sprint? */}
            <div>
              <label className={`block text-sm font-medium mb-1 ${textPrimary}`}>
                What will you execute on? <span className="text-[#B4503C]">*</span>
              </label>
              <p className={`text-xs mb-3 ${textSecondary}`}>Name the one thing, a sprint never runs untitled. Up to 3; they show on your timer and save to your commitments.</p>
              <div className={`mb-3 rounded-lg border px-3 py-2 text-xs ${borderColor} ${cardBg}`} data-testid="sprint-setup-allowance">
                {formatCommitmentAllowance(allowance, isPro) || 'Checking today’s new-Commitment allowance…'}
                {!isPro && ' Unfinished items carry over; finishing or deleting does not restore allowance.'}
              </div>
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-2.5">
                    <span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${cardBg} ${textSecondary}`}>
                      {i + 1}
                    </span>
                    <input
                      value={commitments[i] || ''}
                      onChange={(e) => setCommit(i, e.target.value)}
                      placeholder={i === 0 ? 'Your main focus this sprint (required)' : 'Add another (optional)'}
                      maxLength={140}
                      data-testid={`sprint-setup-commitment-${i + 1}`}
                      className={`flex-1 px-3 py-2 text-sm rounded-xl border ${borderColor} ${cardBg} ${textPrimary} outline-none focus:border-app-action`}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Summary */}
            <div className={`${cardBg} rounded-xl p-4`}>
              <div className="flex items-center justify-between">
                <div className="text-center flex-1">
                  <p className={`text-2xl font-bold text-app-action`}>{sprintDuration}</p>
                  <p className={`text-xs ${textSecondary}`}>Focus</p>
                </div>
                <div className={`text-2xl ${textSecondary}`}>+</div>
                <div className="text-center flex-1">
                  <p className={`text-2xl font-bold text-app-action`}>{breakDuration}</p>
                  <p className={`text-xs ${textSecondary}`}>Break</p>
                </div>
                <div className={`text-2xl ${textSecondary}`}>=</div>
                <div className="text-center flex-1">
                  <p className={`text-2xl font-bold ${textPrimary}`}>{sprintDuration + breakDuration}</p>
                  <p className={`text-xs ${textSecondary}`}>Total</p>
                </div>
              </div>
              {!isUltradian && (
                <p className={`text-xs mt-3 text-center ${textSecondary}`} data-testid="sprint-setup-custom-note">
                   Custom cycle &middot; Ultradian options are 45 + 15 and 75 + 15
                </p>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className={`p-6 border-t ${borderColor} flex gap-3`}>
            <button
              onClick={onClose}
              className={`flex-1 py-3 rounded-xl font-medium border ${borderColor} ${textSecondary} hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors`}
            >
              Cancel
            </button>
            <button
              onClick={handleStart}
              disabled={!named}
              data-testid="sprint-setup-start-btn"
              className={`flex-1 py-3 rounded-xl font-medium transition-colors ${
                named
                  ? 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover'
                  : 'bg-neutral-300 text-neutral-500 cursor-not-allowed dark:bg-neutral-700 dark:text-neutral-400'
              }`}
            >
              Start Sprint
            </button>
          </div>
    </AccessibleDialog>
  );
};

export default SprintSetupModal;
