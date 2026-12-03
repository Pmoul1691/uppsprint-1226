import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ProgressRingAvatar from './ProgressRingAvatar';

const LiveCircleStatus = ({ circleId, isDarkMode }) => {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const fetchLiveStatus = useCallback(async () => {
    if (!token || !circleId) return;
    
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/live-status`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (res.ok) {
        const data = await res.json();
        setMembers(data.members || []);
        setLastUpdated(new Date(data.updated_at));
        setError(null);
      } else {
        const errorData = await res.json();
        setError(errorData.detail || 'Failed to fetch live status');
      }
    } catch (err) {
      console.error('Error fetching live status:', err);
      setError('Failed to connect');
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, circleId]);

  // Initial fetch and polling every 30 seconds
  useEffect(() => {
    fetchLiveStatus();
    const interval = setInterval(fetchLiveStatus, 30000);
    return () => clearInterval(interval);
  }, [fetchLiveStatus]);

  // Status color styles
  const getStatusStyles = (status) => {
    const baseStyles = {
      'Executing': 'bg-app-action text-[var(--app-on-action)]',
      'Recovery': 'bg-[var(--status-recovery)] text-white',
      'Planning': 'bg-[var(--status-learning)] text-white',
      'Idle': isDarkMode 
        ? 'bg-[#3c4043] text-neutral-400' 
        : 'bg-gray-200 text-gray-600',
    };
    
    let style = baseStyles[status] || baseStyles['Idle'];
    
    return style;
  };

  // Styling
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';

  if (loading) {
    return (
      <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`}>
        <div className="flex items-center justify-center py-8">
          <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-app-action"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`${cardBg} rounded-2xl p-6 border ${borderColor}`}>
        <div className="text-center py-8">
          <p className="text-red-500 mb-2">{error}</p>
          <button 
            onClick={fetchLiveStatus}
            className="text-app-action hover:underline text-sm"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const onlineCount = members.filter(m => m.online).length;
  const executingCount = members.filter(m => m.status === 'Executing').length;
  const avgCompletion = members.length > 0 
    ? Math.round(members.reduce((acc, m) => acc + (m.completion_rate || 0), 0) / members.length)
    : 0;

  return (
    <div 
      className={`${cardBg} rounded-2xl p-6 border ${borderColor}`}
      data-testid="live-circle-status"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className={`font-semibold ${textPrimary}`}>Live Activity</h3>
          <p className={`text-xs ${textSecondary}`}>
            Updates every 30s • {lastUpdated ? `Last: ${lastUpdated.toLocaleTimeString()}` : 'Loading...'}
          </p>
        </div>
        <button 
          onClick={fetchLiveStatus}
          className={`p-2 rounded-full transition-colors ${isDarkMode ? 'hover:bg-[#292a2d]' : 'hover:bg-gray-100'}`}
          title="Refresh"
        >
          <svg className={`w-4 h-4 ${textSecondary}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </button>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className={`text-center p-3 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[#f8f9fa]'}`}>
          <div className="flex items-center justify-center gap-1">
            <div className={`w-2 h-2 rounded-full ${onlineCount > 0 ? 'bg-[var(--recovery)]' : 'bg-[var(--ink-3)]'}`} />
            <span className="text-lg font-bold text-app-action">{onlineCount}</span>
          </div>
          <div className={`text-xs ${textSecondary}`}>Online</div>
        </div>
        <div className={`text-center p-3 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[#f8f9fa]'}`}>
          <div className="text-lg font-bold text-app-action">{executingCount}</div>
          <div className={`text-xs ${textSecondary}`}>Executing</div>
        </div>
        <div className={`text-center p-3 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[#f8f9fa]'}`}>
          <div className="text-lg font-bold text-app-action">{avgCompletion}%</div>
          <div className={`text-xs ${textSecondary}`}>Avg Rate</div>
        </div>
      </div>

      {/* Members List */}
      <div className="space-y-2 max-h-[400px] overflow-y-auto">
        <AnimatePresence>
          {members.map((member, idx) => (
            <motion.div
              key={member.user_id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ delay: idx * 0.05 }}
              className={`flex items-center justify-between p-3 rounded-xl transition-all ${
                !member.online ? 'opacity-50' : ''
              } ${isDarkMode ? 'bg-[#292a2d] hover:bg-[#292a2d]' : 'bg-[#f8f9fa] hover:bg-gray-100'}`}
              data-testid={`member-status-${member.user_id}`}
            >
              <div className="flex items-center gap-3">
                {/* Avatar with Progress Ring */}
                <ProgressRingAvatar 
                  member={member}
                  size="md"
                  maxSprints={6}
                  isDarkMode={isDarkMode}
                  showStatus={true}
                />

                {/* Name and details */}
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`font-medium text-sm ${textPrimary}`}>
                      {member.name}
                    </span>
                    {member.role === 'owner' && (
                        <span className="text-xs px-1.5 py-0.5 rounded bg-app-action/20 text-app-action">
                        Leader
                      </span>
                    )}
                  </div>
                  <div className={`text-xs ${textSecondary}`}>
                    <span className="font-medium text-app-action">{member.sprints_today || 0}/6</span> sprints
                    {member.status_detail && (
                      <span> • {member.status_detail}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Status badge */}
              <div className="text-right">
                <span className={`px-3 py-1.5 rounded-full text-xs font-medium ${getStatusStyles(member.status)}`}>
                  {member.status || 'Idle'}
                </span>
                {member.current_streak > 0 && (
                  <div className={`text-xs mt-1 ${textSecondary}`}>
                    {member.current_streak}d streak
                  </div>
                )}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Empty state */}
      {members.length === 0 && (
        <div className={`text-center py-8 ${textSecondary}`}>
          <p>No members in this circle yet</p>
        </div>
      )}

      {/* Footer tip */}
      <div className="mt-4 p-3 rounded-xl bg-app-action/10">
        <p className="text-xs text-app-action">
          <strong>Tip:</strong> Members in "Executing" status are actively in a sprint. Show support by starting your own!
        </p>
      </div>
    </div>
  );
};

export default LiveCircleStatus;
