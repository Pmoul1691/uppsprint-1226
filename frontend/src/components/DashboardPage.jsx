import { useState, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authFetch } from '../lib/queryClient';
import { CompletedTodaySection, AverageMetricsSection, ResultsHeadlineHero, BottomSection, MotivationalFooter, WeeklyRhythmSection, SprintCheckinsSection } from './dashboard/results/sections';
import { ComparisonSection, StatsGridSection, ChartsSection, AssessmentSection } from './dashboard/results/alphaSections';
import { motion, AnimatePresence } from 'framer-motion';
import ExecutionComparison from './ExecutionComparison';
import AssessmentQuiz from './AssessmentQuiz';
import SprintProgramWidget from './SprintProgramWidget';
import SprintProgramEnrollModal from './SprintProgramEnrollModal';
import CognitiveDashboard from './CognitiveDashboard';
import { useSprintProgram } from '../context/SprintProgramContext';
import { DashboardSkeleton, StatsCardSkeleton } from './ui/skeleton-loaders';
import { WelcomeState } from './ui/empty-states';
import { toast } from '@/lib/toast';
import useDailySprintTarget from '../hooks/useDailySprintTarget';
import useTodayProgress, { TODAY_PROGRESS_KEY, localDateLabel } from '../hooks/useTodayProgress';
import { AccountabilityHero, CoachNarrationSection, VisualizationsSection } from './dashboard/results/scoreboard';
import { ResultsSummary } from '@/components/shared/Stage1Components';
import { RefreshCw } from 'lucide-react';
import PersonalProgress from '@/components/today/PersonalProgress';

// `embedded`: one-screen Today shows this dashboard in place under the
// Progress row. It then reads Today's numbers from the shared progress source
// so the row, these cards and the coach note always agree.
const LegacyDashboard = ({ isDarkMode, user, setActiveTab, embedded = false }) => {
  const { count: plannedSprints } = useDailySprintTarget();
  // ============================================
  // ALPHA MODE FEATURE FLAGS
  // ============================================
  const ALPHA_DASHBOARD = {
    SHOW_COMPARISON: false,      // Hide "How You Compare" section
    SHOW_WEEKLY_STATS: false,    // Hide "This Week" detailed card
    SHOW_CHARTS: false,          // Hide activity charts
    SHOW_STATS_GRID: false,      // Hide the 4-stat grid (streak shown separately)
    SHOW_BRAIN_STATUS: false,    // Hide Brain Status button (cognitive dashboard)
    SHOW_CALENDAR_ANALYTICS: false, // Hide Calendar Analytics button
    SHOW_6_WEEK_JOURNEY: false,  // Hide 6-Week Sprint Integration Program
  };

  const [stats, setStats] = useState(null);
  const [weeklyData, setWeeklyData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedPeriod, setSelectedPeriod] = useState('week');
  const [recentCommitments, setRecentCommitments] = useState([]);
  const [completedToday, setCompletedToday] = useState([]);
  const [circleStats, setCircleStats] = useState(null);
  const [showAssessmentQuiz, setShowAssessmentQuiz] = useState(false);
  const [showCognitiveDashboard, setShowCognitiveDashboard] = useState(false);
  const [assessmentProfile, setAssessmentProfile] = useState(null);
  const [todayStats, setTodayStats] = useState({ sprints: 0, focusMinutes: 0, tasksCompleted: 0 });
  const [weekStats, setWeekStats] = useState({ sprints: 0, focusMinutes: 0, tasksCompleted: 0 });
  const [comparisonData, setComparisonData] = useState(null);
  const [avgMetrics, setAvgMetrics] = useState({ avgSprintTime: 0, avgTaskTime: 0, totalTasksCompleted: 0 });
  
  // Sprint Program
  const { showEnrollModal, setShowEnrollModal, enrollInProgram } = useSprintProgram();
  
  const token = localStorage.getItem('ultradia-token');
  
  // Both modes share semantic surfaces and the site's action role.
  const bgColor = 'bg-[var(--surface)]';
  const cardBg = 'bg-[var(--surface)]';
  const textPrimary = 'text-[var(--ink)]';
  const textSecondary = 'text-[var(--text-secondary)]';
  const borderColor = 'border-[var(--line)]';
  
  // Fetch all dashboard data
  const queryClient = useQueryClient();
  const enabled = !!token;

  // One-time on mount: populate today's recurring task instances, then refresh
  // commitments. Was run on every 30s poll (wasteful); once per mount is enough.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        await authFetch('/api/commitments/populate-recurring', { method: 'POST' });
        if (!cancelled) queryClient.invalidateQueries({ queryKey: ['commitments'] });
      } catch (e) {
        // non-fatal
      }
    })();
    return () => { cancelled = true; };
  }, [token, queryClient]);

  // PERF (Phase 2): parallel react-query fetches replace the old serial waterfall +
  // blanket 30s full-refetch + window-focus refetch. The 'profile' and 'commitments'
  // keys are shared with App.js (which primes them post-login) so navigating to the
  // dashboard reuses the cache instead of re-fetching. Hot data polls on its own
  // right-sized interval; react-query pauses polling when the tab is hidden.
  const profileQuery = useQuery({ queryKey: ['profile'], queryFn: () => authFetch('/api/profile/me'), enabled, staleTime: 60_000 });
  const sprintStatsQuery = useQuery({ queryKey: ['sprints', 'stats', 7], queryFn: () => authFetch('/api/sprints/stats?days=7'), enabled, staleTime: 60_000, refetchInterval: 60_000 });
  const comparisonQuery = useQuery({ queryKey: ['stats', 'community-comparison'], queryFn: () => authFetch('/api/stats/community-comparison'), enabled, staleTime: 5 * 60_000 });
  const executionQuery = useQuery({ queryKey: ['execution-snapshot', user?.user_id], queryFn: () => authFetch('/api/stats/execution-snapshot'), enabled, staleTime: 0, refetchInterval: 60_000 });
  const commitmentsQuery = useQuery({ queryKey: ['commitments'], queryFn: () => authFetch('/api/commitments'), enabled, staleTime: 30_000, refetchInterval: 60_000 });
  const myCirclesQuery = useQuery({ queryKey: ['circles', 'my-circles'], queryFn: () => authFetch('/api/circles'), enabled, staleTime: 5 * 60_000 });
  const assessmentQuery = useQuery({ queryKey: ['assessment', 'results'], queryFn: () => authFetch('/api/assessment/results'), enabled, staleTime: 10 * 60_000 });
  const checkinsQuery = useQuery({ queryKey: ['sprint-reflections'], queryFn: () => authFetch('/api/sprints/reflections?limit=30'), enabled, staleTime: 60_000 });
  const sharedQuery = useTodayProgress({ enabled: enabled && embedded });
  const shared = embedded ? sharedQuery.data : null;
  const stats30Query = useQuery({ queryKey: ['sprints', 'stats', 30], queryFn: () => authFetch('/api/sprints/stats?days=30'), enabled, staleTime: 5 * 60_000 });

  // First paint waits on the core queries (matches prior loading UX).
  useEffect(() => {
    if (!enabled) { setLoading(false); return; }
    if (!profileQuery.isLoading && !sprintStatsQuery.isLoading && !commitmentsQuery.isLoading) {
      setLoading(false);
    }
  }, [enabled, profileQuery.isLoading, sprintStatsQuery.isLoading, commitmentsQuery.isLoading]);

  // ---- Derivations (same logic as before, now fed by react-query data) ----
  useEffect(() => {
    if (profileQuery.data) setStats(profileQuery.data);
  }, [profileQuery.data]);

  useEffect(() => {
    const sprintData = sprintStatsQuery.data;
    if (!sprintData) return;
    if (sprintData.daily_breakdown && sprintData.daily_breakdown.length > 0) {
      setWeeklyData(sprintData.daily_breakdown);
      const today = sprintData.daily_breakdown[sprintData.daily_breakdown.length - 1];
      setTodayStats(prev => ({
        ...prev,
        sprints: today?.sprints || 0,
        focusMinutes: Math.round((today?.focusHours || 0) * 60),
        tasksCompleted: today?.commitments || 0,
      }));
      const weekTotals = sprintData.daily_breakdown.reduce((acc, day) => ({
        sprints: acc.sprints + (day.sprints || 0),
        focusMinutes: acc.focusMinutes + Math.round((day.focusHours || 0) * 60),
        tasksCompleted: acc.tasksCompleted + (day.commitments || 0),
      }), { sprints: 0, focusMinutes: 0, tasksCompleted: 0 });
      setWeekStats(weekTotals);
      const totalSprints = weekTotals.sprints;
      const avgSprintTime = totalSprints > 0 ? Math.round(weekTotals.focusMinutes / totalSprints) : 0;
      setAvgMetrics(prev => ({ ...prev, avgSprintTime }));
    } else {
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      setWeeklyData(days.map(day => ({ day, sprints: 0, commitments: 0, focusHours: 0 })));
    }
  }, [sprintStatsQuery.data]);

  useEffect(() => {
    if (comparisonQuery.data) setComparisonData(comparisonQuery.data);
  }, [comparisonQuery.data]);

  useEffect(() => {
    const commitments = commitmentsQuery.data;
    if (!commitments) return;
    const today = new Date().toISOString().split('T')[0];
    const todayCompleted = commitments.filter(c => {
      const isCompleted = c.completed || c.status === 'completed';
      const completedAt = c.completed_at || c.updated_at;
      return isCompleted && completedAt && completedAt.startsWith(today);
    });
    setCompletedToday(todayCompleted);
    // Work-log dedupe: today's completions already render in Completed Today.
    setRecentCommitments(
      commitments
        .filter(c => (c.completed || c.status === 'completed') && !((c.completed_at || c.updated_at || '').startsWith(today)))
        .sort((a, b) => (b.completed_at || b.updated_at || '').localeCompare(a.completed_at || a.updated_at || ''))
        .slice(0, 7)
    );
    const completedWithDuration = commitments.filter(
      c => (c.completed || c.status === 'completed') && c.duration_minutes && c.duration_minutes > 0
    );
    const totalTaskTime = completedWithDuration.reduce((sum, c) => sum + (c.duration_minutes || 0), 0);
    const avgTaskTime = completedWithDuration.length > 0 ? Math.round(totalTaskTime / completedWithDuration.length) : 0;
    setAvgMetrics(prev => ({
      ...prev,
      avgTaskTime,
      totalTasksCompleted: commitments.filter(c => c.completed || c.status === 'completed').length,
    }));
    setTodayStats(prev => ({ ...prev, tasksCompleted: todayCompleted.length }));
  }, [commitmentsQuery.data]);

  useEffect(() => {
    const circles = myCirclesQuery.data;
    if (!circles) return;
    setCircleStats({
      totalCircles: circles.length,
      activeMembers: executionQuery.data?.members_working_today ?? null,
    });
  }, [myCirclesQuery.data, executionQuery.data]);

  useEffect(() => {
    const a = assessmentQuery.data;
    if (a && a.has_completed) setAssessmentProfile(a.profile_type);
  }, [assessmentQuery.data]);

  // Manual refresh used by the refresh button, invalidates all dashboard queries.
  const fetchDashboardData = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['execution-snapshot'] });
    queryClient.invalidateQueries({ queryKey: ['profile'] });
    queryClient.invalidateQueries({ queryKey: ['sprints', 'stats', 7] });
    queryClient.invalidateQueries({ queryKey: ['stats', 'community-comparison'] });
    queryClient.invalidateQueries({ queryKey: ['commitments'] });
    queryClient.invalidateQueries({ queryKey: ['circles', 'my-circles'] });
    queryClient.invalidateQueries({ queryKey: ['assessment', 'results'] });
    queryClient.invalidateQueries({ queryKey: TODAY_PROGRESS_KEY });
  }, [queryClient]);
  
  // Stat Card Component
  // Sprint distribution + StatCard moved into dashboard/results/alphaSections.jsx (Phase 3)

  const shownToday = shared ? {
    sprints: Number(shared.sprints_today || 0),
    focusMinutes: Number(shared.focus_minutes_today || 0),
    tasksCompleted: Number(shared.commitments_today || 0),
  } : todayStats;
  const shownStreak = shared ? Number(shared.streak_days || 0) : (stats?.current_streak || 0);

  if (loading) {
    return (
      <div className={`${embedded ? '' : 'min-h-screen'} ${bgColor} pb-12`}>
        <div className={embedded ? '' : 'member-page mx-auto w-full max-w-[640px] px-6 py-8 sm:px-8'}>
          <DashboardSkeleton isDarkMode={isDarkMode} />
        </div>
      </div>
    );
  }
  
  return (
    <div className={`${embedded ? '' : 'min-h-screen'} ${bgColor} ${embedded ? 'pb-2' : 'pb-12'}`} data-testid={embedded ? 'progress-dashboard-embedded' : undefined}>
      <div className={embedded ? 'min-w-0' : 'member-page mx-auto w-full max-w-[640px] px-6 py-8 sm:px-8'}>
        {/* Hero zone: two-tone greeting (greeting muted, name in ink) */}
        <header className={`${embedded ? 'hidden' : 'flex'} mb-10 items-end justify-between gap-4 flex-wrap`}>
          <div>
            <p className="font-sans text-[13px] font-semibold tracking-[0.12em] uppercase text-app-action mb-3">
              {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </p>
            <h1
              className={textPrimary}
              style={{ fontFamily: "var(--font-heading)", fontWeight: 600, fontSize: "clamp(2rem, 5vw, 3rem)", lineHeight: 1.04, letterSpacing: "-0.035em" }}
            >
              <span className="text-[var(--ink-3)]">Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}{user?.name ? ',' : ''}</span>{user?.name ? ` ${user.name.split(' ')[0]}` : ''}.
            </h1>
            <p className="font-sans text-base text-[var(--ink-2)] mt-3" data-testid="results-subhead">
              {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })} · {Math.max(0, plannedSprints - shownToday.sprints)} Sprints still planned today
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchDashboardData()}
              className="h-11 w-11 rounded-full border border-[var(--line)] bg-[var(--surface)] grid place-items-center text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] transition-colors"
              title="Refresh dashboard"
              aria-label="Refresh progress"
              data-testid="refresh-dashboard-btn"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        </header>

        <ResultsSummary completedCount={shownToday.sprints} plannedCount={plannedSprints} />

        {/* Existing progress detail stays available below the daily summary. */}
        <AccountabilityHero
          weekly={executionQuery.data}
          profile={stats}
          dailyCounts={stats30Query.data?.daily_breakdown || []}
          comparisonData={comparisonData}
        />

        {/* Coach's weekly note, narrated from real numbers, degrades quietly */}
        <CoachNarrationSection scope={embedded ? 'today' : undefined} />

        {/* Headline metrics, instant "look what you shipped" hit */}
        <ResultsHeadlineHero
          streak={shownStreak}
          tasksShipped={shared ? Number(shared.commitments_week || 0) : (avgMetrics?.totalTasksCompleted || 0)}
          tasksScope={shared ? 'this week' : undefined}
          weekSprints={shared ? Number(shared.sprints_week || 0) : (weekStats?.sprints || 0)}
          hasHistory={(stats?.total_sprints_completed || 0) > 0}
          setActiveTab={setActiveTab}
        />

        {/* 6-Week Sprint Integration Program Widget - Hidden for Alpha */}
        {ALPHA_DASHBOARD.SHOW_6_WEEK_JOURNEY && (
          <div className="mb-8">
            <SprintProgramWidget 
              isDarkMode={isDarkMode} 
              onEnrollClick={() => setShowEnrollModal(true)}
            />
          </div>
        )}
        
        {/* Sprint Program Enrollment Modal */}
        {ALPHA_DASHBOARD.SHOW_6_WEEK_JOURNEY && (
          <SprintProgramEnrollModal
            isOpen={showEnrollModal}
            onClose={() => setShowEnrollModal(false)}
            onEnroll={enrollInProgram}
            isDarkMode={isDarkMode}
          />
        )}
        
        {/* Today's Stats - Simplified for Alpha */}
        <div className={`grid ${ALPHA_DASHBOARD.SHOW_WEEKLY_STATS ? 'md:grid-cols-2' : 'md:grid-cols-1'} gap-4 mb-7`}>
          {/* Today's Progress + Streak */}
          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-6 sm:px-8 py-6" aria-labelledby="todays-progress-heading">
            <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-[var(--line)]">
              <div>
                <h2 id="todays-progress-heading" className={`text-lg font-semibold ${textPrimary}`}>Today's progress</h2>
                <p className="text-sm text-[var(--ink-3)] mt-0.5">{(shared && localDateLabel(shared.local_date)) || new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}</p>
              </div>
              {/* Streak Badge */}
              <div className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--paper)] text-sm font-medium text-[var(--ink-2)]">
                <span className={textPrimary} data-testid="todays-progress-streak">{shownStreak}</span>
                <span>day streak</span>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4 pt-[22px]">
              <div className="text-center">
                <p className={`text-[2.25rem] leading-none ${textPrimary}`} style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, letterSpacing: '-0.03em' }} data-testid="todays-progress-sprints">{shownToday.sprints}</p>
                <p className="mt-2 text-sm text-[var(--ink-3)]">Sprints</p>
              </div>
              <div className="text-center border-x border-[var(--line)]">
                <p className={`text-[2.25rem] leading-none ${textPrimary}`} style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, letterSpacing: '-0.03em' }}>
                  {shownToday.focusMinutes >= 60 
                    ? `${Math.floor(shownToday.focusMinutes / 60)}h ${shownToday.focusMinutes % 60}m`
                    : `${shownToday.focusMinutes}m`
                  }
                </p>
                <p className="mt-2 text-sm text-[var(--ink-3)]">Focus time</p>
              </div>
              <div className="text-center">
                <p className={`text-[2.25rem] leading-none ${textPrimary}`} style={{ fontFamily: 'var(--font-heading)', fontWeight: 600, letterSpacing: '-0.03em' }} data-testid="todays-progress-commitments">{shownToday.tasksCompleted}</p>
                <p className="mt-2 text-sm text-[var(--ink-3)]">Commitments completed</p>
              </div>
            </div>
          </section>
          
          {/* Brain Status / Cognitive Dashboard Button - Hidden for Alpha */}
          {ALPHA_DASHBOARD.SHOW_BRAIN_STATUS && (
          <motion.button
            whileHover={{ y: -2, scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => setShowCognitiveDashboard(true)}
            className={`p-6 rounded-2xl border ${borderColor} transition-all hover:shadow-lg hover:shadow-purple-500/20 bg-gradient-to-br from-[#8B5CF6] to-[#6D28D9] cursor-pointer`}
            data-testid="cognitive-dashboard-btn"
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">
                <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
              </div>
              <div className="text-left">
                <h2 className="text-lg font-semibold text-white">Brain Status</h2>
                <p className="text-sm text-white/70">Cognitive insights & energy</p>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-white/80 text-sm">View your cognitive load, energy levels, and burnout risk</span>
              <svg className="w-5 h-5 text-white/70" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </div>
          </motion.button>
          )}
          
          {/* This Week - Hidden for Alpha */}
          {ALPHA_DASHBOARD.SHOW_WEEKLY_STATS && (
          <div className={`p-6 rounded-2xl border ${borderColor} ${cardBg}`}>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-purple-500/20 flex items-center justify-center">
                <svg className="w-5 h-5 text-purple-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </div>
              <div>
                <h2 className={`text-lg font-semibold ${textPrimary}`}>This Week</h2>
                <p className={`text-sm ${textSecondary}`}>Last 7 days</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="text-center">
                <p className={`text-3xl font-bold text-purple-500`}>{weekStats.sprints}</p>
                <p className={`text-sm ${textSecondary}`}>Sprints</p>
              </div>
              <div className="text-center">
                <p className={`text-3xl font-bold ${textPrimary}`}>
                  {weekStats.focusMinutes >= 60 
                    ? `${Math.floor(weekStats.focusMinutes / 60)}h`
                    : `${weekStats.focusMinutes}m`
                  }
                </p>
                <p className={`text-sm ${textSecondary}`}>Focus Time</p>
              </div>
              <div className="text-center">
                <p className={`text-3xl font-bold text-green-500`}>{weekStats.tasksCompleted}</p>
                <p className={`text-sm ${textSecondary}`}>Commitments completed</p>
              </div>
            </div>
          </div>
          )}
        </div>

        {/* Weekly rhythm/stats, folds retired Analytics weekly view into Results */}
        <WeeklyRhythmSection
          weeklyData={weeklyData}
          weekStats={weekStats}
          borderColor={borderColor}
          cardBg={cardBg}
          textPrimary={textPrimary}
          textSecondary={textSecondary}
        />

        {/* Comparison to Circle & Community - Hidden for Alpha */}
        {ALPHA_DASHBOARD.SHOW_COMPARISON && comparisonData && (
          <ComparisonSection
            comparisonData={comparisonData}
            borderColor={borderColor}
            cardBg={cardBg}
            textPrimary={textPrimary}
            textSecondary={textSecondary}
          />
        )}
        
        {/* Completed Today Section */}
        <CompletedTodaySection
          completedToday={completedToday}
          borderColor={borderColor}
          cardBg={cardBg}
          textPrimary={textPrimary}
          textSecondary={textSecondary}
        />
        {/* Sprint check-ins ledger, honest post-sprint "what I finished" lines */}
        <SprintCheckinsSection
          reflections={checkinsQuery.data?.reflections || []}
          borderColor={borderColor}
          cardBg={cardBg}
          textPrimary={textPrimary}
          textSecondary={textSecondary}
        />
        {/* Average Metrics Section */}
        <AverageMetricsSection
          avgMetrics={avgMetrics}
          borderColor={borderColor}
          cardBg={cardBg}
          textPrimary={textPrimary}
          textSecondary={textSecondary}
        />
        {/* Main Stats Grid - Hidden for Alpha (streak shown in Today's Progress) */}
        {ALPHA_DASHBOARD.SHOW_STATS_GRID && (
          <StatsGridSection
            stats={stats}
            borderColor={borderColor}
            cardBg={cardBg}
            textPrimary={textPrimary}
            textSecondary={textSecondary}
          />
        )}
        
        {/* Charts Section - Hidden for Alpha */}
        {ALPHA_DASHBOARD.SHOW_CHARTS && (
          <ChartsSection
            weeklyData={weeklyData}
            selectedPeriod={selectedPeriod}
            setSelectedPeriod={setSelectedPeriod}
            isDarkMode={isDarkMode}
            borderColor={borderColor}
            cardBg={cardBg}
            textPrimary={textPrimary}
            textSecondary={textSecondary}
          />
        )}
        
        {/* Assessment & Execution Comparison Section - Hidden for Alpha */}
        {ALPHA_DASHBOARD.SHOW_COMPARISON && (
          <AssessmentSection
            assessmentProfile={assessmentProfile}
            setShowAssessmentQuiz={setShowAssessmentQuiz}
            stats={stats}
            borderColor={borderColor}
            cardBg={cardBg}
            textPrimary={textPrimary}
            textSecondary={textSecondary}
          />
        )}
        
        {/* Circle Comparison - Hidden for Alpha */}
        {ALPHA_DASHBOARD.SHOW_COMPARISON && (
        <div className="mb-8">
          <ExecutionComparison isDarkMode={isDarkMode} user={user} />
        </div>
        )}
        
        {/* Bottom Section */}
        <BottomSection
          recentCommitments={recentCommitments}
          stats={stats}
          focusMinutesToday={shownToday.focusMinutes}
          circleStats={circleStats}
          isDarkMode={isDarkMode}
          setActiveTab={setActiveTab}
          borderColor={borderColor}
          cardBg={cardBg}
          textPrimary={textPrimary}
          textSecondary={textSecondary}
        />
        
        {/* Visualizations, contribution grid, sprints-per-day, records, comparison */}
        <div className="mt-8">
          <VisualizationsSection comparisonData={comparisonData} />
        </div>

        {/* Invite friends, small referral surface on the scoreboard */}
        <div className="mt-2 mb-8 px-6 py-6 rounded-2xl border border-[var(--line)] bg-[var(--surface)] flex items-center justify-between gap-4 flex-wrap" data-testid="dashboard-referral-card">
          <div>
            <p className={`font-semibold ${textPrimary}`}>Focus is better with company.</p>
            <p className="text-sm text-[var(--ink-3)] mt-0.5">Invite a friend, when 10 join, you get a month of Pro free.</p>
          </div>
          <button
            onClick={() => setActiveTab('Invite')}
            className="min-h-11 px-5 py-2 rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] text-sm font-semibold hover:border-[var(--line-strong)] transition-colors"
            data-testid="dashboard-invite-btn"
          >
            Invite friends
          </button>
        </div>

        {/* Motivational Footer */}
        <MotivationalFooter
          stats={stats}
          totalSprints={stats?.total_sprints_completed || 0}
          setActiveTab={setActiveTab}
          borderColor={borderColor}
          cardBg={cardBg}
          textPrimary={textPrimary}
        />
      </div>
      
      {/* Assessment Quiz Modal */}
      <AssessmentQuiz 
        isDarkMode={isDarkMode}
        isOpen={showAssessmentQuiz}
        onClose={() => setShowAssessmentQuiz(false)}
        onComplete={(profile) => {
          setAssessmentProfile(profile.name);
          setShowAssessmentQuiz(false);
        }}
      />
      
      {/* Cognitive Dashboard Modal */}
      <CognitiveDashboard
        isDarkMode={isDarkMode}
        isOpen={showCognitiveDashboard}
        onClose={() => setShowCognitiveDashboard(false)}
      />
    </div>
  );
};

export default function DashboardPage(props) {
  const [showMore, setShowMore] = useState(false);
  const period = new URLSearchParams(window.location.search).get('results_period') === 'today' ? 'today' : 'week';
  return (
    <div className={props.embedded ? 'min-w-0' : 'member-page mx-auto w-full max-w-[640px] px-6 py-6 sm:px-8'}>
      <h1 className="mb-3 text-xl font-semibold text-[var(--ink)]">Your Results</h1>
      <PersonalProgress user={props.user} initialPeriod={period} details />
      <details className="mt-6" onToggle={event => setShowMore(event.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm text-[var(--ink-2)]">More insights and tools</summary>
        {showMore && <LegacyDashboard {...props} embedded />}
      </details>
    </div>
  );
}
