import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import AITaskPlanner from './AISmartPlanner';
import QuickCapture from './QuickCapture';
import CognitiveDashboard from './CognitiveDashboard';
import EnergyIndicator from './EnergyIndicator';
import ContextSwitchWarning from './ContextSwitchWarning';
import BulkImportModal from './BulkImportModal';
import GoogleTasksImportModal, { GOOGLE_TASKS_AUTOCONNECT_KEY } from './GoogleTasksImportModal';
import SprintSetupModal from './SprintSetupModal';
import SprintRoomModal from './SprintRoomModal';
import BrainHealthPopup from './BrainHealthPopup';

// Sprint constants, rhythm bar, and DnD primitives extracted to ./focus/* for
// maintainability (Phase 3 decomposition). Behavior is unchanged.
import AddCommitmentModal from './focus/AddCommitmentModal';
import TodayWorkspace from './focus/TodayWorkspace';
import { useFocusState } from './focus/useFocusState';
import { useDailySprintFlow } from './focus/useDailySprintFlow';
import { useSprintRoom } from '../contexts/SprintRoomContext';
import PeopleNotePrompt from './people/PeopleNotePrompt';
import { hasProAccess } from '@/lib/planAccess';
import CoachingWeekEntry from './coaching/CoachingWeekEntry';
import { rankCommitments } from './focus/whatsNext';
import { FultonGraceJoinButton } from "./FultonGraceRooms";
import TodayRoomsNow from './focus/TodayRoomsNow';
import { useFeatureFlag, ONE_SCREEN_TODAY } from '@/lib/featureFlags';
import { useRoomTaskChanges } from '@/context/RoomTaskSelectionContext';

const FocusPage = ({ commitments, setCommitments, isDarkMode, user, setActiveTab, peopleEnabled = false, projects = [], onProjectChange, launchCommitmentId = null, onRequestSprintLaunch, workspace = null, isFultonGraceMember = false, workspaceColor = null, dailyFlowAllowed = true, dailyRoomTarget = null, progressRow = null, progressPanel = null, roomsExpanded, onToggleRooms, dockRoomKey = null, onDockRoomChange, outreachNotesOpen = false, onCloseOutreachNotes, onOpenOutreachNotes }) => {
  const [soloChoiceFor, setSoloChoiceFor] = useState(null);
  const [dailyResultDue, setDailyResultDue] = useState(false);
  const {
    activeTask,
    isTimerRunning,
    timerPhase,
    timeRemainingRef,
    selectedDuration,
    selectedBreak,
    setSelectedDuration,
    setSelectedBreak,
    globalStartTask,
    globalSwitchTask,
    toggleTimer,
    globalCompleteTask,
    abandonSprint,
    skipBreak,
    formatTime,
    sprintProgramContext,
    recordSprintCompletion,
    showAddCommitment,
    setShowAddCommitment,
    commitmentCreateError,
    setCommitmentCreateError,
    commitmentAllowance,
    commitmentAllowanceLoading,
    commitmentAllowanceError,
    newCommitment,
    setNewCommitment,
    getSprintFromCategory,
    aiClassification,
    setAiClassification,
    aiLoading,
    setAiLoading,
    aiError,
    setAiError,
    showAiSuggestion,
    setShowAiSuggestion,
    showAITaskPlanner,
    setShowAITaskPlanner,
    showQuickCapture,
    setShowQuickCapture,
    showBulkImport,
    setShowBulkImport,
    showSprintSetup,
    setShowSprintSetup,
    pendingTask,
    setPendingTask,
    showCognitiveDashboard,
    setShowCognitiveDashboard,
    showBrainHealthPopup,
    setShowBrainHealthPopup,
    lastSprintMeta,
    contextSwitchWarning,
    setContextSwitchWarning,
    currentTaskId,
    setCurrentTaskId,
    googleTasks,
    setGoogleTasks,
    googleTasksConnected,
    setGoogleTasksConnected,
    googleTasksLoading,
    setGoogleTasksLoading,
    dailySprintCount,
    setDailySprintCount,
    DURATION_OPTIONS,
    BREAK_OPTIONS,
    API_URL,
    token,
    dndSensors,
    draggingCommitment,
    setDraggingCommitment,
    sprintRoomMatches,
    setSprintRoomMatches,
    openSprintRoom,
    setOpenSprintRoom,
    handleSprintDragEnd,
    getCurrentSprint,
    handleQuickCaptureSuccess,
    autoAssignSprint,
    checkContextSwitch,
    handleContextSwitchProceed,
    handleContextSwitchCancel,
    getWhatsNext,
    handleSprintStart,
    coachSuggestion,
    coachLoading,
    coachError,
    requestCoachSuggestion,
    startCoachSuggestion,
    dismissCoachSuggestion,
    sessionCommitments,
    unifiedSprintId,
    addRoomToSprint,
    addingRoomToSprint,
    startTask,
    pauseTimer,
    resumeTimer,
    stopTask,
    completeTask,
    completeAndContinue,
    finishSprint,
    isSavingSprint,
    sprintCompletionError,
    retrySprintCompletion,
    sprintSaveConfirmed,
    skipTask,
    classifyTaskWithAI,
    applyAiSuggestion,
    addingCommitment,
    setAddingCommitment,
    handleAddCommitment,
    handleQuickAddCommitment,
    whatsNext,
    currentSprint,
    todayCommitments,
    completedToday,
    pendingGoogleTasks,
    completedGoogleTasks,
    bgColor,
    cardBg,
    textPrimary,
    textSecondary,
    borderColor,
    uid,
    selectedContactIds,
    setSelectedContactIds,
    pendingPeopleNote,
    setPendingPeopleNote,
  } = useFocusState({ commitments, setCommitments, isDarkMode, user, peopleEnabled, launchCommitmentId, onRequestSprintLaunch });
  const isPro = hasProAccess(user);
  const oneScreen = useFeatureFlag(ONE_SCREEN_TODAY, String(user?.user_id || user?.id || ''));
  useRoomTaskChanges(setCommitments, setGoogleTasks);
  const [primaryRoom, setPrimaryRoom] = useState(null);
  const navigate = useNavigate();
  const dailyScope = workspace?.scope === 'oneday' || workspace?.slug === 'oneday'
    ? 'oneday'
    : workspace?.scope || workspace?.space_id || workspace?.organization_id || 'public';
  const dailyFlow = useDailySprintFlow({
    user,
    scope: dailyScope,
    activeTask,
    timerPhase,
    isTimerRunning,
    timeRemainingRef,
    setCommitments,
    startTimer: (task, duration, breakTime, sprintCommitments) =>
      handleSprintStart(task, duration, breakTime, sprintCommitments),
  });

  // Sprint/coworking room controls (provider mounted globally), drives the
  // room overlay state. The top-of-Focus action routes to the Sprint Rooms hub
  // (the unified create-or-join surface) via setActiveTab.
  const {
    step: roomStep,
    minimized: roomMinimized,
    stageOpen: roomStageOpen,
    restore: restoreRoom,
    openStage: openRoomStage,
    openLiveRoom,
    externalSession,
    todayDock,
    setDockSlot,
  } = useSprintRoom();
  const activeRoom = roomStep === 'live' || !!externalSession;
  const returnToRoom = () => {
    if (externalSession) {
      if (externalSession.url) navigate(externalSession.url);
      return;
    }
    restoreRoom?.();
    openRoomStage?.();
  };

  // Direction B: while a room is joined inline (not minimized, not expanded to
  // the fullscreen stage), the FocusRoomLayer floats a presence bar above and a
  // rail to the right of this timer, so leave room for both.
  const embedded = roomStep === "live" && !roomMinimized && !roomStageOpen && !todayDock;
  const startFromToday = oneScreen
    ? async (commitment, options = {}) => {
      const session = await dailyFlow.startDailySprint(commitment, options);
      // "With others" joins the Rooms now room, docked here on Today.
      if (options.withOthers && primaryRoom && roomStep !== 'live') {
        openLiveRoom(primaryRoom, { enterNow: true, dock: 'today' });
      }
      return session;
    }
    : dailyFlow.startDailySprint;

  // One-screen Today Phase 2: a Sprint saves itself when focus ends, and the
  // result shows as an inline "Sprint saved" card instead of pop-ups.
  const [savedSprint, setSavedSprint] = useState(null);
  const pendingSaveRef = useRef(null);
  const autoSavedRef = useRef(null);
  const finishFromToday = useCallback(async () => {
    if (!activeTask) return;
    const recoverySeconds = timerPhase === 'recovery'
      ? Math.max(0, Number(timeRemainingRef?.current) || 0)
      : (Number(selectedBreak) || 15) * 60;
    pendingSaveRef.current = { recoveryEndsAt: Date.now() + recoverySeconds * 1000 };
    await finishSprint();
  }, [activeTask, timerPhase, timeRemainingRef, selectedBreak, finishSprint]);
  useEffect(() => {
    if (!oneScreen || !lastSprintMeta?.completion_event_id) return;
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    setSavedSprint({
      id: lastSprintMeta.completion_event_id,
      title: lastSprintMeta.task_title,
      minutes: lastSprintMeta.this_sprint_minutes,
      recoveryEndsAt: pending?.recoveryEndsAt ?? Date.now() + 15 * 60000,
    });
  }, [oneScreen, lastSprintMeta?.completion_event_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (activeTask && !isSavingSprint) setSavedSprint(null); }, [activeTask, isSavingSprint]);
  useEffect(() => {
    if (!oneScreen || !activeTask || timerPhase !== 'recovery' || isSavingSprint || sprintCompletionError) return;
    const key = activeTask.completionEventId || activeTask.dailySessionId || activeTask.id || activeTask.title;
    if (autoSavedRef.current === key) return;
    autoSavedRef.current = key;
    void finishFromToday();
  }, [oneScreen, activeTask, timerPhase, isSavingSprint, sprintCompletionError, finishFromToday]);

  // On-demand Google Tasks import (read-only). Local state only, intentionally
  // reuses the existing OAuth and two-way sync setup.
  const [showGoogleTasksImport, setShowGoogleTasksImport] = useState(false);
  // 2-click rule: Today's Connect button goes straight to Google and finishes
  // setup on return. The modal sets this flag before leaving for Google.
  const [googleTasksAutoConnect, setGoogleTasksAutoConnect] = useState(false);
  useEffect(() => {
    let started = 0;
    try { started = Number(sessionStorage.getItem(GOOGLE_TASKS_AUTOCONNECT_KEY)) || 0; sessionStorage.removeItem(GOOGLE_TASKS_AUTOCONNECT_KEY); } catch { /* private mode */ }
    if (started && Date.now() - started < 15 * 60 * 1000) { setGoogleTasksAutoConnect('resume'); setShowGoogleTasksImport(true); }
  }, []);
  const [googleSync, setGoogleSync] = useState({ enabled: false, listNames: [], lastSyncedLabel: '' });

  // People CRM: listen for the Ledger toggleComplete CustomEvent so we can
  // show the note prompt even when the user completes via the Commitments tab.
  // This path is fail-open: if there are no attached contacts the prompt is
  // silently skipped.
  useEffect(() => {
    if (!peopleEnabled) return;
    const handlePeoplePrompt = async (e) => {
      const { commitmentId } = e.detail || {};
      if (!commitmentId) return;
      const authToken = localStorage.getItem('ultradia-token');
      if (!authToken) return;
      try {
        const res = await fetch(`${API_URL}/api/people/commitments/${commitmentId}/contacts`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.ok) {
          const { contacts: attached } = await res.json();
          if (attached && attached.length > 0) {
            setPendingPeopleNote({ contacts: attached, commitmentId });
          }
        }
      } catch (_) {}
    };
    window.addEventListener('ultradia-people-note-prompt', handlePeoplePrompt);
    return () => window.removeEventListener('ultradia-people-note-prompt', handlePeoplePrompt);
  }, [peopleEnabled, API_URL, setPendingPeopleNote]);

  // Shared refresh used after any import path (CSV bulk or Google Tasks) to pull
  // the newly created commitments back into view.
  const refreshCommitments = useCallback(() => {
    const authToken = localStorage.getItem('ultradia-token');
    if (!authToken) return;
    fetch(`${API_URL}/api/commitments`, {
      headers: { 'Authorization': `Bearer ${authToken}` },
    })
      .then((res) => res.json())
      .then((data) => {
        const commitmentsList = Array.isArray(data) ? data : (data.commitments || []);
        setCommitments(commitmentsList.map((c) => ({
          id: c.id,
          title: c.title,
          description: c.description || '',
          estimatedMins: c.estimated_minutes || 45,
          cognitiveLoad: c.cognitive_load || 'medium',
          sprintSlot: c.sprint_slot || 1,
          completed: c.completed === true || c.status === 'completed',
          completedAt: c.completed_at,
          durationMinutes: c.duration_minutes,
          priority: c.priority || 'medium',
          recurrence: c.recurrence,
          scheduled_date: c.scheduled_date,
          assignee: c.assignee,
          customField: c.custom_field,
          importedFromGoogle: c.imported_from_google === true,
          google_task_id: c.google_task_id || null,
          google_list_id: c.google_list_id || null,
        })));
      })
      .catch((err) => console.error('Failed to refresh commitments:', err));
  }, [API_URL, setCommitments]);

  const loadGoogleSync = useCallback(async () => {
    const authToken = localStorage.getItem('ultradia-token');
    if (!authToken || !isPro) {
      setGoogleSync({ enabled: false, listNames: [], lastSyncedLabel: '' });
      setGoogleTasksConnected(false);
      return;
    }
    try {
      const [settingsResponse, listsResponse] = await Promise.all([
        fetch(`${API_URL}/api/tasks/sync-settings`, { headers: { Authorization: `Bearer ${authToken}` } }),
        fetch(`${API_URL}/api/tasks/lists`, { headers: { Authorization: `Bearer ${authToken}` } }),
      ]);
      const settings = settingsResponse.ok ? await settingsResponse.json() : {};
      const listData = listsResponse.ok ? await listsResponse.json() : {};
      const taskLists = Array.isArray(listData.task_lists) ? listData.task_lists : [];
      const selectedList = taskLists.find((item) => item.id === settings.list_id);
      setGoogleSync((current) => ({
        // Sync stays on when Google refuses the saved sign-in; Today then
        // offers Reconnect Google instead of a first-time connect card.
        enabled: settings.enabled === true,
        connected: listsResponse.ok && taskLists.length > 0,
        needsReconnect: settings.enabled === true
          && (listsResponse.status === 401 || Boolean(current.needsReconnect)),
        listNames: selectedList?.title ? [selectedList.title] : taskLists.slice(0, 3).map((item) => item.title).filter(Boolean),
        listById: Object.fromEntries(taskLists.filter((item) => item.id && item.title).map((item) => [item.id, item.title])),
        lastSyncedLabel: settings.last_synced_at
          ? `${Math.max(0, Math.round((Date.now() - new Date(settings.last_synced_at).getTime()) / 60000))} min ago`
          : 'not yet',
      }));
      setGoogleTasksConnected(settings.enabled === true && listsResponse.ok);
    } catch (_) {
      setGoogleSync((current) => ({ ...current, enabled: false }));
      setGoogleTasksConnected(false);
    }
  }, [API_URL, isPro, setGoogleTasksConnected]);

  // Automatic two-way Google Tasks sync: reconcile on Focus open and on a light
  // interval while this page stays open (no 24/7 background poller, per the
  // approved design). The endpoint is a fast no-op for users who haven't opted
  // in. Only refresh the list when the reconcile actually changed local rows.
  const runTasksSync = useCallback(async () => {
    const authToken = localStorage.getItem('ultradia-token');
    if (!authToken || !isPro) return { status: 'disabled' };
    try {
      const res = await fetch(`${API_URL}/api/tasks/sync`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${authToken}` },
      });
      if (!res.ok) return { status: 'error' };
      const data = await res.json().catch(() => ({}));
      if (data && data.status === 'needs_reauth') {
        // No popup: Today shows an inline Reconnect Google line instead.
        setGoogleSync((current) => ({ ...current, needsReconnect: true }));
        return data;
      }
      if (data && data.status === 'ok') {
        const localChanges =
          (data.created || 0) + (data.pulled || 0) + (data.deleted_local || 0) + (data.linked || 0);
        if (localChanges > 0) refreshCommitments();
        setGoogleSync((current) => ({ ...current, lastSyncedLabel: 'just now', needsReconnect: false }));
      }
      return data || { status: 'error' };
    } catch (_e) {
      /* best-effort, sync never disrupts Focus */
      return { status: 'error' };
    }
  }, [API_URL, refreshCommitments, isPro]);

  // Sync now reports what happened in plain words, inline (toasts can be muted).
  const syncGoogleTasksNow = useCallback(async () => {
    setGoogleSync((current) => ({ ...current, syncing: true, notice: null }));
    const data = await runTasksSync();
    let notice;
    if (data.status === 'ok') {
      const count = (data.created || 0) + (data.pulled || 0) + (data.deleted_local || 0)
        + (data.linked || 0) + (data.pushed || 0);
      notice = { tone: 'ok', text: count
        ? `Synced. ${count} ${count === 1 ? 'task' : 'tasks'} updated.`
        : 'Synced. Everything is up to date.' };
    } else if (data.status === 'needs_reauth') {
      notice = { tone: 'error', text: 'Your Google sign-in expired.', reconnect: true };
    } else if (data.status === 'busy') {
      notice = { tone: 'error', text: 'A sync is already running. Try again in a few seconds.' };
    } else if (data.status === 'disabled' || data.status === 'pro_required') {
      notice = { tone: 'error', text: 'Google Tasks sync is off. Use Connect Google Tasks to turn it on.' };
    } else {
      notice = { tone: 'error', text: 'Couldn’t reach Google Tasks. Try again.' };
    }
    setGoogleSync((current) => ({ ...current, syncing: false, notice,
      ...(notice.reconnect ? { needsReconnect: true } : {}) }));
  }, [refreshCommitments, runTasksSync]);

  useEffect(() => {
    if (!isPro) return undefined;
    loadGoogleSync();
    runTasksSync();
    const id = setInterval(runTasksSync, 180000); // every 3 min while open
    return () => clearInterval(id);
  }, [loadGoogleSync, runTasksSync, isPro]);

  return (
    <div className={`member-page min-h-screen bg-[var(--canvas)] px-6 sm:px-8 ${todayDock ? "pb-28 lg:pb-12" : "pb-12"} ${embedded ? "pt-28" : "pt-6"}`} style={embedded ? { paddingBottom: 'var(--upsprint-room-toolbar-clearance, 16rem)' } : undefined} data-testid="focus-page">
      <div className={`mx-auto w-full max-w-[640px] ${oneScreen && !embedded ? 'lg:max-w-none' : ''}`}>
        {oneScreen && <div ref={setDockSlot} className="mb-5 empty:hidden" data-testid="today-room-dock-slot" />}
        <TodayWorkspace
          user={user}
          workspaceColor={workspaceColor}
          commitments={commitments}
          googleTasks={googleTasks}
          activeTask={activeTask}
          timerPhase={timerPhase}
          isTimerRunning={isTimerRunning}
          selectedDuration={selectedDuration}
          selectedBreak={selectedBreak}
          dailySprintCount={dailySprintCount}
          dailyPlan={dailyFlow.today}
          dailySession={dailyFlow.dailySession}
          dailyScope={dailyScope}
          dailyFlowLoading={dailyFlow.loading}
          dailyFlowError={dailyFlow.error}
          dailyResultSaving={dailyFlow.savingResult}
          onStartSprint={startFromToday}
          onRecordDailyResult={dailyFlow.recordResult}
          onSaveDailyPlan={dailyFlow.savePlan}
          onPause={pauseTimer}
          onResume={resumeTimer}
          onFinish={oneScreen ? finishFromToday : finishSprint}
          isSavingSprint={isSavingSprint}
          sprintSaveConfirmed={sprintSaveConfirmed}
          onSkipBreak={skipBreak}
          onDiscard={stopTask}
          onMarkCommitmentDone={async (task) => {
            if (!task?.id) return;
            const completedAt = new Date().toISOString();
            const response = await fetch(`${API_URL}/api/commitments/${task.id}`, {
              method: 'PUT',
              headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ completed: true, status: 'completed', completed_at: completedAt }),
            }).catch(() => null);
            if (!response?.ok) {
              dailyFlow.setError('Couldn’t mark that Commitment done. Try again.');
              return;
            }
            // Show it as done right away so the next Commitment moves up.
            setCommitments((previous) => previous.map((item) => String(item.id) === String(task.id)
              ? { ...item, completed: true, status: 'completed', completedAt } : item));
            refreshCommitments();
          }}
          onSwitchCommitment={(task) => globalSwitchTask({ ...task, saveCommitment: false })}
          onAddCommitment={handleQuickAddCommitment}
          onCommitmentsChange={setCommitments}
          onOpenDetailedAdd={() => setShowAddCommitment(true)}
          allowance={commitmentAllowance}
          allowanceLoading={commitmentAllowanceLoading}
          allowanceError={commitmentAllowanceError}
          onOpenGoogleTasks={() => { setGoogleTasksAutoConnect('start'); setShowGoogleTasksImport(true); }}
          googleSync={googleSync}
          onSyncGoogleTasks={syncGoogleTasksNow}
          onReconnectGoogle={() => {
            window.location.href = `${API_URL}/api/oauth/start/google?purpose=tasks&include_granted_scopes=true&final_destination=${encodeURIComponent(window.location.href)}`;
          }}
          isPro={isPro}
          onOpenRooms={() => setActiveTab?.('Sprint Rooms')}
          onOpenProfile={() => setActiveTab?.('Profile')}
          isDarkMode={isDarkMode}
          oneScreen={oneScreen}
          onJoinRoom={() => {
            if (activeRoom) returnToRoom();
            else if (primaryRoom) openLiveRoom(primaryRoom, { enterNow: true, dock: 'today' });
            else setActiveTab?.('Sprint Rooms');
          }}
          roomsNow={oneScreen ? <TodayRoomsNow onPrimaryRoom={setPrimaryRoom} expanded={roomsExpanded} onToggleExpanded={onToggleRooms} dockRoomKey={dockRoomKey} onDockRoomChange={onDockRoomChange} /> : null}
          progressRow={oneScreen ? progressRow : null}
          progressPanel={oneScreen ? progressPanel : null}
          savedSprint={oneScreen ? savedSprint : null}
          onCloseSavedSprint={() => setSavedSprint(null)}
          sprintSaveError={oneScreen ? sprintCompletionError : null}
          onRetrySprintSave={retrySprintCompletion}
          outreachNotesOpen={outreachNotesOpen}
          onCloseOutreachNotes={onCloseOutreachNotes}
          onOpenOutreachNotes={onOpenOutreachNotes}
        />
        {activeRoom && !(oneScreen && todayDock) && <section className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3" data-testid="active-sprint-room-actions">
          <p className="text-sm text-[var(--text-secondary)]">You’re already in a Room. Keep this Sprint together.</p>
          <button type="button" onClick={returnToRoom} data-testid="active-return-to-room" className="min-h-11 rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)]">Return to your Room</button>
        </section>}
        {isFultonGraceMember && !oneScreen && <div className="mt-5"><FultonGraceJoinButton className="w-full sm:w-auto" /></div>}
        {!activeTask && (coachLoading || coachSuggestion || coachError) && <section className="mx-auto mt-5 max-w-3xl rounded-[20px] border border-[var(--border-light)] bg-[var(--surface)] p-5 text-[var(--ink)] sm:p-6" aria-label="Next Commitment suggestion">
          {coachLoading && <p role="status">Finding your next Commitment...</p>}
          {coachError && <p role="alert">{coachError}</p>}
          {coachSuggestion && <><p className="text-lg font-semibold">{coachSuggestion.intention}</p>{coachSuggestion.reason && <p className="mt-2 text-sm text-[var(--text-secondary)]">{coachSuggestion.reason}</p>}<button onClick={startCoachSuggestion} className="mt-4 rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)]">Start this Sprint</button><button onClick={dismissCoachSuggestion} className="ml-2 mt-4 rounded-full border border-[var(--border-light)] px-5 py-2.5 text-sm font-semibold text-[var(--ink)]">Close</button></>}
        </section>}
      </div>

      {/* Add Commitment Modal */}
      <AddCommitmentModal
        showAddCommitment={showAddCommitment}
        setShowAddCommitment={(v) => {
          setShowAddCommitment(v);
          if (!v) setSelectedContactIds([]); // reset picker on close
        }}
        cardBg={cardBg}
        textPrimary={textPrimary}
        textSecondary={textSecondary}
        borderColor={borderColor}
        isDarkMode={isDarkMode}
        newCommitment={newCommitment}
        setNewCommitment={setNewCommitment}
        classifyTaskWithAI={classifyTaskWithAI}
        aiLoading={aiLoading}
        aiError={aiError}
        showAiSuggestion={showAiSuggestion}
        setShowAiSuggestion={setShowAiSuggestion}
        aiClassification={aiClassification}
        applyAiSuggestion={applyAiSuggestion}
        handleAddCommitment={handleAddCommitment}
        addingCommitment={addingCommitment}
          user={user}
          allowance={commitmentAllowance}
          allowanceLoading={commitmentAllowanceLoading}
          allowanceError={commitmentAllowanceError}
          creationError={commitmentCreateError}
          onDismissCreationError={() => setCommitmentCreateError(null)}
          savedTimezone={user?.timezone || user?.time_zone || user?.saved_timezone}
          onReturnFocus={() => setActiveTab && setActiveTab('Focus')}
        peopleEnabled={peopleEnabled}
        uid={uid}
        selectedContactIds={selectedContactIds}
        onContactIdsChange={setSelectedContactIds}
      />

      {/* People note prompt, non-blocking card shown after completing a
          commitment that has attached contacts. Dismiss to skip, Save to enrich. */}
      <PeopleNotePrompt
        pending={pendingPeopleNote}
        uid={uid}
        onDismiss={() => setPendingPeopleNote(null)}
        isDarkMode={isDarkMode}
      />

      {/* AI Task Planner Modal */}
      <AccessibleDialog
        open={showAITaskPlanner}
        onOpenChange={(next) => { if (!next) setShowAITaskPlanner(false); }}
        title="AI Task Planner"
        description="Plan focused commitments from your task list."
        overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl"
      >
        <AITaskPlanner
          isDarkMode={isDarkMode}
          onClose={() => setShowAITaskPlanner(false)}
        />
      </AccessibleDialog>
      
      {/* Quick Capture Modal (Cmd+K) */}
      <QuickCapture
        isDarkMode={isDarkMode}
        user={user}
        allowance={commitmentAllowance}
        isOpen={showQuickCapture}
        onClose={() => setShowQuickCapture(false)}
        onAddManually={() => {
          setShowQuickCapture(false);
          setShowAddCommitment(true);
        }}
        onCommitmentCreated={handleQuickCaptureSuccess}
      />
      
      {/* Cognitive Dashboard Modal */}
      <CognitiveDashboard
        isDarkMode={isDarkMode}
        isOpen={showCognitiveDashboard}
        onClose={() => setShowCognitiveDashboard(false)}
      />
      
      {/* Brain Health Popup - Shows after sprint completion */}
      <BrainHealthPopup
        isDarkMode={isDarkMode}
        isOpen={showBrainHealthPopup && !oneScreen}
        onClose={() => setShowBrainHealthPopup(false)}
        onNextSprint={() => {
          setShowBrainHealthPopup(false);
          onRequestSprintLaunch?.();
        }}
        sprintMeta={lastSprintMeta}
      />
      
      {/* Context Switch Warning Modal */}
      <ContextSwitchWarning
        isDarkMode={isDarkMode}
        isOpen={!!contextSwitchWarning}
        onClose={() => setContextSwitchWarning(null)}
        switchData={contextSwitchWarning}
        onProceed={handleContextSwitchProceed}
        onCancel={handleContextSwitchCancel}
      />

      {/* Bulk Import Modal */}
      <BulkImportModal
        isDarkMode={isDarkMode}
        isOpen={showBulkImport}
        onClose={() => setShowBulkImport(false)}
        onImportComplete={() => refreshCommitments()}
      />

      {/* Existing Google Tasks connect, import and two-way sync flow */}
      <GoogleTasksImportModal
        isDarkMode={isDarkMode}
        isOpen={showGoogleTasksImport}
        autoConnect={googleTasksAutoConnect}
        onClose={() => { setShowGoogleTasksImport(false); setGoogleTasksAutoConnect(false); }}
        onImportComplete={() => { refreshCommitments(); loadGoogleSync(); }}
      />

      {/* Sprint Setup Modal */}
      <SprintSetupModal
        isOpen={showSprintSetup && !oneScreen}
        onClose={() => {
          setShowSprintSetup(false);
          setPendingTask(null);
        }}
        onStart={handleSprintStart}
        task={pendingTask}
        isDarkMode={isDarkMode}
        defaultDuration={selectedDuration}
        defaultBreak={selectedBreak}
        user={user}
        allowance={commitmentAllowance}
      />

      {/* Sprint Room, now mounted globally via SprintRoomProvider; legacy
          local mount left in for any tests that still reference it. */}
      <SprintRoomModal
        isOpen={openSprintRoom !== null}
        sprintSlot={openSprintRoom}
        isDarkMode={isDarkMode}
        onClose={() => setOpenSprintRoom(null)}
      />
    </div>
  );
};

export default FocusPage;
