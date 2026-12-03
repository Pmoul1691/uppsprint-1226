import { useState, useEffect } from 'react';
import { cognitiveColors } from '@/utils/constants';
import { getCurrentSprint, getCognitiveRecommendation } from '@/utils/sprintUtils';

const WhatsNextButton = ({ commitments, onSelectTask, isDarkMode }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [recommendation, setRecommendation] = useState(null);
  
  useEffect(() => {
    const updateRecommendation = () => {
      const currentSprint = getCurrentSprint();
      setRecommendation(getCognitiveRecommendation(currentSprint, commitments));
    };
    updateRecommendation();
    const interval = setInterval(updateRecommendation, 60000);
    return () => clearInterval(interval);
  }, [commitments]);
  
  if (!recommendation) return null;
  
  return (
    <div className="relative">
      <button data-testid="whats-next-btn" onClick={() => setIsOpen(!isOpen)}
        className={`px-6 py-3 rounded-xl font-medium shadow-md transition-all flex items-center gap-2 ${isDarkMode ? 'bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)]' : 'bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)]'}`}>
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
        What's Next?
      </button>
      
      {isOpen && (
        <div className={`absolute top-full right-0 mt-2 w-96 rounded-2xl shadow-xl border p-6 z-50 ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`} data-testid="whats-next-panel">
          <div className="flex items-center justify-between mb-4">
            <h3 className={`font-semibold text-lg ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>{recommendation.message}</h3>
            <button onClick={() => setIsOpen(false)} className={isDarkMode ? 'text-neutral-400 hover:text-app-action' : 'text-[var(--text-light)] hover:text-app-action'}>
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          
          {recommendation.type === "recovery" ? (
            <div className="space-y-3">
              <div className={`rounded-xl p-4 ${isDarkMode ? 'bg-[#0F9D58]/20 border border-[#0F9D58]/40' : 'bg-[#0F9D58]/15 border border-[#0F9D58]/30'}`}>
                <p className={`font-medium mb-2 ${isDarkMode ? 'text-[#81C995]' : 'text-[var(--status-success)]'}`}>Recovery is NOT optional</p>
                <p className={`text-sm ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[var(--text-secondary)]'}`}>Your brain needs 15-20 minutes to clear stress hormones and replenish glucose.</p>
              </div>
              <ul className="space-y-2">
                {recommendation.suggestions.map((s, i) => (
                  <li key={i} className={`flex items-center gap-2 ${isDarkMode ? 'text-[#9AA0A6]' : 'text-[var(--text-secondary)]'}`}>
                    <span className="w-2 h-2 rounded-full bg-[var(--status-success)]" />
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="space-y-3">
              {recommendation.sprint && (
                <div className={`text-xs px-3 py-1 rounded-full inline-block ${
                  recommendation.sprint.type === "NON-NEGOTIABLE" 
                    ? "bg-app-action/15 text-app-action"
                    : (isDarkMode ? "bg-[#3c4043] text-neutral-400" : "bg-[var(--section-tint)] text-[var(--text-secondary)]")
                }`}>
                  {recommendation.sprint.type} • {recommendation.sprint.cognitiveLevel.toUpperCase()} cognitive demand
                </div>
              )}
              
              {recommendation.recommendedTasks.length > 0 ? (
                <>
                  <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>Based on your biology and current sprint:</p>
                  {recommendation.recommendedTasks.map((task) => (
                    <button key={task.id} onClick={() => { onSelectTask(task); setIsOpen(false); }}
                      className={`w-full text-left p-4 rounded-xl border transition-all ${isDarkMode ? 'border-[#3c4043] hover:border-app-action/50 hover:bg-app-action/10' : 'border-[var(--border-light)] hover:border-app-action/50 hover:bg-app-action/5'}`}>
                      <div className="flex items-center justify-between mb-1">
                        <span className={`font-medium ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>{task.title}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full border ${cognitiveColors[task.cognitiveLoad]}`}>
                          {task.cognitiveLoad}
                        </span>
                      </div>
                      <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>{task.estimatedMinutes} min • Sprint {task.sprintSlot}</p>
                    </button>
                  ))}
                </>
              ) : (
                <p className={isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}>No matching tasks. Consider adding tasks aligned with this sprint's cognitive level.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default WhatsNextButton;
