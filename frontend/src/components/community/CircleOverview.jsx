import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, CircleDot, Flame, Lightbulb, Trophy, UserRound, UsersRound } from 'lucide-react';

const CircleOverview = ({ isDarkMode, user, myCircles, onViewCircle, onCreateCircle, onDiscoverCircles }) => {
  const [globalStats, setGlobalStats] = useState(null);
  const [recentActivity, setRecentActivity] = useState([]);
  const [topPerformers, setTopPerformers] = useState([]);
  const [loading, setLoading] = useState(true);
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  
  // Theme colors
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[#f8f9fa]';
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-neutral-900';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-neutral-500';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-neutral-200';
  
  // Fetch circle statistics
  const fetchStats = useCallback(async () => {
    if (!token) return;
    
    try {
      // Fetch combined stats from all circles
      const allStats = {
        totalMembers: 0,
        activeSprints: 0,
        completedToday: 0,
        streakLeaders: []
      };
      
      for (const circle of myCircles) {
        try {
          const res = await fetch(`${API_URL}/api/circles/${circle.circle_id}/daily-stats`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          if (res.ok) {
            const data = await res.json();
            allStats.totalMembers += data.total_members || 0;
            allStats.activeSprints += data.active_sprints || 0;
            allStats.completedToday += data.total_sprints_today || 0;
          }
        } catch (err) {
          console.error('Error fetching circle stats:', err);
        }
      }
      
      setGlobalStats(allStats);
      
      // Fetch recent activity from first circle if exists
      if (myCircles.length > 0) {
        try {
          const liveRes = await fetch(`${API_URL}/api/circles/${myCircles[0].circle_id}/live-status`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          if (liveRes.ok) {
            const liveData = await liveRes.json();
            setRecentActivity(liveData.members?.slice(0, 5) || []);
          }
          
          // Fetch leaderboard
          const leaderRes = await fetch(`${API_URL}/api/circles/${myCircles[0].circle_id}/weekly-leaderboard`, {
            headers: { 'Authorization': `Bearer ${token}` }
          });
          if (leaderRes.ok) {
            const leaderData = await leaderRes.json();
            setTopPerformers(leaderData.leaderboard?.slice(0, 3) || []);
          }
        } catch (err) {
          console.error('Error fetching activity:', err);
        }
      }
    } catch (err) {
      console.error('Error fetching stats:', err);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, myCircles]);
  
  useEffect(() => {
    fetchStats();
    const interval = setInterval(fetchStats, 30000); // Refresh every 30s
    return () => clearInterval(interval);
  }, [fetchStats]);
  
  // Status indicator component
  const StatusDot = ({ status }) => {
    const colors = {
      'Executing': 'bg-app-action',
      'Recovery': 'bg-[var(--status-recovery)]',
      'Planning': 'bg-[var(--status-info)]',
      'Idle': 'bg-neutral-400'
    };
    return <span className={`w-2.5 h-2.5 rounded-full ${colors[status] || colors['Idle']}`} />;
  };
  
  // If user has no circles, show welcome screen
  if (myCircles.length === 0) {
    return (
      <div className={`min-h-[70vh] flex flex-col items-center justify-center text-center px-6`}>
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-lg"
        >
          <div className="w-24 h-24 mx-auto mb-6 rounded-full bg-gradient-to-br from-app-action/20 to-app-action/5 flex items-center justify-center">
            <UsersRound size={32} strokeWidth={1.5} className="text-app-action" aria-hidden="true" />
          </div>
          
          <h2 className={`text-3xl font-medium ${textPrimary} mb-3`}>
            Join the Accountability Movement
          </h2>
          
          <p className={`text-lg ${textSecondary} mb-8`}>
            Circles are small groups of focused individuals who hold each other accountable. 
            Studies show accountability partners increase goal achievement by <span className="text-app-action font-semibold">65%</span>.
          </p>
          
          <div className="grid grid-cols-3 gap-4 mb-8">
            <div className={`p-4 rounded-xl ${cardBg} border ${borderColor}`}>
              <p className="text-2xl font-bold text-app-action">5-8</p>
              <p className={`text-xs ${textSecondary}`}>Members per circle</p>
            </div>
            <div className={`p-4 rounded-xl ${cardBg} border ${borderColor}`}>
              <p className="text-2xl font-bold text-app-action">90min</p>
              <p className={`text-xs ${textSecondary}`}>Sprint duration</p>
            </div>
            <div className={`p-4 rounded-xl ${cardBg} border ${borderColor}`}>
              <p className="text-2xl font-bold text-app-action">65%</p>
              <p className={`text-xs ${textSecondary}`}>Higher completion</p>
            </div>
          </div>
          
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <button
              onClick={onDiscoverCircles}
              className="px-8 py-4 bg-app-action text-[var(--app-on-action)] rounded-xl font-semibold hover:bg-app-action-hover transition-all shadow-lg shadow-app-action/20"
              data-testid="discover-circles-hero-btn"
            >
              Find Your Circle
            </button>
            <button
              onClick={onCreateCircle}
              className={`px-8 py-4 rounded-xl font-semibold border ${borderColor} ${textSecondary} hover:border-app-action hover:text-app-action transition-all`}
              data-testid="create-circle-hero-btn"
            >
              Start Your Own
            </button>
          </div>
          
          {/* Social proof */}
          <div className={`mt-12 p-6 rounded-2xl ${cardBg} border ${borderColor}`}>
            <p className={`text-sm ${textSecondary} mb-4`}>What members are saying:</p>
            <blockquote className={`text-lg italic ${textPrimary}`}>
              "Having my circle see my commitments changed everything. I went from completing 40% of my goals to 85%."
            </blockquote>
            <p className={`mt-3 text-sm ${textSecondary}`}>, Sarah K.</p>
          </div>
        </motion.div>
      </div>
    );
  }
  
  // Main overview for users with circles
  return (
    <div className="space-y-6">
      {/* Hero Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className={`p-5 rounded-2xl ${cardBg} border ${borderColor}`}
        >
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-app-action/10 flex items-center justify-center">
              <UsersRound size={20} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div>
              <p className={`text-2xl font-bold ${textPrimary}`}>{myCircles.length}</p>
              <p className={`text-xs ${textSecondary}`}>My Circles</p>
            </div>
          </div>
        </motion.div>
        
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className={`p-5 rounded-2xl ${cardBg} border ${borderColor}`}
        >
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 flex items-center justify-center">
              <UserRound size={20} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div>
              <p className={`text-2xl font-bold ${textPrimary}`}>{globalStats?.totalMembers || 0}</p>
              <p className={`text-xs ${textSecondary}`}>Total Members</p>
            </div>
          </div>
        </motion.div>
        
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className={`p-5 rounded-2xl ${cardBg} border ${borderColor}`}
        >
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-app-action/10 flex items-center justify-center">
              <Flame size={20} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div>
              <p className={`text-2xl font-bold ${textPrimary}`}>{globalStats?.activeSprints || 0}</p>
              <p className={`text-xs ${textSecondary}`}>Active Now</p>
            </div>
          </div>
        </motion.div>
        
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className={`p-5 rounded-2xl ${cardBg} border ${borderColor}`}
        >
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 flex items-center justify-center">
              <CheckCircle2 size={20} strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div>
              <p className={`text-2xl font-bold ${textPrimary}`}>{globalStats?.completedToday || 0}</p>
              <p className={`text-xs ${textSecondary}`}>Sprints Today</p>
            </div>
          </div>
        </motion.div>
      </div>
      
      {/* Main Content Grid */}
      <div className="grid lg:grid-cols-3 gap-6">
        {/* My Circles */}
        <div className={`lg:col-span-2 p-6 rounded-2xl ${cardBg} border ${borderColor}`}>
          <div className="flex items-center justify-between mb-6">
            <h3 className={`text-lg font-semibold ${textPrimary}`}>My Circles</h3>
            <button
              onClick={onCreateCircle}
              className="text-sm text-app-action hover:underline"
            >
              + Create New
            </button>
          </div>
          
          <div className="space-y-4">
            {myCircles.map((circle, index) => (
              <motion.div
                key={circle.circle_id}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.1 }}
                onClick={() => onViewCircle(circle)}
                className={`p-4 rounded-xl border ${borderColor} hover:border-app-action cursor-pointer transition-all group`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-app-action/20 to-app-action/5 flex items-center justify-center">
                      {circle.name?.charAt(0) || <CircleDot size={24} strokeWidth={1.5} aria-hidden="true" />}
                    </div>
                    <div>
                      <h4 className={`font-semibold ${textPrimary} group-hover:text-app-action transition-colors`}>
                        {circle.name}
                      </h4>
                      <p className={`text-sm ${textSecondary}`}>
                        {circle.member_count} members • {circle.role === 'owner' ? 'Leader' : 'Member'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-app-action"></span>
                      <span className={`text-xs ${textSecondary}`}>Live</span>
                    </div>
                    <ArrowRight className={`h-5 w-5 ${textSecondary} transition-colors group-hover:text-app-action`} strokeWidth={1.5} aria-hidden="true" />
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
        
        {/* Right Sidebar */}
        <div className="space-y-6">
          {/* Live Activity */}
          <div className={`p-6 rounded-2xl ${cardBg} border ${borderColor}`}>
            <div className="flex items-center gap-2 mb-4">
              <span className="w-2 h-2 rounded-full bg-app-action"></span>
              <h3 className={`font-semibold ${textPrimary}`}>Live Activity</h3>
            </div>
            
            {recentActivity.length > 0 ? (
              <div className="space-y-3">
                {recentActivity.map((member, index) => (
                  <div key={index} className="flex items-center gap-3">
                    <div className="relative">
                      {member.picture ? (
                        <img src={member.picture} alt={member.name} className="w-8 h-8 rounded-full" />
                      ) : (
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium ${
                          isDarkMode ? 'bg-neutral-800 text-app-action' : 'bg-app-action/10 text-app-action'
                        }`}>
                          {member.name?.charAt(0)}
                        </div>
                      )}
                      <StatusDot status={member.current_status} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium ${textPrimary} truncate`}>{member.name}</p>
                      <p className={`text-xs ${textSecondary} truncate`}>
                        {member.current_status === 'Executing' ? `Sprint ${member.current_sprint || ''}` : member.current_status}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className={`text-sm ${textSecondary}`}>No recent activity</p>
            )}
          </div>
          
          {/* Weekly Leaders */}
          {topPerformers.length > 0 && (
            <div className={`p-6 rounded-2xl ${cardBg} border ${borderColor}`}>
              <h3 className={`font-semibold ${textPrimary} mb-4 flex items-center gap-2`}><Trophy size={16} strokeWidth={1.5} aria-hidden="true" />Weekly Leaders</h3>
              <div className="space-y-3">
                {topPerformers.map((performer, index) => (
                  <div key={index} className="flex items-center gap-3">
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      index === 0 ? 'bg-app-action text-[var(--app-on-action)]' :
                      index === 1 ? 'bg-neutral-300 text-neutral-700' :
                      'bg-[var(--status-warning)] text-white'
                    }`}>
                      {index + 1}
                    </span>
                    <div className="flex-1">
                      <p className={`text-sm font-medium ${textPrimary}`}>{performer.name}</p>
                      <p className={`text-xs ${textSecondary}`}>{performer.sprints_completed} sprints</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          
          {/* Quick Tip */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-app-action/10 to-app-action/5 border border-app-action/20">
            <p className="text-sm font-medium text-app-action mb-2 flex items-center gap-2"><Lightbulb size={16} strokeWidth={1.5} aria-hidden="true" />Pro Tip</p>
            <p className={`text-sm ${textSecondary}`}>
              Share your daily commitments with your circle before starting. 
              Public commitment increases follow-through by 2x.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CircleOverview;
