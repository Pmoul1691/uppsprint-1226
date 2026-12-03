import React, { useState, useEffect, useCallback } from 'react';
import PopupCloseButton from '../PopupCloseButton';
import { motion, AnimatePresence } from 'framer-motion';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area } from 'recharts';
import ProgressRingAvatar from './ProgressRingAvatar';
import MilestoneCelebration from './MilestoneCelebration';
import LiveCircleFeed from './LiveCircleFeed';
import { Flame, Medal, Trophy } from 'lucide-react';

const CircleDashboard = ({ circleId, circleName, isDarkMode, onClose }) => {
  const [members, setMembers] = useState([]);
  const [dailyStats, setDailyStats] = useState(null);
  const [weeklyLeaderboard, setWeeklyLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState('feed'); // 'feed' | 'live' | 'stats' | 'weekly'
  const [milestoneCelebration, setMilestoneCelebration] = useState(null); // { member, milestone }

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  // Styling
  const cardBg = isDarkMode ? 'bg-[var(--bg-dark)]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--text-primary)]';
  const textSecondary = isDarkMode ? 'text-[var(--text-light)]' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-[var(--bg-dark-card)]' : 'border-[var(--border-light)]';

  const fetchLiveStatus = useCallback(async () => {
    if (!token || !circleId) return;
    
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/live-status`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (res.ok) {
        const data = await res.json();
        setMembers(data.members || []);
      }
    } catch (err) {
      console.error('Error fetching live status:', err);
    }
  }, [API_URL, token, circleId]);

  const fetchDailyStats = useCallback(async () => {
    if (!token || !circleId) return;
    
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/daily-stats`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (res.ok) {
        const data = await res.json();
        setDailyStats(data);
      }
    } catch (err) {
      console.error('Error fetching daily stats:', err);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, circleId]);

  const fetchWeeklyLeaderboard = useCallback(async () => {
    if (!token || !circleId) return;
    
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/weekly-leaderboard`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (res.ok) {
        const data = await res.json();
        setWeeklyLeaderboard(data.leaderboard || []);
      }
    } catch (err) {
      console.error('Error fetching weekly leaderboard:', err);
    }
  }, [API_URL, token, circleId]);

  // Initial fetch and polling
  useEffect(() => {
    fetchLiveStatus();
    fetchDailyStats();
    fetchWeeklyLeaderboard();
    
    // Poll every 15 seconds for real-time feel
    const liveInterval = setInterval(fetchLiveStatus, 15000);
    const statsInterval = setInterval(fetchDailyStats, 30000);
    
    return () => {
      clearInterval(liveInterval);
      clearInterval(statsInterval);
    };
  }, [fetchLiveStatus, fetchDailyStats, fetchWeeklyLeaderboard]);

  // Get status color
  const getStatusColor = (status) => {
    const colors = {
      'Executing': 'var(--app-action)',
      'Recovery': 'var(--status-success)',
      'Planning': 'var(--status-success)',
      'Idle': isDarkMode ? 'var(--bg-dark-card)' : 'var(--border-light)'
    };
    return colors[status] || colors['Idle'];
  };

  // Get current hour for highlighting
  const currentHour = new Date().getHours();

  // Filter hourly stats to show relevant hours (6 AM to 10 PM)
  const relevantHours = dailyStats?.hourly_stats?.filter(h => h.hour >= 6 && h.hour <= 22) || [];

  const onlineMembers = members.filter(m => m.online);
  const executingMembers = members.filter(m => m.status === 'Executing');

  return (
    <>
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={`${circleName} Circle dashboard`}
      description="See who is here, recent activity, and shared progress."
      overlayClassName="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
      className={loading
        ? `relative ${cardBg} rounded-2xl p-8`
        : `${cardBg} rounded-2xl w-full max-w-5xl max-h-[90vh] overflow-hidden`}
      dismissOnOutside={!loading}
    >
      {loading ? (
        <div>
          <PopupCloseButton onClose={onClose} label="Close Circle loading" className="text-white hover:bg-white/10" />
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-app-action mx-auto" />
          <p className={`mt-4 ${textSecondary}`}>Loading circle data...</p>
        </div>
      ) : (
        <>
        {/* Header */}
        <div className={`p-6 border-b ${borderColor} flex items-center justify-between`}>
          <div>
            <h2 className={`text-2xl font-medium ${textPrimary}`}>{circleName}</h2>
            <p className={`text-sm ${textSecondary}`}>
              <span className="text-[var(--status-success)]">●</span> {onlineMembers.length} online • {executingMembers.length} executing now
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Circle dashboard"
            className={`p-2 rounded-full transition-colors ${isDarkMode ? 'hover:bg-[var(--bg-dark-card)]' : 'hover:bg-[var(--section-tint)]'}`}
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tab Navigation */}
        <div className={`flex border-b ${borderColor}`}>
          <button
            onClick={() => setActiveView('feed')}
            data-testid="feed-tab"
            className={`flex-1 py-3 text-sm font-medium transition-colors ${
              activeView === 'feed'
                ? 'text-app-action border-b-2 border-app-action'
                : textSecondary
            }`}
          >
            Feed
          </button>
          <button
            onClick={() => setActiveView('live')}
            className={`flex-1 py-3 text-sm font-medium transition-colors ${
              activeView === 'live'
                ? 'text-app-action border-b-2 border-app-action'
                : textSecondary
            }`}
          >
            Live Activity
          </button>
          <button
            onClick={() => setActiveView('stats')}
            className={`flex-1 py-3 text-sm font-medium transition-colors ${
              activeView === 'stats'
                ? 'text-app-action border-b-2 border-app-action'
                : textSecondary
            }`}
          >
            Today's Progress
          </button>
          <button
            onClick={() => setActiveView('weekly')}
            className={`flex-1 py-3 text-sm font-medium transition-colors ${
              activeView === 'weekly'
                ? 'text-app-action border-b-2 border-app-action'
                : textSecondary
            }`}
            data-testid="weekly-leaderboard-tab"
          >
            Weekly Leaderboard
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[calc(90vh-180px)]">
          {activeView === 'feed' ? (
            <LiveCircleFeed circleId={circleId} isDarkMode={isDarkMode} />
          ) : activeView === 'live' ? (
            <div className="space-y-6">
              {/* Live Members Grid */}
              <div>
                <h3 className={`text-lg font-semibold mb-4 ${textPrimary}`}>Members Right Now</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <AnimatePresence>
                    {members.map((member, idx) => (
                      <motion.div
                        key={member.user_id}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.05 }}
                        className={`p-4 rounded-xl border ${borderColor} ${
                          member.status === 'Executing' 
                            ? 'ring-2 ring-app-action/50'
                            : ''
                        } ${isDarkMode ? 'bg-[var(--bg-dark-card)]' : 'bg-[var(--section-tint)]'} ${
                          !member.online ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          {/* Avatar with Progress Ring */}
                          <ProgressRingAvatar 
                            member={member}
                            size="lg"
                            maxSprints={6}
                            isDarkMode={isDarkMode}
                            showStatus={true}
                          />

                          {/* Info */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={`font-medium truncate ${textPrimary}`}>{member.name}</span>
                              {member.role === 'owner' && (
                                <span className="text-xs px-1.5 py-0.5 rounded bg-app-action/15 text-app-action">Leader</span>
                              )}
                            </div>
                            <div className={`text-sm ${textSecondary}`}>
                              {member.status_detail || member.status}
                            </div>
                          </div>

                          {/* Status Badge */}
                          <div 
                            className="px-3 py-1.5 rounded-full text-xs font-medium text-white"
                            style={{ backgroundColor: getStatusColor(member.status) }}
                          >
                            {member.status}
                          </div>
                        </div>

                        {/* Sprints info */}
                        <div className="mt-3 flex items-center justify-between">
                          <div className={`text-xs ${textSecondary}`}>
                            <span className="text-app-action font-medium">{member.sprints_today || 0}/6</span> sprints today
                          </div>
                          {/* Streak */}
                          {member.current_streak > 0 && (
                            <div className={`text-xs ${textSecondary}`}>
                              <Flame className="inline h-4 w-4 text-[var(--recovery)]" strokeWidth={1.5} aria-hidden="true" /> {member.current_streak} day streak
                            </div>
                          )}
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </div>

              {/* Currently Executing Section */}
              {executingMembers.length > 0 && (
                <div className={`p-4 rounded-xl border-2 border-app-action/30 ${isDarkMode ? 'bg-app-action/10' : 'bg-app-action/[0.05]'}`}>
                  <h4 className="text-app-action font-semibold mb-2 flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-app-action"></span>
                    Executing Now
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {executingMembers.map(member => (
                      <div key={member.user_id} className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-app-action/15">
                        <span className="text-sm font-medium text-app-action">{member.name}</span>
                        <span className={`text-xs ${textSecondary}`}>• {member.status_detail}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : activeView === 'stats' ? (
            <div className="space-y-6">
              {/* Today's Totals */}
              <div className="grid grid-cols-3 gap-4">
                <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[var(--bg-dark-card)]' : 'bg-[var(--section-tint)]'}`}>
                  <div className="text-3xl font-bold text-app-action">{dailyStats?.totals?.sprints || 0}</div>
                  <div className={`text-sm ${textSecondary}`}>Sprints Completed</div>
                </div>
                <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[var(--bg-dark-card)]' : 'bg-[var(--section-tint)]'}`}>
                  <div className="text-3xl font-bold text-app-action">{dailyStats?.totals?.commitments || 0}</div>
                  <div className={`text-sm ${textSecondary}`}>Commitments Done</div>
                </div>
                <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[var(--bg-dark-card)]' : 'bg-[var(--section-tint)]'}`}>
                  <div className="text-3xl font-bold text-app-action">{dailyStats?.totals?.members_active || 0}</div>
                  <div className={`text-sm ${textSecondary}`}>Members Active</div>
                </div>
              </div>

              {/* Hourly Activity Chart */}
              <div>
                <h3 className={`text-lg font-semibold mb-4 ${textPrimary}`}>Today's Activity</h3>
                <div className={`p-4 rounded-xl ${isDarkMode ? 'bg-[var(--bg-dark-card)]' : 'bg-[var(--section-tint)]'}`}>
                  <ResponsiveContainer width="100%" height={200}>
                    <AreaChart data={relevantHours}>
                      <defs>
                        <linearGradient id="sprintGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--app-action)" stopOpacity={0.8}/>
                          <stop offset="95%" stopColor="var(--app-action)" stopOpacity={0.1}/>
                        </linearGradient>
                      </defs>
                      <XAxis 
                        dataKey="label" 
                        tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                        axisLine={{ stroke: 'var(--border-light)' }}
                        tickLine={false}
                      />
                      <YAxis 
                        tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: isDarkMode ? 'var(--bg-dark)' : 'var(--surface)',
                          border: '1px solid var(--border-light)',
                          borderRadius: '8px',
                          color: isDarkMode ? 'white' : 'var(--text-primary)'
                        }}
                        formatter={(value, name) => [value, name === 'sprints' ? 'Sprints' : 'Commitments']}
                      />
                      <Area 
                        type="monotone" 
                        dataKey="sprints" 
                        stroke="var(--app-action)"
                        fillOpacity={1} 
                        fill="url(#sprintGradient)" 
                      />
                      <Area 
                        type="monotone" 
                        dataKey="commitments" 
                        stroke="var(--status-success)"
                        fillOpacity={0.3} 
                        fill="var(--status-success)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Leaderboard */}
              <div>
                <h3 className={`text-lg font-semibold mb-4 ${textPrimary}`}>Today's Leaderboard</h3>
                <div className="space-y-2">
                  {dailyStats?.leaderboard?.map((member, idx) => (
                    <motion.div
                      key={member.user_id}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.05 }}
                      className={`flex items-center gap-4 p-3 rounded-xl ${isDarkMode ? 'bg-[var(--bg-dark-card)]' : 'bg-[var(--section-tint)]'}`}
                    >
                      {/* Rank */}
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${
                        idx === 0 ? 'bg-app-action text-white' :
                        idx === 1 ? 'bg-[var(--text-light)] text-white' :
                        idx === 2 ? 'bg-[var(--status-success)] text-white' :
                        (isDarkMode ? 'bg-[var(--bg-dark-card)] text-[var(--text-light)]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)]')
                      }`}>
                        {idx + 1}
                      </div>

                      {/* Avatar */}
                      {member.picture ? (
                        <img src={member.picture} alt={member.name} className="w-10 h-10 rounded-full object-cover" />
                      ) : (
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center font-medium ${
                          isDarkMode ? 'bg-[var(--bg-dark-card)] text-app-action' : 'bg-app-action/15 text-app-action'
                        }`}>
                          {member.name?.charAt(0) || '?'}
                        </div>
                      )}

                      {/* Name & Stats */}
                      <div className="flex-1">
                        <div className={`font-medium ${textPrimary}`}>{member.name}</div>
                        <div className={`text-xs ${textSecondary}`}>
                          {member.sprints_completed} sprints • {member.commitments_completed} commitments
                        </div>
                      </div>

                      {/* Points */}
                      <div className="text-right">
                        <div className="text-app-action font-bold">{member.total_points}</div>
                        <div className={`text-xs ${textSecondary}`}>points</div>
                      </div>
                    </motion.div>
                  ))}

                  {(!dailyStats?.leaderboard || dailyStats.leaderboard.length === 0) && (
                    <div className={`text-center py-8 ${textSecondary}`}>
                      No activity yet today. Be the first to start a sprint!
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : activeView === 'weekly' ? (
            /* Weekly Leaderboard View */
            <div className="space-y-6" data-testid="weekly-leaderboard-content">
              {/* Week Info */}
                <div className={`p-4 rounded-xl ${isDarkMode ? 'bg-app-action/10' : 'bg-app-action/[0.05]'} border border-app-action/30`}>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-app-action font-semibold">This Week's Competition</h3>
                    <p className={`text-sm ${textSecondary}`}>
                      Rankings reset every Monday • Earn badges for top 3 finishes
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-2xl text-app-action" title="First-place badge">1</span>
                    <span className="text-2xl text-[var(--text-light)]" title="Second-place badge">2</span>
                    <span className="text-2xl text-[var(--status-success)]" title="Third-place badge">3</span>
                  </div>
                </div>
              </div>

              {/* Top 3 Podium */}
              {weeklyLeaderboard.length >= 3 && (
                <div className="flex items-end justify-center gap-4 py-6">
                  {/* 2nd Place */}
                  <div className="flex flex-col items-center">
                    <div className="relative">
                      {weeklyLeaderboard[1]?.picture ? (
                        <img 
                          src={weeklyLeaderboard[1].picture} 
                          alt={weeklyLeaderboard[1].name}
                          className="w-16 h-16 rounded-full object-cover ring-4 ring-[var(--text-light)]"
                        />
                      ) : (
                        <div className={`w-16 h-16 rounded-full flex items-center justify-center font-bold text-xl ring-4 ring-[var(--text-light)] ${
                          isDarkMode ? 'bg-[var(--bg-dark-card)] text-[var(--text-light)]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)]'
                        }`}>
                          {weeklyLeaderboard[1]?.name?.charAt(0) || '?'}
                        </div>
                      )}
                      <Medal className="absolute -bottom-2 -right-2 h-7 w-7 text-[var(--ink-3)]" strokeWidth={1.5} aria-label="Second place" />
                    </div>
                    <p className={`mt-3 font-medium text-sm ${textPrimary}`}>{weeklyLeaderboard[1]?.name}</p>
                    <p className="text-[var(--text-light)] font-bold">{weeklyLeaderboard[1]?.total_points} pts</p>
                    <div className="mt-2 w-20 h-20 rounded-t-lg bg-theme-text-light/60"></div>
                  </div>

                  {/* 1st Place */}
                  <div className="flex flex-col items-center">
                    <div className="relative">
                      {weeklyLeaderboard[0]?.picture ? (
                        <img 
                          src={weeklyLeaderboard[0].picture} 
                          alt={weeklyLeaderboard[0].name}
                          className="w-20 h-20 rounded-full object-cover ring-4 ring-app-action"
                        />
                      ) : (
                        <div className={`w-20 h-20 rounded-full flex items-center justify-center font-bold text-2xl ring-4 ring-app-action ${
                          isDarkMode ? 'bg-[var(--bg-dark-card)] text-app-action' : 'bg-app-action/15 text-app-action'
                        }`}>
                          {weeklyLeaderboard[0]?.name?.charAt(0) || '?'}
                        </div>
                      )}
                      <div className="absolute -bottom-2 -right-2 text-3xl text-app-action">1</div>
                    </div>
                    <p className={`mt-3 font-semibold ${textPrimary}`}>{weeklyLeaderboard[0]?.name}</p>
                    <p className="text-app-action font-bold text-lg">{weeklyLeaderboard[0]?.total_points} pts</p>
                    <div className="mt-2 w-24 h-28 rounded-t-lg bg-app-action"></div>
                  </div>

                  {/* 3rd Place */}
                  <div className="flex flex-col items-center">
                    <div className="relative">
                      {weeklyLeaderboard[2]?.picture ? (
                        <img 
                          src={weeklyLeaderboard[2].picture} 
                          alt={weeklyLeaderboard[2].name}
                          className="w-14 h-14 rounded-full object-cover ring-4 ring-[var(--status-success)]"
                        />
                      ) : (
                        <div className={`w-14 h-14 rounded-full flex items-center justify-center font-bold text-lg ring-4 ring-[var(--status-success)] ${
                          isDarkMode ? 'bg-[var(--bg-dark-card)] text-[var(--status-success)]' : 'bg-status-success/15 text-[var(--status-success)]'
                        }`}>
                          {weeklyLeaderboard[2]?.name?.charAt(0) || '?'}
                        </div>
                      )}
                      <div className="absolute -bottom-2 -right-2 text-xl text-[var(--status-success)]">3</div>
                    </div>
                    <p className={`mt-3 font-medium text-sm ${textPrimary}`}>{weeklyLeaderboard[2]?.name}</p>
                    <p className="text-[var(--status-success)] font-bold">{weeklyLeaderboard[2]?.total_points} pts</p>
                    <div className="mt-2 w-16 h-14 rounded-t-lg bg-status-success/50"></div>
                  </div>
                </div>
              )}

              {/* Full Leaderboard */}
              <div>
                <h3 className={`text-lg font-semibold mb-4 ${textPrimary}`}>Full Rankings</h3>
                <div className="space-y-2">
                  {weeklyLeaderboard.map((member, idx) => (
                    <motion.div
                      key={member.user_id}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.05 }}
                      className={`flex items-center gap-4 p-4 rounded-xl ${
                        idx < 3 
                          ? 'bg-app-action/[0.05] border border-app-action/20'
                          : (isDarkMode ? 'bg-[var(--bg-dark-card)]' : 'bg-[var(--section-tint)]')
                      }`}
                      data-testid={`weekly-rank-${idx + 1}`}
                    >
                      {/* Rank Badge */}
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                        idx === 0 ? 'bg-app-action text-white text-xl' :
                        idx === 1 ? 'bg-[var(--text-light)] text-white' :
                        idx === 2 ? 'bg-[var(--status-success)] text-white' :
                        (isDarkMode ? 'bg-[var(--bg-dark-card)] text-[var(--text-light)]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)]')
                      }`}>
                        {idx + 1}
                      </div>

                      {/* Avatar */}
                      {member.picture ? (
                        <img src={member.picture} alt={member.name} className="w-12 h-12 rounded-full object-cover" />
                      ) : (
                        <div className={`w-12 h-12 rounded-full flex items-center justify-center font-medium ${
                          isDarkMode ? 'bg-[var(--bg-dark-card)] text-app-action' : 'bg-app-action/15 text-app-action'
                        }`}>
                          {member.name?.charAt(0) || '?'}
                        </div>
                      )}

                      {/* Name & Stats */}
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`font-semibold ${textPrimary}`}>{member.name}</span>
                          {/* Badges earned */}
                          {member.badges && member.badges.length > 0 && (
                            <div className="flex gap-1">
                              {member.badges.slice(0, 3).map((badge, i) => (
                                <span key={i} className="text-sm" title={badge.name}>
                                  {badge.icon}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className={`text-sm ${textSecondary}`}>
                          {member.sprints_completed} sprints • {member.commitments_completed} commitments • <Flame className="inline h-4 w-4 text-[var(--recovery)]" strokeWidth={1.5} aria-hidden="true" /> {member.streak || 0} day streak
                        </div>
                      </div>

                      {/* Weekly Stats */}
                      <div className="text-right">
                        <div className={`text-xl font-bold ${idx === 0 ? 'text-app-action' : idx === 1 ? 'text-[var(--text-light)]' : idx === 2 ? 'text-[var(--status-success)]' : textPrimary}`}>
                          {member.total_points}
                        </div>
                        <div className={`text-xs ${textSecondary}`}>points this week</div>
                      </div>
                    </motion.div>
                  ))}

                  {weeklyLeaderboard.length === 0 && (
                    <div className={`text-center py-12 ${textSecondary}`}>
                      <Trophy className="mx-auto mb-4 h-10 w-10 text-[var(--app-action)]" strokeWidth={1.5} aria-hidden="true" />
                      No activity yet this week. Start a sprint to claim the top spot!
                    </div>
                  )}
                </div>
              </div>

              {/* How Points Work */}
              <div className={`p-4 rounded-xl border ${borderColor} ${isDarkMode ? 'bg-[var(--bg-dark)]' : 'bg-[var(--surface)]'}`}>
                <h4 className={`font-semibold mb-3 ${textPrimary}`}>How Points Work</h4>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="text-app-action">+10</span>
                    <span className={textSecondary}>Complete a sprint</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-app-action">+5</span>
                    <span className={textSecondary}>Complete a commitment</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-app-action">+2</span>
                    <span className={textSecondary}>Per day streak</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-app-action">+15</span>
                    <span className={textSecondary}>Complete 6 sprints in a day</span>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
        </>
      )}
    </AccessibleDialog>
      
      {/* Milestone Celebration Modal */}
      <AnimatePresence>
        {milestoneCelebration && (
          <MilestoneCelebration
            member={milestoneCelebration.member}
            milestone={milestoneCelebration.milestone}
            isDarkMode={isDarkMode}
            onClose={() => setMilestoneCelebration(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
};

export default CircleDashboard;
