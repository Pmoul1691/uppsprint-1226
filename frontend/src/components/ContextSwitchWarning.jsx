import React from 'react';
import PopupCloseButton from './PopupCloseButton';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const ContextSwitchWarning = ({ 
  isDarkMode, 
  isOpen, 
  onClose, 
  switchData,
  onProceed,
  onCancel 
}) => {
  if (!isOpen || !switchData) return null;

  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) (onCancel || onClose)(); }}
      title="Context switch detected"
      description="This may impact your focus."
      overlayClassName="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      className={`relative w-full max-w-md ${bgColor} rounded-2xl shadow-2xl overflow-hidden border ${borderColor}`}
    >
          <PopupCloseButton onClose={onCancel || onClose} label="Close focus warning" className="text-white hover:bg-white/15" />
          {/* Warning Icon Header */}
          <div className="bg-gradient-to-br from-orange-500 to-red-500 p-6 text-center">
            <div className="w-16 h-16 mx-auto bg-white/20 rounded-full flex items-center justify-center mb-3">
              <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h3 className="text-xl font-semibold text-white">Context Switch Detected</h3>
            <p className="text-white/80 text-sm mt-1">This may impact your focus</p>
          </div>

          {/* Content */}
          <div className="p-6">
            {/* Switch Details */}
            <div className="flex items-center justify-between mb-6">
              <div className="flex-1 text-center">
                <span className={`inline-block px-3 py-1 rounded-full text-xs font-medium ${
                  switchData.from_type === 'Deep Work' ? 'bg-red-500/20 text-red-500' :
                  switchData.from_type === 'Focused Work' ? 'bg-orange-500/20 text-orange-500' :
                  'bg-green-500/20 text-green-500'
                }`}>
                  {switchData.from_type || 'Current Task'}
                </span>
              </div>
              <div className="px-4">
                <svg className={`w-6 h-6 ${textSecondary}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
              </div>
              <div className="flex-1 text-center">
                <span className={`inline-block px-3 py-1 rounded-full text-xs font-medium ${
                  switchData.to_type === 'Deep Work' ? 'bg-red-500/20 text-red-500' :
                  switchData.to_type === 'Focused Work' ? 'bg-orange-500/20 text-orange-500' :
                  'bg-green-500/20 text-green-500'
                }`}>
                  {switchData.to_type || 'New Task'}
                </span>
              </div>
            </div>

            {/* Cost Indicator */}
            <div className={`p-4 rounded-xl bg-orange-500/10 border border-orange-500/20 mb-6`}>
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-orange-500/20 flex items-center justify-center">
                  <span className="text-2xl font-bold text-orange-500">~{switchData.estimated_refocus_minutes}</span>
                </div>
                <div>
                  <p className={`font-medium ${textPrimary}`}>Minutes to Refocus</p>
                  <p className={`text-sm ${textSecondary}`}>Estimated cognitive cost of this switch</p>
                </div>
              </div>
            </div>

            {/* Warning Message */}
            {switchData.warning_message && (
              <p className={`text-sm ${textSecondary} mb-6 text-center`}>
                {switchData.warning_message}
              </p>
            )}

            {/* Suggestion */}
            <div className={`p-4 rounded-xl ${isDarkMode ? 'bg-neutral-900' : 'bg-neutral-50'} mb-6`}>
              <p className={`text-sm ${textPrimary} font-medium mb-1`}>💡 Suggestion</p>
              <p className={`text-sm ${textSecondary}`}>
                {switchData.similarity_score < 0.5 
                  ? "Consider finishing your current task first, or batching similar tasks together."
                  : "These tasks are somewhat related. The switch cost will be lower than average."
                }
              </p>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3">
              <button
                onClick={onCancel}
                className="flex-1 px-4 py-3 rounded-xl font-medium bg-green-500 text-white hover:bg-green-600 transition-all"
              >
                Stay Focused
              </button>
              <button
                onClick={onProceed}
                className={`flex-1 px-4 py-3 rounded-xl font-medium border ${borderColor} ${textSecondary} hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-all`}
              >
                Switch Anyway
              </button>
            </div>
          </div>
    </AccessibleDialog>
  );
};

export default ContextSwitchWarning;
