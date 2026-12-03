import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authFetch } from '@/lib/queryClient';
import { Calendar } from '../ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { format } from 'date-fns';
import { EnhancedButton } from '../ui/enhanced-button';
import { DollarSign, Lightbulb, Users, ClipboardList, BookOpen, Moon } from 'lucide-react';
import { ALPHA_FEATURES, SPRINT_SCHEDULE, TASK_CATEGORIES, CATEGORY_ICON_NAMES, CATEGORY_QUESTIONS } from './sprintConstants';
import {
  formatCommitmentAllowance,
  formatCommitmentReset,
  getCommitmentResetAt,
  getCommitmentTimezone,
  hasProAccess,
} from '@/lib/planAccess';
import { Link } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import ProFeatureGate from '@/components/ProFeatureGate';
import { PRO_PRICING_COPY, PRO_RETURN_LABEL, PRO_UPGRADE_CTA } from '@/lib/upgradeCopy';
import { trackUpgradeIntent } from '@/lib/upgradeIntentAnalytics';

// Monochrome semantic line icon for a category, the design system bans
// emoji as category icons; these render in the accent color everywhere.
const CATEGORY_ICON_COMPONENTS = {
  DollarSign, Lightbulb, Users, ClipboardList, BookOpen, Moon,
};
export const CategoryIcon = ({ categoryId, className = 'w-5 h-5' }) => {
  const Icon = CATEGORY_ICON_COMPONENTS[CATEGORY_ICON_NAMES[categoryId]] || ClipboardList;
  return <Icon className={`${className} text-app-action shrink-0`} strokeWidth={1.8} aria-hidden="true" />;
};

const CATEGORY_TIP_KEY = 'ultradia-category-map-tip-seen';

/* Add Commitment modal, extracted verbatim from FocusPage (Phase 3 decomposition).
 * Pure presentational; all state and handlers are passed in as props so behavior
 * is identical to the previous inline block. */
const AddCommitmentModal = ({
  showAddCommitment, setShowAddCommitment,
  cardBg, textPrimary, textSecondary, borderColor, isDarkMode,
  newCommitment, setNewCommitment,
  classifyTaskWithAI, aiLoading, aiError,
  showAiSuggestion, setShowAiSuggestion, aiClassification, applyAiSuggestion,
  handleAddCommitment, addingCommitment,
  // People contact picker, optional (feature-gated):
  peopleEnabled = false,
  uid = 'me',
  selectedContactIds = [],
  onContactIdsChange,
  user,
  allowance,
  allowanceLoading = false,
  allowanceError,
  creationError,
  onDismissCreationError,
  onReturnFocus,
  savedTimezone,
}) => {
  const dialogOpener = React.useRef(null);
  // First-time tooltip: explain the category → sprint mapping once.
  const [showCategoryTip, setShowCategoryTip] = React.useState(() => {
    try { return !localStorage.getItem(CATEGORY_TIP_KEY); } catch { return false; }
  });
  const dismissCategoryTip = () => {
    try { localStorage.setItem(CATEGORY_TIP_KEY, 'true'); } catch { /* noop */ }
    setShowCategoryTip(false);
  };
  const activeQuestion = CATEGORY_QUESTIONS[newCommitment.category];
  const isPro = hasProAccess(user);
  const returnToFocus = () => {
    setShowAddCommitment(false);
    onReturnFocus?.();
  };
  const allowanceLabel = formatCommitmentAllowance(allowance, isPro);
  const allowanceResetAt = getCommitmentResetAt(allowance, allowanceError);
  const resetTimezone = getCommitmentTimezone(
    allowance,
    allowanceError,
    savedTimezone || user?.timezone || user?.time_zone || user?.saved_timezone,
  );
  const allowanceResetLabel = formatCommitmentReset(allowanceResetAt, resetTimezone);
  const creationResetLabel = formatCommitmentReset(
    getCommitmentResetAt(allowance, creationError),
    getCommitmentTimezone(
      allowance,
      creationError,
      savedTimezone || user?.timezone || user?.time_zone || user?.saved_timezone,
    ),
  );
  const allowanceExhausted = !isPro && (
    allowance?.remaining === 0
    || creationError?.remaining === 0
    || creationError?.detail?.remaining === 0
    || creationError?.code === 'commitment_daily_limit'
  );

  // Projects (grouping layer), shared cache key with the Commitments tab filter.
  const queryClient = useQueryClient();
  const { data: projectsData } = useQuery({
    queryKey: ['projects', uid],
    queryFn: () => authFetch('/api/projects'),
    enabled: isPro && !!showAddCommitment && !!uid && uid !== 'me',
    staleTime: 60_000,
  });
  const [creatingProject, setCreatingProject] = React.useState(false);
  const createProject = async () => {
    const name = window.prompt('Name the new project:');
    if (!name || !name.trim()) return;
    setCreatingProject(true);
    try {
      const res = await authFetch('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim() }),
      });
      if (res?.project?.project_id) {
        setNewCommitment({ ...newCommitment, projectId: res.project.project_id });
      }
      queryClient.invalidateQueries({ queryKey: ['projects', uid] });
    } catch (e) {
      // authFetch surfaces errors via toast in its own layer; stay quiet here
    } finally {
      setCreatingProject(false);
    }
  };

  // ContactPicker local state, reset when modal unmounts.
  const [contactSearch, setContactSearch] = React.useState('');
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const pickerRef = React.useRef(null);

  // Contacts list from cache (shared with PeoplePage via the same key).
  const { data: contactsData } = useQuery({
    queryKey: ['people-contacts', uid],
    queryFn: () => authFetch('/api/people/contacts'),
    enabled: isPro && !!peopleEnabled && !!uid,
    staleTime: 5 * 60 * 1000,
  });
  const allContacts = contactsData?.contacts || [];

  // Client-side filter: search by name or email (case-insensitive).
  const lowerQ = contactSearch.toLowerCase();
  const filteredContacts = lowerQ
    ? allContacts
        .filter(
          (c) =>
            !selectedContactIds.includes(c.id) &&
            ((c.name || '').toLowerCase().includes(lowerQ) ||
              (c.email || '').toLowerCase().includes(lowerQ))
        )
        .slice(0, 6)
    : allContacts.filter((c) => !selectedContactIds.includes(c.id)).slice(0, 6);

  const addContact = (c) => {
    if (onContactIdsChange) onContactIdsChange([...selectedContactIds, c.id]);
    setContactSearch('');
    setPickerOpen(false);
  };
  const removeContact = (id) => {
    if (onContactIdsChange) onContactIdsChange(selectedContactIds.filter((x) => x !== id));
  };

  // Close dropdown when clicking outside.
  React.useEffect(() => {
    if (!pickerOpen) return;
    const handler = (e) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [pickerOpen]);
  return (
      <Dialog.Root open={showAddCommitment} onOpenChange={(open) => { if (!open) setShowAddCommitment(false); }}>
      <AnimatePresence>
        {showAddCommitment && (
          <Dialog.Overlay asChild>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
          >
            <Dialog.Content asChild aria-modal="true"
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                dialogOpener.current = document.activeElement;
                document.getElementById('commitment-action-title')?.focus();
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                if (dialogOpener.current?.isConnected) dialogOpener.current.focus({ preventScroll: true });
              }}
              aria-describedby={undefined}
            >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className={`${cardBg} rounded-2xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto`}
              onClick={(e) => e.stopPropagation()}
              data-testid="add-commitment-modal"
            >
              <Dialog.Title asChild>
                <h3 className={`text-xl font-bold mb-6 ${textPrimary}`}>Add Commitment</h3>
              </Dialog.Title>

              <div className={`mb-5 rounded-xl border p-3 text-sm ${isDarkMode ? 'border-neutral-700 bg-[#292a2d]' : 'border-[var(--border-light)] bg-[var(--section-tint)]'}`} data-testid="commitment-daily-allowance">
                <p className={`font-medium ${textPrimary}`}>
                  {allowanceLoading
                    ? 'Checking your daily Commitment allowance…'
                    : allowanceExhausted
                      ? 'You have used all 3 new Commitments for today.'
                      : allowanceLabel || (allowanceError ? 'Daily allowance is temporarily unavailable.' : 'Daily allowance will appear when loaded.')}
                </p>
                {!isPro && allowance?.is_pro !== true && Number.isFinite(allowance?.limit) && allowanceResetLabel && (
                  <p className={`mt-1 text-xs ${textSecondary}`} data-testid="commitment-allowance-reset">
                    Your allowance resets {allowanceResetLabel}.
                  </p>
                )}
                {!isPro && (
                  <p className={`mt-1 text-xs ${textSecondary}`}>
                    Free includes 3 new Commitments each day. Existing Commitments stay in place, and your solo timer remains available without a daily limit. Unfinished Commitments carry over. Completing or deleting one does not refill today’s allowance.
                    {' '}<Link to="/pick-plan" onClick={() => trackUpgradeIntent({ feature_key: 'commitments', surface: 'commitment_allowance' })} state={{ from: '/focus' }} className="font-semibold text-app-action hover:underline" data-testid="commitment-allowance-upgrade">{PRO_UPGRADE_CTA}</Link>
                    <span className="block mt-1">{PRO_PRICING_COPY}</span>
                    <Link
                      to="/focus"
                      onClick={(event) => {
                        setShowAddCommitment(false);
                        if (onReturnFocus) {
                          event.preventDefault();
                          onReturnFocus();
                        }
                      }}
                      className="mt-1 inline-block underline underline-offset-2"
                      data-testid="commitment-allowance-return"
                    >
                      {PRO_RETURN_LABEL}
                    </Link>
                  </p>
                )}
                {allowanceError && (
                  <p className="mt-1 text-xs text-[var(--status-error)]" role="status">
                    {allowanceError.message || 'Allowance could not be refreshed. The server will validate each new Commitment.'}
                  </p>
                )}
              </div>

              {creationError && (
                <div className="mb-5 rounded-xl border border-[var(--status-error)]/40 bg-[var(--g-red-tile)] p-3" data-testid="commitment-create-error" role="alert">
                  <p className="text-sm text-[var(--status-error)]">{creationError.message}</p>
                  {!isPro && allowance?.is_pro !== true && Number.isFinite(allowance?.limit) && creationResetLabel && (
                    <p className="mt-1 text-xs text-[var(--text-secondary)]" data-testid="commitment-error-reset">
                      Your allowance resets {creationResetLabel}.
                    </p>
                  )}
                  {(creationError.status === 402 || creationError.code === 'commitment_daily_limit' || creationError.code === 'pro_required' || creationError.remaining === 0) && (
                    <Link to="/pick-plan" onClick={() => trackUpgradeIntent({ feature_key: 'commitments', surface: 'commitment_limit' })} state={{ from: '/focus' }} className="mt-2 inline-block text-sm font-semibold text-app-action hover:underline" data-testid="commitment-error-upgrade">
                      Upgrade to Pro
                    </Link>
                  )}
                  {onDismissCreationError && (
                    <button type="button" onClick={onDismissCreationError} className="ml-3 mt-2 text-xs font-medium text-[var(--text-secondary)] underline">
                      Dismiss
                    </button>
                  )}
                </div>
              )}
              
              <div className="space-y-4">
                <div>
                  <label htmlFor="commitment-action-title" className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                    What action will you take?
                  </label>
                  <input
                    id="commitment-action-title"
                    type="text"
                    value={newCommitment.title}
                    onChange={(e) => setNewCommitment({ ...newCommitment, title: e.target.value })}
                    placeholder="What will you move forward?"
                    className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary}`}
                    data-testid="commitment-title-input"
                  />
                </div>

                <details className="group rounded-xl border border-[var(--border-light)] px-4 py-3 text-sm">
                  <summary className={`cursor-pointer font-medium ${textPrimary}`}>
                    More options <span className={`font-normal ${textSecondary}`}>(optional)</span>
                  </summary>
                  <div className="mt-4 space-y-4">
                <div>
                  <label htmlFor="commitment-description" className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                    Description (optional)
                  </label>
                  <textarea
                    id="commitment-description"
                    value={newCommitment.description}
                    onChange={(e) => setNewCommitment({ ...newCommitment, description: e.target.value })}
                    placeholder="Any additional details..."
                    rows={2}
                    className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary} resize-none`}
                    data-testid="commitment-desc-input"
                  />
                </div>

                {/* Category Selector - category-first; each category routes to a sprint */}
                <div>
                  <p id="commitment-category-label" className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                    Choose a category
                  </p>
                  {showCategoryTip && (
                    <div className={`flex items-start justify-between gap-2 mb-2 p-3 rounded-xl border border-app-action/30 ${isDarkMode ? 'bg-app-action/10' : 'bg-app-action/5'}`} data-testid="category-map-tip">
                      <p className={`text-xs ${textSecondary}`}>
                        Each category maps to a specific sprint in the Ultradian Method©.{' '}
                        <a href="/method" target="_blank" rel="noopener noreferrer" className="text-app-action underline">Learn why →</a>
                      </p>
                       <button type="button" onClick={dismissCategoryTip} className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full ${textSecondary} hover:opacity-70`} aria-label="Dismiss category help">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="group" aria-labelledby="commitment-category-label">
                    {TASK_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        aria-pressed={newCommitment.category === cat.id}
                        onClick={() => setNewCommitment({ ...newCommitment, category: cat.id })}
                        className={`p-3 rounded-xl border-2 transition-all text-left ${
                          newCommitment.category === cat.id
                            ? 'border-app-action bg-app-action/10'
                            : `${borderColor} ${isDarkMode ? 'hover:bg-neutral-800' : 'hover:bg-[var(--section-tint)]'}`
                        }`}
                        data-testid={`category-${cat.id}-btn`}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <CategoryIcon categoryId={cat.id} className="w-5 h-5" />
                          <span className={`font-medium ${textPrimary}`}>{cat.label}</span>
                        </div>
                        <p className={`text-xs ${textSecondary}`}>{cat.description}</p>
                        <div className="flex items-center gap-1 mt-2">
                          <div 
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: cat.color }}
                          />
                          <span className={`text-xs ${textSecondary}`}>
                            Sprint {cat.sprint} • {SPRINT_SCHEDULE[cat.sprint - 1]?.name || 'Auto'}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                  {/* Per-category coaching question, mirrors the original Revenue question */}
                  {activeQuestion && (
                    <div className={`mt-2 p-4 rounded-xl border-2 border-app-action/40 ${isDarkMode ? 'bg-app-action/10' : 'bg-app-action/5'}`} data-testid="category-coaching-question">
                      <div className="flex items-start gap-3">
                        <CategoryIcon categoryId={newCommitment.category} className="w-6 h-6 mt-0.5" />
                        <div>
                          <p className={`font-semibold ${textPrimary}`}>{activeQuestion.question}</p>
                          <p className={`text-sm ${textSecondary}`}>{activeQuestion.hint}</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* AI Classification Button - ALPHA: Hidden */}
                {ALPHA_FEATURES.AI_TASK_CLASSIFICATION && (
                <ProFeatureGate user={user} feature="AI Commitment classification" compact onReturn={returnToFocus}>
                <div>
                  <button
                    onClick={() => classifyTaskWithAI(newCommitment.title, newCommitment.description)}
                    disabled={!newCommitment.title.trim() || aiLoading}
                    className={`w-full py-3 rounded-xl font-medium transition-all flex items-center justify-center gap-2 ${
                      newCommitment.title.trim() 
                        ? 'bg-gradient-to-r from-[#8B5CF6] to-app-action text-white hover:opacity-90' 
                        : (isDarkMode ? 'bg-[#292a2d] text-[var(--text-light)]' : 'bg-[var(--section-tint)] text-[var(--text-light)]')
                    }`}
                    data-testid="ai-classify-btn"
                  >
                    {aiLoading ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                        Analyzing with AI...
                      </>
                    ) : (
                      <>
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                        </svg>
                        Classify with AI (Ultradian Method©)
                      </>
                    )}
                  </button>
                  {aiError && (
                    <p className="text-sm text-red-500 mt-2">{aiError}</p>
                  )}
                </div>
                </ProFeatureGate>
                )}

                {/* AI Suggestion Panel - ALPHA: Hidden */}
                {ALPHA_FEATURES.AI_TASK_CLASSIFICATION && (
                <ProFeatureGate user={user} feature="AI Commitment suggestions" compact onReturn={returnToFocus}>
                <AnimatePresence>
                  {showAiSuggestion && aiClassification && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className={`rounded-xl border-2 border-app-action/50 overflow-hidden ${
                        isDarkMode ? 'bg-[#202124]' : 'bg-[var(--section-tint)]'
                      }`}
                      data-testid="ai-suggestion-panel"
                    >
                      <div className="p-4">
                        <div className="flex items-center justify-between mb-4">
                          <h4 className={`font-semibold flex items-center gap-2 ${textPrimary}`}>
                            <span className="text-lg">🧠</span> AI Suggestion
                            <span className={`text-xs px-2 py-0.5 rounded-full ${
                              aiClassification.confidence > 0.8 
                                ? 'bg-app-action/20 text-app-action' 
                                : 'bg-[var(--section-tint)] text-[var(--text-secondary)]'
                            }`}>
                              {Math.round(aiClassification.confidence * 100)}% confident
                            </span>
                          </h4>
                          <button
                            onClick={() => setShowAiSuggestion(false)}
                            className={`p-1 rounded hover:bg-black/10 ${textSecondary}`}
                          >
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>

                        {/* Sprint Suggestion */}
                        <div className={`p-3 rounded-lg mb-3 ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--surface)]'}`}>
                          <div className="flex items-center gap-3 mb-2">
                            <span className="text-2xl">{aiClassification.sprint_metadata?.icon}</span>
                            <div>
                              <p className={`font-semibold ${textPrimary}`}>
                                Sprint {aiClassification.sprint}: {aiClassification.sprint_name}
                              </p>
                              <p className={`text-xs ${textSecondary}`}>
                                {aiClassification.sprint_metadata?.time}
                              </p>
                            </div>
                          </div>
                          <p className={`text-sm ${textSecondary}`}>{aiClassification.sprint_description}</p>
                        </div>

                        {/* Classification Tags */}
                        <div className="flex flex-wrap gap-2 mb-3">
                          {/* Cognitive Capacity */}
                          <span className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1 ${
                            isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--surface)]'
                          }`} style={{ borderLeft: `3px solid ${aiClassification.cognitive_metadata?.color}` }}>
                            {aiClassification.cognitive_metadata?.icon} {aiClassification.cognitive_capacity}
                            <span className={textSecondary}>cognitive</span>
                          </span>
                          
                          {/* Energy Level */}
                          <span className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1 ${
                            isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--surface)]'
                          }`} style={{ borderLeft: `3px solid ${aiClassification.energy_metadata?.color}` }}>
                            {aiClassification.energy_metadata?.icon} {aiClassification.energy_alignment}
                            <span className={textSecondary}>energy</span>
                          </span>
                          
                          {/* Priority */}
                          <span className={`px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1 ${
                            isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--surface)]'
                          }`} style={{ borderLeft: `3px solid ${aiClassification.priority_metadata?.color}` }}>
                            {aiClassification.priority_metadata?.icon} {aiClassification.priority.replace('_', ' ')}
                          </span>
                        </div>

                        {/* Tips */}
                        {aiClassification.tips && (
                          <div className={`p-3 rounded-lg ${isDarkMode ? 'bg-app-action/10' : 'bg-app-action/5'} border border-app-action/30`}>
                            <p className={`text-sm ${textPrimary}`}>
                              <span className="font-medium text-app-action">Tip:</span> {aiClassification.tips}
                            </p>
                          </div>
                        )}

                        {/* Apply Button */}
                        <button
                          onClick={applyAiSuggestion}
                          className="w-full mt-4 py-3 rounded-xl font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors flex items-center justify-center gap-2"
                          data-testid="apply-ai-suggestion-btn"
                        >
                          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                          Apply Suggestion
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                </ProFeatureGate>
                )}

                {/* Project (optional grouping) */}
                {!isPro ? (
                  <details className="text-sm text-[var(--text-secondary)]">
                    <summary className="cursor-pointer">Project organization (Pro)</summary>
                    <div className="mt-3"><ProFeatureGate user={user} feature="project organization" compact onReturn={returnToFocus} /></div>
                  </details>
                ) : <div>
                  <p id="commitment-project-label" className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                    Project <span className="font-normal opacity-70">(optional)</span>
                  </p>
                  <div className="flex flex-wrap gap-2" role="group" aria-labelledby="commitment-project-label" data-testid="commitment-project-picker">
                     <button
                      type="button"
                      aria-pressed={!newCommitment.projectId}
                      onClick={() => setNewCommitment({ ...newCommitment, projectId: null })}
                      className={`min-h-11 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                        !newCommitment.projectId
                          ? 'border-app-action bg-app-action/10 text-app-action'
                          : `${borderColor} ${textSecondary}`
                      }`}
                    >
                      No project
                    </button>
                    {(projectsData?.projects || []).map((p) => (
                      <button
                        key={p.project_id}
                        type="button"
                      aria-pressed={newCommitment.projectId === p.project_id}
                        onClick={() => setNewCommitment({ ...newCommitment, projectId: p.project_id })}
                        data-testid={`project-option-${p.project_id}`}
                      className={`min-h-11 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                          newCommitment.projectId === p.project_id
                            ? 'border-app-action bg-app-action/10 text-app-action'
                            : `${borderColor} ${textPrimary}`
                        }`}
                      >
                        {p.name}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={createProject}
                      disabled={creatingProject}
                      data-testid="project-create-btn"
                      className={`min-h-11 px-3 py-1.5 rounded-full border border-dashed text-xs font-medium ${borderColor} ${textSecondary} hover:text-app-action hover:border-app-action disabled:opacity-60`}
                    >
                      + New project
                    </button>
                  </div>
                </div>}

                {/* Deadline */}
                <div>
                  <p id="commitment-deadline-label" className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                    Deadline
                  </p>
                  <div className="flex gap-3">
                    {/* Date Picker */}
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Select deadline date${newCommitment.deadlineDate ? `, ${format(newCommitment.deadlineDate, 'MMM d, yyyy')}` : ''}`}
                          className={`flex-1 px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary} text-left flex items-center gap-2`}
                          data-testid="commitment-deadline-date"
                        >
                          <svg className="w-5 h-5 text-app-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          {newCommitment.deadlineDate ? (
                            format(newCommitment.deadlineDate, 'MMM d, yyyy')
                          ) : (
                            <span className={textSecondary}>Select date</span>
                          )}
                        </button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={newCommitment.deadlineDate}
                          onSelect={(date) => setNewCommitment({ ...newCommitment, deadlineDate: date })}
                          initialFocus
                          disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
                        />
                      </PopoverContent>
                    </Popover>

                    {/* Time Picker */}
                    <div className="relative">
                      <select
                        aria-label="Deadline time"
                        value={newCommitment.deadlineTime || ''}
                        onChange={(e) => setNewCommitment({ ...newCommitment, deadlineTime: e.target.value })}
                        className={`w-32 px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary} appearance-none cursor-pointer`}
                        data-testid="commitment-deadline-time"
                      >
                        <option value="">Time</option>
                        <option value="09:00">9:00 AM</option>
                        <option value="10:00">10:00 AM</option>
                        <option value="11:00">11:00 AM</option>
                        <option value="12:00">12:00 PM</option>
                        <option value="13:00">1:00 PM</option>
                        <option value="14:00">2:00 PM</option>
                        <option value="15:00">3:00 PM</option>
                        <option value="16:00">4:00 PM</option>
                        <option value="17:00">5:00 PM</option>
                        <option value="18:00">6:00 PM</option>
                        <option value="19:00">7:00 PM</option>
                        <option value="20:00">8:00 PM</option>
                        <option value="21:00">9:00 PM</option>
                        <option value="23:59">End of Day</option>
                      </select>
                      <svg className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-app-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                    </div>
                  </div>
                  <p className={`text-xs mt-1 ${textSecondary}`}>
                    When must this commitment be completed by?
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="commitment-priority-select" className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                      Priority
                    </label>
                    <select
                      id="commitment-priority-select"
                      value={newCommitment.priority}
                      onChange={(e) => setNewCommitment({ ...newCommitment, priority: e.target.value })}
                      className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary}`}
                      data-testid="commitment-priority-select"
                    >
                      <option value="peak">Peak (Do First)</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>

                  <div>
                    <p id="commitment-sprint-label" className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                      Sprint Slot
                    </p>
                    {/* Radix Select (portal of divs) instead of a native <select>:
                        the dev visual-editor transform wraps dynamic .map/{...}
                        children in <span style="display:contents">, which is an
                        invalid child of <select>/<option> and fired a hydration
                        warning. Inside the portal divs those spans are valid. */}
                    <Select
                      value={newCommitment.sprintSlot ? String(newCommitment.sprintSlot) : 'auto'}
                      onValueChange={(v) => setNewCommitment({ ...newCommitment, sprintSlot: v === 'auto' ? null : parseInt(v) })}
                    >
                      <SelectTrigger
                        aria-label="Sprint Slot"
                        className={`w-full h-auto px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary}`}
                        data-testid="commitment-sprint-select"
                      >
                        <SelectValue placeholder="Auto-assign" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto-assign</SelectItem>
                        {SPRINT_SCHEDULE.map(s => (
                          <SelectItem key={s.id} value={String(s.id)}>Sprint {s.id}: {s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* People Contact Picker, only shown when People feature is enabled */}
                {peopleEnabled && !isPro && (
                  <details className="text-sm text-[var(--text-secondary)]">
                    <summary className="cursor-pointer">Link to a contact (Pro)</summary>
                    <div className="mt-3"><ProFeatureGate user={user} feature="contact-linked Commitments" compact onReturn={returnToFocus} /></div>
                  </details>
                )}
                {peopleEnabled && isPro && (
                  <div
                    ref={pickerRef}
                    className={`p-4 rounded-xl border-2 border-dashed ${borderColor} ${isDarkMode ? 'bg-[#202124]' : 'bg-[var(--section-tint)]'} relative`}
                  >
                    <label htmlFor="contact-picker-input" className={`text-sm font-medium block mb-2 ${textPrimary} flex items-center gap-2`}>
                      <svg className="w-4 h-4 text-app-action shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-4-4 4 4 0 004 4zm6 0a4 4 0 10-3-6.65" />
                      </svg>
                      Attach to a contact? (optional)
                    </label>

                    {/* Selected contact chips */}
                    {selectedContactIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {selectedContactIds.map((cid) => {
                          const c = allContacts.find((x) => x.id === cid);
                          if (!c) return null;
                          return (
                            <span
                              key={cid}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-app-action/15 text-app-action text-xs font-medium"
                            >
                              {c.name}
                              <button
                                type="button"
                                onClick={() => removeContact(cid)}
                                className="ml-0.5 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full hover:text-app-action-hover"
                                aria-label={`Remove ${c.name}`}
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {/* Search input */}
                    <input
                      id="contact-picker-input"
                      type="text"
                      placeholder="Search contacts by name or email…"
                      value={contactSearch}
                      onChange={(e) => { setContactSearch(e.target.value); setPickerOpen(true); }}
                      onFocus={() => setPickerOpen(true)}
                      className={`w-full px-3 py-2 rounded-xl border text-sm focus:outline-none focus:ring-1 focus:ring-app-action ${
                        isDarkMode
                          ? 'bg-[#292a2d] border-neutral-700 text-white placeholder:text-[var(--text-light)]'
                          : 'bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)] placeholder:text-[var(--text-secondary)]'
                      }`}
                      data-testid="contact-picker-input"
                    />

                    {/* Dropdown */}
                    {pickerOpen && filteredContacts.length > 0 && (
                      <ul
                        className={`absolute left-4 right-4 z-10 mt-1 rounded-xl border shadow-lg overflow-hidden ${
                          isDarkMode
                            ? 'bg-[#292a2d] border-neutral-700'
                            : 'bg-white border-[var(--border-light)]'
                        }`}
                      >
                        {filteredContacts.map((c) => (
                          <li key={c.id}>
                            <button
                              type="button"
                              onMouseDown={(e) => { e.preventDefault(); addContact(c); }}
                              className={`min-h-11 w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-sm transition-colors ${
                                isDarkMode ? 'hover:bg-[#3c4043] text-white' : 'hover:bg-[var(--section-tint)] text-[var(--ink)]'
                              }`}
                            >
                              <span className="w-6 h-6 rounded-full bg-app-action/15 text-app-action text-xs font-bold flex items-center justify-center shrink-0">
                                {(c.name || '?')[0].toUpperCase()}
                              </span>
                              <span className="truncate font-medium">{c.name}</span>
                              {c.email && (
                                <span className={`text-xs truncate ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                                  {c.email}
                                </span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {pickerOpen && contactSearch && filteredContacts.length === 0 && (
                      <p className={`mt-2 text-xs ${isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]'}`}>
                        No contacts match "{contactSearch}"
                      </p>
                    )}
                  </div>
                )}

                {/* Recurring Commitment */}
                <div className={`p-4 rounded-xl border-2 border-dashed ${borderColor} ${isDarkMode ? 'bg-[#202124]' : 'bg-[var(--section-tint)]'}`}>
                  <p id="commitment-recurrence-label" className={`text-sm font-medium block mb-3 ${textPrimary} flex items-center gap-2`}>
                    <svg className="w-5 h-5 text-app-action" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    Repeat this commitment?
                  </p>
                  <div className="grid grid-cols-4 gap-2" role="group" aria-labelledby="commitment-recurrence-label">
                    {[
                      { value: 'none', label: 'One-time' },
                      { value: 'daily', label: 'Daily' },
                      { value: 'weekly', label: 'Weekly' },
                      { value: 'monthly', label: 'Monthly' }
                    ].map(option => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={newCommitment.recurrence === option.value}
                        onClick={() => setNewCommitment({ ...newCommitment, recurrence: option.value })}
                        className={`min-h-11 py-2 px-3 rounded-lg text-sm font-medium transition-all ${
                          newCommitment.recurrence === option.value
                            ? 'bg-app-action text-[var(--app-on-action)]'
                            : `border ${borderColor} ${textSecondary} hover:border-app-action`
                        }`}
                        data-testid={`recurrence-${option.value}`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  {newCommitment.recurrence !== 'none' && (
                    <p className={`text-xs mt-3 ${textSecondary}`}>
                      This commitment will automatically repeat {newCommitment.recurrence}. Perfect for revenue-driving or relationship-building activities!
                    </p>
                  )}
                </div>

                <p className={`text-xs ${textSecondary}`}>
                  Tip: Add 3 daily activities that drive revenue or strengthen relationships for consistent growth.
                </p>
                  </div>
                </details>
              </div>

              <div className="flex gap-3 mt-6">
                <EnhancedButton
                  onClick={() => setShowAddCommitment(false)}
                  variant="secondary"
                  size="lg"
                  fullWidth
                  isDarkMode={isDarkMode}
                  className="flex-1"
                >
                  Cancel
                </EnhancedButton>
                <EnhancedButton
                  onClick={handleAddCommitment}
                  disabled={!newCommitment.title.trim()}
                  loading={addingCommitment}
                  variant="primary"
                  size="lg"
                  fullWidth
                  isDarkMode={isDarkMode}
                  className="flex-1"
                  data-testid="save-commitment-btn"
                >
                  Add Commitment
                </EnhancedButton>
              </div>
            </motion.div>
            </Dialog.Content>
          </motion.div>
          </Dialog.Overlay>
        )}
      </AnimatePresence>
      </Dialog.Root>

  );
};

export default AddCommitmentModal;
