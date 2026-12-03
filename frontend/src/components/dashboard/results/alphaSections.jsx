import React from 'react';
import { motion } from 'framer-motion';
import { LineChart, Line, AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart as RechartsPieChart, Pie, Cell } from 'recharts';
import { ChartNoAxesCombined, CheckCircle2, Clock3, Flame, Timer } from 'lucide-react';

/* ALPHA-gated dead UI extracted verbatim from DashboardPage (Phase 3 decomposition).
 * These sections are all hidden behind ALPHA_DASHBOARD flags (currently false), they
 * are preserved here, fully reversible, but kept out of the main page file so it stays
 * under the 600-line Phase 3 limit. Behavior is identical to the previous inline blocks. */

const actionColor = 'var(--app-action)';
const commitmentColor = 'var(--accent)';

/* "How You Compare", community comparison block (ALPHA: SHOW_COMPARISON). */
export const ComparisonSection = ({ comparisonData, borderColor, cardBg, textPrimary, textSecondary }) => {
  if (!comparisonData) return null;
  return (
        <div className={`p-6 rounded-2xl border ${borderColor} ${cardBg} mb-8`}>
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className={`text-lg font-semibold ${textPrimary}`}>How You Compare</h2>
              <p className={`text-sm ${textSecondary}`}>Your stats vs community average</p>
            </div>
            <div className={`px-4 py-2 rounded-full bg-app-action/10 border border-app-action/30`}>
              <span className="text-app-action font-semibold">
                Top {100 - (comparisonData.user_rank?.percentile || 0)}%
              </span>
            </div>
          </div>
          
          <div className="grid md:grid-cols-3 gap-6">
            {/* Completion Rate Comparison */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className={`text-sm ${textSecondary}`}>Completion Rate</span>
                <span className={`text-sm font-semibold ${
                  (comparisonData.user_rank?.completion_rate || 0) >= (comparisonData.community_stats?.avg_completion_rate || 0)
                    ? 'text-[var(--recovery)]' : 'text-[var(--warning)]'
                }`}>
                  {(comparisonData.user_rank?.completion_rate || 0) >= (comparisonData.community_stats?.avg_completion_rate || 0) ? '↑' : '↓'}
                </span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <span className={`text-sm w-12 ${textSecondary}`}>You</span>
                  <div className="flex-1 h-3 bg-[var(--paper)] rounded-full overflow-hidden">
                    <div className="h-full bg-app-action rounded-full" style={{ width: `${comparisonData.user_rank?.completion_rate || 0}%` }} />
                  </div>
                  <span className={`text-sm font-semibold w-12 text-right ${textPrimary}`}>{comparisonData.user_rank?.completion_rate || 0}%</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-sm w-12 ${textSecondary}`}>Avg</span>
                  <div className="flex-1 h-3 bg-[var(--paper)] rounded-full overflow-hidden">
                    <div className="h-full bg-[var(--ink-3)] rounded-full" style={{ width: `${comparisonData.community_stats?.avg_completion_rate || 0}%` }} />
                  </div>
                  <span className={`text-sm w-12 text-right ${textSecondary}`}>{comparisonData.community_stats?.avg_completion_rate || 0}%</span>
                </div>
              </div>
            </div>
            
            {/* Streak Comparison */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className={`text-sm ${textSecondary}`}>Current Streak</span>
                <span className={`text-sm font-semibold ${
                  (comparisonData.user_rank?.current_streak || 0) >= (comparisonData.community_stats?.avg_streak || 0)
                    ? 'text-[var(--recovery)]' : 'text-[var(--warning)]'
                }`}>
                  {(comparisonData.user_rank?.current_streak || 0) >= (comparisonData.community_stats?.avg_streak || 0) ? '↑' : '↓'}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--paper)]">
                <div className="text-center">
                  <p className={`text-2xl font-bold text-app-action`}>{comparisonData.user_rank?.current_streak || 0}</p>
                  <p className={`text-xs ${textSecondary}`}>Your Streak</p>
                </div>
                <div className={`text-2xl ${textSecondary}`}>vs</div>
                <div className="text-center">
                  <p className={`text-2xl font-bold ${textSecondary}`}>{comparisonData.community_stats?.avg_streak || 0}</p>
                  <p className={`text-xs ${textSecondary}`}>Community Avg</p>
                </div>
              </div>
            </div>
            
            {/* Weekly Sprints Comparison */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className={`text-sm ${textSecondary}`}>Weekly Sprints</span>
                <span className={`text-sm font-semibold ${
                  (comparisonData.user_rank?.weekly_sprints || 0) >= (comparisonData.community_stats?.avg_weekly_sprints || 0)
                    ? 'text-[var(--recovery)]' : 'text-[var(--warning)]'
                }`}>
                  {(comparisonData.user_rank?.weekly_sprints || 0) >= (comparisonData.community_stats?.avg_weekly_sprints || 0) ? '↑' : '↓'}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--paper)]">
                <div className="text-center">
              <p className="text-2xl font-bold text-[var(--app-action)]">{comparisonData.user_rank?.weekly_sprints || 0}</p>
                  <p className={`text-xs ${textSecondary}`}>Your Sprints</p>
                </div>
                <div className={`text-2xl ${textSecondary}`}>vs</div>
                <div className="text-center">
                  <p className={`text-2xl font-bold ${textSecondary}`}>{comparisonData.community_stats?.avg_weekly_sprints || 0}</p>
                  <p className={`text-xs ${textSecondary}`}>Community Avg</p>
                </div>
              </div>
            </div>
          </div>
          
          {/* Community Highlights */}
          <div className="mt-6 pt-6 border-t border-neutral-200 dark:border-neutral-700">
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className={`text-xl font-bold text-app-action`}>{comparisonData.community_stats?.total_users || 0}</p>
                <p className={`text-xs ${textSecondary}`}>Active Members</p>
              </div>
              <div>
                <p className="text-xl font-bold text-[var(--app-action)]">{comparisonData.community_stats?.max_streak || 0}</p>
                <p className={`text-xs ${textSecondary}`}>Longest Streak</p>
              </div>
              <div>
                <p className={`text-xl font-bold text-green-500`}>{comparisonData.community_stats?.total_sprints_today || 0}</p>
                <p className={`text-xs ${textSecondary}`}>Sprints Today</p>
              </div>
            </div>
          </div>
        </div>
  );
};

/* Main 4-stat grid (ALPHA: SHOW_STATS_GRID). */
export const StatsGridSection = ({ stats, borderColor, cardBg, textPrimary, textSecondary }) => {
  const StatCard = ({ title, value, subtitle, icon: Icon, trend, trendUp, onClick }) => (
    <motion.div
      whileHover={{ y: -2 }}
      onClick={onClick}
      className={`p-6 rounded-2xl border ${borderColor} ${cardBg} ${onClick ? 'cursor-pointer' : ''} transition-all hover:shadow-lg`}
    >
      <div className="flex items-start justify-between mb-4">
        <Icon size={24} strokeWidth={1.5} className="text-[var(--ink-2)]" aria-hidden="true" />
        {trend && (
          <span className={`text-xs font-medium px-2 py-1 rounded-full ${
            trendUp ? 'bg-green-500/10 text-green-500' : 'bg-red-500/10 text-red-500'
          }`}>
            {trendUp ? '↑' : '↓'} {trend}
          </span>
        )}
      </div>
      <p className={`text-3xl font-bold ${textPrimary} mb-1`}>{value}</p>
      <p className={`text-sm ${textSecondary}`}>{title}</p>
      {subtitle && <p className={`text-xs ${textSecondary} mt-1`}>{subtitle}</p>}
    </motion.div>
  );
  return (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <StatCard
            icon={Flame}
            value={stats?.current_streak || 0}
            title="Day Streak"
            subtitle="Keep it going!"
            trend={stats?.current_streak > 0 ? `${stats.current_streak} days` : null}
            trendUp={true}
          />
          <StatCard
            icon={Timer}
            value={stats?.total_sprints_completed || 0}
            title="Total Sprints"
            subtitle="All time"
          />
          <StatCard
            icon={CheckCircle2}
            value={`${stats?.completion_rate || 0}%`}
            title="Completion Rate"
            subtitle="Commitments completed"
            trend={stats?.completion_rate >= 80 ? 'Great!' : null}
            trendUp={stats?.completion_rate >= 80}
          />
          <StatCard
            icon={Clock3}
            value={`${Math.round((stats?.total_sprints_completed || 0) * 1.25)}h`}
            title="Focus Time"
            subtitle="Total hours focused"
          />
        </div>
  );
};

/* Weekly activity area chart + sprint distribution pie (ALPHA: SHOW_CHARTS). */
export const ChartsSection = ({ weeklyData, selectedPeriod, setSelectedPeriod, isDarkMode, borderColor, cardBg, textPrimary, textSecondary }) => {
  const sprintDistribution = [
    { name: 'Revenue', value: 25, color: actionColor },
    { name: 'Strategy', value: 20, color: 'var(--ink-2)' },
    { name: 'Relationships', value: 15, color: 'var(--recovery)' },
    { name: 'Admin', value: 20, color: 'var(--ink-3)' },
    { name: 'Learning', value: 10, color: 'var(--status-success)' },
    { name: 'Prep', value: 10, color: 'var(--warning)' },
  ];
  return (
        <div className="grid lg:grid-cols-3 gap-6 mb-8">
          {/* Weekly Activity Chart */}
          <div className={`lg:col-span-2 p-6 rounded-2xl border ${borderColor} ${cardBg}`}>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className={`text-lg font-semibold ${textPrimary}`}>Weekly Activity</h2>
                <p className={`text-sm ${textSecondary}`}>Sprints and commitments over time</p>
              </div>
              <div className="flex gap-2">
                {['week', 'month'].map((period) => (
                  <button
                    key={period}
                    onClick={() => setSelectedPeriod(period)}
                    className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                      selectedPeriod === period
                        ? 'bg-app-action text-[var(--app-on-action)]'
                        : `${textSecondary} hover:bg-[var(--paper)]`
                    }`}
                  >
                    {period.charAt(0).toUpperCase() + period.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <ResponsiveContainer width="100%" height={250}>
              <AreaChart data={weeklyData}>
                <defs>
                  <linearGradient id="sprintGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={actionColor} stopOpacity={0.3}/>
                    <stop offset="95%" stopColor={actionColor} stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis dataKey="day" stroke="var(--ink-3)" fontSize={12} />
                <YAxis stroke="var(--ink-3)" fontSize={12} />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'var(--surface)',
                    color: 'var(--ink)',
                    border: '1px solid var(--line)',
                    borderRadius: '8px'
                  }}
                />
                <Area 
                  type="monotone" 
                  dataKey="sprints" 
                  stroke={actionColor}
                  fill="url(#sprintGradient)" 
                  strokeWidth={2}
                />
                <Line 
                  type="monotone" 
                  dataKey="commitments" 
                  stroke={commitmentColor}
                  strokeWidth={2}
                  dot={{ fill: crimsonColor, strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
            <div className="flex items-center gap-6 mt-4">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: actionColor }} />
                <span className={`text-sm ${textSecondary}`}>Sprints</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: commitmentColor }} />
                <span className={`text-sm ${textSecondary}`}>Commitments</span>
              </div>
            </div>
          </div>
          
          {/* Sprint Distribution */}
          <div className={`p-6 rounded-2xl border ${borderColor} ${cardBg}`}>
            <h2 className={`text-lg font-semibold ${textPrimary} mb-2`}>Sprint Distribution</h2>
            <p className={`text-sm ${textSecondary} mb-4`}>Time spent by category</p>
            <ResponsiveContainer width="100%" height={200}>
              <RechartsPieChart>
                <Pie
                  data={sprintDistribution}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={2}
                  dataKey="value"
                >
                  {sprintDistribution.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </RechartsPieChart>
            </ResponsiveContainer>
            <div className="grid grid-cols-2 gap-2 mt-4">
              {sprintDistribution.slice(0, 4).map((item) => (
                <div key={item.name} className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} />
                  <span className={`text-xs ${textSecondary}`}>{item.name}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
  );
};

/* Assessment quiz card + execution comparison preview (ALPHA: SHOW_COMPARISON). */
export const AssessmentSection = ({ assessmentProfile, setShowAssessmentQuiz, stats, borderColor, cardBg, textPrimary, textSecondary }) => (
        <div className="grid lg:grid-cols-2 gap-6 mb-8">
          {/* Assessment Quiz Card */}
          <div className={`p-6 rounded-2xl border ${borderColor} ${cardBg}`}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-[var(--accent-wash)] flex items-center justify-center">
                <ChartNoAxesCombined size={20} strokeWidth={1.5} className="text-[var(--app-action)]" aria-hidden="true" />
              </div>
              <div>
                <h2 className={`text-lg font-semibold ${textPrimary}`}>Focus & Accountability Profile</h2>
                <p className={`text-sm ${textSecondary}`}>
                  {assessmentProfile ? `Your profile: ${assessmentProfile}` : 'Take the assessment to discover yours'}
                </p>
              </div>
            </div>
            {assessmentProfile ? (
              <div className="flex items-center justify-between">
                <div className="px-4 py-2 rounded-xl bg-[var(--accent-wash)] border border-[var(--line)]">
                  <span className="text-[var(--app-action)] font-semibold">{assessmentProfile}</span>
                </div>
                <button
                  onClick={() => setShowAssessmentQuiz(true)}
                   className={`text-sm ${textSecondary} hover:text-[var(--app-action)] transition-colors`}
                  data-testid="retake-quiz-btn"
                >
                  Retake Quiz →
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAssessmentQuiz(true)}
                className="w-full py-3 rounded-xl bg-app-action text-[var(--app-on-action)] font-medium hover:bg-app-action-hover transition-colors"
                data-testid="take-quiz-btn"
              >
                Take the 7-Question Assessment
              </button>
            )}
          </div>
          
          {/* Quick Stats Comparison Preview */}
          <div className={`p-6 rounded-2xl border ${borderColor} ${cardBg}`}>
            <h2 className={`text-lg font-semibold ${textPrimary} mb-2`}>Compare Your Execution</h2>
            <p className={`text-sm ${textSecondary} mb-4`}>See how you stack up against the community</p>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className={`text-2xl font-bold text-app-action`}>{stats?.completion_rate || 0}%</p>
                <p className={`text-xs ${textSecondary}`}>Your Rate</p>
              </div>
              <div>
                <p className={`text-2xl font-bold ${textPrimary}`}>vs</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-[var(--ink-3)]">Community</p>
                <p className={`text-xs ${textSecondary}`}>Average</p>
              </div>
            </div>
          </div>
        </div>
);
