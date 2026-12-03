// /app/frontend/src/components/ui/skeleton-loaders.jsx
/**
 * Skeleton Loader Components for Upsprint
 * Provides polished loading states instead of spinners
 */

import React from 'react';
import { motion } from 'framer-motion';

// Base skeleton with shimmer animation
export const Skeleton = ({ className = '', isDarkMode = true }) => {
  const baseColor = isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-200';
  const shimmerColor = isDarkMode ? 'from-[#292a2d] via-[#3c4043] to-[#292a2d]' : 'from-gray-200 via-gray-100 to-gray-200';
  
  return (
    <div className={`relative overflow-hidden rounded ${baseColor} ${className}`}>
      <motion.div
        className={`absolute inset-0 bg-gradient-to-r ${shimmerColor}`}
        animate={{ x: ['-100%', '100%'] }}
        transition={{ duration: 1.5, repeat: Infinity, ease: 'linear' }}
      />
    </div>
  );
};

// Card skeleton for dashboard cards
export const CardSkeleton = ({ isDarkMode = true }) => {
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';
  
  return (
    <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`}>
      <Skeleton isDarkMode={isDarkMode} className="h-4 w-24 mb-4" />
      <Skeleton isDarkMode={isDarkMode} className="h-8 w-16 mb-2" />
      <Skeleton isDarkMode={isDarkMode} className="h-3 w-32" />
    </div>
  );
};

// Stats card skeleton
export const StatsCardSkeleton = ({ isDarkMode = true }) => {
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';
  
  return (
    <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`}>
      <div className="flex items-center justify-between mb-4">
        <Skeleton isDarkMode={isDarkMode} className="h-10 w-10 rounded-xl" />
        <Skeleton isDarkMode={isDarkMode} className="h-4 w-16 rounded-full" />
      </div>
      <Skeleton isDarkMode={isDarkMode} className="h-8 w-20 mb-2" />
      <Skeleton isDarkMode={isDarkMode} className="h-3 w-28" />
    </div>
  );
};

// Circle card skeleton
export const CircleCardSkeleton = ({ isDarkMode = true }) => {
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';
  
  return (
    <div className={`${cardBg} rounded-2xl overflow-hidden border ${borderColor}`}>
      <div className={`p-4 ${isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-50'}`}>
        <div className="flex items-center gap-3">
          <Skeleton isDarkMode={isDarkMode} className="h-12 w-12 rounded-xl" />
          <div className="flex-1">
            <Skeleton isDarkMode={isDarkMode} className="h-5 w-32 mb-2" />
            <Skeleton isDarkMode={isDarkMode} className="h-3 w-20" />
          </div>
        </div>
      </div>
      <div className="p-4">
        <Skeleton isDarkMode={isDarkMode} className="h-3 w-full mb-2" />
        <Skeleton isDarkMode={isDarkMode} className="h-3 w-3/4 mb-4" />
        <div className="grid grid-cols-3 gap-2 mb-4">
          {[1, 2, 3].map(i => (
            <div key={i} className={`p-2 rounded-lg ${isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-100'}`}>
              <Skeleton isDarkMode={isDarkMode} className="h-5 w-8 mx-auto mb-1" />
              <Skeleton isDarkMode={isDarkMode} className="h-2 w-12 mx-auto" />
            </div>
          ))}
        </div>
        <Skeleton isDarkMode={isDarkMode} className="h-10 w-full rounded-xl" />
      </div>
    </div>
  );
};

// Task/Commitment skeleton
export const TaskSkeleton = ({ isDarkMode = true }) => {
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  
  return (
    <div className={`${cardBg} rounded-xl p-4 flex items-center gap-3`}>
      <Skeleton isDarkMode={isDarkMode} className="h-5 w-5 rounded" />
      <div className="flex-1">
        <Skeleton isDarkMode={isDarkMode} className="h-4 w-3/4 mb-2" />
        <Skeleton isDarkMode={isDarkMode} className="h-3 w-1/2" />
      </div>
      <Skeleton isDarkMode={isDarkMode} className="h-6 w-16 rounded-full" />
    </div>
  );
};

// List skeleton (multiple tasks)
export const TaskListSkeleton = ({ count = 3, isDarkMode = true }) => {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <TaskSkeleton key={i} isDarkMode={isDarkMode} />
      ))}
    </div>
  );
};

// Timer/Focus page skeleton
export const TimerSkeleton = ({ isDarkMode = true }) => {
  return (
    <div className="flex flex-col items-center">
      <Skeleton isDarkMode={isDarkMode} className="h-48 w-48 rounded-full mb-6" />
      <Skeleton isDarkMode={isDarkMode} className="h-4 w-24 mb-2" />
      <Skeleton isDarkMode={isDarkMode} className="h-3 w-32" />
    </div>
  );
};

// Member avatar skeleton
export const MemberAvatarSkeleton = ({ isDarkMode = true, size = 'md' }) => {
  const sizeClasses = {
    sm: 'h-8 w-8',
    md: 'h-10 w-10',
    lg: 'h-12 w-12',
    xl: 'h-16 w-16'
  };
  
  return (
    <Skeleton isDarkMode={isDarkMode} className={`${sizeClasses[size]} rounded-full`} />
  );
};

// Member list skeleton
export const MemberListSkeleton = ({ count = 4, isDarkMode = true }) => {
  const cardBg = isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-50';
  
  return (
    <div className="space-y-2">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={`${cardBg} rounded-xl p-3 flex items-center gap-3`}>
          <MemberAvatarSkeleton isDarkMode={isDarkMode} />
          <div className="flex-1">
            <Skeleton isDarkMode={isDarkMode} className="h-4 w-24 mb-1" />
            <Skeleton isDarkMode={isDarkMode} className="h-3 w-16" />
          </div>
          <Skeleton isDarkMode={isDarkMode} className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
};

// Dashboard page skeleton
export const DashboardSkeleton = ({ isDarkMode = true }) => {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <Skeleton isDarkMode={isDarkMode} className="h-8 w-48 mb-2" />
          <Skeleton isDarkMode={isDarkMode} className="h-4 w-32" />
        </div>
        <Skeleton isDarkMode={isDarkMode} className="h-10 w-32 rounded-xl" />
      </div>
      
      {/* Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => (
          <StatsCardSkeleton key={i} isDarkMode={isDarkMode} />
        ))}
      </div>
      
      {/* Main content */}
      <div className="grid md:grid-cols-2 gap-6">
        <CardSkeleton isDarkMode={isDarkMode} />
        <CardSkeleton isDarkMode={isDarkMode} />
      </div>
    </div>
  );
};

// Circles page skeleton
export const CirclesPageSkeleton = ({ isDarkMode = true }) => {
  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex gap-2">
        {[1, 2, 3].map(i => (
          <Skeleton key={i} isDarkMode={isDarkMode} className="h-10 w-24 rounded-lg" />
        ))}
      </div>
      
      {/* Grid */}
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
        {[1, 2, 3].map(i => (
          <CircleCardSkeleton key={i} isDarkMode={isDarkMode} />
        ))}
      </div>
    </div>
  );
};

export default Skeleton;
