// /app/frontend/src/components/community/ProgressRingAvatar.jsx
/**
 * Animated Progress Ring Avatar Component
 * Shows a circular progress ring around member avatars indicating daily sprint progress
 */

import React from 'react';
import { motion } from 'framer-motion';

const ProgressRingAvatar = ({ 
  member, 
  size = 'md', 
  maxSprints = 6, 
  isDarkMode = true,
  showStatus = true,
  onClick 
}) => {
  const sprintsToday = member?.sprints_today || 0;
  const progress = Math.min(100, (sprintsToday / maxSprints) * 100);
  
  // Size configurations
  const sizeConfig = {
    sm: { container: 40, ring: 44, stroke: 3, avatar: 32, fontSize: 'text-xs' },
    md: { container: 48, ring: 56, stroke: 4, avatar: 40, fontSize: 'text-sm' },
    lg: { container: 64, ring: 72, stroke: 4, avatar: 56, fontSize: 'text-base' },
    xl: { container: 80, ring: 92, stroke: 5, avatar: 72, fontSize: 'text-lg' }
  };
  
  const config = sizeConfig[size] || sizeConfig.md;
  const radius = (config.ring - config.stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progress / 100) * circumference;
  
  // Progress color uses Mist + Coral action and recovery semantic tokens.
  const getProgressColor = () => {
    if (progress >= 100) return 'var(--status-recovery)';
    if (progress >= 66) return 'var(--app-action)';
    if (progress >= 33) return 'var(--status-info)';
    return isDarkMode ? '#5F6368' : '#DADCE0'; // Gray - just starting
  };
  
  // Status indicator colors, Execute=red / Recover=green sprint-phase semantic
  // is preserved; other statuses use semantic action/neutral colors.
  const statusColors = {
    'Executing': 'var(--app-action)',
    'Recovery': 'var(--status-recovery)',
    'Planning': 'var(--status-info)',
    'Idle': isDarkMode ? '#5F6368' : '#9AA0A6'
  };
  
  const statusColor = statusColors[member?.status] || statusColors['Idle'];
  const isExecuting = member?.status === 'Executing';
  
  return (
    <div 
      className={`relative inline-flex items-center justify-center cursor-pointer group`}
      style={{ width: config.ring, height: config.ring }}
      onClick={onClick}
      data-testid={`progress-avatar-${member?.user_id}`}
    >
      {/* SVG Progress Ring */}
      <svg
        className="absolute transform -rotate-90"
        width={config.ring}
        height={config.ring}
      >
        {/* Background ring */}
        <circle
          cx={config.ring / 2}
          cy={config.ring / 2}
          r={radius}
          fill="none"
          stroke={isDarkMode ? '#292a2d' : '#E8EAED'}
          strokeWidth={config.stroke}
        />
        
        {/* Progress ring */}
        <motion.circle
          cx={config.ring / 2}
          cy={config.ring / 2}
          r={radius}
          fill="none"
          stroke={getProgressColor()}
          strokeWidth={config.stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: circumference }}
          animate={{ strokeDashoffset }}
          transition={{ duration: 1, ease: "easeOut" }}
          className={progress >= 100 ? 'drop-shadow-[0_0_6px_rgba(34,197,94,0.5)]' : ''}
        />
      </svg>
      
      {/* Avatar */}
      <div 
        className="absolute rounded-full overflow-hidden flex items-center justify-center"
        style={{ width: config.avatar, height: config.avatar }}
      >
        {member?.picture ? (
          <img 
            src={member.picture} 
            alt={member.name || 'Member'} 
            className="w-full h-full object-cover"
          />
        ) : (
          <div 
            className={`w-full h-full flex items-center justify-center font-bold ${config.fontSize} ${
              isDarkMode ? 'bg-neutral-700 text-neutral-300' : 'bg-neutral-200 text-neutral-600'
            }`}
          >
            {member?.name?.charAt(0)?.toUpperCase() || '?'}
          </div>
        )}
      </div>
      
      {/* Status indicator dot */}
      {showStatus && (
        <div 
          className="absolute bottom-0 right-0 rounded-full border-2"
          style={{ 
            width: config.stroke * 3,
            height: config.stroke * 3,
            backgroundColor: statusColor,
            borderColor: isDarkMode ? '#202124' : '#ffffff'
          }}
        >
          {/* Pulse animation for executing */}
          {isExecuting && (
            <span 
              className="absolute inset-0 rounded-full animate-ping"
              style={{ backgroundColor: statusColor, opacity: 0.75 }}
            />
          )}
        </div>
      )}
      
      {/* Sprint count badge (shows on hover) */}
      <div className={`absolute -bottom-1 left-1/2 transform -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity ${
        isDarkMode ? 'bg-neutral-800' : 'bg-white'
      } px-1.5 py-0.5 rounded-full shadow-lg`}>
        <span className="text-[10px] font-bold text-app-action">
          {sprintsToday}/{maxSprints}
        </span>
      </div>
      
      {/* Completion celebration glow */}
      {progress >= 100 && (
        <motion.div
          className="absolute inset-0 rounded-full"
          initial={{ opacity: 0, scale: 1 }}
          animate={{ 
            opacity: [0, 0.5, 0],
            scale: [1, 1.2, 1.4]
          }}
          transition={{ 
            duration: 2,
            repeat: Infinity,
            ease: "easeOut"
          }}
          style={{
            background: 'radial-gradient(circle, rgba(34,197,94,0.3) 0%, transparent 70%)'
          }}
        />
      )}
    </div>
  );
};

export default ProgressRingAvatar;
