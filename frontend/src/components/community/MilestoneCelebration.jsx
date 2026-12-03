// /app/frontend/src/components/community/MilestoneCelebration.jsx
/**
 * Milestone Celebration Component
 * Shows a celebratory popup with confetti when members hit milestones (10/25/50/100 sprints)
 */

import React, { useEffect, useState, useCallback } from 'react';
import PopupCloseButton from '../PopupCloseButton';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import { motion, AnimatePresence } from 'framer-motion';
import { Flame, Gem, Sparkles, Star, Trophy, Crown } from 'lucide-react';

// Confetti particle component
const ConfettiParticle = ({ color, delay, startX }) => {
  const randomRotation = Math.random() * 360;
  const randomDuration = 2 + Math.random() * 2;
  const randomX = startX + (Math.random() - 0.5) * 200;
  
  return (
    <motion.div
      className="absolute w-3 h-3 rounded-sm"
      style={{ 
        backgroundColor: color,
        left: '50%',
        top: '30%'
      }}
      initial={{ 
        x: 0, 
        y: 0, 
        rotate: 0, 
        opacity: 1,
        scale: 1
      }}
      animate={{ 
        x: randomX, 
        y: 400, 
        rotate: randomRotation + 720,
        opacity: 0,
        scale: 0.5
      }}
      transition={{ 
        duration: randomDuration, 
        delay: delay,
        ease: "easeOut"
      }}
    />
  );
};

// Milestone configurations
const MILESTONES = {
  10: {
    title: "First Milestone!",
    subtitle: "10 Sprints Completed",
    icon: Star,
    message: "You're building momentum! Keep it up.",
    colors: ['var(--app-action)', 'var(--recovery)', 'var(--ink-3)']
  },
  25: {
    title: "Quarter Century!",
    subtitle: "25 Sprints Completed",
    icon: Flame,
    message: "You're on fire! Your consistency is impressive.",
    colors: ['var(--app-action)', 'var(--recovery)', 'var(--ink-3)']
  },
  50: {
    title: "Half Century Hero!",
    subtitle: "50 Sprints Completed",
    icon: Trophy,
    message: "Incredible dedication! You're in the top tier.",
    colors: ['var(--app-action)', 'var(--recovery)', 'var(--ink-3)']
  },
  100: {
    title: "Century Champion!",
    subtitle: "100 Sprints Completed",
    icon: Crown,
    message: "Legendary achievement! You're an inspiration to the circle.",
    colors: ['var(--app-action)', 'var(--recovery)', 'var(--ink-3)']
  },
  250: {
    title: "Sprint Master!",
    subtitle: "250 Sprints Completed",
    icon: Gem,
    message: "Elite status achieved! You've mastered the rhythm.",
    colors: ['var(--recovery)', 'var(--ink-3)', 'var(--app-action)']
  },
  500: {
    title: "Ultradian Legend!",
    subtitle: "500 Sprints Completed",
    icon: Sparkles,
    message: "You've reached legendary status. Truly extraordinary!",
    colors: ['var(--app-action)', 'var(--recovery)', 'var(--ink-3)']
  }
};

const MilestoneCelebration = ({ 
  member, 
  milestone, 
  isDarkMode = true, 
  onClose,
  autoClose = true,
  autoCloseDelay = 6000
}) => {
  const [confettiParticles, setConfettiParticles] = useState([]);
  
  const config = MILESTONES[milestone] || MILESTONES[10];
  
  // Generate confetti particles
  useEffect(() => {
    const particles = [];
    const particleCount = milestone >= 100 ? 60 : milestone >= 50 ? 40 : 25;
    
    for (let i = 0; i < particleCount; i++) {
      particles.push({
        id: i,
        color: config.colors[i % config.colors.length],
        delay: Math.random() * 0.5,
        startX: (Math.random() - 0.5) * 100
      });
    }
    setConfettiParticles(particles);
  }, [milestone, config.colors]);
  
  // Auto close
  useEffect(() => {
    if (autoClose) {
      const timer = setTimeout(() => {
        onClose?.();
      }, autoCloseDelay);
      return () => clearTimeout(timer);
    }
  }, [autoClose, autoCloseDelay, onClose]);
  
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  
  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose?.(); }}
      title={config.title}
      description={`Milestone ${milestone} reached.`}
      overlayClassName="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[100] p-4"
      className="relative w-full max-w-md"
      testId="milestone-celebration"
    >
      {/* Confetti container */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        {confettiParticles.map(particle => (
          <ConfettiParticle
            key={particle.id}
            color={particle.color}
            delay={particle.delay}
            startX={particle.startX}
          />
        ))}
      </div>
      
      {/* Main celebration card */}
      <motion.div
        initial={{ opacity: 0, scale: 0.8, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.8, y: 20 }}
        transition={{ type: "spring", duration: 0.6 }}
        className={`${bgColor} rounded-3xl p-8 max-w-md w-full text-center relative overflow-hidden`}
      >
        <PopupCloseButton onClose={onClose} label="Close celebration" />
        {/* Background glow effect */}
        <div 
          className="absolute inset-0 opacity-20"
          style={{
            background: `radial-gradient(circle at 50% 30%, color-mix(in srgb, ${config.colors[0]} 25%, transparent) 0%, transparent 70%)`
          }}
        />
        
        {/* Content */}
        <div className="relative z-10">
          {/* Milestone icon */}
          <motion.div
            className="mb-4 flex justify-center text-[var(--app-action)]"
            initial={{ scale: 0 }}
            animate={{ scale: [0, 1.2, 1] }}
            transition={{ delay: 0.2, duration: 0.5 }}
          >
            <config.icon size={56} strokeWidth={1.5} aria-hidden="true" />
          </motion.div>
          
          {/* Title */}
          <motion.h2
            className={`text-3xl font-bold ${textPrimary} mb-2`}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
          >
            {config.title}
          </motion.h2>
          
          {/* Subtitle with milestone count */}
          <motion.div
            className="mb-4"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4 }}
          >
            <span 
              className="text-xl font-semibold px-4 py-1 rounded-full"
              style={{ 
                backgroundColor: `color-mix(in srgb, ${config.colors[0]} 13%, transparent)`,
                color: config.colors[0]
              }}
            >
              {config.subtitle}
            </span>
          </motion.div>
          
          {/* Member info */}
          {member && (
            <motion.div
              className="flex items-center justify-center gap-3 mb-4"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.5 }}
            >
              {member.picture ? (
                <img 
                  src={member.picture} 
                  alt={member.name} 
                  className="w-12 h-12 rounded-full ring-2 ring-app-action"
                />
              ) : (
                <div className={`w-12 h-12 rounded-full flex items-center justify-center font-bold ring-2 ring-app-action ${
                  isDarkMode ? 'bg-neutral-700 text-white' : 'bg-neutral-200 text-neutral-700'
                }`}>
                  {member.name?.charAt(0) || '?'}
                </div>
              )}
              <span className={`text-lg font-medium ${textPrimary}`}>
                {member.name}
              </span>
            </motion.div>
          )}
          
          {/* Message */}
          <motion.p
            className={`${textSecondary} mb-6`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.6 }}
          >
            {config.message}
          </motion.p>
          
          {/* Celebrate button */}
          <motion.button
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.7 }}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onClose}
            className="rounded-full bg-app-action px-8 py-3 font-semibold text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover"
            data-testid="milestone-celebrate-btn"
          >
            Celebrate
          </motion.button>
          
          {/* Auto-close indicator */}
          {autoClose && (
            <motion.div
              className="mt-4 h-1 bg-neutral-700 rounded-full overflow-hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.8 }}
            >
              <motion.div
                className="h-full rounded-full"
                style={{ backgroundColor: config.colors[0] }}
                initial={{ width: '100%' }}
                animate={{ width: '0%' }}
                transition={{ duration: autoCloseDelay / 1000, ease: 'linear' }}
              />
            </motion.div>
          )}
        </div>
      </motion.div>
    </AccessibleDialog>
  );
};

// Hook to check for milestones
export const useMilestoneCheck = (totalSprints, previousSprints) => {
  const [milestone, setMilestone] = useState(null);
  
  useEffect(() => {
    const milestoneValues = Object.keys(MILESTONES).map(Number).sort((a, b) => a - b);
    
    for (const m of milestoneValues) {
      if (totalSprints >= m && previousSprints < m) {
        setMilestone(m);
        break;
      }
    }
  }, [totalSprints, previousSprints]);
  
  const clearMilestone = useCallback(() => {
    setMilestone(null);
  }, []);
  
  return { milestone, clearMilestone };
};

export default MilestoneCelebration;
