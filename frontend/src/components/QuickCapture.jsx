import React, { useState, useRef, useEffect } from 'react';
import { EnhancedButton } from './ui/enhanced-button';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import { Link } from 'react-router-dom';
import ProFeatureGate from './ProFeatureGate';
import { trackUpgradeIntent } from '@/lib/upgradeIntentAnalytics';
import {
  formatCommitmentAllowance,
  hasProAccess,
  invalidateCommitmentAllowance,
  readApiError,
} from '@/lib/planAccess';
import { createIdempotencyKey } from '@/lib/idempotency';

const toCommitmentPayload = (task) => ({
  title: task.title,
  description: task.description || '',
  priority: task.priority || 'Med',
  sprint_slot: task.sprint_slot || 4,
  due: task.scheduled_date ? 'Today' : 'This Week',
  scheduled_date: task.scheduled_date || null,
  scheduled_time: task.scheduled_time || null,
  deadline: task.deadline || null,
  cognitive_load: 'moderate',
  estimated_minutes: 45,
});

const QuickCapture = ({ isDarkMode, onCommitmentCreated, isOpen, onClose, user, allowance, onAddManually }) => {
  const [input, setInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [parsedTasks, setParsedTasks] = useState([]);
  const [error, setError] = useState(null);
  const [upgradeError, setUpgradeError] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const inputRef = useRef(null);
  const pendingTaskKeysRef = useRef([]);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const isPro = hasProAccess(user);
  const allowanceLabel = formatCommitmentAllowance(allowance, isPro);

  useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  const parseInput = async () => {
    if (!input.trim()) return;
    if (!isPro) {
      setError('AI-powered Quick Capture is included with Pro.');
      return;
    }
    
    setIsProcessing(true);
    setError(null);
    setUpgradeError(false);
    
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/ai/parse-tasks`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ text: input })
      });

      if (!response.ok) throw await readApiError(response, 'Failed to parse input.');

      const data = await response.json();
      
      if (data.tasks && data.tasks.length > 0) {
        const reusableKeys = new Map();
        pendingTaskKeysRef.current.forEach((pending) => {
          const keys = reusableKeys.get(pending.fingerprint) || [];
          keys.push(pending.key);
          reusableKeys.set(pending.fingerprint, keys);
        });
        const tasksWithKeys = data.tasks.map((task) => {
          const fingerprint = JSON.stringify(toCommitmentPayload(task));
          const keys = reusableKeys.get(fingerprint) || [];
          const key = keys.shift() || createIdempotencyKey();
          reusableKeys.set(fingerprint, keys);
          return { ...task, _commitmentKey: key, _commitmentFingerprint: fingerprint };
        });
        pendingTaskKeysRef.current = tasksWithKeys.map((task) => ({
          key: task._commitmentKey,
          fingerprint: task._commitmentFingerprint,
        }));
        setParsedTasks(tasksWithKeys);
        setShowPreview(true);
      } else {
        setError('Could not identify any tasks. Try something like "Call Peter tomorrow at 3pm"');
      }
    } catch (err) {
      console.error('Parse error:', err);
      setUpgradeError(err?.status === 402 || err?.code === 'pro_required');
      setError(err?.message || 'Failed to process your input. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const createCommitments = async () => {
    setIsProcessing(true);
    setError(null);
    setUpgradeError(false);
    let createdCount = 0;
    const createdKeys = [];
    try {
      const token = localStorage.getItem('ultradia-token');
      
      for (const task of parsedTasks) {
        const commitmentData = toCommitmentPayload(task);

        const response = await fetch(`${API_URL}/api/commitments`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            ...commitmentData,
            idempotency_key: task._commitmentKey,
          })
        });
        if (!response.ok) throw await readApiError(response, `Could not add "${task.title}".`);
        createdCount += 1;
        createdKeys.push(task._commitmentKey);
        pendingTaskKeysRef.current = pendingTaskKeysRef.current.filter(
          (pending) => pending.key !== task._commitmentKey
        );
        await invalidateCommitmentAllowance(user);
      }

      // Success - clear and close
      setInput('');
      setParsedTasks([]);
      pendingTaskKeysRef.current = [];
      setShowPreview(false);
      if (onCommitmentCreated) await onCommitmentCreated(createdCount);
      onClose();
    } catch (err) {
      console.error('Create error:', err);
      if (createdCount > 0) {
        setParsedTasks((current) => current.filter((task) => !createdKeys.includes(task._commitmentKey)));
        if (onCommitmentCreated) await onCommitmentCreated(createdCount);
      }
      setUpgradeError(err?.status === 402 || err?.code === 'pro_required' || err?.code === 'commitment_daily_limit');
      setError(err?.message || 'Failed to create commitments. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (!showPreview && !isPro) return;
      e.preventDefault();
      if (showPreview) {
        createCommitments();
      } else {
        parseInput();
      }
    }
  };

  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  const inputBg = isDarkMode ? 'bg-neutral-900' : 'bg-[var(--section-tint)]';

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Quick Capture"
      description="Type naturally and review the commitments before adding them."
      overlayClassName="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] px-4 bg-black/50 backdrop-blur-sm"
      className={`w-full max-w-xl ${bgColor} rounded-2xl shadow-2xl overflow-hidden border ${borderColor}`}
    >
          {/* Header */}
          <div className={`px-5 py-4 border-b ${borderColor}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500 to-purple-600 flex items-center justify-center">
                  <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                </div>
                <div>
                  <h3 className={`font-semibold ${textPrimary}`}>Quick Capture</h3>
                  <p className={`text-xs ${textSecondary}`}>Type naturally, we'll do the rest</p>
                </div>
              </div>
              <button
                onClick={onClose}
                aria-label="Close Quick Capture"
                className={`p-2 rounded-lg hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 transition-colors ${textSecondary}`}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Input Area */}
          <div className="p-5">
            <div className={`mb-4 rounded-lg border px-3 py-2 ${borderColor}`} data-testid="quick-capture-allowance">
              <p className={`text-xs ${textSecondary}`}>
                {allowanceLabel || 'Daily new-Commitment allowance is loading.'}
                {!isPro && ' Free includes 3 new Commitments each day; unfinished items carry over.'}
              </p>
            </div>
            {!showPreview ? (
              <>
                <div className={`relative ${inputBg} rounded-xl border ${borderColor}`}>
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyPress}
                    placeholder='Try: "Call Peter tomorrow at 3pm" or "Finish report by Friday, high priority"'
                    className={`w-full px-4 py-3 bg-transparent ${textPrimary} placeholder:${textSecondary} resize-none focus:outline-none text-base`}
                    rows={3}
                    disabled={isProcessing}
                  />
                </div>

                {/* Examples */}
                <div className={`mt-4 ${textSecondary}`}>
                  <p className="text-xs font-medium mb-2">Examples:</p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      'Review deck tomorrow morning',
                      'Email team about launch by EOD',
                      'Gym at 6am every day'
                    ].map((example, i) => (
                      <button
                        key={i}
                        onClick={() => setInput(example)}
                        className={`text-xs px-3 py-1.5 rounded-full border ${borderColor} hover:border-purple-500 hover:text-purple-500 transition-colors`}
                      >
                        {example}
                      </button>
                    ))}
                  </div>
                </div>

                {error && (
                  <div className="mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                    <p className="text-sm text-red-500">{error}</p>
                  </div>
                )}

                {/* AI parsing is Pro; Free members can still add manually. */}
                {!isPro ? (
                  <div className="mt-5 space-y-3">
                    <ProFeatureGate user={user} feature="AI-powered Quick Capture" compact />
                    {onAddManually && (
                      <button type="button" onClick={onAddManually} className="w-full rounded-xl border border-[var(--border-light)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)]" data-testid="quick-capture-manual-add">
                        Add a Commitment manually
                      </button>
                    )}
                  </div>
                ) : <div className="mt-5 flex justify-end">
                  <button
                    onClick={parseInput}
                    disabled={!input.trim() || isProcessing}
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-medium transition-all ${
                      input.trim() && !isProcessing
                        ? 'bg-purple-600 text-white hover:bg-purple-700'
                        : 'bg-[var(--border-light)] text-[var(--text-light)] cursor-not-allowed dark:bg-neutral-800'
                    }`}
                  >
                    {isProcessing ? (
                      <>
                        <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                        </svg>
                        Processing...
                      </>
                    ) : (
                      <>
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                        </svg>
                        Parse & Preview
                      </>
                    )}
                  </button>
                </div>}
              </>
            ) : (
              /* Preview Mode */
              <>
                <div className={`mb-4 p-3 rounded-lg ${inputBg} ${textSecondary}`}>
                  <p className="text-xs font-medium mb-1">Your input:</p>
                  <p className={`text-sm ${textPrimary}`}>"{input}"</p>
                </div>

                <h4 className={`font-medium mb-3 ${textPrimary}`}>
                  Found {parsedTasks.length} commitment{parsedTasks.length > 1 ? 's' : ''}:
                </h4>

                <div className="space-y-3 max-h-60 overflow-y-auto">
                  {parsedTasks.map((task, index) => (
                    <div
                      key={index}
                      className={`p-4 rounded-xl border ${borderColor} ${bgColor}`}
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex-1">
                          <p className={`font-medium ${textPrimary}`}>{task.title}</p>
                          {task.description && (
                            <p className={`text-sm mt-1 ${textSecondary}`}>{task.description}</p>
                          )}
                        </div>
                        <span className={`text-xs px-2 py-1 rounded-full ${
                          task.priority === 'High' ? 'bg-red-500/10 text-red-500' :
                          task.priority === 'Low' ? 'bg-blue-500/10 text-blue-500' :
                          'bg-yellow-500/10 text-yellow-600'
                        }`}>
                          {task.priority || 'Med'}
                        </span>
                      </div>
                      <div className={`flex flex-wrap gap-2 mt-3 text-xs ${textSecondary}`}>
                        <span className="flex items-center gap-1">
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          Sprint {task.sprint_slot || 4}
                        </span>
                        {task.scheduled_date && (
                          <span className="flex items-center gap-1">
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                            </svg>
                            {task.scheduled_date}
                          </span>
                        )}
                        {task.scheduled_time && (
                          <span className="flex items-center gap-1">
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            {task.scheduled_time}
                          </span>
                        )}
                        {task.deadline && (
                          <span className="flex items-center gap-1 text-red-500">
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                            </svg>
                            Due: {task.deadline}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {error && (
                  <div className="mt-4 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                    <p className="text-sm text-red-500">{error}</p>
                    {(upgradeError || error.includes('daily') || error.includes('allowance') || error.includes('limit') || error.includes('Pro')) && (
                      <Link to="/pick-plan" onClick={() => trackUpgradeIntent({ feature_key: 'commitments', surface: 'commitment_limit' })} state={{ from: '/focus' }} className="mt-2 inline-block text-sm font-semibold text-app-action hover:underline" data-testid="quick-capture-upgrade">
                        Explore Pro plans
                      </Link>
                    )}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="mt-5 flex justify-between items-center">
                  <EnhancedButton
                    onClick={() => {
                      setShowPreview(false);
                      setParsedTasks([]);
                    }}
                    variant="ghost"
                    size="md"
                    isDarkMode={isDarkMode}
                  >
                    ← Edit
                  </EnhancedButton>
                  <EnhancedButton
                    onClick={createCommitments}
                    loading={isProcessing}
                    variant="action"
                    size="md"
                    isDarkMode={isDarkMode}
                    icon={!isProcessing && (
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  >
                    Create {parsedTasks.length} Commitment{parsedTasks.length > 1 ? 's' : ''}
                  </EnhancedButton>
                </div>
              </>
            )}
          </div>

          {/* Footer hint */}
          <div className={`px-5 py-3 border-t ${borderColor} ${textSecondary}`}>
            <p className="text-xs text-center">
              {isPro || showPreview
                ? <>Press <kbd className={`px-1.5 py-0.5 rounded ${inputBg} font-mono`}>Enter</kbd> to {showPreview ? 'create' : 'parse'} • </>
                : <>AI parsing is a Pro feature; add manually above • </>}
              <kbd className={`px-1.5 py-0.5 rounded ${inputBg} font-mono`}>Esc</kbd> to close
            </p>
          </div>
    </AccessibleDialog>
  );
};

export default QuickCapture;
