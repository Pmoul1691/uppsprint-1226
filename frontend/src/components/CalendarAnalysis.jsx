import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const CalendarAnalysis = ({ isDarkMode, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [error, setError] = useState(null);
  const [targetDate, setTargetDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  
  // Theme colors
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--bg-primary)]';
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';

  // Friendly day label, e.g. "Today (Tue, May 19)" or just the date for past/future
  const dayLabel = (() => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const t = new Date(targetDate + "T12:00:00");
    const formatted = t.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    if (targetDate === todayStr) return `Today · ${formatted}`;
    return formatted;
  })();

  const shiftDay = (delta) => {
    const t = new Date(targetDate + "T12:00:00");
    t.setDate(t.getDate() + delta);
    setTargetDate(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`);
    setAnalysis(null);
  };

  const analyzeCalendar = async () => {
    setLoading(true);
    setError(null);

    try {
      // Create an AbortController for timeout (3 minutes for AI analysis)
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 180000); // 3 minute timeout
      
      const response = await fetch(`${API_URL}/api/calendar/analyze-weekly`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          start_date: targetDate,
          end_date: targetDate,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
        }),
        signal: controller.signal
      });
      
      clearTimeout(timeoutId);
      
      if (response.ok) {
        const data = await response.json();
        setAnalysis(data);
      } else {
        const errorData = await response.json();
        setError(errorData.detail || 'Failed to analyze calendar');
      }
    } catch (err) {
      console.error('Analysis error:', err);
      if (err.name === 'AbortError') {
        setError('Analysis is taking longer than expected. Please try again.');
      } else {
        setError('Failed to connect to server. Please check your connection.');
      }
    }
    
    setLoading(false);
  };
  
  const getScoreColor = (score) => {
    if (score >= 80) return 'text-green-500';
    if (score >= 60) return 'text-app-action';
    if (score >= 40) return 'text-[var(--status-warning)]';
    return 'text-red-500';
  };
  
  const getScoreBg = (score) => {
    if (score >= 80) return 'bg-green-500/10 border-green-500/20';
    if (score >= 60) return 'bg-app-action/10 border-app-action/20';
    if (score >= 40) return 'bg-status-warning/10 border-status-warning/20';
    return 'bg-red-500/10 border-red-500/20';
  };
  
  const getPriorityColor = (priority) => {
    switch (priority) {
      case 'high': return 'bg-red-500/10 text-red-500 border-red-500/20';
      case 'medium': return 'bg-app-action/10 text-app-action border-app-action/20';
      case 'low': return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
      default: return 'bg-neutral-500/10 text-neutral-500 border-neutral-500/20';
    }
  };
  
  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.95, opacity: 0 }}
          className={`w-full max-w-4xl max-h-[90vh] ${cardBg} rounded-2xl shadow-2xl overflow-hidden flex flex-col`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className={`p-6 border-b ${borderColor} flex items-center justify-between`}>
            <div>
              <h2 className={`text-xl font-bold ${textPrimary}`}>
                Daily Calendar Analysis
              </h2>
              <p className={`text-sm ${textSecondary} mt-1`}>
                Read your day through the Ultradian lens. Designed to be run every morning.
              </p>
            </div>
            <button
              onClick={onClose}
              className={`p-2 rounded-lg ${textSecondary} hover:${textPrimary} transition-colors`}
            >
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Day picker */}
          <div className={`px-6 py-3 border-b ${borderColor} flex items-center justify-between gap-3`} data-testid="calendar-analysis-day-picker">
            <button
              onClick={() => shiftDay(-1)}
              className={`px-3 py-1.5 rounded-lg text-sm ${textSecondary} hover:${textPrimary} ${isDarkMode ? 'hover:bg-neutral-800' : 'hover:bg-neutral-100'} transition-colors`}
              data-testid="calendar-analysis-prev-day"
            >
              ← Previous day
            </button>
            <div className={`text-sm font-semibold ${textPrimary}`}>
              {dayLabel}
            </div>
            <button
              onClick={() => shiftDay(1)}
              className={`px-3 py-1.5 rounded-lg text-sm ${textSecondary} hover:${textPrimary} ${isDarkMode ? 'hover:bg-neutral-800' : 'hover:bg-neutral-100'} transition-colors`}
              data-testid="calendar-analysis-next-day"
            >
              Next day →
            </button>
          </div>
          
          {/* Content */}
          <div className="flex-1 overflow-y-auto p-6">
            {!analysis && !loading && (
              <div className="text-center py-12">
                <div className="w-20 h-20 mx-auto mb-6 rounded-2xl bg-app-action/10 flex items-center justify-center">
                  <svg className="w-10 h-10 text-app-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                  </svg>
                </div>
                <h3 className={`text-lg font-semibold ${textPrimary} mb-2`}>
                  Read today through the Ultradian lens
                </h3>
                <p className={`${textSecondary} max-w-md mx-auto mb-8`}>
                  See how today's schedule stacks up against the rhythm: sprint blocks,
                  recovery gaps, and where the day is overbooked. One day at a time.
                </p>
                
                <div className={`mb-8 p-4 rounded-xl ${isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'} max-w-lg mx-auto`}>
                  <h4 className={`font-medium ${textPrimary} mb-3`}>What we'll analyze for today:</h4>
                  <ul className={`text-sm ${textSecondary} space-y-2 text-left`}>
                    <li className="flex items-start gap-2">
                      <span className="text-app-action mt-0.5">✓</span>
                      <span><strong>Sprint Structure</strong> · Where your 90-minute focus blocks fit (or don't)</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-app-action mt-0.5">✓</span>
                      <span><strong>Cognitive Recovery</strong> · Whether you have breaks between meetings today</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-app-action mt-0.5">✓</span>
                      <span><strong>Time Allocation</strong> · Where your hours actually go today</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-app-action mt-0.5">✓</span>
                      <span><strong>Next-move tips</strong> · One thing to fix before the day starts</span>
                    </li>
                  </ul>
                </div>
                
                {error && (
                  <div className="mb-4 p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-red-500 text-sm">
                    {error}
                  </div>
                )}
                
                <button
                  onClick={analyzeCalendar}
                  disabled={loading}
                  className="px-8 py-4 bg-app-action text-[var(--app-on-action)] font-semibold rounded-xl hover:bg-app-action-hover transition-colors disabled:opacity-50"
                  data-testid="analyze-calendar-btn"
                >
                  Analyze {dayLabel.startsWith("Today") ? "today" : "this day"}
                </button>
              </div>
            )}
            
            {loading && (
              <div className="text-center py-16">
                <div className="w-16 h-16 mx-auto mb-6 border-4 border-app-action/20 border-t-app-action rounded-full animate-spin" />
                <h3 className={`text-lg font-semibold ${textPrimary} mb-2`}>
                  Reading {dayLabel.startsWith("Today") ? "today" : dayLabel}…
                </h3>
                <p className={`${textSecondary} mb-4`}>
                  Looking at your sprints, recovery gaps, and where the day is overbooked.
                </p>
                <p className={`text-sm ${textSecondary}`}>
                  Usually 10–20 seconds for a single day.
                </p>
              </div>
            )}
            
            {analysis && !loading && (
              <div className="space-y-6">
                {/* Overall Score */}
                <div className={`p-6 rounded-2xl border ${getScoreBg(analysis.overall_score)}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className={`text-lg font-semibold ${textPrimary}`}>Overall Score</h3>
                      <p className={`${textSecondary} text-sm mt-1`}>{analysis.summary}</p>
                    </div>
                    <div className={`text-5xl font-bold ${getScoreColor(analysis.overall_score)}`}>
                      {analysis.overall_score}
                    </div>
                  </div>
                </div>
                
                {/* Multi-Perspective Score Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {/* Productivity */}
                  <div className={`p-4 rounded-xl border ${borderColor} ${cardBg}`}>
                    <div className="text-center">
                      <div className={`text-3xl font-bold ${getScoreColor(analysis.scores?.productivity?.score || analysis.sprint_analysis?.score || 0)}`}>
                        {analysis.scores?.productivity?.score || analysis.sprint_analysis?.score || 0}
                      </div>
                      <h4 className={`font-semibold ${textPrimary} text-sm mt-1`}>Productivity</h4>
                      <p className={`text-xs ${textSecondary} mt-1`}>High-value work time</p>
                    </div>
                  </div>
                  
                  {/* Execution */}
                  <div className={`p-4 rounded-xl border ${borderColor} ${cardBg}`}>
                    <div className="text-center">
                      <div className={`text-3xl font-bold ${getScoreColor(analysis.scores?.execution?.score || 50)}`}>
                        {analysis.scores?.execution?.score || 50}
                      </div>
                      <h4 className={`font-semibold ${textPrimary} text-sm mt-1`}>Execution</h4>
                      <p className={`text-xs ${textSecondary} mt-1`}>Schedule structure</p>
                    </div>
                  </div>
                  
                  {/* Sprint Adherence */}
                  <div className={`p-4 rounded-xl border ${borderColor} ${cardBg}`}>
                    <div className="text-center">
                      <div className={`text-3xl font-bold ${getScoreColor(analysis.scores?.sprint_adherence?.score || 50)}`}>
                        {analysis.scores?.sprint_adherence?.score || 50}
                      </div>
                      <h4 className={`font-semibold ${textPrimary} text-sm mt-1`}>Sprint Adherence</h4>
                      <p className={`text-xs ${textSecondary} mt-1`}>Ultradian alignment</p>
                    </div>
                  </div>
                  
                  {/* Longevity */}
                  <div className={`p-4 rounded-xl border ${
                    analysis.scores?.longevity?.burnout_risk === 'critical' ? 'border-red-500' :
                    analysis.scores?.longevity?.burnout_risk === 'high' ? 'border-[var(--status-error)]' :
                    borderColor
                  } ${cardBg}`}>
                    <div className="text-center">
                      <div className={`text-3xl font-bold ${getScoreColor(analysis.scores?.longevity?.score || analysis.cognitive_recovery?.score || 50)}`}>
                        {analysis.scores?.longevity?.score || analysis.cognitive_recovery?.score || 50}
                      </div>
                      <h4 className={`font-semibold ${textPrimary} text-sm mt-1`}>Longevity</h4>
                      <p className={`text-xs ${
                        analysis.scores?.longevity?.burnout_risk === 'critical' ? 'text-red-500' :
                        analysis.scores?.longevity?.burnout_risk === 'high' ? 'text-[var(--status-error)]' :
                        textSecondary
                      } mt-1`}>
                        {analysis.scores?.longevity?.burnout_risk ? 
                          `Burnout risk: ${analysis.scores.longevity.burnout_risk}` : 
                          'Sustainability'
                        }
                      </p>
                    </div>
                  </div>
                </div>
                
                {/* Burnout Warning */}
                {analysis.scores?.longevity?.warning && (
                  <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30">
                    <div className="flex items-center gap-3">
                      <svg className="w-6 h-6 text-red-500 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                      <div>
                        <p className="text-red-500 font-semibold">{analysis.scores.longevity.warning}</p>
                        <p className={`text-sm ${textSecondary}`}>
                          {analysis.cognitive_recovery?.back_to_back_meetings > 0 && 
                            `${analysis.cognitive_recovery.back_to_back_meetings} back-to-back meetings without breaks. `
                          }
                          {analysis.cognitive_recovery?.utilization_percentage > 70 &&
                            `Calendar is ${analysis.cognitive_recovery.utilization_percentage}% full.`
                          }
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                
                {/* Detailed Score Breakdown */}
                <div className="grid md:grid-cols-2 gap-4">
                  {/* Sprint Analysis */}
                  <div className={`p-5 rounded-xl border ${borderColor} ${cardBg}`}>
                    <div className="flex items-center justify-between mb-3">
                      <h4 className={`font-semibold ${textPrimary}`}>Sprint Structure</h4>
                      <span className={`text-2xl font-bold ${getScoreColor(analysis.sprint_analysis?.score || 0)}`}>
                        {analysis.sprint_analysis?.score || 0}
                      </span>
                    </div>
                    <div className={`space-y-2 text-sm ${textSecondary}`}>
                      <p>Calendar utilization: <span className={textPrimary}>{analysis.cognitive_recovery?.utilization_percentage || 0}%</span></p>
                      <p>Morning protection: <span className={textPrimary}>{analysis.sprint_analysis?.morning_protection || 'N/A'}</span></p>
                    </div>
                    {analysis.sprint_analysis?.issues?.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-neutral-700">
                        <p className="text-xs text-red-400 font-medium mb-1">Issues:</p>
                        <ul className="text-xs text-red-400 space-y-1">
                          {analysis.sprint_analysis.issues.slice(0, 2).map((issue, i) => (
                            <li key={i}>• {issue}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  
                  {/* Cognitive Recovery */}
                  <div className={`p-5 rounded-xl border ${borderColor} ${cardBg}`}>
                    <div className="flex items-center justify-between mb-3">
                      <h4 className={`font-semibold ${textPrimary}`}>Cognitive Recovery</h4>
                      <span className={`text-2xl font-bold ${getScoreColor(analysis.cognitive_recovery?.score || 0)}`}>
                        {analysis.cognitive_recovery?.score || 0}
                      </span>
                    </div>
                    <div className={`space-y-2 text-sm ${textSecondary}`}>
                      <p>Daily recovery: <span className={textPrimary}>{analysis.cognitive_recovery?.daily_recovery_hours || 0}h</span></p>
                      <p>Back-to-back meetings: <span className={analysis.cognitive_recovery?.back_to_back_meetings > 3 ? 'text-red-400' : textPrimary}>
                        {analysis.cognitive_recovery?.back_to_back_meetings || 0}
                      </span></p>
                    </div>
                    {analysis.cognitive_recovery?.issues?.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-neutral-700">
                        <p className="text-xs text-red-400 font-medium mb-1">Issues:</p>
                        <ul className="text-xs text-red-400 space-y-1">
                          {analysis.cognitive_recovery.issues.slice(0, 2).map((issue, i) => (
                            <li key={i}>• {issue}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
                
                {/* Time Allocation */}
                <div className={`p-5 rounded-xl border ${borderColor} ${cardBg}`}>
                  <h4 className={`font-semibold ${textPrimary} mb-4`}>Time Allocation</h4>
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    {[
                      { key: 'revenue', label: 'Revenue', color: 'bg-app-action' },
                      { key: 'creative', label: 'Creative', color: 'bg-purple-500' },
                      { key: 'relationship', label: 'Relationship', color: 'bg-green-500' },
                      { key: 'administrative', label: 'Admin', color: 'bg-neutral-500' },
                      { key: 'development', label: 'Development', color: 'bg-blue-500' },
                    ].map(({ key, label, color }) => (
                      <div key={key} className="text-center">
                        <div className={`text-2xl font-bold ${textPrimary}`}>
                          {Math.round(analysis.time_allocation?.[`${key}_percentage`] || 0)}%
                        </div>
                        <div className={`text-xs ${textSecondary} flex items-center justify-center gap-1`}>
                          <span className={`w-2 h-2 rounded-full ${color}`}></span>
                          {label}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 pt-4 border-t border-neutral-700">
                    <div className="flex items-center justify-between">
                      <span className={textSecondary}>First 3 Sprints (High-Value Work)</span>
                      <span className={`font-bold ${analysis.time_allocation?.first_3_sprints_percentage >= 50 ? 'text-green-500' : 'text-[var(--status-warning)]'}`}>
                        {Math.round(analysis.time_allocation?.first_3_sprints_percentage || 0)}%
                      </span>
                    </div>
                  </div>
                </div>
                
                {/* Reorganization Suggestions */}
                {analysis.reorganization_suggestions?.length > 0 && (
                  <div className={`p-5 rounded-xl border ${borderColor} ${cardBg}`}>
                    <h4 className={`font-semibold ${textPrimary} mb-4`}>Reorganization Suggestions</h4>
                    <div className="space-y-4">
                      {analysis.reorganization_suggestions.map((suggestion, i) => (
                        <div key={i} className={`p-4 rounded-lg ${isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'}`}>
                          <div className="flex items-start gap-3">
                            <span className={`px-2 py-1 rounded text-xs font-medium border ${getPriorityColor(suggestion.priority)}`}>
                              {suggestion.priority?.toUpperCase()}
                            </span>
                            <div className="flex-1">
                              <p className={`font-medium ${textPrimary}`}>{suggestion.current_issue}</p>
                              <p className={`text-sm ${textSecondary} mt-1`}>
                                <strong className="text-app-action">Suggestion:</strong> {suggestion.suggested_change}
                              </p>
                              <p className={`text-sm ${textSecondary} mt-1`}>
                                <strong className="text-green-500">Impact:</strong> {suggestion.expected_impact}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                
                {/* Ideal Day Schedule */}
                {analysis.ideal_day && (
                  <div className={`p-5 rounded-xl border-2 border-app-action/30 ${cardBg}`}>
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-10 h-10 rounded-lg bg-app-action/10 flex items-center justify-center">
                        <svg className="w-5 h-5 text-app-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                        </svg>
                      </div>
                      <div>
                        <h4 className={`font-semibold ${textPrimary}`}>{analysis.ideal_day.title}</h4>
                        <p className={`text-sm ${textSecondary}`}>{analysis.ideal_day.subtitle}</p>
                      </div>
                    </div>
                    
                    {/* Current Schedule vs Ideal Schedule */}
                    <div className="grid md:grid-cols-2 gap-6 mt-6">
                      {/* Current Schedule */}
                      {analysis.ideal_day.current_schedule?.length > 0 && (
                        <div>
                          <h5 className={`text-sm font-semibold ${textSecondary} uppercase mb-3 flex items-center gap-2`}>
                            <span className="w-2 h-2 rounded-full bg-red-500"></span>
                            Your Current Schedule
                          </h5>
                          <div className="space-y-2">
                            {analysis.ideal_day.current_schedule.map((item, i) => (
                              <div 
                                key={i}
                                className={`flex items-center gap-3 p-2 rounded-lg ${isDarkMode ? 'bg-neutral-800/50' : 'bg-[var(--section-tint)]'}`}
                              >
                                <div className={`w-20 text-xs font-medium ${textSecondary}`}>
                                  {item.time}
                                </div>
                                <div 
                                  className="w-2 h-2 rounded-full flex-shrink-0"
                                  style={{ backgroundColor: item.color }}
                                />
                                <div className="flex-1">
                                  <p className={`text-sm ${textPrimary} truncate`}>{item.activity}</p>
                                  <p className={`text-xs ${textSecondary}`}>{item.category}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      
                      {/* Ideal Schedule */}
                      <div>
                        <h5 className={`text-sm font-semibold ${textSecondary} uppercase mb-3 flex items-center gap-2`}>
                          <span className="w-2 h-2 rounded-full bg-green-500"></span>
                          Ideal Ultradian Schedule
                        </h5>
                        <div className="space-y-2">
                          {analysis.ideal_day.ideal_schedule?.map((block, i) => (
                            <div 
                              key={i} 
                              className={`p-2 rounded-lg ${
                                block.is_recovery 
                                  ? 'bg-green-500/10 border border-green-500/20' 
                                  : block.is_open
                                    ? isDarkMode ? 'bg-neutral-800/30 border border-dashed border-neutral-700' : 'bg-[var(--surface)] border border-dashed border-[var(--border-light)]'
                                    : isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'
                              }`}
                            >
                              {/* Sprint Header */}
                              <div className="flex items-center gap-2 mb-1">
                                <div 
                                  className="w-2 h-2 rounded-full flex-shrink-0"
                                  style={{ backgroundColor: block.color }}
                                />
                                <span className={`text-xs font-medium ${textSecondary}`}>
                                  {block.time}
                                </span>
                                {block.sprint > 0 && (
                                  <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${isDarkMode ? 'bg-neutral-700' : 'bg-[var(--border-light)]'} ${textSecondary}`}>
                                    Sprint {block.sprint}
                                  </span>
                                )}
                                <span className={`text-xs font-medium ${textPrimary}`}>
                                  {block.label}
                                </span>
                              </div>
                              
                              {/* Events in this sprint */}
                              {block.events && block.events.length > 0 ? (
                                <div className="ml-4 space-y-1">
                                  {block.events.map((event, j) => (
                                    <div key={j} className="flex items-center gap-2">
                                      <div 
                                        className="w-1.5 h-1.5 rounded-full"
                                        style={{ backgroundColor: event.color }}
                                      />
                                      <span className={`text-sm ${textPrimary} truncate`}>
                                        {event.title}
                                      </span>
                                      {event.original_time && (
                                        <span className={`text-xs ${textSecondary}`}>
                                          (from {event.original_time})
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : block.is_open ? (
                                <p className={`text-xs ${textSecondary} ml-4 italic`}>
                                  {block.suggestion || 'Open slot - schedule high-value work'}
                                </p>
                              ) : block.is_recovery ? (
                                <p className={`text-xs text-green-500 ml-4`}>
                                  {block.description}
                                </p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    
                    {/* Improvement Notes */}
                    {analysis.ideal_day.improvement_notes?.length > 0 && (
                      <div className="mt-6 p-4 rounded-lg bg-app-action/5 border border-app-action/20">
                        <h5 className="text-sm font-semibold text-app-action mb-2">How to Improve Today</h5>
                        <ul className="space-y-1">
                          {analysis.ideal_day.improvement_notes.map((note, i) => (
                            <li key={i} className={`text-sm ${textSecondary} flex items-start gap-2`}>
                              <span className="text-app-action mt-0.5">→</span>
                              <span>{note}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    
                    {/* Key Principles */}
                    {analysis.ideal_day.key_principles?.length > 0 && (
                      <div className={`mt-4 p-4 rounded-lg ${isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'}`}>
                        <h5 className={`text-sm font-semibold ${textPrimary} mb-2`}>Ultradian Principles</h5>
                        <ul className="grid md:grid-cols-2 gap-1">
                          {analysis.ideal_day.key_principles.map((principle, i) => (
                            <li key={i} className={`text-xs ${textSecondary} flex items-start gap-2`}>
                              <span className="text-app-action mt-0.5">•</span>
                              <span>{principle}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                
                {/* Quick Wins */}
                {analysis.quick_wins?.length > 0 && (
                  <div className={`p-5 rounded-xl border ${borderColor} ${cardBg}`}>
                    <h4 className={`font-semibold ${textPrimary} mb-3`}>
                      Quick wins for {dayLabel.startsWith("Today") ? "today" : "this day"}
                    </h4>
                    <ul className="space-y-2">
                      {analysis.quick_wins.map((win, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="text-app-action">⚡</span>
                          <span className={textSecondary}>{win}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                
                {/* Weekly Action Plan, only show when analyzing a multi-day range.
                    For single-day analysis the per-day rows are noise; the Quick Wins
                    above already covers the day's action items. */}
                
                {/* Re-analyze Button */}
                <div className="text-center pt-4">
                  <button
                    onClick={analyzeCalendar}
                    className={`px-6 py-3 rounded-xl border ${borderColor} ${textSecondary} hover:text-app-action hover:border-app-action transition-colors`}
                    data-testid="calendar-analysis-rerun"
                  >
                    Re-read {dayLabel.startsWith("Today") ? "today" : "this day"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default CalendarAnalysis;
