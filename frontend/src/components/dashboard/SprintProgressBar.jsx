import { useState, useEffect } from 'react';
import { SPRINT_SCHEDULE, getSprintProgressPercent } from '@/utils/constants';
import { getCurrentSprint } from '@/utils/sprintUtils';
import useDailySprintTarget from '@/hooks/useDailySprintTarget';

const SprintProgressBar = () => {
  const { count } = useDailySprintTarget();
  const [currentSprint, setCurrentSprint] = useState(getCurrentSprint());
  const [progress, setProgress] = useState(0);
  
  useEffect(() => {
    const updateProgress = () => {
      const sprint = getCurrentSprint();
      setCurrentSprint(sprint);
      setProgress(getSprintProgressPercent(sprint));
    };
    
    updateProgress();
    const interval = setInterval(updateProgress, 1000);
    return () => clearInterval(interval);
  }, []);
  
  return (
    <div className="mb-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4" data-testid="sprint-progress-bar">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className={`h-3 w-3 rounded-full ${currentSprint?.isRecovery ? 'bg-[var(--recovery)]' : 'bg-app-action'}`} />
          <span className="font-medium text-[var(--ink)]">
            {currentSprint ? (currentSprint.isRecovery ? `Recovery after Sprint ${currentSprint.id}` : `Sprint ${currentSprint.id}: ${currentSprint.name}`) : "Outside Sprint Hours"}
          </span>
        </div>
        {currentSprint && (
          <span className={`text-xs px-3 py-1 rounded-full ${
            currentSprint.type === "NON-NEGOTIABLE" 
              ? "bg-app-action/15 text-app-action"
              : "bg-[var(--section-tint)] text-[var(--text-secondary)]"
          }`}>
            {currentSprint.type}
          </span>
        )}
      </div>
      
      <div className="flex gap-1">
        {SPRINT_SCHEDULE.slice(0, count).map((sprint) => (
          <div key={sprint.id} className="flex-1">
            <div className={`h-2 rounded-full ${
              currentSprint?.id === sprint.id && !currentSprint?.isRecovery ? 'bg-app-action' :
              currentSprint?.id === sprint.id && currentSprint?.isRecovery ? 'bg-[var(--status-success)]' :
              sprint.id < (currentSprint?.id || 0) ? 'bg-[var(--line-strong)]' : 'bg-[var(--border-light)]'
            }`} />
            <p className="mt-1 text-center text-xs text-[var(--text-light)]">{sprint.id}</p>
          </div>
        ))}
      </div>
      
      {currentSprint && (
        <div className="mt-3">
          <div className="h-1 overflow-hidden rounded-full bg-[var(--border-light)]">
            <div className={`h-full ${currentSprint.isRecovery ? 'bg-[var(--recovery)]' : 'bg-app-action'}`}
              style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">{currentSprint.description}</p>
        </div>
      )}
    </div>
  );
};

export default SprintProgressBar;
