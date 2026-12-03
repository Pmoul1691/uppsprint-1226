import React from 'react';

const CircularTimer = ({ 
  timeRemaining, 
  totalTime, 
  phase = 'execution', // 'execution' or 'recovery'
  sprintDuration = 75,
  breakDuration = 15,
  isDarkMode = false 
}) => {
  // Calculate the full cycle time (sprint + break)
  const fullCycleTime = (sprintDuration + breakDuration) * 60;
  
  // Calculate total elapsed time in the full cycle
  const elapsedInPhase = phase === 'execution' 
    ? (sprintDuration * 60) - timeRemaining 
    : (sprintDuration * 60) + ((breakDuration * 60) - timeRemaining);
  
  const radius = 120;
  const circumference = 2 * Math.PI * radius;
  
  // Calculate segment lengths based on sprint/break ratio
  const sprintPercent = sprintDuration / (sprintDuration + breakDuration);
  const breakPercent = breakDuration / (sprintDuration + breakDuration);
  const sprintLength = circumference * sprintPercent;
  const breakLength = circumference * breakPercent;
  
  // Calculate progress fill
  const progressPercent = elapsedInPhase / fullCycleTime;
  const progressFill = progressPercent * circumference;
  
  // Format time as MM:SS
  const formatTime = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Colors
  const executionColor = '#ea4335'; // Crimson red
  const breakColor = '#0F9D58'; // Green
  const executionBgColor = isDarkMode ? '#4A1A1A' : '#FCE8E6'; // Light red bg
  const breakBgColor = isDarkMode ? '#1A3A1A' : '#E6F4EA'; // Light green bg
  const textColor = isDarkMode ? '#ffffff' : '#202124';
  const secondaryTextColor = isDarkMode ? '#9AA0A6' : '#5f6368';
  const activeColor = phase === 'recovery' ? breakColor : executionColor;

  return (
    <div className="relative flex flex-col items-center justify-center">
      {/* Circular Progress */}
      <div className="relative">
        <svg width="280" height="280" className="transform -rotate-90">
          {/* Background: Sprint segment (execution) - light red */}
          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke={executionBgColor}
            strokeWidth="14"
            strokeDasharray={`${sprintLength} ${circumference}`}
            strokeDashoffset="0"
          />
          {/* Background: Break segment - light green */}
          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke={breakBgColor}
            strokeWidth="14"
            strokeDasharray={`${breakLength} ${circumference}`}
            strokeDashoffset={-sprintLength}
          />
          
          {/* Progress fill - red for execution, green for break */}
          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke={activeColor}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference - progressFill}
            className="transition-all duration-1000 ease-linear"
          />
          
          {/* Glow effect */}
          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke={activeColor}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference - progressFill}
            className="transition-all duration-1000 ease-linear"
            style={{ filter: `drop-shadow(0 0 10px ${activeColor}50)` }}
          />
          
          {/* Segment divider marker */}
          <circle
            cx="140"
            cy="140"
            r={radius}
            fill="none"
            stroke={isDarkMode ? '#333' : 'white'}
            strokeWidth="16"
            strokeDasharray={`3 ${circumference - 3}`}
            strokeDashoffset={-sprintLength + 1.5}
          />
        </svg>
        
        {/* Center content */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {/* Phase indicator */}
          <div className="flex items-center gap-2 mb-2">
            <div 
              className="w-2.5 h-2.5 rounded-full animate-pulse"
              style={{ backgroundColor: activeColor }}
            />
            <span 
              className="text-sm font-semibold uppercase tracking-wider"
              style={{ color: activeColor }}
            >
              {phase === 'recovery' ? 'Break' : 'Focus'}
            </span>
          </div>
          
          {/* Main time display */}
          <span 
            className="text-6xl font-bold tracking-tight font-mono"
            style={{ color: textColor }}
          >
            {formatTime(timeRemaining)}
          </span>
          
          {/* Duration legend */}
          <div className="flex items-center gap-4 mt-4">
            <div className="flex items-center gap-1.5">
              <span 
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: executionColor }}
              />
              <span 
                className="text-sm font-medium"
                style={{ color: phase === 'execution' ? executionColor : secondaryTextColor }}
              >
                {sprintDuration}m focus
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span 
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: breakColor }}
              />
              <span 
                className="text-sm font-medium"
                style={{ color: phase === 'recovery' ? breakColor : secondaryTextColor }}
              >
                {breakDuration}m break
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CircularTimer;
