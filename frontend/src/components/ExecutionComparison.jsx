import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import CircleTooltip from './CircleTooltip';

const ExecutionComparison = ({ isDarkMode, user }) => {
  const [communityStats, setCommunityStats] = useState(null);
  const [circleStats, setCircleStats] = useState(null);
  const [userRank, setUserRank] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState('community'); // 'community' or 'circle'
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  
  // Theme
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  const mutedSurface = isDarkMode ? 'bg-neutral-900' : 'bg-[var(--section-tint)]';
  const progressTrack = isDarkMode ? 'bg-neutral-700' : 'bg-[var(--border-light)]';
  const inactiveTab = isDarkMode ? 'hover:bg-neutral-800' : 'hover:bg-[var(--section-tint)]';
  const dashedBorder = isDarkMode ? 'border-neutral-700' : 'border-[var(--border-light)]';
  
  const fetchComparisonData = useCallback(async () => {
    if (!token) return;
    
    setLoading(true);
    try {
      const headers = { 'Authorization': `Bearer ${token}` };
      
      // Fetch community-wide stats and user's rank
      const [communityRes, circleRes] = await Promise.all([
        fetch(`${API_URL}/api/stats/community-comparison`, { headers }),
        fetch(`${API_URL}/api/stats/circle-comparison`, { headers })
      ]);
      
      if (communityRes.ok) {
        const data = await communityRes.json();
        setCommunityStats(data.community_stats);
        setUserRank(data.user_rank);
      }
      
      if (circleRes.ok) {
        const data = await circleRes.json();
        setCircleStats(data);
      }
    } catch (err) {
      console.error('Failed to fetch comparison data:', err);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);
  
  useEffect(() => {
    fetchComparisonData();
  }, [fetchComparisonData]);
  
  // Progress bar component
  const ProgressBar = ({ value, max, color, label, showPercentile }) => {
    const pct = Math.min(100, Math.round((value / max) * 100));
    return (
      <div className="space-y-1">
        <div className="flex justify-between">
          <span className={`text-sm ${textSecondary}`}>{label}</span>
          <span className={`text-sm font-medium ${textPrimary}`}>
            {value} {showPercentile && <span className={textSecondary}>/ {max}</span>}
          </span>
        </div>
        <div className={`h-2 ${progressTrack} rounded-full overflow-hidden`}>
          <motion.div 
            initial={{ width: 0 }}
            animate={{ width: `${pct}%` }}
            transition={{ duration: 0.5 }}
            className="h-full rounded-full"
            style={{ backgroundColor: color }}
          />
        </div>
      </div>
    );
  };
  
  // Rank badge component
  const RankBadge = ({ rank, total, isPercentile }) => {
    let badgeColor = 'var(--text-secondary)';
    let label = '';
    
    if (isPercentile) {
      if (rank >= 90) { badgeColor = 'var(--app-action)'; label = 'Top 10%'; }
      else if (rank >= 75) { badgeColor = '#8B5CF6'; label = 'Top 25%'; }
      else if (rank >= 50) { badgeColor = 'var(--status-success)'; label = 'Top 50%'; }
      else { badgeColor = 'var(--text-secondary)'; label = `Top ${100 - rank}%`; }
    } else {
      label = `#${rank} of ${total}`;
      if (rank <= 3) badgeColor = 'var(--app-action)';
      else if (rank <= 10) badgeColor = '#8B5CF6';
    }
    
    return (
      <span 
        className="px-3 py-1 rounded-full text-sm font-semibold text-[var(--app-on-action)]"
        style={{ backgroundColor: badgeColor }}
      >
        {label}
      </span>
    );
  };
  
  if (loading) {
    return (
      <div className={`p-6 rounded-2xl border ${borderColor} ${cardBg}`}>
        <div className="flex items-center justify-center py-8">
          <div className="w-8 h-8 border-2 border-app-action border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }
  
  return (
    <div className={`p-6 rounded-2xl border ${borderColor} ${cardBg}`} data-testid="execution-comparison">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className={`text-lg font-semibold ${textPrimary}`}>Execution Comparison</h2>
          <p className={`text-sm ${textSecondary}`}>See how you compare</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setActiveView('community')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeView === 'community'
                ? 'bg-app-action text-[var(--app-on-action)]'
                : `${textSecondary} ${inactiveTab}`
            }`}
            data-testid="community-view-btn"
          >
            All members
          </button>
          <button
            onClick={() => setActiveView('circle')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeView === 'circle'
                ? 'bg-app-action text-[var(--app-on-action)]'
                : `${textSecondary} ${inactiveTab}`
            }`}
            data-testid="circle-view-btn"
          >
            My Circle
          </button>
        </div>
      </div>
      
      {activeView === 'community' ? (
        // Community-wide comparison (anonymous)
        <div className="space-y-6">
          {/* Your Rank */}
          {userRank && (
            <div className="flex items-center justify-between p-4 rounded-xl bg-app-action/10 border border-app-action/30">
              <div>
                <p className={`text-sm ${textSecondary}`}>Your standing</p>
                <p className={`text-2xl font-bold ${textPrimary}`}>
                  Percentile: {userRank.percentile}%
                </p>
              </div>
              <RankBadge rank={userRank.percentile} isPercentile={true} />
            </div>
          )}
          
          {/* Stats Comparison */}
          {communityStats && (
            <div className="space-y-4">
              <h3 className={`font-medium ${textPrimary}`}>Your stats vs all members</h3>
              
              <div className="grid gap-4">
                <div className={`p-4 rounded-xl ${mutedSurface}`}>
                  <div className="flex justify-between items-center mb-3">
                    <span className={textPrimary}>Sprint Completion Rate</span>
                    <div className="flex items-center gap-2">
                      <span className="text-app-action font-semibold">{userRank?.completion_rate || 0}%</span>
                      <span className={textSecondary}>vs</span>
                      <span className={textSecondary}>{communityStats.avg_completion_rate}% avg</span>
                    </div>
                  </div>
                  <ProgressBar 
                    value={userRank?.completion_rate || 0} 
                    max={100} 
                    color="var(--app-action)"
                    label="You"
                  />
                  <div className="mt-2">
                    <ProgressBar 
                      value={communityStats.avg_completion_rate} 
                      max={100} 
                    color="var(--text-secondary)"
                      label="All-member average"
                    />
                  </div>
                </div>
                
                <div className={`p-4 rounded-xl ${mutedSurface}`}>
                  <div className="flex justify-between items-center mb-3">
                    <span className={textPrimary}>Current Streak</span>
                    <div className="flex items-center gap-2">
                      <span className="text-app-action font-semibold">{userRank?.current_streak || 0} days</span>
                      <span className={textSecondary}>vs</span>
                      <span className={textSecondary}>{communityStats.avg_streak} days avg</span>
                    </div>
                  </div>
                  <ProgressBar 
                    value={userRank?.current_streak || 0} 
                    max={Math.max(communityStats.max_streak, userRank?.current_streak || 0, 30)} 
                    color="var(--app-action)"
                    label="You"
                  />
                  <div className="mt-2">
                    <ProgressBar 
                      value={communityStats.avg_streak} 
                      max={Math.max(communityStats.max_streak, 30)} 
                    color="var(--text-secondary)"
                      label="All-member average"
                    />
                  </div>
                </div>
                
                <div className={`p-4 rounded-xl ${mutedSurface}`}>
                  <div className="flex justify-between items-center mb-3">
                    <span className={textPrimary}>Weekly Sprints</span>
                    <div className="flex items-center gap-2">
                      <span className="text-app-action font-semibold">{userRank?.weekly_sprints || 0}</span>
                      <span className={textSecondary}>vs</span>
                      <span className={textSecondary}>{communityStats.avg_weekly_sprints} avg</span>
                    </div>
                  </div>
                  <ProgressBar 
                    value={userRank?.weekly_sprints || 0} 
                    max={Math.max(42, communityStats.max_weekly_sprints)} 
                    color="var(--app-action)"
                    label="You"
                  />
                </div>
              </div>
              
              {/* Community Highlights */}
              <div className={`mt-6 p-4 rounded-xl border border-dashed ${dashedBorder}`}>
                <h4 className={`text-sm font-medium ${textSecondary} mb-3`}>Shared activity (anonymous)</h4>
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div>
                    <p className="text-2xl font-bold text-app-action">{communityStats.total_users}</p>
                    <p className={`text-xs ${textSecondary}`}>Active Members</p>
                  </div>
                  <div>
                    <p className={`text-2xl font-bold text-purple-500`}>{communityStats.max_streak}</p>
                    <p className={`text-xs ${textSecondary}`}>Longest Streak</p>
                  </div>
                  <div>
                    <p className={`text-2xl font-bold text-green-500`}>{communityStats.total_sprints_today}</p>
                    <p className={`text-xs ${textSecondary}`}>Sprints Today</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        // Circle comparison (with names)
        <div className="space-y-4">
          <p className={`text-sm ${textSecondary}`}>
            Your <CircleTooltip isDarkMode={isDarkMode}>Circle</CircleTooltip>, how you compare with your group.
          </p>
          {circleStats?.circles?.length > 0 ? (
            circleStats.circles.map((circle) => (
              <div key={circle.circle_id} className="space-y-4">
                <h3 className={`font-medium ${textPrimary}`}>{circle.circle_name}</h3>
                
                {/* Leaderboard */}
                <div className="space-y-2">
                  {circle.members.map((member, index) => {
                    const isCurrentUser = member.user_id === user?.user_id;
                    return (
                      <div 
                        key={member.user_id}
                        className={`flex items-center justify-between p-3 rounded-xl transition-colors ${
                          isCurrentUser 
                            ? 'bg-app-action/10 border border-app-action/30'
                            : mutedSurface
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className={`w-8 h-8 flex items-center justify-center rounded-full font-bold text-sm ${
                            index === 0 ? 'bg-app-action text-[var(--app-on-action)]' :
                            index === 1 ? 'bg-[var(--text-light)] text-[var(--app-on-action)]' :
                            index === 2 ? 'bg-[var(--status-warning)] text-[var(--app-on-action)]' :
                            isDarkMode ? 'bg-neutral-700 text-neutral-300' : 'bg-[var(--border-light)] text-[var(--text-secondary)]'
                          }`}>
                            {index + 1}
                          </span>
                          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-app-action/30 to-app-action/10 flex items-center justify-center">
                            {member.picture ? (
                              <img src={member.picture} alt="" className="w-8 h-8 rounded-full" />
                            ) : (
                              <span className="text-sm font-semibold text-app-action">
                                {member.name?.charAt(0) || '?'}
                              </span>
                            )}
                          </div>
                          <div>
                            <p className={`font-medium ${textPrimary} ${isCurrentUser ? 'text-app-action' : ''}`}>
                              {member.name} {isCurrentUser && '(You)'}
                            </p>
                            <p className={`text-xs ${textSecondary}`}>
                              {member.current_streak} day streak
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className={`font-bold ${isCurrentUser ? 'text-app-action' : textPrimary}`}>
                            {member.completion_rate}%
                          </p>
                          <p className={`text-xs ${textSecondary}`}>
                            {member.sprints_this_week} sprints/wk
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          ) : (
            <div className="text-center py-8">
              <p className={textSecondary}>You're not in any circles yet.</p>
              <p className={`text-sm ${textSecondary} mt-2`}>
                Join a circle to compare your execution with peers!
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ExecutionComparison;
