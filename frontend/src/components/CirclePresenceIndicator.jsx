import React, { useState, useEffect, useCallback } from 'react';
import PopupCloseButton from './PopupCloseButton';
import { motion, AnimatePresence } from 'framer-motion';

/**
 * CirclePresenceIndicator - Shows circle members currently in focus sessions
 * A compact, non-distracting indicator for the Focus Page
 */
const CirclePresenceIndicator = ({ isDarkMode, isTimerActive }) => {
  const [activeMembers, setActiveMembers] = useState([]);
  const [totalActive, setTotalActive] = useState(0);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const fetchPresence = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(`${API_URL}/api/circles/focus-presence`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (res.ok) {
        const data = await res.json();
        setActiveMembers(data.active_members || []);
        setTotalActive(data.total_active || 0);
      }
    } catch (err) {
      console.error('Error fetching focus presence:', err);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);

  // Poll more frequently when timer is active (every 60s), otherwise every 2 minutes
  useEffect(() => {
    fetchPresence();
    const interval = setInterval(fetchPresence, isTimerActive ? 60000 : 120000);
    return () => clearInterval(interval);
  }, [fetchPresence, isTimerActive]);

  // Styling
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';

  // Don't show anything if loading or no members
  if (loading || totalActive === 0) {
    return null;
  }

  // Get initials for avatar fallback
  const getInitials = (name) => {
    if (!name) return '?';
    return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
  };

  return (
    <div 
      className="relative"
      data-testid="circle-presence-indicator"
    >
      {/* Compact indicator - always visible */}
      <motion.button
        onClick={() => setExpanded(!expanded)}
        className={`flex items-center gap-2 px-3 py-2 rounded-full transition-all ${
          isDarkMode 
            ? 'bg-[#202124] hover:bg-[#292a2d] border border-neutral-800' 
            : 'bg-white hover:bg-gray-50 border border-neutral-200 shadow-sm'
        }`}
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
        data-testid="presence-toggle"
      >
        {/* Stacked avatars */}
        <div className="flex -space-x-2">
          {activeMembers.slice(0, 3).map((member, idx) => (
            <div 
              key={member.user_id}
              className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs font-medium overflow-hidden ${
                isDarkMode ? 'border-[#202124]' : 'border-white'
              }`}
              style={{ zIndex: 3 - idx }}
            >
              {member.picture ? (
                <img 
                  src={member.picture} 
                  alt={member.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className={`w-full h-full flex items-center justify-center ${
                  'bg-app-action/15 text-app-action'
                }`}>
                  {getInitials(member.name)}
                </div>
              )}
            </div>
          ))}
          {totalActive > 3 && (
            <div 
              className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-[10px] font-medium ${
                isDarkMode 
                  ? 'border-[#202124] bg-[#292a2d] text-neutral-400' 
                  : 'border-white bg-gray-100 text-gray-500'
              }`}
            >
              +{totalActive - 3}
            </div>
          )}
        </div>

        {/* Pulsing dot and count */}
        <div className="flex items-center gap-1.5">
          <div className="w-2 h-2 rounded-full animate-pulse bg-app-action" />
          <span className={`text-xs font-medium ${textSecondary}`}>
            {totalActive} focusing
          </span>
        </div>
      </motion.button>

      {/* Expanded dropdown */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.15 }}
            className={`absolute top-full mt-2 right-0 w-64 rounded-xl overflow-hidden z-50 ${
              isDarkMode 
                ? 'bg-[#202124] border border-neutral-800' 
                : 'bg-white border border-neutral-200 shadow-lg'
            }`}
            data-testid="presence-dropdown"
          >
            {/* Header */}
            <div className={`relative pl-4 pr-16 py-3 border-b ${borderColor}`}>
              <PopupCloseButton onClose={() => setExpanded(false)} label="Close Circle presence" />
              <div className="flex items-center justify-between">
                <span className={`text-sm font-medium ${textPrimary}`}>
                  Circle Members Focusing
                </span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${
                  'bg-app-action/15 text-app-action'
                }`}>
                  {totalActive} active
                </span>
              </div>
            </div>

            {/* Members list */}
            <div className="max-h-60 overflow-y-auto">
              {activeMembers.map((member) => (
                <div 
                  key={member.user_id}
                  className={`px-4 py-3 flex items-center gap-3 ${
                    isDarkMode ? 'hover:bg-[#292a2d]' : 'hover:bg-gray-50'
                  }`}
                  data-testid={`presence-member-${member.user_id}`}
                >
                  {/* Avatar */}
                  <div className="relative">
                    {member.picture ? (
                      <img 
                        src={member.picture} 
                        alt={member.name}
                        className="w-8 h-8 rounded-full object-cover"
                      />
                    ) : (
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium ${
                        isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6]' : 'bg-gray-200 text-neutral-500'
                      }`}>
                        {getInitials(member.name)}
                      </div>
                    )}
                    {/* Status dot */}
                    <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 ${
                      member.status === 'Executing' ? 'bg-app-action' : 'bg-[var(--status-recovery)]'
                    } ${isDarkMode ? 'border-[#202124]' : 'border-white'}`} />
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium truncate ${textPrimary}`}>
                      {member.name}
                    </p>
                    <p className={`text-xs ${textSecondary}`}>
                      {member.status === 'Executing' ? (
                        <>
                          <span className="text-app-action">Executing</span>
                          {member.sprint_number && ` • Sprint ${member.sprint_number}`}
                        </>
                      ) : (
                        <span className="text-[var(--status-recovery)]">Recovery break</span>
                      )}
                    </p>
                  </div>

                  {/* Time indicator */}
                  <span className={`text-xs ${textSecondary}`}>
                    {member.minutes_in}m
                  </span>
                </div>
              ))}
            </div>

            {/* Footer */}
            <div className={`px-4 py-2 border-t ${borderColor}`}>
              <p className="text-xs text-app-action/70">
                You're not alone! Stay focused together.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Click outside to close */}
      {expanded && (
        <div 
          className="fixed inset-0 z-40"
          onClick={() => setExpanded(false)}
        />
      )}
    </div>
  );
};

export default CirclePresenceIndicator;
