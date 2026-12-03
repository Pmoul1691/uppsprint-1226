import { useState, useEffect, useContext, lazy, Suspense, useCallback, useRef, useMemo, Fragment } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { queryClient, authFetch } from "@/lib/queryClient";
import { useQuery } from "@tanstack/react-query";
import { readSwrSnapshot, writeSwrSnapshot } from "@/hooks/useStaleWhileRevalidate";
import { resolveCommitmentHydration } from "@/lib/commitmentHydration";
import { SPRINT_SCHEDULE, LUNCH_BREAK, SPRINT_COACHING, formatSprintRhythm, cognitiveColors, defaultCommunityBenchmarks, setDayStartTime } from "@/utils/constants";
import { useSprintSchedule } from "@/hooks/useSprintSchedule";
import useSmsOnboarding from "@/components/onboarding/useSmsOnboarding";
import { TASK_CATEGORIES, claimFifthCommitmentCoach, FIFTH_COMMITMENT_MESSAGE } from "@/components/focus/sprintConstants";
import { buildLedgerGroups } from "@/components/focus/ledgerGroups";
import { useTimer } from "@/context/TimerContext";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";
import { SiteBrandProvider, useSiteBrand, useSiteTheme } from "@/context/SiteBrandContext";
import "@/styles/member-layout.css";
import { BellOff, Clock3 } from "lucide-react";
import { brandForOrganization, siteBrandStyle, SITE_BRANDS } from "@/lib/siteBrand";
import useWalkthrough from "@/components/onboarding/useWalkthrough";
import { useSprintRoom } from "@/contexts/SprintRoomContext";
import { getWalkthroughAudience, isWalkthroughBlocked, shouldLaunchMemberFirstRun, shouldShowCoachWalkthrough, shouldShowMemberStartWalkthrough, shouldShowMemberWalkthrough } from "@/components/onboarding/walkthroughRules";
import { setDndActive } from "@/lib/dnd";
import useActivePartnerBrand from "@/hooks/useActivePartnerBrand";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";
import { PoweredByUpSprint } from "@/components/PartnerAttribution";
import { shouldShowTrialPrompts } from "@/pages/partnerProgramUtils";
import { toast } from "@/lib/toast";
import { usePromptSlot } from "@/context/promptQueueSlots";
import TodayPromptCards from "@/components/focus/TodayPromptCards";
import { mapCommitmentForFocus } from "@/lib/commitmentMapper";
import { stableIdempotencyKey } from "@/lib/idempotency";
import { Header } from "@/components/dashboard";
import DailySprintPicker from '@/components/focus/DailySprintPicker';
import CommitmentCardActions from '@/components/focus/CommitmentCardActions';
import { normalizePriority } from '@/components/focus/whatsNext';
import { AppWarmContext } from "@/context/AppWarmContext";
import { ActiveTabContext } from "@/context/ActiveTabContext";
import { GoogleTasksLogo } from "@/components/integrations/IntegrationLogos";
import { getSprintLaunchRequestOutcome, requestSprintLaunch } from "@/components/sprintLaunchRequest";
import { BrandText } from "@/components/Logo";
import { ADVANCED_DESTINATION_BY_KEY } from "@/utils/advancedDestinations";
import ProFeatureGate from "@/components/ProFeatureGate";
import { trackUpgradeIntent } from '@/lib/upgradeIntentAnalytics';
import {
  canAccessAuthenticatedTab,
  requiresWorkspaceSubscription,
  formatCommitmentAllowance,
  hasProAccess,
  invalidateCommitmentAllowance,
  readApiError,
  useCommitmentAllowance,
} from "@/lib/planAccess";

// Lazy-loaded authenticated components (only loaded after login)
const NotificationSettings = lazy(() => import("@/components/NotificationSettings"));
import PopupCloseButton from '@/components/PopupCloseButton';

const FocusPage = lazy(() => import("@/components/FocusPage"));
const FirstRunFlow = lazy(() => import("@/components/onboarding/FirstRunFlow"));
const CoachWalkthroughCallout = lazy(() => import("@/components/onboarding/CoachWalkthroughCallout"));
const FocusPriceInterestPrompt = lazy(() => import("@/components/onboarding/FocusPriceInterestPrompt"));
const SmsOnboardingStep = lazy(() => import("@/components/onboarding/SmsOnboardingStep"));
const SprintLaunchGuide = lazy(() => import("@/components/onboarding/SprintLaunchGuide"));
const CommunitySprintGuide = lazy(() => import("@/components/community/CommunitySprintGuide"));
const CoworkingPage = lazy(() => import("@/components/CoworkingPage"));
const CoworkCalendar = lazy(() => import("@/components/cowork/CoworkCalendar"));
const SprintPlansPage = lazy(() => import("@/components/SprintPlansPage"));
const PlansPage = lazy(() => import("@/components/PlansPage"));
const ProjectsPage = lazy(() => import("@/components/ProjectsPage"));
const PeoplePage = lazy(() => import("@/components/people/PeoplePage"));
const ExperiencesPage = lazy(() => import("@/components/ExperiencesPage"));
const OperatingPlansPage = lazy(() => import("@/components/OperatingPlansPage"));
const PlanningPage = lazy(() => import("@/components/PlanningPage"));
const UserProfilePage = lazy(() => import("@/components/community/UserProfilePage"));
const InviteFriendsPage = lazy(() => import("@/components/community/InviteFriendsPage"));
const BillingPage = lazy(() => import("@/components/BillingPage"));
const DashboardPage = lazy(() => import("@/components/DashboardPage"));
const VoiceToCommitment = lazy(() => import("@/components/VoiceToCommitment"));
const ShareStreakCard = lazy(() => import("@/components/ShareStreakCard"));
const SprintSettings = lazy(() => import("@/components/SprintSettings"));
const FeedbackWidget = lazy(() => import("@/components/FeedbackWidget"));
const OnboardingChecklist = lazy(() => import("@/components/OnboardingChecklist"));
const TrialBanner = lazy(() => import("@/components/TrialBanner"));
const WeeklyStrategicSession = lazy(() => import("@/components/dashboard/WeeklyStrategicSession"));
const AddCommitmentModal = lazy(() => import("@/components/focus/AddCommitmentModal"));
const GoogleTasksImportModal = lazy(() => import("@/components/GoogleTasksImportModal"));
const AssignmentImportModal = lazy(() => import("@/components/AssignmentImportModal"));
const OneDayCommunityPage = lazy(() => import("@/pages/OneDayCommunityPage"));
const CircleLayer = lazy(() => import("@/components/community/CircleLayer"));
const CoachPage = lazy(() => import("@/components/CoachPage"));
const MeetingReportsPanel = lazy(() => import("@/components/reports/MeetingReportsPanel"));
const MemberMessages = lazy(() => import("@/components/MemberMessages"));

// ======
// INITIAL DATA
// ======

const initialMembers = [];
const initialCommitments = [];
const initialFeedItems = [];

// ======
// COMPONENTS (Inline - Will be extracted in future refactors)
// ======

// ---- Project colors ---------------------------------------------------------
// Shared with CommitmentsList (FocusPage), single source of truth.
import { PROJECT_COLORS, projectDotColor } from '@/utils/projectColors';
import { startDailySolo } from '@/components/focus/startDailySolo';
import { useFeatureFlag, ONE_SCREEN_TODAY, requestTodayLoad } from '@/lib/featureFlags';
import useTodayOverlay from '@/hooks/useTodayOverlay';
import { todayHref, todayTargetForTab } from '@/lib/todayNav';
import TodaySheets from '@/components/today/TodaySheets';
import ProgressRow from '@/components/today/ProgressRow';
import InPlacePanel from '@/components/today/InPlacePanel';
import CircleStrip from '@/components/today/CircleStrip';
import TeamToday, { pickLeadership } from '@/components/today/TeamToday';

// ---- Ledger display helpers -------------------------------------------------
// The legacy Google Tasks namespace tag leaks in from sync data; it must never
// reach the display (it stays in the underlying data so origin is known).
const stripUltradiaPrefix = (s) => String(s || '').replace(/\[Ultradia\]\s*/g, '').trim();
// Untitled detection: never display "(untitled)", fall back to the Commitment prompt.
const isUntitledCommitment = (title) => {
  const t = stripUltradiaPrefix(title);
  return !t || /^\(?untitled\)?$/i.test(t) || /^untitled google task/i.test(t);
};
// Lightweight personal-noise heuristic for imported Google tasks (Work/Personal
// filter + bulk-clean preselection). Prevention-side only, never auto-deletes.
const PERSONAL_TASK_RE = /\b(grocer\w*|gym|workout|doctor|dentist|birthday|laundry|pharmacy|errand\w*|haircut|vet|oil change|dry ?clean\w*|pick ?up (the )?(kids|dog)|school run)\b/i;
const isPersonalCommitment = (c) =>
  c.category === 'personal' || (c.importedFromGoogle && PERSONAL_TASK_RE.test(c.title || ''));
// Ambiguous import = placeholder-titled or unrouted (no sprint slot) open import.
const isAmbiguousImport = (c) =>
  !!c.importedFromGoogle && !c.completed && (isUntitledCommitment(c.title) || !c.sprintSlot);

const toUiCommitment = (c) => ({
  id: c.id,
  title: c.title,
  description: c.description || '',
  estimatedMins: c.estimated_minutes || 45,
  cognitiveLoad: c.cognitive_load || 'medium',
  sprintSlot: c.sprint_slot || null,
  completed: c.completed === true || c.status === 'completed',
  completedAt: c.completed_at,
  durationMinutes: c.duration_minutes,
  priority: c.priority || 'medium',
  category: c.category,
  due: c.due,
  deadline: c.deadline,
  project_id: c.project_id || null,
  importedFromGoogle: c.imported_from_google === true,
  google_task_id: c.google_task_id || null,
  google_list_id: c.google_list_id || null,
  recurrence: c.recurrence || null,
  scheduled_date: c.scheduled_date || null,
  mergedFromGoogleAt: c.merged_from_google_at || null,
});

const relativeSyncTime = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (mins < 1) return 'Last synced just now';
  if (mins === 1) return 'Last synced 1 min ago';
  if (mins < 60) return `Last synced ${mins} min ago`;
  const hrs = Math.round(mins / 60);
  return `Last synced ${hrs} ${hrs === 1 ? 'hour' : 'hours'} ago`;
};

// Commitment management, sprint-grouped scoreboard. Cards group under their sprint
// section so the view teaches the methodology every visit and exposes
// imbalances ("10 items in Sprint 4"). Accepts BOTH commitment shapes (legacy
// High/Med/Low + due string, and Focus-shaped lowercase + ISO deadline).
const CommitmentLedger = ({ commitments, setCommitments, isDarkMode, projects = [], onProjectChange }) => {
  const sprintSchedule = useSprintSchedule();
  const [visibleCount, setVisibleCount] = useState(20);
  // Tracks which card currently has the inline project picker open.
  const [pickerOpenId, setPickerOpenId] = useState(null);
  const hasProjects = projects.length > 0;

  const toggleComplete = async (id) => {
    const target = commitments.find(c => c.id === id);
    if (!target) return;
    const nextCompleted = !target.completed;
    // Optimistic update.
    setCommitments(prev => prev.map(c => c.id === id ? {
      ...c, completed: nextCompleted, completedAt: nextCompleted ? new Date().toISOString() : null,
    } : c));
    // Persist to the backend, previously this only mutated local state, so a
    // checked-off commitment came back as incomplete on the next refresh.
    try {
      const API_URL = process.env.REACT_APP_BACKEND_URL;
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API_URL}/api/commitments/${id}`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          completed: nextCompleted,
          status: nextCompleted ? 'completed' : 'active',
          completed_at: nextCompleted ? new Date().toISOString() : null,
        }),
      });
      if (res.ok) {
        // PUT confirmed, let FocusPage show a note prompt if this commitment
        // has attached people. Guard is explicit so a failed PUT can never
        // surface the prompt (no auto-log would exist on the backend).
        if (nextCompleted) {
          try {
            window.dispatchEvent(
              new CustomEvent('ultradia-people-note-prompt', { detail: { commitmentId: id } })
            );
          } catch (_) {}
        }
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    } catch (e) {
      console.error('Failed to save commitment completion:', e);
      // Revert on failure so the UI matches the server.
      setCommitments(prev => prev.map(c => c.id === id ? { ...c, completed: target.completed } : c));
    }
  };

  const formatDuration = (minutes) => {
    if (!minutes || minutes <= 0) return null;
    if (minutes < 60) return `${minutes}m`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  };

  const priorityStyles = {
    High: "bg-app-action/15 text-app-action border-app-action/30",
    Med: "bg-[#9aa0a6]/15 text-[var(--text-secondary)] border-[#9aa0a6]/30",
    Low: "bg-[#9aa0a6]/10 text-[var(--text-light)] border-[#9aa0a6]/25",
  };

  // ONE priority pill per card, standardized to lowercase. Commitments come in
  // two shapes: legacy ledger items (priority "High"/"Med"/"Low", a "due"
  // string) and Focus-shaped items (priority "peak"/"high"/"medium"/"low", an
  // ISO "deadline"). Normalize both for display.
  const priorityMeta = (priority) => {
    const p = normalizePriority(priority);
    return { label: p, style: priorityStyles[p] };
  };

  // Inline rename for nameless Commitments.
  const renameCommitment = async (item) => {
    const next = window.prompt('Name this Commitment. What will you execute on?', '');
    if (!next || !next.trim()) return;
    const title = next.trim();
    const prevTitle = item.title;
    setCommitments(prev => prev.map(c => c.id === item.id ? { ...c, title } : c));
    try {
      const API_URL = process.env.REACT_APP_BACKEND_URL;
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API_URL}/api/commitments/${item.id}`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      console.error('Failed to rename commitment:', e);
      setCommitments(prev => prev.map(c => c.id === item.id ? { ...c, title: prevTitle } : c));
    }
  };
  const dueLabel = (item) => {
    if (item.due) return item.due;
    if (item.deadline) {
      const d = new Date(item.deadline);
      if (!isNaN(d.getTime())) return d.toLocaleDateString();
    }
    return null;
  };

  const renderCard = (item) => {
    const untitled = isUntitledCommitment(item.title);
    const displayTitle = stripUltradiaPrefix(item.title);
    const displayDesc = stripUltradiaPrefix(item.description);
    // Resolve the project this commitment currently belongs to (if any).
    const assignedProject = hasProjects ? projects.find(p => p.project_id === item.project_id) : null;
    const pickerOpen = pickerOpenId === item.id;
    const togglePicker = (e) => {
      e.stopPropagation();
      setPickerOpenId(prev => prev === item.id ? null : item.id);
    };
    const pickProject = (projectId) => {
      setPickerOpenId(null);
      if (onProjectChange) onProjectChange(item.id, projectId);
    };
    return (
    <div key={item.id} data-testid={`commitment-${item.id}`}
      className={`border rounded-xl p-4 transition-all ${item.completed ? 'opacity-60' : ''} ${isDarkMode ? 'border-[#3c4043] bg-[#202124] hover:border-app-action/40' : 'border-[var(--border-light)] bg-[var(--section-tint)] hover:border-app-action/40'}`}>
      <div className="float-right"><CommitmentCardActions commitment={item}
        onSaved={(id, changes) => setCommitments(prev => prev.map(c => c.id === id ? { ...c, ...changes } : c))}
        onDeleted={id => setCommitments(prev => prev.filter(c => c.id !== id))} /></div>
      <div className="flex items-start gap-3">
        <button data-testid={`toggle-${item.id}`} type="button" role="checkbox" aria-checked={item.completed}
          aria-label={`${item.completed ? 'Mark incomplete' : 'Mark complete'}: ${displayTitle}`}
          onClick={() => toggleComplete(item.id)}
          className="mt-0 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full">
          <span aria-hidden="true" className={`flex h-5 w-5 items-center justify-center rounded border-2 transition-colors ${
            item.completed ? (isDarkMode ? 'bg-[var(--app-action)] border-[var(--app-action)]' : 'bg-app-action border-app-action') : (isDarkMode ? 'border-[#5f6368] hover:border-[var(--app-action)]' : 'border-[var(--border-light)] hover:border-app-action')
          }`}>
            {item.completed && (
              <svg className={`w-3 h-3 ${isDarkMode ? 'text-[#202124]' : 'text-white'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
              </svg>
            )}
          </span>
        </button>
        <div className="flex-1 min-w-0">
          {untitled ? (
            <button onClick={() => renameCommitment(item)} data-testid={`name-task-${item.id}`}
              className="font-medium text-app-action underline underline-offset-2 text-left">
              Name this Commitment →
            </button>
          ) : (
            <p className={`font-medium break-words ${item.completed ? 'text-[var(--ink-3)]' : 'text-[var(--ink)]'}`}>{displayTitle}</p>
          )}
          {displayDesc && (
            <p className={`text-sm mt-1 truncate ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>{displayDesc}</p>
          )}
          {(item.mergedFromGoogleAt || (item.completed && formatDuration(item.durationMinutes || item.duration_minutes))) && (
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            {item.completed && formatDuration(item.durationMinutes || item.duration_minutes) && (
              <span title="Active focus time logged on this task" className={`text-xs px-2 py-0.5 rounded-full ${isDarkMode ? 'bg-[#3c4043] text-neutral-300' : 'bg-app-action/10 text-app-action'}`}>
                <Clock3 size={14} strokeWidth={1.5} aria-hidden="true" /> {formatDuration(item.durationMinutes || item.duration_minutes)}
              </span>
            )}
            {item.mergedFromGoogleAt && (
              <span className={`text-xs ${isDarkMode ? 'text-[var(--text-light)]' : 'text-[var(--text-light)]'}`} title="Edited in both places between syncs, Google's newer edit won">
                Merged from Google
              </span>
            )}
          </div>
          )}
        </div>
        {/* Right column: priority pill, due label, project badge/affordance */}
        <div className="flex flex-col items-end gap-2 shrink-0">
          <span className={`px-3 py-1 rounded-full text-xs font-medium border whitespace-nowrap ${priorityMeta(item.priority).style}`}>{priorityMeta(item.priority).label}</span>
          {dueLabel(item) && (
            <span className={`px-3 py-1 rounded-full text-xs font-medium border whitespace-nowrap ${isDarkMode ? 'bg-[#3c4043] text-neutral-400 border-[#3c4043]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] border-[var(--border-light)]'}`}>{dueLabel(item)}</span>
          )}
          {/* Project badge (when assigned) or ghost label (when none, and user has projects) */}
          {hasProjects && (
            assignedProject ? (
              <button
                type="button"
                onClick={togglePicker}
                data-testid={`project-badge-${item.id}`}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors whitespace-nowrap ${
                  pickerOpen
                    ? (isDarkMode ? 'border-[var(--app-action)] bg-[var(--app-action-dim)] text-[var(--app-action)]' : 'border-app-action bg-app-action/10 text-app-action')
                    : (isDarkMode ? 'border-[#3c4043] bg-[#292a2d] text-neutral-300 hover:border-app-action/60' : 'border-[var(--border-light)] bg-[var(--surface)] text-[var(--text-secondary)] hover:border-app-action/40')
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: projectDotColor(assignedProject.color) }}
                />
                {assignedProject.name}
              </button>
            ) : (
              <button
                type="button"
                onClick={togglePicker}
                data-testid={`project-add-${item.id}`}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border border-dashed transition-colors whitespace-nowrap ${
                  pickerOpen
                    ? (isDarkMode ? 'border-[var(--app-action)] text-[var(--app-action)]' : 'border-app-action text-app-action')
                    : (isDarkMode ? 'border-[#3c4043] text-[var(--text-light)] hover:border-app-action/40 hover:text-[var(--text-secondary)]' : 'border-[var(--border-light)] text-[var(--text-light)] hover:border-app-action/40 hover:text-[var(--text-secondary)]')
                }`}
              >
                + Project
              </button>
            )
          )}
        </div>
      </div>
      {/* Inline expand-below project picker, no floating overlay */}
      {hasProjects && pickerOpen && (
        <div
          data-testid={`project-picker-${item.id}`}
          className={`mt-3 pt-3 border-t flex flex-wrap gap-2 ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => pickProject(null)}
            className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
              !item.project_id
                ? (isDarkMode ? 'border-[var(--app-action)] bg-[var(--app-action-dim)] text-[var(--app-action)]' : 'border-app-action bg-app-action/10 text-app-action')
                : (isDarkMode ? 'border-[#3c4043] text-neutral-400 hover:border-app-action/40' : 'border-[var(--border-light)] text-[var(--text-secondary)] hover:border-app-action/30')
            }`}
          >
            No project
          </button>
          {projects.map((p) => (
            <button
              key={p.project_id}
              type="button"
              onClick={() => pickProject(p.project_id)}
              data-testid={`project-pick-${item.id}-${p.project_id}`}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                item.project_id === p.project_id
                  ? (isDarkMode ? 'border-[var(--app-action)] bg-[var(--app-action-dim)] text-[var(--app-action)]' : 'border-app-action bg-app-action/10 text-app-action')
                  : (isDarkMode ? 'border-[#3c4043] text-neutral-300 hover:border-app-action/40' : 'border-[var(--border-light)] text-[var(--ink)] hover:border-app-action/30')
              }`}
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: projectDotColor(p.color) }} />
              {p.name}
            </button>
          ))}
        </div>
      )}
    </div>
  ); };

  const sectionHeader = (label, count) => (
    <div className="flex items-center gap-2 mb-3">
      <h3 className={`text-sm font-semibold uppercase tracking-wide ${isDarkMode ? 'text-neutral-300' : 'text-[var(--text-secondary)]'}`}>{label}</h3>
      <span className={`text-xs px-2 py-0.5 rounded-full ${isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-[var(--section-tint)] text-[var(--text-secondary)]'}`}>{count}</span>
    </div>
  );

  // Sprint-grouped sections in canonical sprint order; Unassigned last.
  // ALWAYS groups over all six canonical sprints: useSprintSchedule() is
  // truncated to the member's personal sprint count, but a commitment routed
  // to (say) Sprint 4 on a two-sprint day must stay visible, not vanish.
  // Pure logic + tests live in ./focus/ledgerGroups.js.
  const groups = buildLedgerGroups(commitments, sprintSchedule);
  const allNonEmpty = groups.filter((g) => g.items.length > 0);
  // Pagination: show 20 cards by default with an explicit "Load more",
  // never infinite scroll (users lose their place and the count hides).
  const totalItems = allNonEmpty.reduce((n, g) => n + g.items.length, 0);
  const shown = Math.min(visibleCount, totalItems);
  let budget = shown;
  const nonEmpty = allNonEmpty
    .map((g) => {
      const take = Math.max(0, Math.min(budget, g.items.length));
      budget -= take;
      return { ...g, items: g.items.slice(0, take) };
    })
    .filter((g) => g.items.length > 0);

  return (
    <div className={`rounded-2xl border p-6 shadow-sm ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`} data-testid="commitment-ledger">
      {/* No inner title; the page-level heading already identifies Commitments. */}
      
      {nonEmpty.length === 0 && (
        <div className="py-8 text-center">
          <p className={`text-sm font-medium ${isDarkMode ? 'text-neutral-300' : 'text-[var(--ink)]'}`}>No commitments yet.</p>
                  <p className="text-sm mt-1 text-[var(--text-secondary)]">First step: add one from My Plan or type one manually with + Add Commitment.</p>
        </div>
      )}

      {nonEmpty.map((g, i) => (
        <div key={g.key} className={`${i > 0 ? (isDarkMode ? 'pt-6 border-t border-[#3c4043]' : 'pt-6 border-t border-[var(--border-light)]') : ''} ${i < nonEmpty.length - 1 ? 'mb-6' : ''}`} data-testid={`ledger-group-${g.key}`}>
          {sectionHeader(g.label, g.items.length)}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {g.items.map(renderCard)}
          </div>
        </div>
      ))}

      {totalItems > shown && (
        <div className="mt-6 text-center">
          <button
            onClick={() => setVisibleCount((v) => v + 20)}
            data-testid="ledger-load-more"
            className={`px-5 py-2 rounded-full text-sm font-medium border transition-colors ${isDarkMode ? 'border-[var(--app-action)] text-[var(--app-action)] hover:bg-[var(--app-action-dim)]' : 'border-app-action text-app-action hover:bg-app-action/5'}`}
          >
            Load more ({totalItems - shown} more)
          </button>
        </div>
      )}
    </div>
  );
};

// Sprints Page (Full) - Redesigned with action buttons at top and calendar view
const TimerPage = ({ isDarkMode, onStartSprint }) => {
  // Personal schedule, shifted to the user's chosen day-start (live-updates
  // when they change it in Sprint Settings). Coworking rooms are unaffected.
  const sprintSchedule = useSprintSchedule();
  const [selectedSprint, setSelectedSprint] = useState(null);
  const [activeSprints, setActiveSprints] = useState([1, 2, 3, 4, 5, 6]); // All sprints active by default
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  // Calendar features disabled for alpha
  const [checkingStatus, setCheckingStatus] = useState(false);
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  // Calendar check disabled for alpha
  /*
  useEffect(() => {
    const checkCalendarStatus = async () => {
      if (!token) {
        setCheckingStatus(false);
        return;
      }
      try {
        const res = await fetch(`${API_URL}/api/calendar/status`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setCalendarConnected(data.connected);
        }
      } catch (error) {
        console.error('Failed to check calendar status:', error);
      } finally {
        setCheckingStatus(false);
      }
    };
    checkCalendarStatus();
  }, [API_URL, token]);
  */
  
  const toggleSprintActive = (sprintId, e) => {
    e.stopPropagation();
    setActiveSprints(prev => 
      prev.includes(sprintId) 
        ? prev.filter(id => id !== sprintId)
        : [...prev, sprintId].sort((a, b) => a - b)
    );
  };
  
  const handleStartSprint = () => {
    requestSprintLaunch(onStartSprint);
  };

  const getNextMonday = () => {
    const today = new Date();
    const dayOfWeek = today.getDay();
    const daysUntilMonday = dayOfWeek === 0 ? 1 : (8 - dayOfWeek) % 7 || 7;
    const nextMonday = new Date(today);
    nextMonday.setDate(today.getDate() + daysUntilMonday);
    return nextMonday.toISOString().split('T')[0];
  };

  const syncToCalendar = async () => {
    if (activeSprints.length === 0) {
      setSyncResult({ success: false, message: 'Please select at least one sprint to sync' });
      return;
    }

    setSyncing(true);
    setSyncResult(null);

    try {
      const res = await fetch(`${API_URL}/api/calendar/sync-sprints`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          sprint_ids: activeSprints,
          week_start_date: getNextMonday(),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
        })
      });

      const data = await res.json();
      
      if (res.ok) {
        setSyncResult({
          success: true,
          message: `Added ${data.events_created} events to your calendar for next week!`
        });
      } else {
        setSyncResult({
          success: false,
          message: data.detail || 'Failed to sync to calendar'
        });
      }
    } catch (error) {
      setSyncResult({
        success: false,
        message: 'Failed to connect to calendar service'
      });
    } finally {
      setSyncing(false);
    }
  };

  const activeSprintCount = activeSprints.length;
  const totalFocusTime = activeSprints.reduce((acc, id) => {
    const sprint = SPRINT_SCHEDULE.find(s => s.id === id);
    return acc + (sprint ? sprint.focus : 0);
  }, 0);
  
  return (
    <div className="space-y-6">
      {/* Header - Simplified without calendar toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className={`text-xl sm:text-2xl font-bold ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>The Daily Plan</h1>
          <p className={`text-sm sm:text-base ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
            Select the sprints you'll commit to today.
          </p>
        </div>
      </div>

      {/* List View - Always show (calendar removed for alpha) */}
      <>
        {/* Action Buttons Card - Prominently at the top */}
        <div className={`rounded-2xl p-5 ${isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-[var(--surface)] border border-[var(--border-light)]'}`}>
          <div className="flex flex-col sm:flex-row gap-4">
            {/* Start Sprint Button - Primary Action */}
            <button
              onClick={handleStartSprint}
                disabled={activeSprints.length === 0}
                className={`flex-1 flex items-center justify-center gap-3 px-6 py-4 rounded-xl font-semibold text-lg transition-all shadow-lg ${
                  activeSprints.length > 0 
                    ? 'bg-[var(--status-error)] text-white hover:bg-[var(--status-error)] shadow-[#EA4335]/25 hover:shadow-[#EA4335]/40' 
                    : 'bg-gray-300 text-gray-500 cursor-not-allowed shadow-none'
                }`}
                data-testid="start-sprint-btn"
                data-walkthrough-target="start-sprint"
              >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Start a Sprint
                <kbd className="hidden sm:inline-block ml-1 px-1.5 py-0.5 rounded border border-white/30 text-xs font-mono opacity-60">n</kbd>
              </button>
            </div>
          </div>

          {/* Daily Summary Card */}
          <div className={`rounded-2xl p-4 ${isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-[var(--surface)] border border-[var(--border-light)]'}`}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 sm:gap-6 flex-wrap">
                <div className="text-center min-w-[60px]">
                  <p className={`text-2xl sm:text-3xl font-bold ${isDarkMode ? 'text-[var(--app-action)]' : 'text-app-action'}`}>{activeSprintCount}</p>
                  <p className={`text-xs uppercase tracking-wider ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>Sprints</p>
                </div>
                <div className={`hidden sm:block w-px h-10 ${isDarkMode ? 'bg-[#3c4043]' : 'bg-[var(--border-light)]'}`} />
                <div className="text-center min-w-[60px]">
                  <p className={`text-2xl sm:text-3xl font-bold ${isDarkMode ? 'text-[var(--app-action)]' : 'text-app-action'}`}>{Math.floor(totalFocusTime / 60)}h{totalFocusTime % 60 > 0 ? ` ${totalFocusTime % 60}m` : ''}</p>
                  <p className={`text-xs uppercase tracking-wider ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>Focus</p>
                </div>
                <div className={`hidden sm:block w-px h-10 ${isDarkMode ? 'bg-[#3c4043]' : 'bg-[var(--border-light)]'}`} />
                <div className="text-center min-w-[60px]">
                  <p className={`text-2xl sm:text-3xl font-bold ${isDarkMode ? 'text-[var(--app-action)]' : 'text-app-action'}`}>{activeSprintCount * 15}m</p>
                  <p className={`text-xs uppercase tracking-wider ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>Recovery</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setActiveSprints([1, 2, 3, 4, 5, 6])}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${isDarkMode ? 'bg-[#3c4043] text-[var(--text-secondary)] hover:bg-[#3c4043]' : 'bg-gray-100 text-[var(--text-secondary)] hover:bg-gray-200'}`}
                >
                  All
                </button>
                <button
                  onClick={() => setActiveSprints([])}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${isDarkMode ? 'bg-[#3c4043] text-[var(--text-secondary)] hover:bg-[#3c4043]' : 'bg-gray-100 text-[var(--text-secondary)] hover:bg-gray-200'}`}
                >
                  Clear
                </button>
              </div>
            </div>
          </div>
          
          {/* Sprint Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {sprintSchedule.map((sprint) => {
              const isActive = activeSprints.includes(sprint.id);
              const card = (
                <div key={sprint.id} data-testid={`sprint-card-${sprint.id}`}
                  onClick={() => setSelectedSprint(sprint.id === selectedSprint ? null : sprint.id)}
                  className={`p-5 rounded-2xl border-2 cursor-pointer transition-all relative ${
                    !isActive 
                      ? (isDarkMode ? 'border-neutral-800 bg-[#202124] opacity-50' : 'border-[var(--border-light)] bg-[var(--section-tint)] opacity-50')
                      : selectedSprint === sprint.id 
                        ? (isDarkMode ? 'border-[var(--app-action)] bg-[var(--app-action-dim)]' : 'border-app-action bg-app-action/5')
                        : sprint.type === "NON-NEGOTIABLE" 
                        ? (isDarkMode ? 'border-[#5f6368] bg-[#292a2d] hover:border-app-action/60' : 'border-[var(--border-light)] bg-[var(--surface)] hover:border-app-action/60')
                          : (isDarkMode ? 'border-[#3c4043] bg-[#292a2d] hover:border-[#5f6368]' : 'border-[var(--border-light)] bg-[var(--surface)] hover:border-[var(--border-light)]')
                  }`}>
                  
                  {/* Toggle Checkbox */}
                  <button
                    onClick={(e) => toggleSprintActive(sprint.id, e)}
                    className={`absolute top-4 right-4 w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${
                      isActive 
                        ? (isDarkMode ? 'bg-[var(--app-action)] border-[var(--app-action)]' : 'bg-app-action border-app-action')
                        : (isDarkMode ? 'border-[#5f6368] bg-transparent hover:border-[var(--app-action)]' : 'border-[var(--border-light)] bg-transparent hover:border-app-action')
                    }`}
                    data-testid={`toggle-sprint-${sprint.id}`}
                  >
                    {isActive && (
                      <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </button>

                  <div className="flex items-center justify-between mb-2 pr-8">
                    <span aria-hidden="true" className={`text-2xl font-bold ${isDarkMode ? 'text-[var(--text-light)]' : 'text-[var(--border-light)]'}`}>0{sprint.id}</span>
                    <span className={`text-xs px-2 py-1 rounded-full ${
                      sprint.type === "NON-NEGOTIABLE" 
                        ? (isDarkMode ? 'bg-[var(--app-action-dim)] text-[var(--app-action)]' : 'bg-app-action/15 text-app-action')
                        : (isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-[var(--section-tint)] text-[var(--text-secondary)]')
                    }`}>
                      {sprint.type}
                    </span>
                  </div>
                  <h3 className={`font-semibold text-lg mb-1 ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>{sprint.name}</h3>
                  <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>{sprint.start} – {sprint.end}</p>
                  <p className="mb-2 text-xs font-medium tabular-nums text-[var(--text-secondary)]">{formatSprintRhythm(sprint)}</p>
                  <p className="text-sm text-[var(--text-light)]">{sprint.description}</p>
                  <p className="mt-2 text-xs italic text-[var(--text-secondary)]">{SPRINT_COACHING[sprint.id]}</p>
                  <div className="mt-3 flex items-center gap-2">
                    <span className={`text-xs px-2 py-1 rounded-full border ${cognitiveColors[sprint.cognitiveLevel]}`}>
                      {sprint.cognitiveLevel} cognitive
                    </span>
                    {!isActive && (
                      <span className={`text-xs px-2 py-1 rounded-full ${isDarkMode ? 'bg-[#3c4043] text-[var(--text-light)]' : 'bg-gray-100 text-[var(--text-secondary)]'}`}>
                        Skipped
                      </span>
                    )}
                  </div>
                </div>
              );
              // Lunch is a first-class row between Sprint 3 and Sprint 4,
              // not toggleable, not skippable.
              if (sprint.id === 3) {
                return (
                  <Fragment key={`sprint-${sprint.id}-lunch`}>
                    {card}
                    <div
                      key="lunch-row"
                      data-testid="lunch-row"
                      className={`p-5 rounded-2xl border-2 sm:col-span-2 ${isDarkMode ? 'border-app-action/40 bg-[var(--app-action-dim)]' : 'border-app-action/30 bg-[var(--section-tint)]'}`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`text-xs font-bold px-2 py-1 rounded-full ${isDarkMode ? 'bg-[var(--app-action-dim)] text-[var(--app-action)]' : 'bg-app-action/15 text-app-action'}`}>
                          {LUNCH_BREAK.label}
                        </span>
                        <span className="text-sm font-medium tabular-nums text-[var(--text-secondary)]">{LUNCH_BREAK.start} – {LUNCH_BREAK.end}</span>
                      </div>
                      <p className="text-sm text-[var(--text-secondary)]">{LUNCH_BREAK.coaching}</p>
                    </div>
                  </Fragment>
                );
              }
              return card;
            })}
          </div>
          
          {/* 75/15 Split Info */}
          <div className={`rounded-2xl p-6 ${isDarkMode ? 'bg-[var(--app-action-dim)] border border-app-action/25' : 'bg-app-action/10 border border-app-action/25'}`}>
            <h3 className={`font-semibold mb-2 ${isDarkMode ? 'text-[var(--app-action)]' : 'text-app-action'}`}>The 75/15 Split</h3>
            <p className="text-[var(--text-secondary)]">Sprints 1, 2 and 4 run 75 minutes of focus; sprints 3, 5 and 6 run 45. Every sprint ends with 15 minutes of complete disconnection. Recovery is NOT optional. It's what makes the system work.</p>
          </div>
        </>
    </div>
  );
};

// Commitments Page (Full), the Ledger. Defaults to Active (the "what am I
// executing on" view); scoreboard header shows real aggregates.
const CommitmentsPage = ({ commitments, setCommitments, isDarkMode, setActiveTab, peopleEnabled = false, user, projects = [], onProjectChange, userProfile }) => {
  const isPro = hasProAccess(user);
  const [filter, setFilter] = useState("active");
  const [projectFilter, setProjectFilter] = useState(null); // null = all projects
  const [showAddForm, setShowAddForm] = useState(false);
  const [googleTasks, setGoogleTasks] = useState([]);
  const [googleTaskLists, setGoogleTaskLists] = useState([]);
  const [selectedTaskList, setSelectedTaskList] = useState(null);
  const [googleTasksConnected, setGoogleTasksConnected] = useState(false);
  const [googleTasksLoading, setGoogleTasksLoading] = useState(false);
  const [pushToGoogle, setPushToGoogle] = useState(true);
  const [googleSyncStatus, setGoogleSyncStatus] = useState(null); // null | "ok" | "disabled" | "needs_reauth" | "error"
  const [googleSyncLoading, setGoogleSyncLoading] = useState(false);
  const [showGoogleTasksImport, setShowGoogleTasksImport] = useState(false);
  const [showAssignmentImport, setShowAssignmentImport] = useState(false);
  const oneDayMember = Boolean(user?.oneday_cohort_member || userProfile?.oneday_cohort_member || userProfile?.oneday || userProfile?.one_day || userProfile?.cohort_code === 'ONEDAY' || userProfile?.cohort === 'ONEDAY' || userProfile?.cohorts?.some((c) => String(c?.code || c?.name || c).toUpperCase() === 'ONEDAY'));
  // Sync management panel (opened from the green Google Tasks pill).
  const [showSyncPanel, setShowSyncPanel] = useState(false);
  const [syncSettings, setSyncSettings] = useState(null); // {enabled, list_id, direction, last_synced_at}
  // Import hygiene: Work/Personal scope + ambiguous-import review + bulk clean.
  const [workScope, setWorkScope] = useState('all'); // 'all' | 'work' | 'personal'
  const [reviewMode, setReviewMode] = useState(false);
  const [reviewDismissed, setReviewDismissed] = useState(() => {
    try { return sessionStorage.getItem('ultradia-import-review-dismissed') === 'true'; } catch { return false; }
  });
  const [showBulkClean, setShowBulkClean] = useState(false);
  const [bulkSelected, setBulkSelected] = useState({});
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Rich add-commitment modal state, mirrors the Focus page (useFocusState) so the
  // "Add Commitment" experience is identical on both surfaces.
  const [newCommitment, setNewCommitment] = useState({
    title: '',
    description: '',
    priority: 'high',
    category: 'admin',
    sprintSlot: null,
    estimatedMins: 45,
    deadlineDate: null,
    deadlineTime: '',
    recurrence: 'none',
    projectId: null
  });
  const [addingCommitment, setAddingCommitment] = useState(false);
  const [commitmentCreateError, setCommitmentCreateError] = useState(null);
  const commitmentOperationRef = useRef(null);
  const allowanceQuery = useCommitmentAllowance(user);
  // People CRM: contacts attached to the new commitment (reset on close).
  const [selectedContactIds, setSelectedContactIds] = useState([]);

  const uid = user?.user_id || user?.id || 'me';
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  // Theme tokens for the shared AddCommitmentModal (matches useFocusState).
  const modalCardBg = 'bg-[var(--surface)]';
  const modalTextPrimary = 'text-[var(--ink)]';
  const modalTextSecondary = 'text-[var(--ink-2)]';
  const modalBorderColor = 'border-[var(--line)]';

  // Auto-assign sprint based on category (mirrors useFocusState.getSprintFromCategory).
  const getSprintFromCategory = (category) => {
    const cat = TASK_CATEGORIES.find(c => c.id === category);
    return cat ? cat.sprint : 3;
  };

  // Create a commitment from the rich modal, same payload/optimistic flow as the Focus page.
  const handleAddCommitment = async () => {
    if (!newCommitment.title.trim()) return;
    setAddingCommitment(true);
    setCommitmentCreateError(null);

    const sprintSlot = newCommitment.sprintSlot || getSprintFromCategory(newCommitment.category);

    let deadlineISO = null;
    if (newCommitment.deadlineDate) {
      const date = new Date(newCommitment.deadlineDate);
      if (newCommitment.deadlineTime) {
        const [hours, minutes] = newCommitment.deadlineTime.split(':');
        date.setHours(parseInt(hours), parseInt(minutes), 0, 0);
      } else {
        date.setHours(23, 59, 59, 0);
      }
      deadlineISO = date.toISOString();
    }

    const commitment = {
      id: null,
      title: newCommitment.title,
      description: newCommitment.description,
      priority: newCommitment.priority,
      category: newCommitment.category,
      sprintSlot: sprintSlot,
      estimatedMins: newCommitment.estimatedMins,
      completed: false,
      cognitiveLoad: newCommitment.category === 'revenue' || newCommitment.category === 'creative' ? 'high' : 'moderate',
      deadline: deadlineISO,
      recurrence: newCommitment.recurrence,
      project_id: newCommitment.projectId || null
    };

    try {
      if (!token) throw new Error('Your sign-in expired. Sign in again to add this Commitment.');
      const commitmentPayload = {
        title: commitment.title,
        description: commitment.description,
        priority: commitment.priority,
        category: commitment.category,
        sprint_slot: commitment.sprintSlot,
        estimated_minutes: commitment.estimatedMins,
        deadline: commitment.deadline,
        recurrence: commitment.recurrence,
        project_id: commitment.project_id || undefined,
      };
      const response = await fetch(`${API_URL}/api/commitments`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          ...commitmentPayload,
          idempotency_key: stableIdempotencyKey(commitmentOperationRef, commitmentPayload),
        })
      });

      if (!response.ok) throw await readApiError(response, 'Could not add this Commitment.');
      const savedCommitment = await response.json();
      commitmentOperationRef.current = null;
      setCommitments(prev => [...prev, { ...commitment, id: savedCommitment.id }]);
      await invalidateCommitmentAllowance(user);
      // Attach People contacts if any were selected (fail-open).
      if (hasProAccess(user) && peopleEnabled && selectedContactIds.length > 0 && savedCommitment.id) {
        try {
          await fetch(`${API_URL}/api/people/commitments/${savedCommitment.id}/contacts`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ contact_ids: selectedContactIds }),
          });
        } catch (_e) { /* fail-open */ }
      }
    } catch (error) {
      setCommitmentCreateError({
        message: error?.message || 'Could not add this Commitment. Please try again.',
        code: error?.code,
        status: error?.status,
        remaining: error?.detail?.remaining,
        resetsAt: error?.detail?.resets_at,
      });
      setAddingCommitment(false);
      return;
    }


    setNewCommitment({ title: '', description: '', priority: 'high', category: 'admin', sprintSlot: null, estimatedMins: 45, deadlineDate: null, deadlineTime: '', recurrence: 'none' });
    setSelectedContactIds([]);
    setShowAddForm(false);
    setAddingCommitment(false);
  };

  // Two-way Google Tasks sync, same pattern as FocusPage.
  const runSync = useCallback(async () => {
    if (!token || !isPro) return;
    setGoogleSyncLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/tasks/sync`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
      });
      if (!res.ok) { setGoogleSyncStatus('error'); return; }
      const data = await res.json().catch(() => ({}));
      setGoogleSyncStatus(data?.status || null);
      if (data?.last_synced_at) {
        setSyncSettings(prev => ({ ...(prev || {}), last_synced_at: data.last_synced_at }));
      }
      const localChanges = (data?.created || 0) + (data?.pulled || 0)
        + (data?.deleted_local || 0) + (data?.linked || 0);
      if (data?.status === 'ok' && localChanges > 0) {
        // Show pulled Google changes now, not after the next page load.
        const listRes = await fetch(`${API_URL}/api/commitments`, {
          headers: { 'Authorization': `Bearer ${token}` },
        });
        if (listRes.ok) {
          const listData = await listRes.json();
          const list = Array.isArray(listData) ? listData : (listData.commitments || []);
          setCommitments(list.map(mapCommitmentForFocus));
        }
      }
    } catch (_e) { setGoogleSyncStatus('error'); }
    finally { setGoogleSyncLoading(false); }
  }, [API_URL, token, isPro, setCommitments]);

  useEffect(() => { runSync(); }, [runSync]);

  // Sync settings (direction, last-synced) for the management panel.
  const fetchSyncSettings = useCallback(async () => {
    if (!token || !isPro) return;
    try {
      const res = await fetch(`${API_URL}/api/tasks/sync-settings`, {
        headers: { 'Authorization': `Bearer ${token}` },
      });
      if (res.ok) setSyncSettings(await res.json());
    } catch (_e) { /* silent */ }
  }, [API_URL, token, isPro]);

  useEffect(() => { fetchSyncSettings(); }, [fetchSyncSettings]);

  const updateSyncDirection = async (direction) => {
    if (!syncSettings || !isPro) return;
    const prev = syncSettings;
    setSyncSettings({ ...syncSettings, direction });
    try {
      const res = await fetch(`${API_URL}/api/tasks/sync-settings`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !!prev.enabled, list_id: prev.list_id || '@default', direction }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      console.error('Failed to update sync direction:', e);
      setSyncSettings(prev);
    }
  };

  // Bulk-clean: delete selected imported tasks (explicit, never automatic).
  const importedOpen = commitments.filter(c => c.importedFromGoogle && !c.completed);
  const ambiguousImports = commitments.filter(isAmbiguousImport);
  const openBulkClean = () => {
    const pre = {};
    importedOpen.forEach(c => { if (isPersonalCommitment(c)) pre[c.id] = true; });
    setBulkSelected(pre);
    setShowBulkClean(true);
  };
  const runBulkClean = async () => {
    const ids = Object.keys(bulkSelected).filter(id => bulkSelected[id]);
    if (ids.length === 0) { setShowBulkClean(false); return; }
    setBulkDeleting(true);
    const deleted = [];
    for (const id of ids) {
      try {
        const res = await fetch(`${API_URL}/api/commitments/${id}`, {
          method: 'DELETE',
          headers: { 'Authorization': `Bearer ${token}` },
        });
        if (res.ok) deleted.push(id);
      } catch (_e) { /* keep going; report at the end */ }
    }
    setCommitments(prev => prev.filter(c => !deleted.includes(c.id)));
    setBulkDeleting(false);
    setShowBulkClean(false);
    if (deleted.length > 0) toast.success(`Cleared ${deleted.length} imported ${deleted.length === 1 ? 'task' : 'tasks'}.`);
    if (deleted.length < ids.length) toast.error(`${ids.length - deleted.length} couldn't be removed, try again.`);
  };

  // Scoreboard aggregates, computed over ALL commitments, not the filtered view.
  const openCount = commitments.filter(c => !c.completed).length;
  const unassignedCount = commitments.filter(c => {
    const slot = c.sprintSlot ?? c.sprint_slot;
    return !c.completed && (!slot || slot < 1 || slot > 6);
  }).length;
  const closedCount = commitments.filter(c => c.completed).length;
  const closeRate = commitments.length > 0 ? ((closedCount / commitments.length) * 100).toFixed(1) : null;

  const hasPersonal = commitments.some(isPersonalCommitment);
  const hasWork = commitments.some(c => !isPersonalCommitment(c));

  // Filter local commitments
  const filteredCommitments = commitments.filter(c => {
    if (projectFilter && (c.project_id || null) !== projectFilter) return false;
    if (reviewMode && !isAmbiguousImport(c)) return false;
    if (workScope === 'work' && isPersonalCommitment(c)) return false;
    if (workScope === 'personal' && !isPersonalCommitment(c)) return false;
    if (reviewMode) return true;
    if (filter === "all") return true;
    if (filter === "today") return c.due === "Today";
    if (filter === "completed") return c.completed;
    if (filter === "active") return !c.completed;
    if (filter === "google") return false; // Google tasks shown separately
    return true;
  });
  
  // Filter Google Tasks
  const filteredGoogleTasks = googleTasks.filter(t => {
    if (filter === "completed") return t.status === 'completed';
    if (filter === "active") return t.status !== 'completed';
    if (filter === "google") return true;
    if (filter === "all") return true;
    return true;
  });
  
  
  // Toggle Google Task completion
  const toggleGoogleTaskComplete = async (task) => {
    const newStatus = task.status === 'completed' ? 'needsAction' : 'completed';
    
    try {
      await fetch(`${API_URL}/api/tasks/lists/${task.listId}/tasks/${task.id}`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ status: newStatus })
      });
      
      setGoogleTasks(prev => prev.map(t => 
        t.id === task.id ? { ...t, status: newStatus } : t
      ));
    } catch (err) {
      console.error('Failed to update Google Task:', err);
    }
  };
  
  
  return (
    <div className="space-y-6" data-testid="commitments-page">
      {/* flex-wrap: on phones the action buttons drop to a second row instead
          of pushing "+ Add Commitment" off the right edge of the screen. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab && setActiveTab('Focus')}
            data-testid="commitments-back-to-today"
            aria-label="Back to Today"
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors ${
              isDarkMode
                ? 'border-neutral-700 text-neutral-300 hover:bg-[#3c4043]'
                : 'border-[var(--border-light)] text-[var(--ink)] hover:bg-[var(--section-tint)]'
            }`}
          >
            <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
            </svg>
          </button>
          <div><h1 className={`text-2xl font-bold shrink-0 ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>Commitments</h1><p className="mt-1 text-sm text-[var(--text-secondary)]">What you will work on to move important work forward.</p></div>
          {oneDayMember && <button type="button" onClick={() => setShowAssignmentImport(true)} className="rounded-full border border-app-action px-4 py-2 text-sm font-semibold text-app-action hover:bg-app-action/10" data-testid="import-assignments-btn">Import assignments</button>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isPro ? (googleSyncStatus === 'ok' ? (
            <button
              onClick={() => setShowSyncPanel(v => !v)}
              title="Synced with Google Tasks, click to manage sync"
              data-testid="google-sync-pill"
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-[#0F9D58] ${isDarkMode ? 'bg-[#0F9D58]/15 hover:bg-[#0F9D58]/20' : 'bg-[#0F9D58]/10 hover:bg-[#0F9D58]/15'}`}
            >
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
              </svg>
              <span className="hidden sm:inline">Google Tasks</span>
            </button>
          ) : googleSyncStatus === 'needs_reauth' ? (
            <button
              onClick={() => { window.location.href = `${API_URL}/api/oauth/start/google?purpose=tasks&include_granted_scopes=true&final_destination=${encodeURIComponent(window.location.href)}`; }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${isDarkMode ? 'text-[var(--app-action)] bg-[var(--app-action-dim)] hover:bg-[var(--app-action-dim)]' : 'text-[var(--status-warning)] bg-[var(--g-yellow-tile)] hover:bg-[var(--accent-dim)]'}`}
              data-testid="google-sync-reconnect"
            >
              <GoogleTasksLogo className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Sync paused, reconnect</span>
            </button>
          ) : googleSyncStatus === 'error' ? (
            <button
              onClick={runSync}
              disabled={googleSyncLoading}
              title="The last sync didn't finish, click to retry"
              data-testid="google-sync-paused"
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${isDarkMode ? 'text-red-400 bg-red-500/15 hover:bg-red-500/20' : 'text-[var(--status-error)] bg-[var(--g-red-tile)] hover:bg-[var(--accent-dim)]'} disabled:opacity-60`}
            >
              <GoogleTasksLogo className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Sync paused, retry</span>
            </button>
          ) : (
            <button
              onClick={() => setShowGoogleTasksImport(true)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${isDarkMode ? 'bg-[#3c4043] text-neutral-400 hover:bg-[#484c52]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]'}`}
            >
              <GoogleTasksLogo className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Sync Google Tasks</span>
            </button>
          )) : <ProFeatureGate user={user} feature="Google Tasks integrations" compact />}
          <button data-testid="add-commitment-btn" onClick={() => setShowAddForm(!showAddForm)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${isDarkMode ? 'bg-[var(--app-action)] hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)]' : 'bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)]'}`}>
            + Add Commitment
          </button>
        </div>
      </div>
      
      {/* Rich Add Commitment modal, same experience as the Focus page (the one
          users see on mobile). AI props are no-ops because AI_TASK_CLASSIFICATION
          is hidden (ALPHA); those sections of the modal never render. */}
      <Suspense fallback={null}>
        <AddCommitmentModal
          showAddCommitment={showAddForm}
          setShowAddCommitment={setShowAddForm}
          cardBg={modalCardBg}
          textPrimary={modalTextPrimary}
          textSecondary={modalTextSecondary}
          borderColor={modalBorderColor}
          isDarkMode={isDarkMode}
          newCommitment={newCommitment}
          setNewCommitment={setNewCommitment}
          classifyTaskWithAI={() => {}}
          aiLoading={false}
          aiError={null}
          showAiSuggestion={false}
          setShowAiSuggestion={() => {}}
          aiClassification={null}
          applyAiSuggestion={() => {}}
          handleAddCommitment={handleAddCommitment}
          addingCommitment={addingCommitment}
          user={user}
          allowance={allowanceQuery.data}
          allowanceLoading={allowanceQuery.isLoading}
          allowanceError={allowanceQuery.error}
          creationError={commitmentCreateError}
          onDismissCreationError={() => setCommitmentCreateError(null)}
          savedTimezone={userProfile?.timezone || user?.timezone || user?.time_zone || user?.saved_timezone}
          onReturnFocus={() => setActiveTab('Focus')}
          peopleEnabled={peopleEnabled}
          uid={uid}
          selectedContactIds={selectedContactIds}
          onContactIdsChange={setSelectedContactIds}
        />
      </Suspense>
      
      {/* Scoreboard, real aggregates, the top of the accountability surface */}
      {commitments.length > 0 && (
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold uppercase tracking-wide ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`} data-testid="ledger-scoreboard">
          <span><span className={isDarkMode ? 'text-white' : 'text-[var(--ink)]'}>{openCount}</span> open</span>
          <span aria-hidden="true">·</span>
          <span><span className={isDarkMode ? 'text-white' : 'text-[var(--ink)]'}>{unassignedCount}</span> unassigned</span>
          <span aria-hidden="true">·</span>
          <span><span className={isDarkMode ? 'text-white' : 'text-[var(--ink)]'}>{closedCount}</span> closed</span>
          {closeRate !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span><span className="text-app-action">{closeRate}%</span> close rate</span>
            </>
          )}
        </div>
      )}

      {/* Sync management panel, opened from the green Google Tasks pill */}
      {showSyncPanel && googleSyncStatus === 'ok' && (
        <div className={`rounded-2xl border p-5 space-y-4 ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`} data-testid="sync-panel">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className={`font-semibold ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>Google Tasks sync</h3>
              <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                {relativeSyncTime(syncSettings?.last_synced_at) || 'Not synced yet this session'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={runSync} disabled={googleSyncLoading}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${isDarkMode ? 'bg-[var(--app-action)] hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)]' : 'bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)]'} disabled:opacity-60`}>
                {googleSyncLoading ? 'Syncing…' : 'Sync now'}
              </button>
              <button onClick={() => setShowGoogleTasksImport(true)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${isDarkMode ? 'bg-[#3c4043] text-neutral-300 hover:bg-[#484c52]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]'}`}>
                Import & lists
              </button>
            </div>
          </div>
          <div>
            <p className={`text-sm font-medium mb-2 ${isDarkMode ? 'text-neutral-300' : 'text-[var(--text-secondary)]'}`}>Sync direction</p>
            <div className="flex gap-2 flex-wrap">
              {[
                { id: 'bidirectional', label: 'Two-way' },
                { id: 'push', label: 'Push only (UpSprint.io → Google)' },
                { id: 'pull', label: 'Pull only (Google → UpSprint.io)' },
              ].map(opt => (
                <button key={opt.id} onClick={() => updateSyncDirection(opt.id)}
                  data-testid={`sync-direction-${opt.id}`}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    (syncSettings?.direction || 'bidirectional') === opt.id
                      ? (isDarkMode ? 'bg-[var(--app-action)] text-[var(--app-on-action)]' : 'bg-app-action text-[var(--app-on-action)]')
                      : (isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]')
                  }`}>
                  <BrandText>{opt.label}</BrandText>
                </button>
              ))}
            </div>
              <p className="text-xs mt-2 text-[var(--text-light)]">
              <BrandText>Also available in Preferences. Push-only: Google never changes or deletes your UpSprint.io commitments. Pull-only: Google is the source of truth, Google edits and deletions update your commitments, and nothing is sent to Google.</BrandText>
            </p>
          </div>
          {importedOpen.length > 0 && (
            <div className={`pt-3 border-t ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'} flex items-center justify-between gap-3 flex-wrap`}>
              <p className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                {importedOpen.length} open {importedOpen.length === 1 ? 'task' : 'tasks'} imported from Google
              </p>
              <button onClick={openBulkClean}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${isDarkMode ? 'bg-[#3c4043] text-neutral-300 hover:bg-[#484c52]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]'}`}
                data-testid="bulk-clean-btn">
                Clean up imports
              </button>
            </div>
          )}
        </div>
      )}

      {/* Post-import hygiene: ambiguous-task review prompt */}
      {ambiguousImports.length > 0 && !reviewDismissed && !reviewMode && (
        <div className={`rounded-xl border p-4 flex items-center justify-between gap-3 flex-wrap ${isDarkMode ? 'bg-app-action/10 border-app-action/30' : 'bg-app-action/5 border-app-action/30'}`} data-testid="import-review-banner">
          <p className={`text-sm ${isDarkMode ? 'text-neutral-200' : 'text-[var(--ink)]'}`}>
            {ambiguousImports.length} imported {ambiguousImports.length === 1 ? 'task needs' : 'tasks need'} a name or a sprint, worth 60 seconds to route them.
          </p>
          <div className="flex items-center gap-2">
            <button onClick={() => setReviewMode(true)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium ${isDarkMode ? 'bg-[var(--app-action)] text-[var(--app-on-action)]' : 'bg-app-action text-[var(--app-on-action)]'}`}>
              Review now
            </button>
            <button onClick={() => { setReviewDismissed(true); try { sessionStorage.setItem('ultradia-import-review-dismissed', 'true'); } catch { /* noop */ } }}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium ${isDarkMode ? 'text-neutral-400 hover:bg-[#3c4043]' : 'text-[var(--text-secondary)] hover:bg-[var(--section-tint)]'}`}>
              Later
            </button>
          </div>
        </div>
      )}
      {reviewMode && (
        <div className={`rounded-xl border p-4 flex items-center justify-between gap-3 ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`}>
          <p className={`text-sm ${isDarkMode ? 'text-neutral-300' : 'text-[var(--text-secondary)]'}`}>
            Reviewing {ambiguousImports.length} ambiguous {ambiguousImports.length === 1 ? 'import' : 'imports'}, name them or check them off.
          </p>
          <button onClick={() => setReviewMode(false)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium ${isDarkMode ? 'bg-[#3c4043] text-neutral-300' : 'bg-[var(--section-tint)] text-[var(--text-secondary)]'}`}>
            Done reviewing
          </button>
        </div>
      )}

      <div className="flex gap-2 flex-wrap">
        {["active", "completed"].map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
              filter === f 
                ? (isDarkMode ? 'bg-[var(--app-action)] text-[var(--app-on-action)]' : 'bg-app-action text-[var(--app-on-action)]')
                : (isDarkMode ? 'bg-[#3c4043] text-neutral-400 hover:bg-[#3c4043]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]')
            }`}>
            {f === "active" ? "Outstanding" : "Completed"}
          </button>
        ))}
        {projects.length > 0 && (
          <>
            <span className={`self-center mx-1 h-5 w-px ${isDarkMode ? 'bg-[#3c4043]' : 'bg-[var(--border-light)]'}`} aria-hidden="true" />
            {projects.map((p) => (
              <button
                key={p.project_id}
                onClick={() => setProjectFilter(projectFilter === p.project_id ? null : p.project_id)}
                data-testid={`project-filter-${p.project_id}`}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                  projectFilter === p.project_id
                    ? (isDarkMode ? 'bg-[var(--app-action)] text-[var(--app-on-action)]' : 'bg-app-action text-[var(--app-on-action)]')
                    : (isDarkMode ? 'bg-[#3c4043] text-neutral-400 hover:bg-[#3c4043]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]')
                }`}>
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: projectFilter === p.project_id ? 'currentColor' : projectDotColor(p.color) }}
                />
                {p.name}{typeof p.open_count === 'number' ? ` · ${p.open_count}` : ''}
              </button>
            ))}
          </>
        )}
        {googleTasksConnected && (
          <button onClick={() => setFilter("google")}
            className={`px-4 py-2 rounded-full text-sm font-medium transition-colors flex items-center gap-2 ${
              filter === "google" 
                ? (isDarkMode ? 'bg-[var(--app-action)] text-[var(--app-on-action)]' : 'bg-app-action text-[var(--app-on-action)]')
                : (isDarkMode ? 'bg-[#3c4043] text-neutral-400 hover:bg-[#3c4043]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--border-light)]')
            }`}>
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill={filter === "google" ? "#202124" : "#4285F4"}/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill={filter === "google" ? "#202124" : "#0F9D58"}/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill={filter === "google" ? "#202124" : "#F9AB00"}/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill={filter === "google" ? "#202124" : "#EA4335"}/>
            </svg>
            Google Commitments ({googleTasks.filter(t => t.status !== 'completed').length})
          </button>
        )}
        {hasPersonal && hasWork && (
          <div className={`flex items-center gap-1 pl-2 ml-1 border-l ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`} data-testid="work-personal-filter">
            {[{ id: 'all', label: 'All types' }, { id: 'work', label: 'Work' }, { id: 'personal', label: 'Personal' }].map(s => (
              <button key={s.id} onClick={() => setWorkScope(s.id)}
                className={`px-3 py-2 rounded-full text-sm font-medium transition-colors ${
                  workScope === s.id
                    ? (isDarkMode ? 'bg-[#3c4043] text-white' : 'bg-[var(--border-light)] text-[var(--ink)]')
                    : (isDarkMode ? 'text-neutral-400 hover:bg-[#3c4043]' : 'text-[var(--text-secondary)] hover:bg-[var(--section-tint)]')
                }`}>
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>
      
      {/* Google Tasks Section */}
      {googleTasksConnected && (filter === "all" || filter === "google" || filter === "active" || filter === "completed") && (
        <div className={`rounded-2xl border p-6 ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`}>
          <div className="flex items-center gap-3 mb-4">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#0F9D58"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#F9AB00"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            <h3 className={`text-lg font-semibold ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
              Google Commitments
            </h3>
            <span className={`text-sm ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
              Sorted by deadline
            </span>
          </div>
          
          {/* Active Tasks */}
          {(filter === "all" || filter === "google" || filter === "active") && filteredGoogleTasks.filter(t => t.status !== 'completed').length > 0 && (
            <div className="space-y-2 mb-4">
              {filteredGoogleTasks.filter(t => t.status !== 'completed').map(task => (
                <div 
                  key={task.id}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-colors ${isDarkMode ? 'hover:bg-[#3c4043]' : 'hover:bg-[var(--section-tint)]'}`}
                >
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked="false"
                    aria-label={`Mark ${task.title} complete`}
                    onClick={() => toggleGoogleTaskComplete(task)}
                    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full"
                  >
                    <span aria-hidden="true" className={`h-5 w-5 rounded-full border-2 transition-colors ${
                      isDarkMode ? 'border-[#5f6368] hover:border-[var(--app-action)]' : 'border-[var(--border-light)] hover:border-app-action'
                    }`} />
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className={`font-medium truncate ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
                        {task.title}
                      </p>
                      {task.hasSprint && (
                        <span className={`px-2 py-0.5 rounded text-xs font-medium ${isDarkMode ? 'bg-[var(--app-action-dim)] text-[var(--app-action)]' : 'bg-app-action/15 text-app-action'}`}>
                          S{task.sprintSlot}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-[var(--text-light)]">{task.listName}</span>
                      {task.hasSprint && (
                        <>
                          <span className={isDarkMode ? 'text-[#3c4043]' : 'text-[var(--border-light)]'}>•</span>
                          <span className={isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}>
                            Sprint {task.sprintSlot}
                          </span>
                        </>
                      )}
                      {task.due && (
                        <>
                          <span className={isDarkMode ? 'text-[#3c4043]' : 'text-[var(--border-light)]'}>•</span>
                          <span className={`${new Date(task.due) < new Date() ? 'text-red-500' : (isDarkMode ? 'text-[var(--app-action)]' : 'text-app-action')}`}>
                            Due {new Date(task.due).toLocaleDateString()}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          
          {/* Empty state for active tasks */}
          {(filter === "all" || filter === "google" || filter === "active") && filteredGoogleTasks.filter(t => t.status !== 'completed').length === 0 && filter !== "completed" && (
            <p className="py-4 text-center text-sm text-[var(--text-light)]">
              No active Google Commitments
            </p>
          )}
          
          {/* Completed Tasks */}
          {(filter === "all" || filter === "google" || filter === "completed") && filteredGoogleTasks.filter(t => t.status === 'completed').length > 0 && (
            <div className={`${filter !== "completed" ? 'border-t pt-4 mt-4' : ''} ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`}>
              {filter !== "completed" && (
                <h4 className={`text-sm font-medium mb-3 ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                  Completed ({filteredGoogleTasks.filter(t => t.status === 'completed').length})
                </h4>
              )}
              <div className="space-y-2">
                {filteredGoogleTasks.filter(t => t.status === 'completed').map(task => (
                  <div 
                    key={task.id}
                    className={`flex items-center gap-3 p-3 rounded-lg transition-colors ${isDarkMode ? 'hover:bg-[#3c4043]' : 'hover:bg-[var(--section-tint)]'}`}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked="true"
                      aria-label={`Mark ${task.title} incomplete`}
                      onClick={() => toggleGoogleTaskComplete(task)}
                      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full"
                    >
                      <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full border-2 border-app-action bg-app-action">
                        <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      </span>
                    </button>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-medium truncate text-[var(--ink-3)]">
                          {task.title}
                        </p>
                        {task.hasSprint && (
                          <span className={`px-2 py-0.5 rounded text-xs font-medium ${isDarkMode ? 'bg-[var(--app-action-dim)] text-[var(--app-action)]' : 'bg-app-action/15 text-app-action'}`}>
                            S{task.sprintSlot}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-[var(--text-light)]">{task.listName}</span>
                        {task.hasSprint && (
                          <>
                            <span className={isDarkMode ? 'text-[#3c4043]' : 'text-[var(--border-light)]'}>•</span>
                            <span className="text-[var(--text-light)]">
                              Sprint {task.sprintSlot}
                            </span>
                          </>
                        )}
                        {task.due && (
                          <>
                            <span className={isDarkMode ? 'text-[#3c4043]' : 'text-[var(--border-light)]'}>•</span>
                            <span className="text-[var(--text-light)]">
                              Due {new Date(task.due).toLocaleDateString()}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          
          {/* No tasks at all */}
          {filteredGoogleTasks.length === 0 && (
            <p className="py-4 text-center text-sm text-[var(--text-light)]">
              No Google Commitments found
            </p>
          )}
        </div>
      )}
      
      
      {/* Empty State for New Users */}
      {commitments.length === 0 ? (
        <div className={`rounded-2xl border p-12 text-center ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`} data-testid="empty-commitments">
          <div className={`w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center ${isDarkMode ? 'bg-[#3c4043]' : 'bg-[var(--section-tint)]'}`}>
            <svg className={`w-8 h-8 ${isDarkMode ? 'text-[var(--app-action)]' : 'text-app-action'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
            </svg>
          </div>
          <h3 className={`text-xl font-semibold mb-2 ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
            No commitments yet
          </h3>
          <p className={`mb-6 max-w-sm mx-auto ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
            First step: add one from My Plan or type it in manually. Each commitment is a promise to yourself.
          </p>
          <button 
            onClick={() => setShowAddForm(true)}
            className={`px-6 py-3 rounded-full text-sm font-medium transition-all ${isDarkMode ? 'bg-[var(--app-action)] hover:bg-[var(--app-action-hover)] text-[var(--app-on-action)]' : 'bg-app-action hover:bg-app-action-hover text-[var(--app-on-action)]'}`}
            data-testid="add-first-commitment-btn"
          >
            + Add Your First Commitment
          </button>
        </div>
      ) : (
        <CommitmentLedger
          commitments={filteredCommitments}
          setCommitments={setCommitments}
          isDarkMode={isDarkMode}
          projects={projects}
          onProjectChange={onProjectChange}
        />
      )}

      <Suspense fallback={null}>
        <GoogleTasksImportModal
          isDarkMode={isDarkMode}
          isOpen={showGoogleTasksImport}
          onClose={() => {
            setShowGoogleTasksImport(false);
            runSync();
            // Fresh import, re-surface the ambiguous-task review prompt.
            setReviewDismissed(false);
            try { sessionStorage.removeItem('ultradia-import-review-dismissed'); } catch { /* noop */ }
          }}
        />
        {oneDayMember && <AssignmentImportModal isOpen={showAssignmentImport} onClose={() => setShowAssignmentImport(false)} onApplied={async () => {
          setShowAssignmentImport(false);
          try {
            const response = await fetch(`${API_URL}/api/commitments`, { headers: { Authorization: `Bearer ${token}` } });
            if (response.ok) {
              const data = await response.json();
              const list = Array.isArray(data) ? data : (data.commitments || []);
              setCommitments(list.map(toUiCommitment));
            }
          } catch (_) { /* the success state remains useful if refresh is briefly unavailable */ }
        }} isDarkMode={isDarkMode} />}
      </Suspense>

      {/* Bulk-clean tool, explicit checklist, never deletes automatically */}
      <AccessibleDialog
          open={showBulkClean}
          onOpenChange={(open) => { if (!open && !bulkDeleting) setShowBulkClean(false); }}
          title="Clean up imported tasks"
          description="Choose imported tasks to remove. Nothing is removed until you confirm."
          overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          className={`relative z-[51] w-full max-w-lg max-h-[80vh] overflow-y-auto rounded-2xl border p-6 ${isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]'}`}
          testId="bulk-clean-modal"
        >
            <PopupCloseButton onClose={() => { if (!bulkDeleting) setShowBulkClean(false); }} disabled={bulkDeleting} label="Close imported Commitment cleanup" />
            <h3 className={`pr-12 text-lg font-semibold mb-1 ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>Clean up imported tasks</h3>
            <p className={`text-sm mb-4 ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
               Check what doesn't belong in your work commitments. Personal-looking tasks are pre-selected, nothing is removed until you confirm.
            </p>
            <div className="space-y-2 mb-5">
              {importedOpen.map(c => (
                <label key={c.id} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${isDarkMode ? 'border-[#3c4043] hover:bg-[#3c4043]/50' : 'border-[var(--border-light)] hover:bg-[var(--section-tint)]'}`}>
                  <input type="checkbox" className="mt-1 accent-current"
                    checked={!!bulkSelected[c.id]}
                    onChange={e => setBulkSelected(prev => ({ ...prev, [c.id]: e.target.checked }))} />
                  <span className="min-w-0">
                    <span className={`block font-medium break-words ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>
                      {isUntitledCommitment(c.title) ? 'Untitled imported task' : stripUltradiaPrefix(c.title)}
                    </span>
                    {isPersonalCommitment(c) && (
                      <span className="text-xs text-[var(--text-light)]">Looks personal</span>
                    )}
                  </span>
                </label>
              ))}
              {importedOpen.length === 0 && (
                <p className="py-4 text-center text-sm text-[var(--text-light)]">Nothing imported to clean up.</p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowBulkClean(false)} disabled={bulkDeleting}
                className={`px-4 py-2 rounded-lg text-sm font-medium ${isDarkMode ? 'text-neutral-300 hover:bg-[#3c4043]' : 'text-[var(--text-secondary)] hover:bg-[var(--section-tint)]'}`}>
                Cancel
              </button>
              <button onClick={runBulkClean} disabled={bulkDeleting || Object.values(bulkSelected).every(v => !v)}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
                data-testid="bulk-clean-confirm">
                {bulkDeleting ? 'Removing…' : `Remove ${Object.values(bulkSelected).filter(Boolean).length} selected`}
              </button>
            </div>
      </AccessibleDialog>
    </div>
  );
};

// Keyboard shortcuts cheat sheet, opened with "?" or via the kebab.
const SHORTCUTS = [
  { keys: 'n', label: 'Start a new sprint (opens Today)' },
  { keys: '.', label: 'Pause / resume the running sprint' },
  { keys: 's', label: 'Skip the recovery break' },
  { keys: 'c', label: 'Complete sprint (jumps to the timer card)' },
  { keys: '/', label: 'Search commitments (opens Commitments)' },
  { keys: '?', label: 'Show or hide this cheat sheet' },
];

const ShortcutsSheet = ({ open, onClose }) => (
  <AccessibleDialog
    open={open}
    onOpenChange={(open) => { if (!open) onClose(); }}
    title="Keyboard shortcuts"
    overlayClassName="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4"
    className="relative z-[111] w-full max-w-sm rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6 shadow-xl"
    testId="shortcuts-sheet"
  >
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-[var(--ink)]">Keyboard shortcuts</h2>
        <button onClick={onClose} aria-label="Close shortcuts" className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--section-tint)]">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      </div>
      <ul className="space-y-2.5">
        {SHORTCUTS.map((s) => (
          <li key={s.keys} className="flex items-center gap-3 text-sm">
            <kbd className="min-w-[1.75rem] text-center px-1.5 py-0.5 rounded border border-[var(--border-light)] bg-[var(--section-tint)] font-mono text-xs text-[var(--text-secondary)]">{s.keys}</kbd>
            <span className="text-[var(--text-secondary)]">{s.label}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-[var(--text-light)]">Shortcuts are off while you're typing in a field.</p>
  </AccessibleDialog>
);

// Focus Mode Guard Component - must be defined OUTSIDE Dashboard to prevent re-creation on every render.
// Focus Mode no longer redirects silently: it shows a warm coaching moment
// ("You're mid-Sprint. Stay with it.") and never traps, "Emergency" releases
// the guard for the rest of this sprint. Also hosts the global keyboard
// shortcuts (this component wraps every tab and has both the timer and setActiveTab).
const FocusModeGuard = ({ children, focusModeEnabled, activeTab, setActiveTab }) => {
  const { isTimerRunning, activeTask, refreshDurationFromSettings, toggleTimer, skipBreak, timerPhase } = useTimer();
  const [guardStage, setGuardStage] = useState(null); // null | 'affirm' | 'triage'
  const [released, setReleased] = useState(false);    // "Emergency", guard off until this sprint ends
  const [showShortcuts, setShowShortcuts] = useState(false);

  // Reset the emergency release when the sprint ends or is swapped.
  useEffect(() => {
    if (!isTimerRunning || !activeTask) { setReleased(false); setGuardStage(null); }
  }, [isTimerRunning, activeTask]);

  useEffect(() => {
    if (focusModeEnabled && isTimerRunning && activeTask && activeTab !== 'Focus' && !released) {
      setGuardStage((s) => s || 'affirm');
    } else if (activeTab === 'Focus') {
      setGuardStage(null);
    }
  }, [focusModeEnabled, isTimerRunning, activeTask, activeTab, released]);

  // Expose refreshDurationFromSettings via window for sprint settings modal
  useEffect(() => {
    window._refreshDurationFromSettings = refreshDurationFromSettings;
  }, [refreshDurationFromSettings]);

  // Global keyboard shortcuts. Sprint completion is deliberately NOT triggered
  // directly here, logging/persistence lives in the Focus page's completion
  // path, so "c" routes there instead of silently completing.
  useEffect(() => {
    const onKey = (e) => {
      // The modal Focus Mode guard owns keyboard input until it closes.
      if (guardStage) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') { e.preventDefault(); setShowShortcuts((v) => !v); return; }
      if (e.key === 'Escape') { setShowShortcuts(false); return; }
      if (showShortcuts) return;
      if (e.key === 'n' || e.key === 'c') { e.preventDefault(); setActiveTab('Focus'); return; }
      if (e.key === '/') { e.preventDefault(); setActiveTab('Commitments'); return; }
      if (e.key === '.') { if (activeTask) { e.preventDefault(); toggleTimer(); } return; }
      if (e.key === 's') { if (activeTask && timerPhase === 'recovery') { e.preventDefault(); skipBreak(); } }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTask, timerPhase, toggleTimer, skipBreak, setActiveTab, showShortcuts, guardStage]);

  // Open the cheat sheet from anywhere (e.g. the kebab menu item).
  useEffect(() => {
    const open = () => setShowShortcuts(true);
    window.addEventListener('ultradia-show-shortcuts', open);
    return () => window.removeEventListener('ultradia-show-shortcuts', open);
  }, []);

  const backToFocus = () => { setGuardStage(null); setActiveTab('Focus'); };

  return (
    <>
      {children}
      <ShortcutsSheet open={showShortcuts} onClose={() => setShowShortcuts(false)} />
      <AccessibleDialog
          open={Boolean(guardStage)}
          onOpenChange={(open) => { if (!open) backToFocus(); }}
          title="Focus Mode"
          overlayClassName="fixed inset-0 z-[105] flex items-center justify-center bg-black/50 p-4"
          className="relative z-[106] w-full max-w-sm rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] px-6 pb-6 pt-16 shadow-xl text-center"
          testId="focus-mode-guard"
        >
          {guardStage && <>
            <PopupCloseButton onClose={backToFocus} label="Close Focus Mode reminder" />
            {guardStage === 'affirm' ? (
              <>
                <p className="text-lg font-semibold text-[var(--ink)] mb-1">You're mid-Sprint. Stay with it.</p>
                <p className="text-sm text-[var(--text-secondary)] mb-5">{activeTask?.title ? `"${stripUltradiaPrefix(activeTask.title)}" is still on the clock.` : 'Your Sprint is still on the clock.'}</p>
                <div className="flex flex-col gap-2">
                  <button onClick={backToFocus} data-testid="focus-guard-back" className="w-full py-2.5 rounded-xl font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover">Back to focus</button>
                  <button onClick={() => setGuardStage('triage')} data-testid="focus-guard-leave" className="w-full py-2.5 rounded-xl font-medium border border-app-action text-app-action hover:bg-app-action/5">I really need to leave</button>
                </div>
              </>
            ) : (
              <>
                <p className="text-lg font-semibold text-[var(--ink)] mb-5">Emergency, or just distracted?</p>
                <div className="flex flex-col gap-2">
                  <button onClick={() => { setReleased(true); setGuardStage(null); }} data-testid="focus-guard-emergency" className="w-full py-2.5 rounded-xl font-medium border border-[var(--border-light)] text-[var(--text-secondary)] hover:bg-[var(--section-tint)]">Emergency (release)</button>
                  <button onClick={backToFocus} data-testid="focus-guard-distracted" className="w-full py-2.5 rounded-xl font-semibold bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover">Distracted (bring me back)</button>
                </div>
              </>
            )}
          </>}
      </AccessibleDialog>
    </>
  );
};

// Planning features (My Plan / Operating Plans, Sprint Plans)
// are fully built but intentionally parked OFF the product surface so the app
// launches minimalist: Today · Commitments · Rooms · Progress · Account. No
// backend code or routes were removed, advanced tabs remain deep-linkable.
// LAUNCHED 2026-07-02: per-feature env gates (SPRINT_PLANS_ENABLED /
// OPERATING_PLANS_ENABLED) are set to true for
// everyone (no *_COHORT restriction); the server /config endpoints remain the
// per-feature source of truth.
const PLANNING_FEATURES_LAUNCHED = true;

// Pages reached from the kebab menu (not the top nav), these render a
// breadcrumb ("Today › Preferences") instead of the plain back link.
const SUB_PAGE_LABELS = {
  Planning: 'Planning',
  Settings: 'Preferences',
  Integrations: 'Integrations',
  Profile: 'Profile',
  Invite: 'Invite friends',
  Billing: 'Billing',
  Reports: 'Progress reports',
  Messages: 'Messages',
  'OneDay Community': 'Rooms',
};

// Dashboard component (the main authenticated app)
// Tabs that opt into the warm app palette. Extended as Tier-2 pages are tokenized.
function Dashboard({
  user,
  onLogout,
  isDarkMode,
  setIsDarkMode,
  initialTab = "Focus",
  workspace = null,
  workspaceContent = null,
  partnerOrgOverride = null,
}) {
  const brand = useSiteBrand();
  const navigate = useNavigate();
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const isPro = hasProAccess(user);
  // Legacy /app, /home and sign-in entry points all land in the same Today
  // workspace. Keep their URLs and the purpose-specific deep links intact.
  const [activeTab, setActiveTabState] = useState(initialTab === "Home" ? "Focus" : initialTab);
  // One-screen Today: tabs that now live on Today open a panel or a sheet
  // there instead of navigating away. Flag off, this is the plain setter.
  const todayRouting = useRef({ on: false, overlay: null });
  const setActiveTab = useCallback((tab) => {
    const { on, overlay } = todayRouting.current;
    const target = on && overlay && typeof tab === "string" ? todayTargetForTab(tab) : null;
    if (!target) { setActiveTabState(tab); return; }
    setActiveTabState("Focus");
    if (target.panel) overlay.openPanel(target.panel);
    else if (target.sheet) overlay.openSheet(target.sheet);
  }, []);
  const fetchedPartnerOrg = useActivePartnerBrand(
    user,
    Boolean(partnerOrgOverride)
      || activeTab === "OneDay Community"
      || user?.oneday_cohort_member === true
      || window.location.hostname === "oneday.upsprint.io"
       || window.location.hostname === "soberfounders.upsprint.io"
      || window.location.pathname.startsWith("/oneday")
  );
  const activePartnerOrg = partnerOrgOverride || fetchedPartnerOrg;
  const isDedicatedFultonGraceHost = isFultonGraceHost();
  const isFultonGraceWorkspace = isDedicatedFultonGraceHost || activePartnerOrg?.slug === "fulton-grace";
  const [fultonGraceMembershipRole, setFultonGraceMembershipRole] = useState(null);
  useEffect(() => {
    if (!user || !isFultonGraceWorkspace) {
      setFultonGraceMembershipRole(null);
      return undefined;
    }
    let cancelled = false;
    authFetch("/api/partner-organizations/mine")
      .then((data) => {
        const organizations = Array.isArray(data?.organizations) ? data.organizations : [];
        const membership = organizations.find((entry) =>
          entry?.organization?.slug === "fulton-grace"
          || entry?.organization?.organization_id === activePartnerOrg?.organization_id
        )?.membership;
        if (!cancelled) setFultonGraceMembershipRole(membership?.role || null);
      })
      .catch(() => { if (!cancelled) setFultonGraceMembershipRole(null); });
    return () => { cancelled = true; };
  }, [user?.user_id, user?.id, isFultonGraceWorkspace, activePartnerOrg?.organization_id]);
  const activePartnerBrand = useMemo(() => brandForOrganization(activePartnerOrg,
    initialTab === 'OneDay Community' ? SITE_BRANDS.oneday : brand), [activePartnerOrg, brand, initialTab]);
  // The active workspace also owns document tokens, including body-level portals.
  // A higher priority prevents parent effect order from repainting them UpSprint.
  useSiteTheme(isDarkMode, activePartnerBrand, 10);
  const activePartnerColor = activePartnerOrg ? activePartnerBrand.accentColor : null;
  // Portals inherit the same calculated brand tokens from the document theme.
  const partnerBrandStyle = activePartnerOrg
    ? { ...siteBrandStyle(activePartnerBrand, isDarkMode), "--workspace-primary": activePartnerBrand.accentColor }
    : undefined;
  // Router navigation can reuse this shell. Apply the new route's tab without
  // remounting the shared timer or resetting ordinary in-shell tab selections.
  useEffect(() => {
    setActiveTabState(initialTab === "Home" ? "Focus" : initialTab);
  }, [initialTab]);
  // Global sprint timer state, used to hide the feedback widget mid-focus.
  const { isTimerRunning, activeTask } = useTimer();
  const walkthrough = useWalkthrough(user?.user_id || user?.id);
  const walkthroughRoom = useSprintRoom();

  // Warm-palette gate for the CURRENT tab. Mirrored up to App.js so root-level
  // floaters (FAB, FloatingTimer, Toaster) share the EXACT same scope; reset on unmount.
  // Every light-mode member destination shares one Mist + Coral boundary.
  // Dark mode keeps its established component-level palette.
  const appWarm = !isDarkMode;
  const setAppShellWarm = useContext(AppWarmContext);
  useEffect(() => {
    setAppShellWarm(appWarm);
    return () => setAppShellWarm(false);
  }, [appWarm, setAppShellWarm]);

  // Mirror the current tab NAME up to App.js too, so root-level floaters can
  // react to it (FloatingTimer hides on Focus, where the full timer card is
  // already on screen, and lifts above the mobile bottom nav elsewhere).
  const setAppShellActiveTab = useContext(ActiveTabContext);
  useEffect(() => {
    setAppShellActiveTab(activeTab);
    return () => setAppShellActiveTab(null);
  }, [activeTab, setAppShellActiveTab]);
  const [commitments, setCommitmentsState] = useState(initialCommitments);
  const commitmentRevision = useRef(0);
  const setCommitments = useCallback((next) => {
    commitmentRevision.current += 1;
    setCommitmentsState(next);
  }, []);
  // Home and Focus share the same daily-launch commitment. Keep the id at the
  // shell level so the selected commitment survives the tab handoff without
  // inventing a second commitment object or changing timer state.
  const [focusLaunchCommitmentId, setFocusLaunchCommitmentId] = useState(null);
  const [feedItems, setFeedItems] = useState(initialFeedItems);
  const [highlightedTask, setHighlightedTask] = useState(null);
  const [showStrategicSession, setShowStrategicSession] = useState(false);
  const [isDoNotDisturb, setIsDoNotDisturb] = useState(false);
  // Feedback lives in the account (More) menu; the panel stays owned by FeedbackWidget.
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [dndPreferenceResolved, setDndPreferenceResolved] = useState(false);
  // First-run flow (new users, 0 completed sprints). Session-scoped launch
  // flag so the flow doesn't re-trap the user right after they start their
  // first sprint (profile count only bumps on completion).
  const [firstRunLaunched, setFirstRunLaunched] = useState(() => {
    try { return sessionStorage.getItem('ultradia-first-run-launched') === 'true'; } catch { return false; }
  });
  const [showFirstSprintCelebration, setShowFirstSprintCelebration] = useState(false);
  // One-screen Today: the 10th-Sprint note waits its turn in the prompt queue.
  const [tenthSprintPending, setTenthSprintPending] = useState(false);
  const [userProfile, setUserProfile] = useState(null);
  const [profileLoadComplete, setProfileLoadComplete] = useState(false);
  const oneScreenToday = useFeatureFlag(ONE_SCREEN_TODAY, String(user?.user_id || user?.id || ''));
  const [todayControlsTarget, setTodayControlsTarget] = useState(null);
  const todayOverlay = useTodayOverlay();
  const [outreachNotesOpen, setOutreachNotesOpen] = useState(false);
  useEffect(() => { setOutreachNotesOpen(false); }, [user?.user_id]);
  todayRouting.current = { on: oneScreenToday, overlay: todayOverlay };
  const location = useLocation();
  // Old tab routes (e.g. /coworking, /circles, /profile) land on Today with
  // the matching panel or sheet open. Replace, so Back doesn't bounce.
  useEffect(() => {
    if (!oneScreenToday) return;
    const target = todayTargetForTab(initialTab === "Home" ? "Focus" : initialTab);
    if (!target || (!target.panel && !target.sheet)) return;
    const room = new URLSearchParams(location.search).get("room");
    const next = { ...target };
    if (target.panel === "rooms" && room) next.panel = null;
    setActiveTabState("Focus");
    navigate(todayHref(next, location.search, location.pathname), { replace: true });
  }, [oneScreenToday, initialTab]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leaders (admin/mentor in a partner organization) get "Team today".
  const [leadership, setLeadership] = useState(null);
  useEffect(() => {
    if (!oneScreenToday || !user) { setLeadership(null); return undefined; }
    let cancelled = false;
    authFetch("/api/partner-organizations/mine")
      .then((data) => { if (!cancelled) setLeadership(pickLeadership(data?.organizations, activePartnerOrg?.organization_id)); })
      .catch(() => { if (!cancelled) setLeadership(null); });
    return () => { cancelled = true; };
  }, [oneScreenToday, user?.user_id, user?.id, activePartnerOrg?.organization_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [priceInterestStatus, setPriceInterestStatus] = useState('checking');
  const [priceInterestSeen, setPriceInterestSeen] = useState(false);
  const { prompt: smsOnboardingPrompt, finish: finishSmsOnboarding } = useSmsOnboarding(
    user?.user_id || user?.id, API_URL,
  );
  const [commitmentsStatsStatus, setCommitmentsStatsStatus] = useState('loading');
  const [communityBenchmarks, setCommunityBenchmarks] = useState(defaultCommunityBenchmarks);
  const [coachClients, setCoachClients] = useState([]);
  const [apiError, setApiError] = useState(null);
  const [showVoiceInput, setShowVoiceInput] = useState(false);
  const [showSprintSettings, setShowSprintSettings] = useState(false);
  const [sprintDurations, setSprintDurations] = useState({});
  const [showShareStreak, setShowShareStreak] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [sprintPlansEnabled, setSprintPlansEnabled] = useState(false);
  const [peopleEnabled, setPeopleEnabled] = useState(false);
  const [experiencesEnabled, setExperiencesEnabled] = useState(false);
  const [operatingPlansEnabled, setOperatingPlansEnabled] = useState(false);
  const [siteStats, setSiteStats] = useState(null);
  const [siteStatsStatus, setSiteStatsStatus] = useState('loading');
  const [firstRunFlowRequested, setFirstRunFlowRequested] = useState(false);
  const [coachWalkthroughRequested, setCoachWalkthroughRequested] = useState(false);
  const [coachWalkthroughDismissed, setCoachWalkthroughDismissed] = useState(false);
  const [memberWalkthroughDismissed, setMemberWalkthroughDismissed] = useState(false);
  const [walkthroughMessage, setWalkthroughMessage] = useState('');
  const [communityGuideRequested, setCommunityGuideRequested] = useState(false);
  const [sprintGuideInitialTask, setSprintGuideInitialTask] = useState('');
  const [sprintGuideRoomChoice, setSprintGuideRoomChoice] = useState(null);
  const [persistedSprintGuideRequested, setPersistedSprintGuideRequested] = useState(() => {
    try {
      return sessionStorage.getItem('ultradia-open-sprint-guide') === 'true';
    } catch {
      return false;
    }
  });
  const [sprintGuideRequested, setSprintGuideRequested] = useState(false);
  // Account-scoped server state, not a browser flag: a response stays answered
  // across devices and login methods. Wait for the app to be ready before showing.
  useEffect(() => {
    if (!user?.user_id) return;
    let cancelled = false;
    setPriceInterestStatus('checking');
    setPriceInterestSeen(false);
    const token = localStorage.getItem('ultradia-token');
    fetch(`${API_URL}/api/focus-price-interest`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    }).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    }).then((data) => {
      if (cancelled) return;
      setPriceInterestStatus(data.eligible ? 'eligible' : 'done');
      if (data.eligible) setPriceInterestSeen(true);
    }).catch((error) => {
      console.warn('Could not check first-login question:', error);
      if (!cancelled) setPriceInterestStatus('unavailable');
    });
    return () => { cancelled = true; };
  }, [API_URL, user?.user_id]);

  const recordPriceInterest = async (answer) => {
    const token = localStorage.getItem('ultradia-token');
    const res = await fetch(`${API_URL}/api/focus-price-interest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      credentials: 'include',
      body: JSON.stringify({ answer }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    setPriceInterestStatus('done');
  };
  const openFultonGracePrivateRooms = useCallback(() => {
    setFirstRunFlowRequested(false);
    setSprintGuideRequested(false);
    if (activeTab === "Sprint Rooms") {
      try { sessionStorage.removeItem("upsprint-open-fg-private-room"); } catch { /* no-op */ }
      window.dispatchEvent(new Event("upsprint:open-fg-private-room-form"));
      return;
    }
    try { sessionStorage.setItem("upsprint-open-fg-private-room", "true"); } catch { /* Inline Rooms action remains available. */ }
    setActiveTab("Sprint Rooms");
  }, [activeTab]);
  useEffect(() => {
    if (!persistedSprintGuideRequested) return;
    if (isFultonGraceWorkspace && activeTab === "Sprint Rooms") {
      try { sessionStorage.removeItem('ultradia-open-sprint-guide'); } catch { /* noop */ }
      setPersistedSprintGuideRequested(false);
      setSprintGuideRequested(false);
      openFultonGracePrivateRooms();
      return;
    }
    if (!activeTask && !profileLoadComplete) return;
    const outcome = getSprintLaunchRequestOutcome({
      requested: persistedSprintGuideRequested,
      activeTask,
    });
    if (outcome.returnToFocus) {
      setSprintGuideRequested(false);
      setActiveTab('Focus');
    } else if (outcome.openGuide) {
      openSprintGuide();
    }
    if (persistedSprintGuideRequested) {
      try { sessionStorage.removeItem('ultradia-open-sprint-guide'); } catch { /* noop */ }
      setPersistedSprintGuideRequested(false);
    }
  }, [persistedSprintGuideRequested, activeTask, profileLoadComplete, userProfile, firstRunLaunched, commitments, isFultonGraceWorkspace, activeTab, openFultonGracePrivateRooms]);
  useEffect(() => {
    const open = (event) => {
      event.preventDefault();
      if (isFultonGraceWorkspace && activeTab === "Sprint Rooms") {
        openFultonGracePrivateRooms();
        return;
      }
      if (activeTask) {
        setActiveTab('Focus');
        return;
      }
      if (!profileLoadComplete) {
        setPersistedSprintGuideRequested(true);
        return;
      }
      openSprintGuide();
    };
    window.addEventListener('ultradia:open-sprint-guide', open);
    return () => window.removeEventListener('ultradia:open-sprint-guide', open);
  }, [activeTask, profileLoadComplete, userProfile, firstRunLaunched, activeTab, commitments, isFultonGraceWorkspace, openFultonGracePrivateRooms]);
  // Schedule tab's MY RHYTHM "Edit defaults" opens the Sprint Settings modal
  // via a lightweight event (avoids threading another prop through pages).
  useEffect(() => {
    const open = () => setShowSprintSettings(true);
    window.addEventListener('ultradia:open-sprint-settings', open);
    return () => window.removeEventListener('ultradia:open-sprint-settings', open);
  }, []);

  // Fetch demo mode status whenever user changes
  useEffect(() => {
    if (user) {
      const token = localStorage.getItem('ultradia-token');
      if (token) {
        fetch(`${API_URL}/api/demo/status`, {
          headers: { 'Authorization': `Bearer ${token}` }
        }).then(res => res.ok ? res.json() : null)
          .then(data => { if (data) setDemoMode(data.demo_mode); })
          .catch(() => {});
      }
    } else {
      setDemoMode(false);
    }
  }, [user]);
  // Sprint Plans is behind a flag + cohort. Ask the server whether it's on for
  // this user; only then surface the nav entry (the page itself 404s otherwise).
  useEffect(() => {
    if (!user || !PLANNING_FEATURES_LAUNCHED) { setSprintPlansEnabled(false); return; }
    const token = localStorage.getItem('ultradia-token');
    if (!token) return;
    fetch(`${API_URL}/api/sprint-plans/config`, {
      headers: { 'Authorization': `Bearer ${token}` }
    }).then(res => res.ok ? res.json() : null)
      .then(data => { if (data) setSprintPlansEnabled(!!data.enabled); })
      .catch(() => {});
  }, [user]);
  // People (lite contacts) is behind a per-user enable_people flag.
  useEffect(() => {
    if (!user) { setPeopleEnabled(false); return; }
    const token = localStorage.getItem('ultradia-token');
    if (!token) return;
    fetch(`${API_URL}/api/people/config`, {
      headers: { 'Authorization': `Bearer ${token}` }
    }).then(res => res.ok ? res.json() : null)
      .then(data => { if (data) setPeopleEnabled(!!data.enabled); })
      .catch(() => {});
  }, [user]);
  // Partner Experiences is visible only to members of a valid team.
  useEffect(() => {
    if (!user) { setExperiencesEnabled(false); return; }
    const token = localStorage.getItem('ultradia-token');
    if (!token) return;
    fetch(`${API_URL}/api/experiences/config`, {
      headers: { 'Authorization': `Bearer ${token}` }
    }).then(res => res.ok ? res.json() : null)
      .then(data => { if (data) setExperiencesEnabled(!!data.enabled); })
      .catch(() => {});
  }, [user]);
  // "My Plan" (operating plans) is behind the same kind of flag + cohort gate.
  useEffect(() => {
    if (!user || !PLANNING_FEATURES_LAUNCHED) { setOperatingPlansEnabled(false); return; }
    const token = localStorage.getItem('ultradia-token');
    if (!token) return;
    fetch(`${API_URL}/api/operating-plans/config`, {
      headers: { 'Authorization': `Bearer ${token}` }
    }).then(res => res.ok ? res.json() : null)
      .then(data => { if (data) setOperatingPlansEnabled(!!data.enabled); })
      .catch(() => {});
  }, [user]);

  const [focusModeEnabled, setFocusModeEnabled] = useState(() => {
    return localStorage.getItem('ultradia-focus-mode') === 'true';
  });

  // Sitewide counters are aggregate-only and intentionally fetched separately
  // from authenticated profile data. A failure stays local to this panel so
  // the member can still use every launch action.
  const fetchSiteStats = useCallback(async () => {
    setSiteStatsStatus('loading');
    try {
      const response = await fetch(`${API_URL || ''}/api/stats/public`, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data || typeof data !== 'object') throw new Error('Invalid stats response');
      setSiteStats(data);
      setSiteStatsStatus('ready');
    } catch {
      setSiteStats(null);
      setSiteStatsStatus('unavailable');
    }
  }, [API_URL]);

  useEffect(() => {
    fetchSiteStats();
  }, [fetchSiteStats]);

  // ---- Projects (lifted from CommitmentsPage so FocusPage + CommitmentsPage
  //      share a single query and a single updateProject handler) ---------------
  const projectsUid = user?.user_id || user?.id || null;
  const { data: projectsData } = useQuery({
    queryKey: ['projects', projectsUid],
    queryFn: () => authFetch('/api/projects'),
    enabled: !!projectsUid,
    staleTime: 60_000,
  });
  const projects = projectsData?.projects || [];

  // Set or clear a project on an existing commitment (optimistic + revert).
  // project_id: null must be sent explicitly so Pydantic marks it as set in
  // model_fields_set, which triggers $unset on the backend, omitting the key
  // will NOT clear it.
  const updateProject = useCallback(async (commitmentId, projectId) => {
    const target = commitments.find(c => c.id === commitmentId);
    if (!target) return;
    const prevProjectId = target.project_id ?? null;
    const nextProjectId = projectId ?? null;
    if (prevProjectId === nextProjectId) return; // no-op
    setCommitments(prev => prev.map(c => c.id === commitmentId ? { ...c, project_id: nextProjectId } : c));
    try {
      const tok = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API_URL}/api/commitments/${commitmentId}`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${tok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_id: nextProjectId }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      queryClient.invalidateQueries({ queryKey: ['projects', projectsUid] });
    } catch (e) {
      console.error('Failed to update commitment project:', e);
      setCommitments(prev => prev.map(c => c.id === commitmentId ? { ...c, project_id: prevProjectId } : c));
    }
  }, [commitments, setCommitments, API_URL, projectsUid]);

  // Project apply creates commitments outside the normal Focus modal. Refresh
  // the lifted list immediately so both Today and Commitments show them without
  // requiring a tab switch or a full reload.
  const refreshCommitmentsAfterProjectApply = useCallback(async () => {
    const tok = localStorage.getItem('ultradia-token');
    if (!tok) return;
    const res = await fetch(`${API_URL}/api/commitments`, {
      headers: { Authorization: `Bearer ${tok}` },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data) ? data : (data.commitments || []);
    setCommitments(list.map(mapCommitmentForFocus));
    queryClient.setQueryData(['commitments'], list);
    queryClient.invalidateQueries({ queryKey: ['projects', projectsUid] });
  }, [API_URL, projectsUid, setCommitments]);

  // Mirror DND into the module-level flag so non-React code (toast wrapper,
  // TimerContext browser notifications) can check it. Reset on unmount/logout.
  useEffect(() => {
    setDndActive(isDoNotDisturb);
    return () => setDndActive(false);
  }, [isDoNotDisturb]);

  // Toggle DND: optimistic UI + persist to the profile so SMS/email reminder
  // loops on the backend pause too. Reverts if the server rejects the change.
  const handleSetDoNotDisturb = async (next) => {
    const value = !!next;
    const previous = isDoNotDisturb;
    setIsDoNotDisturb(value);
    try {
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API_URL}/api/profile/me`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ do_not_disturb: value }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const updated = await res.json();
      if (updated) setUserProfile(updated);
    } catch (e) {
      setIsDoNotDisturb(previous);
    }
  };

  // Fetch data from backend on mount
  useEffect(() => {
    const fetchDashboardData = async () => {
      const token = localStorage.getItem('ultradia-token');
      if (!token) {
        setProfileLoadComplete(true);
        setCommitmentsStatsStatus('unavailable');
        return;
      }

      const headers = {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      };
      const safeFetch = async (path) => {
        try {
          const r = await fetch(`${API_URL}${path}`, { headers });
          return r.ok ? await r.json() : null;
        } catch (e) {
          return null;
        }
      };

      // ===== STALE-WHILE-REVALIDATE CACHE =====
      // Hydrate state from a 5-min localStorage snapshot BEFORE the fetch fires.
      // The snapshot is keyed by token suffix so a previous user's cache cannot
      // bleed into a new login on the same browser. Background fetch still
      // runs so cached data is overwritten with fresh data within ~300ms.
      // Cache mechanics live in /app/frontend/src/hooks/useStaleWhileRevalidate.js
      // so any future SWR consumer uses the same primitives.
      const cacheKey = `dashboard.${token.slice(-16)}`;
      const TTL_MS = 5 * 60 * 1000;
      const snap = readSwrSnapshot(cacheKey, TTL_MS);
      if (snap && snap.fresh) {
        const cached = snap.data || {};
        if (cached.profile) setUserProfile(cached.profile);
        if (Array.isArray(cached.commitments) && commitmentRevision.current === 0) {
          setCommitmentsState(cached.commitments);
        }
        if (Array.isArray(cached.feed)) setFeedItems(cached.feed);
        if (cached.communityBenchmarks) setCommunityBenchmarks(cached.communityBenchmarks);
      }

      try {
        // CRITICAL PATH, fan out all post-login fetches in parallel.
        // Was a 9-call serial await waterfall taking 2-3s; now ~300ms total.
        const requestRevision = commitmentRevision.current;
        const [
          profileData,
          prefsData,
          commitmentsData,
          feedData,
          communityData,
          coachClientsData,
        ] = await Promise.all([
          safeFetch('/api/profile/me'),
          // Skip /api/user/preferences if local cache has durations
          localStorage.getItem('ultradia-sprint-durations')
            ? Promise.resolve(null)
            : safeFetch('/api/user/preferences'),
          safeFetch('/api/commitments'),
          safeFetch('/api/feed'),
          safeFetch('/api/community/benchmarks'),
          user?.is_coach ? safeFetch('/api/coaches/my-clients') : Promise.resolve(null),
        ]);

        const hydratedCommitments = await resolveCommitmentHydration({
          data: commitmentsData,
          revision: requestRevision,
          getRevision: () => commitmentRevision.current,
          reload: () => safeFetch('/api/commitments'),
        });
        const acceptedCommitments = hydratedCommitments.data && hydratedCommitments.isCurrent()
          ? (Array.isArray(hydratedCommitments.data)
            ? hydratedCommitments.data : (hydratedCommitments.data.commitments || []))
          : null;

        // PERF (Phase 2): prime the react-query cache so the Dashboard and other
        // surfaces reuse this single post-login fetch instead of re-fetching
        // profile/commitments seconds later.
        if (profileData) queryClient.setQueryData(['profile'], profileData);
        if (acceptedCommitments) {
          queryClient.setQueryData(['commitments'], acceptedCommitments);
        }

        // Profile
        if (profileData) {
          setUserProfile(profileData);
          // Hydrate Do Not Disturb from the server-persisted flag
          setIsDoNotDisturb(!!profileData.do_not_disturb);
          setDndPreferenceResolved(true);
        }

        // Sprint duration preferences
        const savedDurations = localStorage.getItem('ultradia-sprint-durations');
        if (savedDurations) {
          setSprintDurations(JSON.parse(savedDurations));
        } else if (prefsData?.sprint_durations) {
          setSprintDurations(prefsData.sprint_durations);
          localStorage.setItem('ultradia-sprint-durations', JSON.stringify(prefsData.sprint_durations));
        }

        // Personal day-start, hydrate from the server unless this device
        // already has a local value (local edits win, same as durations above).
        if (!localStorage.getItem('ultradia-day-start') && prefsData?.day_start_time) {
          setDayStartTime(prefsData.day_start_time);
        }

        // Commitments
        if (acceptedCommitments) {
          setCommitmentsStatsStatus('ready');
          // A successful empty list is authoritative too. Otherwise deleting
          // the last Commitment leaves the cached row visible after reload.
          setCommitmentsState(acceptedCommitments.map(toUiCommitment));
        } else {
          setCommitmentsStatsStatus('unavailable');
        }

        // Feed
        if (feedData?.items?.length > 0) {
          setFeedItems(feedData.items.map(f => ({
            id: f.item_id,
            user: f.user_name || 'A member',
            avatar: f.user_avatar || 'https://ui-avatars.com/api/?name=U&background=C5A059&color=fff',
            action: f.action_type || 'update',
            content: f.content,
            time: f.timestamp ? new Date(f.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'now',
            type: f.item_type || 'update'
          })));
        }

        // Community benchmarks
        if (communityData) setCommunityBenchmarks(communityData);

        // Coach clients
        if (coachClientsData) setCoachClients(coachClientsData.clients || []);

        // ===== Persist SWR snapshot for next visit =====
        // 5-min TTL, keyed by token suffix to avoid cross-user pollution.
        writeSwrSnapshot(cacheKey, {
          profile: profileData || null,
          commitments: acceptedCommitments || undefined,
          feed: (feedData?.items || []).slice(0, 20),
          communityBenchmarks: communityData || null,
        });

      } catch (error) {
        console.log('API fetch error:', error.message);
        setApiError(`Some features may not work: ${error.message}`);
        setCommitmentsStatsStatus('unavailable');
      } finally {
        setProfileLoadComplete(true);
      }
    };

    setProfileLoadComplete(false);
    setDndPreferenceResolved(false);
    setCommitmentsStatsStatus('loading');
    fetchDashboardData();
  }, [API_URL]);

  // Focus Mode - Auto-redirect to Focus page when timer is running
  // This feature can be toggled on/off from settings
  useEffect(() => {
    localStorage.setItem('ultradia-focus-mode', focusModeEnabled.toString());
  }, [focusModeEnabled]);

  const handleSelectTask = (task) => {
    setHighlightedTask(task.id);
    setActiveTab("Commitments");
  };

  // First-sprint celebration: fires once when useFocusState logs a completed
  // sprint for a user whose profile still shows 0 completed (i.e. this WAS
  // their first). Non-blocking overlay, replaces the old welcome modal.
  useEffect(() => {
    const onCompleted = (e) => {
      // Milestones key off the server's AUTHORITATIVE post-completion lifetime
      // count (event detail, from the persisted quick-complete response),
      // never off stale profile state, which is only loaded at dashboard mount.
      // Fallback for legacy dispatchers without detail: prior profile count + 1.
      const serverTotal = e?.detail?.totalSprints;
      const total = Number.isFinite(serverTotal) && serverTotal > 0
        ? serverTotal
        : (userProfile?.total_sprints_completed || 0) + 1;
      // Keep local profile state + shared cache current so repeated
      // completions in one session evaluate against fresh counts, and Results
      // (['profile'], ['sprints', ...]) refetch persisted data.
      setUserProfile((p) => (p ? { ...p, total_sprints_completed: total } : p));
      try {
        queryClient.invalidateQueries({ queryKey: ['profile'] });
        queryClient.invalidateQueries({ queryKey: ['sprints'] });
      } catch { /* noop */ }
      if (total === 1) {
        setShowFirstSprintCelebration(true);
        return;
      }
      // 10th-sprint confetti toast, celebrate, never block.
      if (total === 10 && oneScreenTodayRef.current) {
        setTenthSprintPending(true);
      } else if (total === 10) {
        toast.success('🎉 That was your 10th sprint. Ten deep-work blocks, banked.', { duration: 6000 });
        try { window.dispatchEvent(new CustomEvent('ultradia-milestone', { detail: { milestone: 10 } })); } catch { /* noop */ }
      }
      // Post-sprint referral share toast, at most once a week, and never for
      // brand-new users still finding their footing.
    };
    window.addEventListener('ultradia-sprint-completed', onCompleted);
    return () => window.removeEventListener('ultradia-sprint-completed', onCompleted);
  }, [userProfile]);

  // One-screen Today: celebrations and walkthroughs share the prompt queue.
  const oneScreenTodayRef = useRef(oneScreenToday);
  oneScreenTodayRef.current = oneScreenToday;
  const firstSprintSlot = usePromptSlot('first-sprint', showFirstSprintCelebration);
  const closeFirstSprintCelebration = () => {
    firstSprintSlot.dismiss();
    setShowFirstSprintCelebration(false);
  };
  const tenthSprintSlot = usePromptSlot('tenth-sprint', tenthSprintPending);
  useEffect(() => {
    if (!tenthSprintSlot.active) return;
    toast.success('That was your 10th Sprint. Ten focused blocks, banked.', { duration: 6000 });
    try { window.dispatchEvent(new CustomEvent('ultradia-milestone', { detail: { milestone: 10 } })); } catch { /* noop */ }
    tenthSprintSlot.dismiss();
    setTenthSprintPending(false);
  }, [tenthSprintSlot.active]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-dismiss the celebration after 5s, celebrations reward, never block.
  // Under the prompt queue the clock starts only once it is actually shown.
  useEffect(() => {
    if (!firstSprintSlot.active) return;
    const t = setTimeout(closeFirstSprintCelebration, 5000);
    return () => clearTimeout(t);
  }, [firstSprintSlot.active]); // eslint-disable-line react-hooks/exhaustive-deps

  const launchFirstRun = () => {
    try { sessionStorage.setItem('ultradia-first-run-launched', 'true'); } catch { /* noop */ }
    setFirstRunLaunched(true);
    setFirstRunFlowRequested(false);
    setActiveTab('Focus');
  };

  const isWalkthroughRoom = walkthroughRoom.step === 'live'
    || Boolean(walkthroughRoom.externalSession)
    || (typeof window !== 'undefined'
      && /^\/(coworking|join\/|rooms\/live)/.test(window.location.pathname));
  const walkthroughBlocked = isWalkthroughBlocked({ activeTask, isTimerRunning, isRoomSurface: isWalkthroughRoom });
  const showCoachWalkthrough = shouldShowCoachWalkthrough({
    role: walkthrough.record?.role,
    status: walkthrough.record?.status,
    eligible: walkthrough.record?.eligible,
    requested: coachWalkthroughRequested,
    dismissed: coachWalkthroughDismissed,
    blocked: walkthroughBlocked,
  }) && (
    coachWalkthroughRequested || (profileLoadComplete && Boolean(userProfile))
  );
  const coachWalkthroughSlot = usePromptSlot('walkthrough', showCoachWalkthrough);
  const showMemberWalkthrough = shouldShowMemberStartWalkthrough({
    ...walkthrough.record,
    dismissed: memberWalkthroughDismissed,
    profileReady: profileLoadComplete && Boolean(userProfile),
    activeTab,
    blocked: walkthroughBlocked,
    requiresCheckout: user?.requires_checkout,
    requested: false,
  });
  const workspaceSlug = String(workspace?.slug || workspace?.scope || '').toLowerCase();
  const onOneDayWorkspace = user?.oneday_cohort_member === true && (
    activeTab === 'OneDay Community'
    || initialTab === 'OneDay Community'
    || workspaceSlug === 'oneday'
    || window.location.hostname === 'oneday.upsprint.io'
  );
  const onSoberFoundersWorkspace = workspaceSlug === 'sober-founders'
    || activePartnerOrg?.slug === 'sober-founders'
    || window.location.hostname === 'soberfounders.upsprint.io';
  const partnerBrandedApp = Boolean(
    isFultonGraceWorkspace || activePartnerOrg?.branding_mode === 'white_label'
    || onOneDayWorkspace || onSoberFoundersWorkspace
    || (workspace?.logo_url && workspace?.name)
  );
  const dailyRoomTarget = isFultonGraceWorkspace
    ? 'fulton-grace'
    : onOneDayWorkspace
      ? 'oneday-lounge'
      : onSoberFoundersWorkspace
        ? 'sober-founders'
        : null;

  useEffect(() => {
    setCoachWalkthroughRequested(false);
    setCoachWalkthroughDismissed(false);
    setMemberWalkthroughDismissed(false);
    setWalkthroughMessage('');
  }, [user?.user_id || user?.id]);

  const closeInterruptionsForWalkthrough = () => {
    setShowSprintSettings(false);
    setShowShareStreak(false);
    setShowVoiceInput(false);
    setShowStrategicSession(false);
    setShowFirstSprintCelebration(false);
    setCommunityGuideRequested(false);
  };

  const replayWalkthrough = async () => {
    if (walkthroughBlocked) {
      setWalkthroughMessage('Finish your active Sprint or leave the Room before replaying the walkthrough.');
      return;
    }
    setWalkthroughMessage('');
    let current = walkthrough.record;
    if (!current || walkthrough.loadError) current = await walkthrough.refresh();
    if (!current) {
      setWalkthroughMessage('We could not check your walkthrough status. Try Replay walkthrough again.');
      return;
    }
    closeInterruptionsForWalkthrough();
    if (getWalkthroughAudience(current.role) === 'member') {
      setCoachWalkthroughRequested(false);
      setMemberWalkthroughDismissed(true);
      setFirstRunFlowRequested(true);
      return;
    }
    setFirstRunFlowRequested(false);
    if (getWalkthroughAudience(current.role) !== 'coach') {
      setWalkthroughMessage('Your account role could not be confirmed for this walkthrough.');
      return;
    }
    setCoachWalkthroughRequested(true);
    setCoachWalkthroughDismissed(false);
  };

  const saveWalkthroughChoice = (status) => {
    setWalkthroughMessage('');
    return walkthrough.saveStatus(status);
  };

  const skipFirstRunWalkthrough = () => {
    setFirstRunFlowRequested(false);
    void saveWalkthroughChoice('skipped');
  };

  useEffect(() => {
    if (!firstRunFlowRequested || (!activeTask && !isTimerRunning)) return;
    setFirstRunFlowRequested(false);
    void walkthrough.saveStatus('completed');
  }, [firstRunFlowRequested, activeTask, isTimerRunning, walkthrough.saveStatus]);

  const createFirstRunInviteRoom = async ({ title, duration, commitmentId }) => {
    if (isFultonGraceWorkspace) {
      openFultonGracePrivateRooms();
      return;
    }
    const token = localStorage.getItem('ultradia-token');
    const API_URL = process.env.REACT_APP_BACKEND_URL;
    const response = await fetch(`${API_URL}/api/scheduled-rooms/instant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ timed: true, duration_minutes: duration, task_name: title }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 402) {
        throw new Error('A paid plan or active trial is required to create an invitation Sprint.');
      }
      throw new Error(data.detail || 'We could not create the shared Sprint yet.');
    }
    if (!data.join_url) throw new Error('The shared Sprint was created without a usable invitation link.');
    try {
      localStorage.setItem('upsprint-room-commitment-intent', JSON.stringify({
        title, ...(commitmentId ? { commitmentId } : {}), ts: Date.now(),
      }));
    } catch { /* The room also retains its task_name if browser storage is unavailable. */ }
    try { sessionStorage.setItem('ultradia-first-run-launched', 'true'); } catch { /* noop */ }
    setFirstRunLaunched(true);
    setFirstRunFlowRequested(false);
    if (firstRunFlowRequested) await saveWalkthroughChoice('completed');
    window.location.assign(data.join_url);
  };

  const openSprintGuide = async (taskOrTitle = '', roomChoice = null) => {
    if (activeTask) {
      setActiveTab('Focus');
      return;
    }
    const title = typeof taskOrTitle === 'string'
      ? taskOrTitle
      : taskOrTitle && typeof taskOrTitle.title === 'string'
        ? taskOrTitle.title
        : '';
    // One-screen Today: returning members load the Commitment into Today's
    // timer instead of opening the launch guide. First-run members keep it.
    if (oneScreenToday && !roomChoice) {
      setActiveTab('Focus');
      requestTodayLoad(typeof taskOrTitle === 'object' && taskOrTitle ? taskOrTitle : title);
      return;
    }
    // Explicit Join/Create/Solo actions must honor the chosen path, rather
    // than silently returning to an intention field. The daily-plan primary
    // button still starts directly through Stage1Today.
    setSprintGuideInitialTask(title);
    setSprintGuideRoomChoice(['alone', 'invite', 'community'].includes(roomChoice) ? roomChoice : null);
    setFocusLaunchCommitmentId(
        (typeof taskOrTitle === 'object' && taskOrTitle?.id)
          || commitments.find((commitment) => !commitment.completed && commitment.title === title)?.id
          || null
    );
    closeInterruptionsForWalkthrough();
    // Stage 1 activation is the onboarding. Never put a profile or walkthrough
    // gate between a new member and the first 75-minute Sprint.
    setFirstRunFlowRequested(false);
    setSprintGuideRequested(true);
  };

  // The compatibility `.theme-app-warm` scope now carries Mist + Coral across
  // the complete light member app and is mirrored to root-level floaters/toasts.
  useEffect(() => {
    let intent;
    try {
      intent = JSON.parse(sessionStorage.getItem('upsprint-coaching-sprint-intent') || 'null');
    } catch {
      sessionStorage.removeItem('upsprint-coaching-sprint-intent');
      return;
    }
    if (!intent) return;
    if (!Number.isFinite(intent.ts) || Date.now() - intent.ts > 10 * 60 * 1000) {
      sessionStorage.removeItem('upsprint-coaching-sprint-intent');
      return;
    }
    // Resolve the ID against this signed-in member's real Commitment list.
    // Never recreate an action by title or restart an already-running Sprint.
    const target = commitments.find(c => c.id === intent.commitmentId && !c.completed);
    if (!target) return;
    sessionStorage.removeItem('upsprint-coaching-sprint-intent');
    setActiveTab('Focus');
    if (!activeTask) openSprintGuide(target);
  }, [commitments, user?.user_id, activeTask]);

  const bgColor = 'bg-[var(--canvas)]';
  const cardBg = 'bg-[var(--surface)]';
  const textColor = 'text-[var(--ink)]';
  const textMuted = 'text-[var(--ink-2)]';
  const borderColor = 'border-[var(--line)]';

  // One-screen Today Phase 3: Progress, Rooms and the docked Room all live on
  // Today, driven by ?panel= and ?room= so Back and refresh work.
  const timerFirstToday = ["Home", "Focus", "OneDay Community"].includes(activeTab);
  const onToday = oneScreenToday && timerFirstToday;
  const progressAllowed = canAccessAuthenticatedTab(user, "Dashboard");
  useEffect(() => {
    const open = (event) => {
      const url = new URL(window.location.href);
      url.searchParams.set("results_period", event.detail?.period === "today" ? "today" : "week");
      if (todayRouting.current.on) {
        url.searchParams.set("panel", "progress");
        url.searchParams.delete("sheet");
        setActiveTabState("Focus");
      } else {
        setActiveTab("Dashboard");
      }
      navigate(`${url.pathname}${url.search}`, { state: { todayOverlay: true } });
    };
    window.addEventListener("upsprint-open-personal-results", open);
    return () => window.removeEventListener("upsprint-open-personal-results", open);
  }, [setActiveTab, navigate]);
  const todayPageProps = onToday ? {
    progressRow: null,
    progressPanel: progressAllowed && todayOverlay.panel === "progress" ? (
      <InPlacePanel id="progress" title="Progress" onClose={todayOverlay.closePanel}>
        <DashboardPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} embedded />
      </InPlacePanel>
    ) : todayOverlay.panel === "rooms" ? (
      // "More rooms": the member's full Rooms list, open and scheduled.
      <InPlacePanel id="rooms" title="Rooms" onClose={todayOverlay.closePanel}>
        <Suspense fallback={<div role="status" className="h-32 rounded-2xl bg-[var(--paper)]">Loading…</div>}>
          {canAccessAuthenticatedTab(user, "Sprint Rooms")
            ? <CoworkingPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} embedded />
            : <ProFeatureGate user={user} feature="Sprint Rooms" onReturn={todayOverlay.closePanel} />}
        </Suspense>
      </InPlacePanel>
    ) : null,
    roomsExpanded: todayOverlay.panel === "rooms",
    onToggleRooms: () => todayOverlay.togglePanel("rooms"),
    dockRoomKey: todayOverlay.room,
    onDockRoomChange: todayOverlay.setRoom,
  } : {};

  // Schedule, Plans and Projects open as sheets over Today. Links inside them
  // swap the sheet or open a Today panel instead of leaving Today.
  const sheetSetActiveTab = (tab) => {
    const target = todayTargetForTab(tab);
    setActiveTabState(target ? "Focus" : tab);
    if (!target) { todayOverlay.closeSheet(); return; }
    todayOverlay.show({ panel: target.panel || null, sheet: target.sheet || null });
  };
  const sheetPage = (tab, label, element) => (canAccessAuthenticatedTab(user, tab)
    ? element
    : <ProFeatureGate user={user} feature={label} onReturn={todayOverlay.closeSheet} />);
  const todayPageSheets = oneScreenToday && ["schedule", "plans", "projects"].includes(todayOverlay.sheet) ? {
    schedule: todayOverlay.sheet === "schedule" && sheetPage("Schedule", "shared room scheduling", <CoworkCalendar setActiveTab={sheetSetActiveTab} />),
    plans: todayOverlay.sheet === "plans" && sheetPage(ADVANCED_DESTINATION_BY_KEY.plans.tab, "Plans", <PlansPage isDarkMode={isDarkMode} user={user} setActiveTab={sheetSetActiveTab} sprintPlansEnabled={sprintPlansEnabled} operatingPlansEnabled={operatingPlansEnabled} embedded />),
    projects: todayOverlay.sheet === "projects" && sheetPage(ADVANCED_DESTINATION_BY_KEY.projects.tab, "Projects", <ProjectsPage projects={projects} onApplied={refreshCommitmentsAfterProjectApply} setActiveTab={sheetSetActiveTab} />),
  } : {};

  const renderPage = () => {
    if (requiresWorkspaceSubscription(user, activeTab)) {
      return <Navigate to="/pick-plan" replace />;
    }
    let page;
    switch (activeTab) {
      case "Dashboard":
        page = <DashboardPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} />;
        break;
      case "Home":
      case "Focus":
      case "OneDay Community":
        page = <FocusPage commitments={commitments} setCommitments={setCommitments} isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} peopleEnabled={peopleEnabled} projects={projects} onProjectChange={updateProject} launchCommitmentId={focusLaunchCommitmentId} onRequestSprintLaunch={openSprintGuide} workspace={workspace || (onOneDayWorkspace ? { scope: 'oneday' } : null)} isFultonGraceMember={isFultonGraceWorkspace} workspaceColor={activePartnerOrg ? activePartnerColor : isFultonGraceWorkspace ? brand.accentColor : null} dailyFlowAllowed={dailyEntryAllowed} dailyRoomTarget={dailyRoomTarget} outreachNotesOpen={outreachNotesOpen} onOpenOutreachNotes={() => setOutreachNotesOpen(true)} onCloseOutreachNotes={() => setOutreachNotesOpen(false)} {...todayPageProps} />;
        break;
      case "The Daily Plan":
        page = <TimerPage isDarkMode={isDarkMode} onStartSprint={openSprintGuide} />;
        break;
      case "Commitments":
        page = <CommitmentsPage commitments={commitments} setCommitments={setCommitments} isDarkMode={isDarkMode} setActiveTab={setActiveTab} peopleEnabled={peopleEnabled} user={user} userProfile={userProfile} projects={projects} onProjectChange={updateProject} />;
        break;
      case ADVANCED_DESTINATION_BY_KEY.coach.tab:
        page = <CoachPage onStartSprint={openSprintGuide} />;
        break;
      case "Settings":
        page = <NotificationSettings key="preferences" isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} />;
        break;
      case "Integrations":
        page = <NotificationSettings key="integrations" isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} initialSection="connected-apps-section" />;
        break;
      case "Profile":
        page = <UserProfilePage isDarkMode={isDarkMode} user={user} />;
        break;
      case "Invite":
        page = <InviteFriendsPage isDarkMode={isDarkMode} />;
        break;
      case "Billing":
        page = <BillingPage />;
        break;
      case "Reports":
        page = <MeetingReportsPanel user={user} isDarkMode={isDarkMode} />;
        break;
      case "Messages":
        page = <MemberMessages user={user} isDarkMode={isDarkMode} />;
        break;
      case "Sprint Rooms":
        page = <CoworkingPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} />;
        break;
      case "Circle":
        page = <CircleLayer />;
        break;
      case "Schedule":
        page = <CoworkCalendar setActiveTab={setActiveTab} />;
        break;
      case "Sprint Plans":
        page = <SprintPlansPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} />;
        break;
      case ADVANCED_DESTINATION_BY_KEY.plans.tab:
        page = <PlansPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} sprintPlansEnabled={sprintPlansEnabled} operatingPlansEnabled={operatingPlansEnabled} />;
        break;
      case ADVANCED_DESTINATION_BY_KEY.projects.tab:
        page = <ProjectsPage projects={projects} onApplied={refreshCommitmentsAfterProjectApply} setActiveTab={setActiveTab} />;
        break;
      case "Planning":
        page = (
          <PlanningPage
            isDarkMode={isDarkMode}
            user={user}
            setActiveTab={setActiveTab}
            onProjectApplied={refreshCommitmentsAfterProjectApply}
            sprintPlansEnabled={sprintPlansEnabled}
            operatingPlansEnabled={operatingPlansEnabled}
          />
        );
        break;
      case "People":
        page = <PeoplePage user={user} />;
        break;
      case "Experiences":
        page = <ExperiencesPage user={user} onNavigate={setActiveTab} />;
        break;
      case "My Plan":
        page = <PlansPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} sprintPlansEnabled={sprintPlansEnabled} operatingPlansEnabled={operatingPlansEnabled} defaultMode="operating" />;
        break;
      default:
        page = <FocusPage commitments={commitments} setCommitments={setCommitments} isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} peopleEnabled={peopleEnabled} projects={projects} onProjectChange={updateProject} isFultonGraceMember={isFultonGraceWorkspace} dailyFlowAllowed={dailyEntryAllowed} dailyRoomTarget={dailyRoomTarget} />;
    }
    if (!canAccessAuthenticatedTab(user, activeTab)) {
      const featureLabels = {
        Dashboard: 'Progress and Results',
        'Sprint Rooms': 'Sprint Rooms',
        Schedule: 'shared room scheduling',
        Coach: 'the AI Coach',
        Reports: 'Results and reports',
        Experiences: 'guided experiences',
        People: 'People and relationship tools',
        Planning: 'advanced planning',
        'My Plan': 'My Plan',
        'Sprint Plans': 'Sprint plans',
        Projects: 'Projects',
      };
      // An active local Sprint always wins over navigation/upgrade UI. Keep its
      // timer and recovery controls mounted until it naturally completes.
      page = activeTask
        ? <FocusPage commitments={commitments} setCommitments={setCommitments} isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} peopleEnabled={peopleEnabled} projects={projects} onProjectChange={updateProject} launchCommitmentId={focusLaunchCommitmentId} onRequestSprintLaunch={openSprintGuide} workspace={workspace} isFultonGraceMember={isFultonGraceWorkspace} dailyFlowAllowed={dailyEntryAllowed} dailyRoomTarget={dailyRoomTarget} />
        : <ProFeatureGate
          user={user}
          feature={featureLabels[activeTab] || activeTab}
          onReturn={() => setActiveTab('Focus')}
        />;
    }
    return (
      <Suspense
        fallback={
          <div className={`min-h-[60vh] flex items-center justify-center ${bgColor}`} data-testid="page-loading">
            <div className="w-8 h-8 border-2 border-app-action border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        {/* Sub-pages (reached from the kebab, not the top nav) get a small
            breadcrumb, "Today › Preferences", so there are no dead ends.
            Top-nav pages keep the lighter "Back to Today" affordance. */}
        {activeTab !== 'Focus' && activeTab !== 'Home' && (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 -mb-2">
            {SUB_PAGE_LABELS[activeTab] ? (
              <nav
                aria-label="Breadcrumb"
                data-testid="breadcrumb"
                className="flex items-center gap-1.5 text-sm font-medium"
              >
                <button
                  onClick={() => setActiveTab('Focus')}
                  data-testid="back-to-focus-btn"
                  className={isDarkMode ? 'text-neutral-300 hover:text-white' : 'text-app-action hover:underline underline-offset-4'}
                >
                  Today
                </button>
                <span className={isDarkMode ? 'text-neutral-600' : 'text-[var(--text-light)]'}>›</span>
                <span className={isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}>
                  {SUB_PAGE_LABELS[activeTab]}
                </span>
              </nav>
            ) : (
              <button
                onClick={() => setActiveTab('Focus')}
                data-testid="back-to-focus-btn"
                className={`inline-flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-lg transition-colors ${
                  isDarkMode
                    ? 'text-neutral-300 hover:bg-neutral-800 hover:text-white'
                    : 'text-app-action hover:bg-[var(--section-tint)] hover:text-[var(--ink)]'
                }`}
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                </svg>
                Back to Today
              </button>
            )}
          </div>
        )}
        {workspace && (activeTab === 'Focus' || activeTab === 'Home') && (
          <header
            className="mx-auto mb-6 max-w-[640px] rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6"
            data-testid="workspace-header"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                {workspace.logo_url && <img src={workspace.logo_url} alt={`${workspace.name} logo`} className="mb-3 h-auto max-h-20 w-auto max-w-64 rounded-lg" />}
                <h1 className="truncate font-display text-[28px] font-semibold leading-[34px] text-[var(--ink)]" data-testid="workspace-name">
                  {workspace.name}
                </h1>
              </div>
              <nav aria-label="Workspace links" className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                <a
                  href={workspace.progressHref || '#shared-progress'}
                  onClick={() => {
                    const details = document.getElementById('group-workspace-progress-details');
                    if (details) details.open = true;
                  }}
                  className="rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2.5 text-[var(--ink)] transition hover:bg-[var(--bg-primary)]"
                  data-testid="workspace-progress-link"
                >
                  Group progress
                </a>
                <Link to={workspace.spacesHref || '/group-spaces'} className="rounded-full px-3 py-2.5 text-app-action transition hover:bg-[var(--surface)]" data-testid="workspace-all-spaces-link">All spaces</Link>
              </nav>
            </div>
          </header>
        )}
        {page}
        {onOneDayWorkspace && ['Focus', 'Home', 'OneDay Community'].includes(activeTab) && <div className="mx-auto max-w-[640px]"><OneDayCommunityPage user={user} onOpenRooms={() => setActiveTab('Sprint Rooms')} /></div>}
        {workspace && (activeTab === 'Focus' || activeTab === 'Home') && <div className="mx-auto max-w-[640px]">{workspaceContent}</div>}
      </Suspense>
    );
  };

  const isFirstRunEligible = Boolean(
    shouldLaunchMemberFirstRun({
      ...walkthrough.record,
      requiresCheckout: user?.requires_checkout,
      requested: firstRunFlowRequested,
    })
  );

  const isFirstRunMember = Boolean(
    shouldShowMemberWalkthrough({
      requested: firstRunFlowRequested,
      role: walkthrough.record?.role,
      blocked: walkthroughBlocked,
    })
  );
  const canShowSignInStep = Boolean(
    profileLoadComplete && userProfile && dndPreferenceResolved &&
    !isDoNotDisturb && !isTimerRunning && !activeTask &&
    !isFirstRunEligible &&
    !firstRunFlowRequested && !sprintGuideRequested &&
    !showCoachWalkthrough &&
    !showMemberWalkthrough &&
    !showSprintSettings && !showStrategicSession &&
    !showShareStreak && !communityGuideRequested && !showVoiceInput &&
    !showFirstSprintCelebration
  );
  // One-screen Today shows these as cards on Today, one at a time, instead.
  const showPriceInterest = !oneScreenToday && priceInterestStatus === 'eligible' && canShowSignInStep;
  const showSmsOnboarding = !oneScreenToday && smsOnboardingPrompt?.eligible && canShowSignInStep &&
    (priceInterestStatus === 'done' || priceInterestStatus === 'unavailable');
  const todayCardsReady = Boolean(oneScreenToday && profileLoadComplete && userProfile && dndPreferenceResolved);
  const dailyEntryAllowed = !showMemberWalkthrough && !showCoachWalkthrough
    && !sprintGuideRequested && !firstRunFlowRequested && !walkthroughBlocked
    && !showSprintSettings && !showStrategicSession && !showShareStreak
    && !communityGuideRequested && !showVoiceInput && !showFirstSprintCelebration
    && priceInterestStatus !== 'checking' && !showPriceInterest && !showSmsOnboarding;

  // A separate, optional screen after the existing first-login question.
  // Never stack it over a walkthrough, a room launch, or a running Sprint.
  if (showSmsOnboarding) {
    return (
      <div className="relative min-h-[100dvh]" data-signed-in-app="">
        <Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}>
          <SmsOnboardingStep config={smsOnboardingPrompt} apiUrl={API_URL} onContinue={finishSmsOnboarding} />
        </Suspense>
        {partnerBrandedApp && <div className="flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-2"><PoweredByUpSprint /></div>}
      </div>
    );
  }

  // First-run gate: a brand-new user (0 completed sprints, not a team invite)
  // lands in the two-screen first-run flow only after choosing "Start a
  // sprint" from Today. All hooks above have run, so this
  // early return is hook-safe.
  if (
    isFirstRunMember && !oneScreenToday
  ) {
    return (
      <div className="relative min-h-screen" data-signed-in-app="">
        <Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}>
      <FirstRunFlow
            partnerOrg={activePartnerOrg}
            showPoweredBy={partnerBrandedApp}
            initialRoomChoice={sprintGuideRoomChoice}
            user={user}
            commitments={commitments}
            initialCommitmentId={focusLaunchCommitmentId}
            onCancel={skipFirstRunWalkthrough}
            onSkip={skipFirstRunWalkthrough}
            initialTaskName={
              commitments.find(
                (commitment) => String(commitment.id) === String(focusLaunchCommitmentId)
              )?.title || sprintGuideInitialTask || ''
            }
            onLaunch={() => {
              void saveWalkthroughChoice('completed');
              launchFirstRun();
            }}
            onCreateInviteRoom={createFirstRunInviteRoom}
            onJoinRoom={async (roomKey) => {
              await saveWalkthroughChoice('completed');
              try { sessionStorage.setItem('ultradia-first-run-launched', 'true'); } catch { /* noop */ }
              setFirstRunLaunched(true);
              setFirstRunFlowRequested(false);
              if (roomKey) {
                // Deep-link straight into the offered live room (same URL shape
                // as the share link built in SprintRoomContext).
                window.location.assign(`/coworking?room=${encodeURIComponent(roomKey)}`);
              } else {
                setActiveTab('Sprint Rooms');
              }
            }}
          />
        </Suspense>
      </div>
    );
  }

  if (sprintGuideRequested) {
    return (
      <div className="relative min-h-screen" data-signed-in-app="">
        <Suspense fallback={<div className="min-h-screen bg-[var(--bg-primary)]" />}>
          <SprintLaunchGuide
            partnerOrg={activePartnerOrg}
            showPoweredBy={partnerBrandedApp}
            initialRoomChoice={sprintGuideRoomChoice}
            onStartSolo={(details) => startDailySolo({
              ...details, userId: String(user?.user_id || user?.id || ''),
              scope: workspace?.scope === 'oneday' || workspace?.slug === 'oneday'
                ? 'oneday' : workspace?.scope || workspace?.space_id || workspace?.organization_id || 'public',
            })}
            userId={user?.id}
            initialTaskName={sprintGuideInitialTask}
            initialCommitmentId={focusLaunchCommitmentId}
            commitments={commitments}
            onCancel={() => {
              setSprintGuideRequested(false);
              setSprintGuideInitialTask('');
            }}
            onLaunch={() => {
              setSprintGuideRequested(false);
              setSprintGuideInitialTask('');
              setActiveTab('Focus');
            }}
            onCreateInviteRoom={createFirstRunInviteRoom}
            onJoinRoom={(roomKey) => {
              setSprintGuideRequested(false);
              setSprintGuideInitialTask('');
              if (roomKey) {
                window.location.assign(`/coworking?room=${encodeURIComponent(roomKey)}`);
              } else {
                setActiveTab('Sprint Rooms');
              }
            }}
          />
        </Suspense>
      </div>
    );
  }

  const dndNotice = isDoNotDisturb && (
    <div className="bg-[var(--warning-wash)] px-6 py-2 text-center text-sm font-medium text-[var(--warning)]" data-testid="dnd-banner">
      <span className="flex items-center justify-center gap-2">
        <BellOff size={16} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
        Do Not Disturb on, popups, toasts &amp; SMS/email reminders paused (errors still show)
      </span>
    </div>
  );

  return (
    <SiteBrandProvider brand={activePartnerBrand}>
    <FocusModeGuard
      focusModeEnabled={focusModeEnabled}
      activeTab={activeTab}
      setActiveTab={setActiveTab}
    >
    <Suspense fallback={<div className="min-h-screen bg-[var(--surface)]" />}>
    <div
      className={`min-h-screen ${bgColor} pb-20 md:pb-0 ${appWarm ? 'theme-app-warm' : 'theme-app-dark'}`}
      data-active-surface={activeTab === 'OneDay Community' ? 'oneday' : 'upsprint'}
      data-partner-brand={activePartnerOrg ? "brokerage" : undefined}
      data-signed-in-app=""
      style={partnerBrandStyle}
    >
      {!timerFirstToday && shouldShowTrialPrompts(activePartnerOrg) && <TrialBanner user={user} />}
      <Header 
        onOpenOutreachNotes={() => { setActiveTab('Focus'); setOutreachNotesOpen(true); }}
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        isDarkMode={isDarkMode}
        setIsDarkMode={setIsDarkMode}
        isDoNotDisturb={isDoNotDisturb}
        setIsDoNotDisturb={handleSetDoNotDisturb}
        user={user}
        activePartnerOrg={activePartnerOrg}
        activeWorkspace={workspace}
        fultonGraceMembershipRole={fultonGraceMembershipRole}
        onLogout={onLogout}
        onOpenVoiceInput={() => {
          if (!isPro) {
            toast.error('Voice-to-Commitment capture is part of Pro.', {
              action: { label: 'Explore Pro', onClick: () => {
                trackUpgradeIntent({ feature_key: 'other', surface: 'feature_gate' });
                window.location.assign('/pick-plan');
              } },
            });
            return;
          }
          setShowVoiceInput(true);
        }}
        onOpenSprintSettings={() => setShowSprintSettings(true)}
        onStartSprint={openSprintGuide}
        onReplayWalkthrough={replayWalkthrough}
        walkthroughMessage={walkthroughMessage}
        walkthroughSaveError={walkthrough.saveError}
        onRetryWalkthroughSave={() => {
          if (walkthrough.saveError) void saveWalkthroughChoice(walkthrough.saveError);
        }}
        onOpenCommunityGuide={() => setCommunityGuideRequested(true)}
        onOpenFeedback={user ? () => setFeedbackOpen(true) : undefined}
        focusModeEnabled={focusModeEnabled}
        setFocusModeEnabled={setFocusModeEnabled}
        onOpenShareStreak={() => setShowShareStreak(true)}
        demoMode={demoMode}
        sprintPlansEnabled={sprintPlansEnabled}
        peopleEnabled={peopleEnabled}
        experiencesEnabled={experiencesEnabled}
        operatingPlansEnabled={operatingPlansEnabled}
        isPro={isPro}
        oneScreen={oneScreenToday}
        wideToday={onToday}
        timerFirst={timerFirstToday}
        todayControlsTarget={todayControlsTarget}
        leader={Boolean(leadership)}
        onOpenSheet={todayOverlay.openSheet}
        onOpenPanel={todayOverlay.openPanel}
        onOpenOutreachNotes={() => { setActiveTab('Focus'); setOutreachNotesOpen(true); }}
      />
      {/* Daily Sprint choice prompt for non-Today tabs (Today renders its own
          picker). Sits under the nav so the shell has a single top band. */}
      {!['Focus', 'Home', 'OneDay Community'].includes(activeTab) && (
        <div className="px-4">
          <DailySprintPicker user={user} isToday={false} />
        </div>
      )}
      {communityGuideRequested && (
        <CommunitySprintGuide
          onClose={() => setCommunityGuideRequested(false)}
          onOpenCommunity={() => {
            setCommunityGuideRequested(false);
            setActiveTab('Sprint Rooms');
          }}
        />
      )}
      
      {/* Share Streak Card Modal */}
      <ShareStreakCard
        isDarkMode={isDarkMode}
        user={user}
        stats={{
          streak: userProfile?.current_streak || 0,
          sprints: userProfile?.total_sprints_completed || 0,
          focusHours: Math.round((userProfile?.total_sprints_completed || 0) * 1.25), // ~75 min per sprint
          completionRate: userProfile?.completion_rate || 0
        }}
        isOpen={showShareStreak}
        onClose={() => setShowShareStreak(false)}
      />
      
      {/* Voice to Commitment Modal */}
      <VoiceToCommitment 
        isDarkMode={isDarkMode}
        isOpen={showVoiceInput}
        onClose={() => setShowVoiceInput(false)}
        onTasksCreated={(tasks) => {
          // Refresh commitments
          const fetchCommitments = async () => {
            const token = localStorage.getItem('ultradia-token');
            if (token) {
              const res = await fetch(`${API_URL}/api/commitments`, {
                headers: { 'Authorization': `Bearer ${token}` }
              });
              if (res.ok) {
                const data = await res.json();
                setCommitments(data);
              }
            }
          };
          fetchCommitments();
        }}
      />

      {/* First-run activation is handled by the FirstRunFlow gate above. */}

      {/* Sprint Settings Modal */}
      <SprintSettings
        isDarkMode={isDarkMode}
        isPro={isPro}
        user={user}
        isOpen={showSprintSettings}
        onClose={() => setShowSprintSettings(false)}
        onSave={(settings) => {
          // Handle both old format (just durations) and new format ({ sprintDurations, breakDuration })
          const durations = settings.sprintDurations || settings;
          setSprintDurations(durations);
          // Refresh the timer context with new default duration
          if (window._refreshDurationFromSettings) {
            window._refreshDurationFromSettings();
          }
        }}
      />

      {showPriceInterest && (
        <Suspense fallback={null}>
          <FocusPriceInterestPrompt
            onAnswer={recordPriceInterest}
            onDismiss={() => {
              setPriceInterestStatus('done');
              void recordPriceInterest('not_now').catch(() => {});
            }}
          />
        </Suspense>
      )}

      {/* Global Feedback panel, opened from the account (More) menu. */}
      {user && (
        <FeedbackWidget user={user} open={feedbackOpen} onOpenChange={setFeedbackOpen} hideTrigger />
      )}
      
      {/* Do Not Disturb Banner */}
      {!timerFirstToday && dndNotice}

      {/* First-sprint celebration, non-blocking, self-dismissing overlay.
          Replaces the old page-blocking "You are now an Ultradian!" modal.
          Celebrations reward; they never block. */}
      {firstSprintSlot.active && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4 cursor-pointer"
          data-testid="first-sprint-celebration"
          onClick={closeFirstSprintCelebration}
        >
          <PopupCloseButton onClose={closeFirstSprintCelebration} label="Close first Sprint celebration" className="text-white hover:bg-white/10" />
          <div className="text-center">
            <img src={activePartnerBrand.logo} alt={`${activePartnerBrand.displayName} logo`} className="mx-auto mb-6 h-12 max-w-64 object-contain" />
            <h2 className="text-3xl sm:text-4xl font-bold text-white mb-3">
              Your first sprint. You're now an Ultradian.
            </h2>
            <p className="text-white/70 mb-8">The dashboard is yours, your day, and your rhythm.</p>
            <button
              onClick={closeFirstSprintCelebration}
              className="px-8 py-3 rounded-full font-semibold text-[var(--app-on-action)] bg-app-action hover:bg-[var(--app-action-hover)] transition-colors"
            >
              Continue
            </button>
          </div>
        </div>
      )}
      
      <main className={`member-column mx-auto w-full max-w-[640px] ${onToday ? 'lg:max-w-[1120px]' : ''} px-6 py-4 sm:px-8 sm:py-8 overflow-x-hidden`}>
        {timerFirstToday && <>
          {renderPage()}
          <div ref={setTodayControlsTarget} data-testid="today-utilities"
            className="relative mt-5 flex min-w-0 flex-wrap items-center gap-2 empty:hidden" />
          {shouldShowTrialPrompts(activePartnerOrg) && <TrialBanner user={user} />}
          {dndNotice}
        </>}
        {coachWalkthroughSlot.active && (
          <CoachWalkthroughCallout
            step="entry"
            onSkip={() => {
              coachWalkthroughSlot.dismiss();
              setCoachWalkthroughRequested(false);
              setCoachWalkthroughDismissed(true);
              void saveWalkthroughChoice('skipped');
            }}
            onContinue={() => {
              coachWalkthroughSlot.dismiss();
              setCoachWalkthroughRequested(false);
              navigate('/group-spaces?walkthrough=spaces');
            }}
          />
        )}
        {activeTab !== "Home" && activeTab !== "Focus" && activeTab !== "OneDay Community" && (
          !showCoachWalkthrough && <div className="mb-4 sm:mb-6">
            <OnboardingChecklist />
          </div>
        )}
        {oneScreenToday && (activeTab === "Home" || activeTab === "Focus") && (
          <TodayPromptCards
            ready={todayCardsReady}
            firstRunWanted={shouldLaunchMemberFirstRun({ ...walkthrough.record, requiresCheckout: user?.requires_checkout, requested: true })}
            onFirstRunDismiss={() => { void saveWalkthroughChoice('skipped'); }}
            priceWanted={priceInterestStatus === 'eligible'}
            onPriceAnswer={recordPriceInterest}
            onPriceDismiss={() => {
              setPriceInterestStatus('done');
              void recordPriceInterest('not_now').catch(() => {});
            }}
            smsConfig={priceInterestStatus !== 'checking' && smsOnboardingPrompt?.eligible ? smsOnboardingPrompt : null}
            apiUrl={API_URL}
            onSmsDone={finishSmsOnboarding}
          />
        )}
        {onToday && leadership && (
          <TeamToday leadership={leadership} user={user} expanded={todayOverlay.panel === "team"} onToggle={() => todayOverlay.togglePanel("team")} />
        )}
        {onToday && (
          <CircleStrip expanded={todayOverlay.panel === "circle"} onToggle={() => todayOverlay.togglePanel("circle")} isPro={isPro} />
        )}
        {!timerFirstToday && renderPage()}
        {oneScreenToday && (
          <TodaySheets sheet={todayOverlay.sheet} onClose={todayOverlay.closeSheet} user={user} isDarkMode={isDarkMode} setIsDarkMode={setIsDarkMode} pageSheets={todayPageSheets} brandStyle={partnerBrandStyle} />
        )}
        
        {/* Weekly Progress Sprint modal */}
        <WeeklyStrategicSession
          isOpen={showStrategicSession}
          onClose={() => setShowStrategicSession(false)}
          commitments={commitments}
          setCommitments={setCommitments}
          isDarkMode={isDarkMode}
        />
        <p className="mt-10 flex justify-center pb-2" data-testid="app-footer-attribution">
          <PoweredByUpSprint testId="app-footer-powered-by" />
        </p>
      </main>
    </div>
    </Suspense>
    </FocusModeGuard>
    </SiteBrandProvider>
  );
}

export default Dashboard;
