import React, { useState, useEffect, useCallback } from 'react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const CognitiveDashboard = ({ isDarkMode, isOpen, onClose }) => {
  const [status, setStatus] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [recovery, setRecovery] = useState(null);
  const [weeklyReport, setWeeklyReport] = useState(null);
  const [burnoutRisk, setBurnoutRisk] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('status');
  const [energyInput, setEnergyInput] = useState(70);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const fetchCognitiveData = useCallback(async () => {
    if (!token) return;
    
    setLoading(true);
    try {
      const headers = { 'Authorization': `Bearer ${token}` };
      
      // Fetch all data in parallel
      const [statusRes, suggestionsRes, recoveryRes] = await Promise.all([
        fetch(`${API_URL}/api/cognitive/status`, { headers }),
        fetch(`${API_URL}/api/cognitive/task-suggestions`, { headers }),
        fetch(`${API_URL}/api/cognitive/recovery`, { headers })
      ]);

      if (statusRes.ok) setStatus(await statusRes.json());
      if (suggestionsRes.ok) setSuggestions((await suggestionsRes.json()).suggestions || []);
      if (recoveryRes.ok) setRecovery(await recoveryRes.json());
    } catch (err) {
      console.error('Failed to fetch cognitive data:', err);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);

  const fetchWeeklyReport = useCallback(async () => {
    if (!token) return;
    
    try {
      const response = await fetch(`${API_URL}/api/cognitive/weekly-report`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        setWeeklyReport(await response.json());
      }
    } catch (err) {
      console.error('Failed to fetch weekly report:', err);
    }
  }, [API_URL, token]);

  const fetchBurnoutRisk = useCallback(async () => {
    if (!token) return;
    
    try {
      const response = await fetch(`${API_URL}/api/cognitive/burnout-risk`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        setBurnoutRisk(await response.json());
      }
    } catch (err) {
      console.error('Failed to fetch burnout risk:', err);
    }
  }, [API_URL, token]);

  useEffect(() => {
    if (isOpen) {
      fetchCognitiveData();
    }
  }, [isOpen, fetchCognitiveData]);

  useEffect(() => {
    if (activeTab === 'report' && !weeklyReport) {
      fetchWeeklyReport();
    }
    if (activeTab === 'burnout' && !burnoutRisk) {
      fetchBurnoutRisk();
    }
  }, [activeTab, weeklyReport, burnoutRisk, fetchWeeklyReport, fetchBurnoutRisk]);

  const updateEnergy = async () => {
    try {
      await fetch(`${API_URL}/api/cognitive/energy`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ energy_level: energyInput, source: 'manual' })
      });
      fetchCognitiveData();
    } catch (err) {
      console.error('Failed to update energy:', err);
    }
  };

  // Theme
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  const cardBg = isDarkMode ? 'bg-neutral-900' : 'bg-[var(--section-tint)]';

  const getEnergyColor = (level) => {
    if (level === 'high') return 'text-app-action';
    if (level === 'medium') return 'text-[var(--status-warning)]';
    if (level === 'low') return 'text-[var(--status-error)]';
    return 'text-red-500';
  };

  const getEnergyBgColor = (score) => {
    if (score >= 80) return 'bg-app-action';
    if (score >= 50) return 'bg-[var(--status-warning)]';
    if (score >= 25) return 'bg-[var(--status-error)]';
    return 'bg-red-500';
  };

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Cognitive Dashboard"
      description="Explore your recent cognitive readiness, tasks, recovery, and reporting."
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      className={`w-full max-w-4xl max-h-[90vh] sm:max-h-[85vh] overflow-hidden rounded-2xl shadow-2xl ${bgColor} border ${borderColor} mx-2 sm:mx-0`}
    >
          {/* Header */}
          <div className={`px-4 sm:px-6 py-4 border-b ${borderColor} flex items-center justify-between`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-app-action to-app-action-hover flex items-center justify-center">
                <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
              </div>
              <div>
                <h2 className={`text-base sm:text-lg font-bold ${textPrimary}`}>Cognitive Dashboard</h2>
                <p className={`text-xs sm:text-sm ${textSecondary}`}>Optimize your mental performance</p>
              </div>
            </div>
            <button onClick={onClose} aria-label="Close Cognitive Dashboard" className={`p-2 rounded-lg hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800 ${textSecondary}`}>
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Tabs */}
          <div className={`px-4 sm:px-6 py-2 border-b ${borderColor} flex gap-2 sm:gap-4 overflow-x-auto scrollbar-hide`}>
            {[
              { id: 'status', label: 'Energy' },
              { id: 'suggestions', label: 'Tasks' },
              { id: 'recovery', label: 'Recovery' },
              { id: 'burnout', label: 'Burnout' },
              { id: 'report', label: 'Report' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-all whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-purple-500 text-white'
                    : `${textSecondary} hover:bg-[var(--section-tint)] dark:hover:bg-neutral-800`
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Content */}
          <div className="p-6 overflow-y-auto max-h-[calc(85vh-140px)]">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <div className="w-8 h-8 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
              </div>
            ) : (
              <>
                {/* Energy Status Tab */}
                {activeTab === 'status' && status && (
                  <div className="space-y-6">
                    {/* Energy Meter */}
                    <div className={`p-4 sm:p-6 rounded-2xl ${cardBg}`}>
                      <h3 className={`font-semibold mb-4 ${textPrimary}`}>Brain Battery</h3>
                      <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-6">
                        <div className="relative w-24 h-24 sm:w-32 sm:h-32">
                          <svg className="w-24 h-24 sm:w-32 sm:h-32 transform -rotate-90" viewBox="0 0 128 128">
                            <circle cx="64" cy="64" r="56" fill="none" stroke={isDarkMode ? '#333' : 'var(--border-light)'} strokeWidth="12" />
                            <circle
                              cx="64" cy="64" r="56" fill="none"
                              stroke={status.energy.score >= 80 ? 'var(--app-action)' : status.energy.score >= 50 ? 'var(--status-warning)' : 'var(--status-error)'}
                              strokeWidth="12"
                              strokeLinecap="round"
                              strokeDasharray={`${status.energy.score * 3.52} 352`}
                            />
                          </svg>
                          <div className="absolute inset-0 flex flex-col items-center justify-center">
                            <span className={`text-3xl font-bold ${textPrimary}`}>{status.energy.score}%</span>
                            <span className={`text-sm capitalize ${getEnergyColor(status.energy.level)}`}>{status.energy.level}</span>
                          </div>
                        </div>
                        <div className="flex-1">
                          <p className={`text-sm mb-3 ${textSecondary}`}>Update your energy level:</p>
                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min="0"
                              max="100"
                              value={energyInput}
                              onChange={(e) => setEnergyInput(Number(e.target.value))}
                              className="flex-1 h-2 rounded-lg appearance-none cursor-pointer"
                              style={{
                                background: 'linear-gradient(to right, var(--app-action) 0%, var(--status-warning) 50%, var(--status-error) 100%)'
                              }}
                            />
                            <span className={`w-12 text-center font-medium ${textPrimary}`}>{energyInput}%</span>
                            <button
                              onClick={updateEnergy}
                              className="px-4 py-2 bg-purple-500 text-white rounded-lg text-sm font-medium hover:bg-purple-600"
                            >
                              Update
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Cognitive Budget */}
                    <div className="grid grid-cols-2 gap-4">
                      <div className={`p-5 rounded-2xl ${cardBg}`}>
                        <h4 className={`text-sm font-medium mb-3 ${textSecondary}`}>Deep Work Budget</h4>
                        <div className="flex items-end gap-2">
                          <span className={`text-3xl font-bold ${textPrimary}`}>
                            {Math.round(status.cognitive_budget.deep_work_remaining_minutes / 60 * 10) / 10}h
                          </span>
                          <span className={`text-sm ${textSecondary} mb-1`}>remaining</span>
                        </div>
                        <div className="mt-3 h-2 bg-[var(--border-light)] dark:bg-neutral-700 rounded-full overflow-hidden">
                          <div 
                            className="h-full bg-red-500 rounded-full transition-all"
                            style={{ width: `${(status.cognitive_budget.deep_work_used_minutes / status.cognitive_budget.deep_work_total_minutes) * 100}%` }}
                          />
                        </div>
                        <p className={`text-xs mt-2 ${textSecondary}`}>
                          {Math.round(status.cognitive_budget.deep_work_used_minutes / 60 * 10) / 10}h used of {status.cognitive_budget.deep_work_total_minutes / 60}h daily budget
                        </p>
                      </div>
                      <div className={`p-5 rounded-2xl ${cardBg}`}>
                        <h4 className={`text-sm font-medium mb-3 ${textSecondary}`}>Today's Focus</h4>
                        <div className="flex items-end gap-2">
                          <span className={`text-3xl font-bold ${textPrimary}`}>
                            {Math.round(status.cognitive_budget.total_focus_minutes / 60 * 10) / 10}h
                          </span>
                          <span className={`text-sm ${textSecondary} mb-1`}>logged</span>
                        </div>
                        <div className="mt-3 flex items-center gap-2">
                          <span className={`text-2xl font-bold text-app-action`}>{status.sprints.completed_today}</span>
                          <span className={`text-sm ${textSecondary}`}>sprints completed</span>
                        </div>
                      </div>
                    </div>

                    {/* Current Sprint */}
                    <div className={`p-5 rounded-2xl ${cardBg}`}>
                      <h4 className={`text-sm font-medium mb-2 ${textSecondary}`}>Current Sprint</h4>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className={`text-xl font-bold ${textPrimary}`}>{status.sprints.current_sprint_info.name}</p>
                          <p className={`text-sm ${textSecondary}`}>{status.sprints.current_sprint_info.time}</p>
                        </div>
                        <div className="text-right">
                          <p className={`text-sm ${textSecondary}`}>Optimal for:</p>
                          <div className="flex gap-2 mt-1">
                            {status.sprints.current_sprint_info.optimal_load?.map(load => (
                              <span key={load} className={`px-2 py-1 rounded-full text-xs font-medium ${
                                load === 'deep' ? 'bg-red-500/20 text-red-500' :
                                load === 'moderate' ? 'bg-status-warning/20 text-[var(--status-warning)]' :
                                load === 'light' ? 'bg-app-action/20 text-app-action' :
                                'bg-neutral-500/20 text-neutral-500'
                              }`}>
                                {load}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Task Suggestions Tab */}
                {activeTab === 'suggestions' && (
                  <div className="space-y-4">
                    <p className={`text-sm ${textSecondary} mb-4`}>
                      Tasks sorted by fit with your current energy ({status?.energy?.score}%) and time
                    </p>
                    {suggestions.length === 0 ? (
                      <div className={`text-center py-8 ${textSecondary}`}>
                        <p>No pending tasks to suggest</p>
                      </div>
                    ) : (
                      suggestions.map((task, index) => (
                        <div key={task.task_id} className={`p-4 rounded-xl ${cardBg} border-l-4 ${
                          task.fit_score >= 80 ? 'border-app-action' :
                          task.fit_score >= 60 ? 'border-[var(--status-warning)]' :
                          task.fit_score >= 40 ? 'border-[var(--status-error)]' :
                          'border-red-500'
                        }`}>
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <p className={`font-medium ${textPrimary}`}>{task.title}</p>
                              <div className="flex items-center gap-3 mt-2">
                                <span className={`text-xs px-2 py-1 rounded-full ${
                                  task.cognitive_load === 'deep' ? 'bg-red-500/20 text-red-500' :
                                  task.cognitive_load === 'moderate' ? 'bg-status-warning/20 text-[var(--status-warning)]' :
                                  task.cognitive_load === 'light' ? 'bg-app-action/20 text-app-action' :
                                  'bg-neutral-500/20 text-neutral-500'
                                }`}>
                                  {task.task_type}
                                </span>
                                <span className={`text-xs ${textSecondary}`}>{task.priority} priority</span>
                              </div>
                            </div>
                            <div className="text-right">
                              <div className={`text-2xl font-bold ${
                                task.fit_score >= 80 ? 'text-app-action' :
                                task.fit_score >= 60 ? 'text-[var(--status-warning)]' :
                                task.fit_score >= 40 ? 'text-[var(--status-error)]' :
                                'text-red-500'
                              }`}>
                                {task.fit_score}%
                              </div>
                              <p className={`text-xs ${textSecondary}`}>fit score</p>
                            </div>
                          </div>
                          <p className={`text-sm mt-2 ${textSecondary}`}>{task.recommendation}</p>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Recovery Tab */}
                {activeTab === 'recovery' && recovery && (
                  <div className="space-y-4">
                    <div className={`p-4 rounded-xl ${cardBg} mb-6`}>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className={`text-sm ${textSecondary}`}>Current Energy</p>
                          <p className={`text-2xl font-bold ${textPrimary}`}>{recovery.current_energy}%</p>
                        </div>
                        <div>
                          <p className={`text-sm ${textSecondary}`}>Hours Worked</p>
                          <p className={`text-2xl font-bold ${textPrimary}`}>{recovery.hours_worked}h</p>
                        </div>
                      </div>
                    </div>
                    
                    <h3 className={`font-semibold ${textPrimary}`}>Recovery Recommendations</h3>
                    {recovery.recommendations.map((rec, index) => (
                      <div key={index} className={`p-4 rounded-xl ${cardBg} border-l-4 ${
                        rec.type === 'physical' ? 'border-app-action' :
                        rec.type === 'mental' ? 'border-purple-500' :
                        rec.type === 'visual' ? 'border-neutral-500' :
                        'border-[var(--status-warning)]'
                      }`}>
                        <div className="flex items-start justify-between">
                          <div>
                            <span className={`text-xs px-2 py-1 rounded-full ${
                              rec.type === 'physical' ? 'bg-app-action/20 text-app-action' :
                              rec.type === 'mental' ? 'bg-purple-500/20 text-purple-500' :
                              rec.type === 'visual' ? 'bg-neutral-500/20 text-neutral-500' :
                              'bg-status-warning/20 text-[var(--status-warning)]'
                            }`}>
                              {rec.type}
                            </span>
                            <p className={`font-medium mt-2 ${textPrimary}`}>{rec.activity}</p>
                            <p className={`text-sm mt-1 ${textSecondary}`}>{rec.reason}</p>
                          </div>
                          <span className={`text-sm ${textSecondary}`}>{rec.duration_minutes} min</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Burnout Risk Tab */}
                {activeTab === 'burnout' && (
                  <div className="space-y-6">
                    {!burnoutRisk ? (
                      <div className="flex items-center justify-center py-12">
                        <div className="w-8 h-8 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
                      </div>
                    ) : (
                      <>
                        {/* Risk Level Card */}
                        <div className={`p-6 rounded-2xl ${cardBg} text-center`}>
                          <p className={`text-sm ${textSecondary} mb-3`}>Your Current Burnout Risk</p>
                          <div className={`inline-block px-6 py-3 rounded-full text-xl font-bold ${
                            burnoutRisk.risk_level === 'critical' ? 'bg-red-500/20 text-red-500' :
                            burnoutRisk.risk_level === 'high' ? 'bg-status-error/20 text-[var(--status-error)]' :
                            burnoutRisk.risk_level === 'moderate' ? 'bg-status-warning/20 text-[var(--status-warning)]' :
                            'bg-app-action/20 text-app-action'
                          }`}>
                            {burnoutRisk.risk_level.toUpperCase()}
                          </div>
                          <div className="mt-4">
                            <div className="w-full h-3 bg-[var(--border-light)] dark:bg-neutral-700 rounded-full overflow-hidden">
                              <div 
                                className={`h-full rounded-full transition-all ${
                                  burnoutRisk.risk_score >= 70 ? 'bg-red-500' :
                                  burnoutRisk.risk_score >= 50 ? 'bg-[var(--status-error)]' :
                                  burnoutRisk.risk_score >= 30 ? 'bg-[var(--status-warning)]' :
                                  'bg-app-action'
                                }`}
                                style={{ width: `${burnoutRisk.risk_score}%` }}
                              />
                            </div>
                            <p className={`text-sm mt-2 ${textSecondary}`}>Risk Score: {burnoutRisk.risk_score}/100</p>
                          </div>
                        </div>

                        {/* Warning Indicators */}
                        {burnoutRisk.indicators && burnoutRisk.indicators.length > 0 && (
                          <div className={`p-5 rounded-xl ${cardBg}`}>
                            <h4 className={`font-semibold mb-3 ${textPrimary} flex items-center gap-2`}>
                              <svg className="w-5 h-5 text-[var(--status-warning)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                              </svg>
                              Warning Signs Detected
                            </h4>
                            <div className="space-y-2">
                              {burnoutRisk.indicators.map((indicator, i) => (
                                <div key={i} className="flex items-start gap-3 p-3 rounded-lg bg-status-warning/10 border border-status-warning/20">
                                  <span className="text-[var(--status-warning)] mt-0.5">⚠️</span>
                                  <p className={`text-sm ${textPrimary}`}>{indicator}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Recommendations */}
                        <div className={`p-5 rounded-xl ${cardBg}`}>
                          <h4 className={`font-semibold mb-3 ${textPrimary} flex items-center gap-2`}>
                            <svg className="w-5 h-5 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            Recommendations
                          </h4>
                          <div className="space-y-2">
                            {burnoutRisk.recommendations.map((rec, i) => (
                              <div key={i} className="flex items-start gap-3 p-3 rounded-lg bg-app-action/10 border border-app-action/20">
                                <span className="text-green-600 mt-0.5">✓</span>
                                <p className={`text-sm ${textPrimary}`}>{rec}</p>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Info Box */}
                        <div className={`p-4 rounded-xl bg-purple-500/10 border border-purple-500/20`}>
                          <p className={`text-sm ${textPrimary}`}>
                            <strong>About Burnout Detection:</strong> This analysis looks at your energy patterns, 
                            deep work/recovery ratio, context switching frequency, and sprint effectiveness 
                            over the past 7 days. High or critical risk levels will trigger an automatic 
                            email alert on Mondays.
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Weekly Report Tab */}
                {activeTab === 'report' && (
                  <div className="space-y-6">
                    {!weeklyReport ? (
                      <div className="flex items-center justify-center py-12">
                        <div className="w-8 h-8 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
                      </div>
                    ) : (
                      <>
                        {/* Summary Stats */}
                        <div className="grid grid-cols-4 gap-4">
                          <div className={`p-4 rounded-xl ${cardBg} text-center`}>
                            <p className={`text-3xl font-bold text-red-500`}>{weeklyReport.total_deep_work_hours}h</p>
                            <p className={`text-xs ${textSecondary}`}>Deep Work</p>
                          </div>
                          <div className={`p-4 rounded-xl ${cardBg} text-center`}>
                            <p className="text-3xl font-bold text-[var(--status-warning)]">{weeklyReport.total_focus_hours}h</p>
                            <p className={`text-xs ${textSecondary}`}>Total Focus</p>
                          </div>
                          <div className={`p-4 rounded-xl ${cardBg} text-center`}>
                            <p className={`text-3xl font-bold text-app-action`}>{weeklyReport.sprints_completed}</p>
                            <p className={`text-xs ${textSecondary}`}>Sprints</p>
                          </div>
                          <div className={`p-4 rounded-xl ${cardBg} text-center`}>
                            <p className="text-3xl font-bold text-[var(--status-warning)]">{weeklyReport.average_energy}%</p>
                            <p className={`text-xs ${textSecondary}`}>Avg Energy</p>
                          </div>
                        </div>

                        {/* Patterns */}
                        <div className={`p-5 rounded-xl ${cardBg}`}>
                          <h4 className={`font-semibold mb-3 ${textPrimary}`}>Your Peak Performance</h4>
                          <div className="grid grid-cols-2 gap-4">
                            <div>
                              <p className={`text-sm ${textSecondary} mb-2`}>Best Hours</p>
                              <div className="flex flex-wrap gap-2">
                                {weeklyReport.peak_performance_hours.map(hour => (
                                  <span key={hour} className="px-3 py-1 bg-purple-500/20 text-purple-500 rounded-full text-sm">
                                    {hour}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div>
                              <p className={`text-sm ${textSecondary} mb-2`}>Most Productive Days</p>
                              <div className="flex flex-wrap gap-2">
                                {weeklyReport.most_productive_days.map(day => (
                                  <span key={day} className="px-3 py-1 bg-app-action/20 text-app-action rounded-full text-sm">
                                    {day}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Insights */}
                        <div className={`p-5 rounded-xl ${cardBg}`}>
                          <h4 className={`font-semibold mb-3 ${textPrimary}`}>Insights & Recommendations</h4>
                          <div className="space-y-3">
                            {weeklyReport.insights.map((insight, i) => (
                              <div key={i} className="flex items-start gap-2">
                                <span className="text-purple-500">💡</span>
                                <p className={`text-sm ${textPrimary}`}>{insight}</p>
                              </div>
                            ))}
                            {weeklyReport.recommendations.map((rec, i) => (
                              <div key={i} className="flex items-start gap-2">
                                <span className="text-green-500">✓</span>
                                <p className={`text-sm ${textSecondary}`}>{rec}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
    </AccessibleDialog>
  );
};

export default CognitiveDashboard;
