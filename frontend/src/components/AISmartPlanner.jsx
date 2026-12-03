import { useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const AITaskPlanner = ({ isDarkMode, onClose }) => {
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [applying, setApplying] = useState(false);
  const [context, setContext] = useState('');
  const [showContextInput, setShowContextInput] = useState(false);
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  
  // Theme colors
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--bg-primary)]';
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  
  const sprintColors = {
    1: { bg: 'bg-status-warning/10', text: 'text-[var(--status-warning)]', border: 'border-status-warning/30' },
    2: { bg: 'bg-purple-500/10', text: 'text-purple-600', border: 'border-purple-500/30' },
    3: { bg: 'bg-app-action/10', text: 'text-app-action', border: 'border-app-action/30' },
    4: { bg: 'bg-theme-text-primary/10', text: 'text-[var(--text-secondary)]', border: 'border-theme-text-primary/30' },
    5: { bg: 'bg-status-warning/10', text: 'text-[var(--status-warning)]', border: 'border-status-warning/30' },
    6: { bg: 'bg-status-error/10', text: 'text-[var(--status-error)]', border: 'border-status-error/30' }
  };
  
  const priorityColors = {
    high: 'bg-red-500/10 text-red-600',
    medium: 'bg-status-warning/10 text-[var(--status-warning)]',
    low: 'bg-theme-text-primary/10 text-[var(--text-secondary)]'
  };
  
  const generatePlan = useCallback(async () => {
    setLoading(true);
    setError(null);
    
    try {
      const response = await fetch(`${API_URL}/api/tasks/sort-and-prioritize`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ context: context || null })
      });
      
      if (!response.ok) {
        throw new Error('Failed to generate plan');
      }
      
      const data = await response.json();
      setPlan(data);
      
    } catch (err) {
      console.error('Error generating plan:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, context]);
  
  const applyPlan = useCallback(async () => {
    setApplying(true);
    
    try {
      const response = await fetch(`${API_URL}/api/tasks/apply-ai-plan`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      
      if (!response.ok) {
        throw new Error('Failed to apply plan');
      }
      
      const data = await response.json();
      alert(`✅ ${data.message}`);
      
    } catch (err) {
      console.error('Error applying plan:', err);
      alert('Failed to apply plan. Please try again.');
    } finally {
      setApplying(false);
    }
  }, [API_URL, token]);
  
  const getCognitiveLoadIcon = (load) => {
    switch (load?.toUpperCase()) {
      case 'HIGH': return '🔴';
      case 'MEDIUM': return '🟡';
      case 'LOW': return '🟢';
      default: return '⚪';
    }
  };
  
  const getDeadlineStatusColor = (status) => {
    switch (status) {
      case 'overdue': return 'bg-red-500/20 text-red-600';
      case 'due_today': return 'bg-status-warning/20 text-[var(--status-warning)]';
      case 'due_this_week': return 'bg-app-action/20 text-app-action';
      default: return 'bg-theme-text-primary/10 text-[var(--text-light)]';
    }
  };
  
  return (
    <div className={`min-h-[600px] ${bgColor} rounded-2xl p-6`}>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className={`text-2xl font-semibold ${textPrimary} flex items-center gap-2`}>
            <span className="text-2xl">🧠</span>
            AI Task Planner
          </h2>
          <p className={`text-sm ${textSecondary} mt-1`}>
            Let AI organize your day based on the Ultradian Method©
          </p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className={`rounded-lg p-2 transition-colors hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 ${textSecondary}`}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>
      
      {/* Context Input */}
      <div className={`mb-6 p-4 rounded-xl border ${borderColor} ${cardBg}`}>
        <button
          onClick={() => setShowContextInput(!showContextInput)}
          className={`flex items-center gap-2 text-sm ${textSecondary} hover:text-app-action transition-colors`}
        >
          <svg className={`w-4 h-4 transition-transform ${showContextInput ? 'rotate-90' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
          Add context for better prioritization (optional)
        </button>
        
        <AnimatePresence>
          {showContextInput && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <textarea
                value={context}
                onChange={(e) => setContext(e.target.value)}
                placeholder="E.g., 'I have a client presentation tomorrow' or 'I need to focus on revenue this week'"
                className={`w-full mt-3 p-3 rounded-lg border ${borderColor} ${cardBg} ${textPrimary} text-sm resize-none focus:outline-none focus:border-app-action`}
                rows={2}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      
      {/* Generate Button */}
      {!plan && !loading && (
        <div className="text-center py-12">
          <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-gradient-to-br from-app-action/20 to-purple-500/20 flex items-center justify-center">
            <span className="text-4xl">✨</span>
          </div>
          <h3 className={`text-xl font-semibold ${textPrimary} mb-2`}>
            Build your day plan.
          </h3>
          <p className={`${textSecondary} mb-6 max-w-md mx-auto`}>
            Your tasks get mapped to sprint slots based on deadlines, cognitive load, and the ultradian rhythm.
          </p>
          <button
            onClick={generatePlan}
            className="px-8 py-4 bg-app-action text-[var(--app-on-action)] rounded-xl font-semibold hover:bg-app-action-hover transition-all transform hover:scale-105 shadow-lg shadow-app-action/20"
            data-testid="generate-ai-plan-btn"
          >
            Generate Smart Plan
          </button>
        </div>
      )}
      
      {/* Loading State */}
      {loading && (
        <div className="text-center py-16">
          <div className="w-16 h-16 mx-auto mb-6 relative">
            <div className="absolute inset-0 border-4 border-app-action/20 rounded-full" />
            <div className="absolute inset-0 border-4 border-transparent border-t-app-action rounded-full animate-spin" />
          </div>
          <p className={`${textPrimary} font-medium mb-2`}>Analyzing your tasks...</p>
          <p className={`${textSecondary} text-sm`}>AI is optimizing your schedule</p>
        </div>
      )}
      
      {/* Error State */}
      {error && (
        <div className="text-center py-12">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-red-500/10 flex items-center justify-center">
            <span className="text-2xl">⚠️</span>
          </div>
          <p className={`text-red-500 mb-4`}>{error}</p>
          <button
            onClick={generatePlan}
            className="px-6 py-3 bg-app-action text-[var(--app-on-action)] rounded-lg font-medium hover:bg-app-action-hover transition-colors"
          >
            Try Again
          </button>
        </div>
      )}
      
      {/* Plan Results */}
      {plan && !loading && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
        >
          {/* Summary */}
          <div className={`p-5 rounded-xl border ${borderColor} ${cardBg} mb-6`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className={`font-semibold ${textPrimary}`}>
                📊 Plan Summary
              </h3>
              <span className="text-xs px-3 py-1 rounded-full bg-app-action/10 text-app-action">
                {plan.daily_plan?.date || 'Today'}
              </span>
            </div>
            
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
              <div className="text-center">
                <p className={`text-2xl font-bold ${textPrimary}`}>{plan.summary?.total_tasks || 0}</p>
                <p className={`text-xs ${textSecondary}`}>Total Tasks</p>
              </div>
              <div className="text-center">
                <p className={`text-2xl font-bold text-app-action`}>{plan.summary?.tasks_scheduled_today || 0}</p>
                <p className={`text-xs ${textSecondary}`}>Scheduled Today</p>
              </div>
              <div className="text-center">
                <p className="text-2xl font-bold text-[var(--status-warning)]">{plan.summary?.tasks_overflowed || 0}</p>
                <p className={`text-xs ${textSecondary}`}>Overflow</p>
              </div>
              <div className="text-center">
                <p className={`text-2xl font-bold text-red-500`}>{plan.summary?.critical_deadlines?.length || 0}</p>
                <p className={`text-xs ${textSecondary}`}>Critical</p>
              </div>
            </div>
            
            {plan.summary?.daily_focus && (
              <p className={`text-sm ${textSecondary} italic border-t ${borderColor} pt-3 mt-3`}>
                💡 {plan.summary.daily_focus}
              </p>
            )}
          </div>
          
          {/* Sprint Schedule */}
          <div className="space-y-4 mb-6">
            {plan.daily_plan?.sprints?.map((sprint, index) => (
              <motion.div
                key={sprint.sprint_number}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.1 }}
                className={`p-5 rounded-xl border ${borderColor} ${cardBg}`}
              >
                <div className="flex items-center gap-3 mb-4">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${sprintColors[sprint.sprint_number]?.bg || 'bg-[var(--section-tint)]'}`}>
                    <span className={`font-bold ${sprintColors[sprint.sprint_number]?.text || 'text-[var(--text-secondary)]'}`}>
                      {sprint.sprint_number}
                    </span>
                  </div>
                  <div className="flex-1">
                    <h4 className={`font-semibold ${textPrimary}`}>{sprint.sprint_name}</h4>
                    <p className={`text-xs ${textSecondary}`}>{sprint.time_slot}</p>
                  </div>
                  {sprint.tasks?.length > 0 && (
                    <span className={`text-xs px-2 py-1 rounded-full ${sprintColors[sprint.sprint_number]?.bg} ${sprintColors[sprint.sprint_number]?.text}`}>
                      {sprint.tasks.length} task{sprint.tasks.length > 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                
                {sprint.sprint_focus && (
                  <p className={`text-sm ${textSecondary} mb-3 italic`}>
                    Focus: {sprint.sprint_focus}
                  </p>
                )}
                
                {sprint.tasks?.length > 0 ? (
                  <div className="space-y-2">
                    {sprint.tasks.map((task, taskIndex) => (
                      <div
                        key={task.task_id || taskIndex}
                        className={`flex items-center gap-3 rounded-lg p-3 ${isDarkMode ? 'bg-neutral-900' : 'bg-[var(--section-tint)]'}`}
                      >
                        <span>{getCognitiveLoadIcon(task.cognitive_load)}</span>
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-medium ${textPrimary} truncate`}>{task.title}</p>
                          <div className="flex items-center gap-2 mt-1">
                            {task.deadline_status && task.deadline_status !== 'no_deadline' && (
                              <span className={`text-xs px-2 py-0.5 rounded-full ${getDeadlineStatusColor(task.deadline_status)}`}>
                                {task.deadline_status.replace('_', ' ')}
                              </span>
                            )}
                            {task.estimated_duration && (
                              <span className={`text-xs ${textSecondary}`}>
                                {task.estimated_duration}min
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <p className={`text-lg font-bold ${textPrimary}`}>{task.priority_score}</p>
                          <p className={`text-xs ${textSecondary}`}>score</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className={`text-sm ${textSecondary} italic`}>No tasks scheduled</p>
                )}
              </motion.div>
            ))}
          </div>
          
          {/* Overflow Tasks */}
          {plan.daily_plan?.overflow_tasks?.length > 0 && (
            <div className="p-5 rounded-xl border border-status-warning/30 bg-status-warning/5 mb-6">
              <h4 className="font-semibold text-[var(--status-warning)] mb-3 flex items-center gap-2">
                <span>📅</span>
                Overflow to Tomorrow ({plan.daily_plan.overflow_tasks.length})
              </h4>
              <div className="space-y-2">
                {plan.daily_plan.overflow_tasks.map((task, index) => (
                  <div key={index} className={`p-3 rounded-lg ${cardBg} flex items-center justify-between`}>
                    <span className={`text-sm ${textPrimary}`}>{task.title}</span>
                    <span className={`text-xs ${textSecondary}`}>{task.reason}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          
          {/* Recommendations */}
          {plan.recommendations?.length > 0 && (
            <div className={`p-5 rounded-xl border ${borderColor} ${cardBg} mb-6`}>
              <h4 className={`font-semibold ${textPrimary} mb-3 flex items-center gap-2`}>
                <span>💡</span>
                AI Recommendations
              </h4>
              <ul className="space-y-2">
                {plan.recommendations.map((rec, index) => (
                  <li key={index} className={`text-sm ${textSecondary} flex items-start gap-2`}>
                    <span className="text-app-action">•</span>
                    {rec}
                  </li>
                ))}
              </ul>
            </div>
          )}
          
          {/* Action Buttons */}
          <div className="flex gap-4">
            <button
              onClick={applyPlan}
              disabled={applying}
              className="flex-1 px-6 py-4 bg-app-action text-[var(--app-on-action)] rounded-xl font-semibold hover:bg-app-action-hover transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="apply-ai-plan-btn"
            >
              {applying ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Applying...
                </span>
              ) : (
                '✅ Apply This Plan'
              )}
            </button>
            <button
              onClick={generatePlan}
              className={`px-6 py-4 rounded-xl font-semibold border ${borderColor} ${textSecondary} hover:border-app-action hover:text-app-action transition-all`}
              data-testid="regenerate-plan-btn"
            >
              🔄 Regenerate
            </button>
          </div>
        </motion.div>
      )}
    </div>
  );
};

export default AITaskPlanner;
