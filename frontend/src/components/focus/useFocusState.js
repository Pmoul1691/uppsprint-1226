import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTimer } from '../../context/TimerContext';
import analytics from '../../utils/analytics';
import { trackUpgradeIntent } from '@/lib/upgradeIntentAnalytics';
import { toast } from '@/lib/toast';
import { format } from 'date-fns';
import { MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { ALPHA_FEATURES, SPRINT_SCHEDULE, TASK_CATEGORIES, groupCommitmentsBySprint, getCurrentSprintInSchedule, getNextSprintId, claimFifthCommitmentCoach, FIFTH_COMMITMENT_MESSAGE } from './sprintConstants';
// Pure skip-decision helper lives in its own dependency-free module so the
// lifecycle rule stays unit-testable without importing this heavy hook.
import { resolveSkipOutcome } from './skipOutcome';
import { queryClient } from '@/lib/queryClient';
import { getWhatsNextTask } from './whatsNext';
import { createIdempotencyKey, stableIdempotencyKey } from '@/lib/idempotency';
import { resolveFirstSprintCommitment } from './firstSprintCommitment';
import { createCompletionSnapshot, saveCompletionSnapshot, completionFetch } from './sprintCompletion';
import {
  hasProAccess,
  invalidateCommitmentAllowance,
  readApiError,
  useCommitmentAllowance,
} from '@/lib/planAccess';

// Re-export so existing importers keep working.
export { resolveSkipOutcome };
export { getWhatsNextTask };

/* All FocusPage timer/commitments business logic (Phase 3). Verbatim move
 * from the FocusPage component body; returns every value the render consumes. */
export function useFocusState({ commitments, setCommitments, isDarkMode, user, peopleEnabled = false, launchCommitmentId = null, onRequestSprintLaunch }) {
  const allowanceQuery = useCommitmentAllowance(user);
  // Use global timer context
  const {
    activeTask,
    isTimerRunning,
    timerPhase,
    sprintStartTime,
    selectedDuration,
    selectedBreak,
    setSelectedDuration,
    setSelectedBreak,
    startTask: globalStartTask,
    switchTask: globalSwitchTask,
    toggleTimer,
    pauseTimer: globalPauseTimer,
    resumeTimer: globalResumeTimer,
    completeTask: globalCompleteTask,
    getActiveTaskMinutes,
    abandonSprint,
    skipBreak,
    formatTime,
    timeRemainingRef,
    sprintCompletion,
    sprintCompletionRef,
    sprintOwnerVersionRef,
    setSprintCompletion,
  } = useTimer();

  // Sprint Program integration
  const sprintProgramContext = React.useContext(require('../../context/SprintProgramContext').default);
  const recordSprintCompletion = sprintProgramContext?.recordSprintCompletion;

  // People CRM, contact attachment on commitment creation + post-completion note prompt.
  const uid = user?.user_id || user?.id || 'me';
  useEffect(() => {
    const pending = sprintCompletionRef.current;
    if (pending && pending.ownerId !== uid) {
      setSprintCompletion(null);
      abandonSprint();
    }
  }, [uid, setSprintCompletion, abandonSprint, sprintCompletionRef]);
  const [selectedContactIds, setSelectedContactIds] = useState([]);
  const [pendingPeopleNote, setPendingPeopleNote] = useState(null);

  const [showAddCommitment, setShowAddCommitment] = useState(false);
  const [commitmentCreateError, setCommitmentCreateError] = useState(null);
  const [newCommitment, setNewCommitment] = useState({
    title: '',
    description: '',
    priority: 'high',
    category: 'admin', // revenue, relationship, creative, admin, personal
    sprintSlot: null,
    estimatedMins: 45,
    deadlineDate: null,
    deadlineTime: '',
    recurrence: 'none' // none, daily, weekly, monthly
  });
  const commitmentOperationRef = useRef(null);

  // Category definitions with sprint mapping, see ./focus/sprintConstants

  // Auto-assign sprint based on category
  const getSprintFromCategory = (category) => {
    return null;
  };
  
  // AI Classification state
  const [aiClassification, setAiClassification] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState(null);
  const [showAiSuggestion, setShowAiSuggestion] = useState(false);
  
  // AI Task Planner state
  const [showAITaskPlanner, setShowAITaskPlanner] = useState(false);
  
  // Quick Capture state (Cmd+K)
  const [showQuickCapture, setShowQuickCapture] = useState(false);
  
  // Bulk Import state
  const [showBulkImport, setShowBulkImport] = useState(false);
  
  // Sprint Setup Modal state
  const [showSprintSetup, setShowSprintSetup] = useState(false);
  const [pendingTask, setPendingTask] = useState(null);
  const sprintCommitmentOperationRefs = useRef(new Map());
  
  // Cognitive Strategy state
  const [showCognitiveDashboard, setShowCognitiveDashboard] = useState(false);
  const [showBrainHealthPopup, setShowBrainHealthPopup] = useState(false);
  // Metadata for the just-finished sprint so the post-sprint popup can render
  // honest, local-time-correct stats + grounded AI coaching for THIS completion.
  const [lastSprintMeta, setLastSprintMeta] = useState(null);
  // Synchronous re-entrancy guard for sprint completion. A rapid double-fire of
  // a completion handler must NOT start a second completion before React state
  // commits, or it would generate/send two different completion_event_ids and
  // double-count one sprint past the backend's at-most-once index.
  const completingRef = useRef(false);
  const [contextSwitchWarning, setContextSwitchWarning] = useState(null);
  const [currentTaskId, setCurrentTaskId] = useState(null);
  
  // Google Tasks state
  const [googleTasks, setGoogleTasks] = useState([]);
  const [googleTasksConnected, setGoogleTasksConnected] = useState(false);
  const [googleTasksLoading, setGoogleTasksLoading] = useState(false);
  
  // Daily sprint progress
  const [dailySprintCount, setDailySprintCount] = useState(0);

  // Sprint duration options (in minutes) - Ultradian-aligned options
  const DURATION_OPTIONS = [75];
  // Break duration options (in minutes)
  const BREAK_OPTIONS = [15];

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const navigate = useNavigate();

  // --- Unified sprint model (Sprint owns Room) ---
  // Best-effort mirror of the local solo sprint into the backend's unified
  // /api/sprints lifecycle. This is PURELY ADDITIVE: it never blocks or breaks
  // the local timer or the existing sprint_logs / quick-complete flow. Failures
  // are logged with console.warn and never surfaced to the user. The running
  // sprint_id is kept in a ref (for handlers) and mirrored to localStorage so a
  // reload can recover it via GET /api/sprints/active.
  const UNIFIED_SPRINT_KEY = `ultradia-unified-sprint-id:${uid}`;
  const sprintStartTimeRef = useRef(sprintStartTime);
  sprintStartTimeRef.current = sprintStartTime;
  const unifiedSprintIdRef = useRef(null);
  const [unifiedSprintId, setUnifiedSprintId] = useState(null);

  // Monotonic start-generation counter. Every start/end bumps it so a slow
  // create POST that resolves AFTER a newer start (or after an end) can be
  // detected as STALE and never overwrite the current ref. Without this, rapid
  // stop/start or a retried create could adopt S1's id after we've moved on to
  // S2 (or ended everything), and the timer would then end the wrong sprint.
  const startGenRef = useRef(0);

  const setUnifiedSprint = useCallback((id) => {
    unifiedSprintIdRef.current = id || null;
    setUnifiedSprintId(id || null);
    try {
      if (id) localStorage.setItem(UNIFIED_SPRINT_KEY, JSON.stringify({
        id, sprintStartTime: sprintStartTimeRef.current,
      }));
      else localStorage.removeItem(UNIFIED_SPRINT_KEY);
    } catch (e) { /* storage unavailable, ref still holds it */ }
  }, [UNIFIED_SPRINT_KEY]);

  // Best-effort end of a SPECIFIC sprint id (used both for the live sprint and
  // for cleaning up a stale/superseded one). Never throws; fire-and-forget.
  const endSprintById = useCallback(async (id) => {
    if (!id || !token) return;
    try {
      const res = await fetch(`${API_URL}/api/sprints/${id}/end`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) console.warn('[unified-sprint] end failed:', res.status, id);
    } catch (e) {
      console.warn('[unified-sprint] end error:', e);
    }
  }, [token, API_URL]);

  // Only reconnect the recorded mirror of a locally restored timer. A historical
  // server live record is not evidence of measured focus and must not be adopted
  // (or ended when the member finishes an unrelated local Sprint).
  useEffect(() => {
    unifiedSprintIdRef.current = null;
    setUnifiedSprintId(null);
    startGenRef.current += 1;
  }, [uid, token]);
  useEffect(() => {
    if (!token || !activeTask) return;
    let stored;
    try { stored = JSON.parse(localStorage.getItem(UNIFIED_SPRINT_KEY)); } catch (_) { return; }
    if (!stored?.id || stored.sprintStartTime !== sprintStartTimeRef.current) return;
    let cancelled = false;
    const generation = startGenRef.current;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/sprints/active`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        const activeId = data?.sprint?.sprint_id || null;
        if (!cancelled && generation === startGenRef.current && activeId === stored.id) {
          setUnifiedSprint(activeId);
        }
      } catch (e) {
        console.warn('[unified-sprint] active recovery failed:', e);
      }
    })();
    return () => { cancelled = true; };
  }, [token, API_URL, setUnifiedSprint, !!activeTask]);

  // Best-effort: open a unified sprint for a logged-in user when a solo sprint
  // starts. Never throws. Falls back to the current slot name if no task name
  // exists (the model requires a non-empty task_name).
  const openUnifiedSprint = useCallback(async (task, duration, breakTime) => {
    if (!token) return;
    const slotName = (getCurrentSprintInSchedule()?.name) || 'Focus sprint';
    const taskName =
      (task?.title || '').trim() ||
      (Array.isArray(task?.sprintCommitments) ? task.sprintCommitments.find((c) => (c || '').trim()) : '') ||
      slotName;

    // Claim a fresh generation for THIS start. Only a response whose generation
    // is still current may adopt the returned id.
    const myGen = ++startGenRef.current;

    // If a previous unified sprint id is still held, best-effort end it first so
    // client state stays clean. The server's one-active-sprint supersede is the
    // real guarantee; this fire-and-forget end doesn't block the local timer.
    const prevId = unifiedSprintIdRef.current;
    if (prevId) {
      unifiedSprintIdRef.current = null; // don't let anything end it twice
      endSprintById(prevId);
    }

    // Per-start idempotency key: a retried POST with the same owner+client_key
    // returns the SAME sprint instead of creating a duplicate.
    let clientKey = '';
    try {
      clientKey = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `ck_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    } catch (e) {
      clientKey = `ck_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    }

    try {
      const res = await fetch(`${API_URL}/api/sprints`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task_name: taskName,
          focus_duration_min: duration,
          break_duration_min: breakTime,
          work_type: 'solo',
          start_now: true,
          client_key: clientKey,
        }),
      });
      if (!res.ok) {
        console.warn('[unified-sprint] start failed:', res.status);
        return;
      }
      const data = await res.json();
      const id = data?.sprint?.sprint_id || null;
      if (!id) return;
      // Adopt ONLY if this start is still the current one. A newer start or an
      // end bumped the generation → this response is stale: end that sprint so
      // we don't orphan it, and never overwrite the live ref with a stale id.
      if (myGen === startGenRef.current) {
        setUnifiedSprint(id);
      } else {
        console.warn('[unified-sprint] stale start response, ending orphan:', id);
        endSprintById(id);
      }
    } catch (e) {
      console.warn('[unified-sprint] start error:', e);
    }
  }, [token, API_URL, setUnifiedSprint, endSprintById]);

  // Best-effort: end the unified sprint (which also ends its room per the
  // unified lifecycle contract) and clear the stored id. Never throws. Bumping
  // the generation ensures any in-flight create resolving later is treated as
  // stale (and self-ended) rather than resurrecting a sprint after we've ended.
  const endUnifiedSprint = useCallback(async () => {
    startGenRef.current += 1;
    // Read + clear the ref BEFORE awaiting, so a concurrent start/end can't
    // race on the same id.
    const id = unifiedSprintIdRef.current;
    setUnifiedSprint(null);
    if (!id) return;
    await endSprintById(id);
  }, [setUnifiedSprint, endSprintById]);

  // "Add a room to this sprint", links an instant room to the running unified
  // sprint and navigates to the room's join path. 402 → paid-plan toast.
  const [addingRoomToSprint, setAddingRoomToSprint] = useState(false);
  const addRoomToSprint = useCallback(async () => {
    if (!hasProAccess(user)) {
      toast.error('Sprint Rooms are included with Pro.', {
        action: { label: 'Explore Pro', onClick: () => {
          trackUpgradeIntent({ feature_key: 'rooms', surface: 'feature_gate' });
          navigate('/pick-plan');
        } },
      });
      return;
    }
    const id = unifiedSprintIdRef.current;
    if (!id) {
      toast.error("Couldn't open a room. No active sprint.");
      return;
    }
    if (!token) return;
    setAddingRoomToSprint(true);
    try {
      const res = await fetch(`${API_URL}/api/sprints/${id}/room`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 402) {
        toast.error('A paid plan is needed to open a room.');
        return;
      }
      if (!res.ok) {
        toast.error("Couldn't open a room. Try again.");
        return;
      }
      const data = await res.json();
      const joinUrl = data?.join_url;
      if (joinUrl) {
        try {
          const u = new URL(joinUrl, window.location.origin);
          navigate(`${u.pathname}${u.search}`);
        } catch (e) {
          // join_url wasn't a full URL, treat as a path.
          navigate(joinUrl);
        }
      }
    } catch (e) {
      console.warn('[unified-sprint] add-room error:', e);
      toast.error("Couldn't open a room. Try again.");
    } finally {
      setAddingRoomToSprint(false);
    }
  }, [token, API_URL, navigate, user]);

  // Drag-and-drop sensors. Mouse + Touch are split so each gets its own
  // activation rule: mouse drags after a 5px move (taps still click), while
  // touch requires a 200ms press-and-hold before a drag starts, so a quick
  // vertical swipe scrolls the list on mobile instead of grabbing a card.
  const dndSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } })
  );
  const [draggingCommitment, setDraggingCommitment] = useState(null);

  // Sprint Rooms, Phase 1 MVP. Polls /today every 60s and again on focus
  // so the "Join Sprint Room" pill surfaces / disappears as windows open.
  const [sprintRoomMatches, setSprintRoomMatches] = useState([]);
  const [openSprintRoom, setOpenSprintRoom] = useState(null);  // legacy local fallback

  useEffect(() => {
    if (!token || !hasProAccess(user)) return undefined;
    let cancelled = false;
    let intervalId = null;
    const onFocus = () => load();
    const stopPolling = () => {
      if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
      window.removeEventListener("focus", onFocus);
    };
    const load = async () => {
      try {
        const res = await fetch(`${API_URL}/api/sprint-rooms/today`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        // Sprint Rooms are team-gated; a 403 will not change within a session,
        // so stop polling instead of re-requesting every 60s forever.
        if (res.status === 403) {
          stopPolling();
          return;
        }
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) setSprintRoomMatches(json.rooms || []);
      } catch {
        // Network hiccup, leave the pill hidden; the interval will retry.
      }
    };
    load();
    intervalId = setInterval(load, 60_000);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [token, API_URL, user]);

  const handleSprintDragEnd = useCallback(async (event) => {
    setDraggingCommitment(null);
    const { active, over } = event;
    if (!over || !active) return;
    const commitment = active?.data?.current?.commitment;
    const targetGroupId = over?.data?.current?.groupId;
    if (!commitment || targetGroupId === undefined || targetGroupId === null) return;
    const currentSlot = commitment.sprintSlot || commitment.sprint_slot || null;
    const targetSlot = targetGroupId === "unassigned" ? null : Number(targetGroupId);
    if (currentSlot === targetSlot) return;
    // We don't allow drag back to "Unscheduled", only reassign between sprint slots.
    if (targetSlot === null) return;
    // Optimistic local update
    setCommitments((prev) => prev.map((c) =>
      c.id === commitment.id ? { ...c, sprintSlot: targetSlot, sprint_slot: targetSlot } : c
    ));
    // Server reconcile
    try {
      await fetch(`${API_URL}/api/commitments/${commitment.id}/assign-sprint?sprint_slot=${targetSlot}`, {
        method: "PUT",
        headers: { "Authorization": `Bearer ${token}` },
      });
      toast.success(`Moved to Sprint ${targetSlot}`);
    } catch (e) {
      console.error("Failed to reassign commitment:", e);
      // Revert on failure
      setCommitments((prev) => prev.map((c) =>
        c.id === commitment.id ? { ...c, sprintSlot: currentSlot, sprint_slot: currentSlot } : c
      ));
      toast.error("Couldn't move that. Try again.");
    }
  }, [API_URL, token, setCommitments]);

  // Populate recurring tasks on mount
  useEffect(() => {
    const populateRecurring = async () => {
      if (!token) return;
      try {
        await fetch(`${API_URL}/api/commitments/populate-recurring`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` }
        });
      } catch (e) {
        console.log('Recurring task population skipped:', e);
      }
    };
    populateRecurring();
  }, [token, API_URL]);

  // Google Tasks connection and two-way sync status are loaded by FocusPage;
  // these states remain shared here for existing timer and task helpers.

  // Get current sprint based on time
  const getCurrentSprint = () => {
    return getCurrentSprintInSchedule();
  };

  // Global keyboard shortcut: Cmd+K (Mac) or Ctrl+K (Windows) to open Quick Capture
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowQuickCapture(true);
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
  
  // Fetch daily sprint count
  useEffect(() => {
    const fetchDailySprintCount = async () => {
      if (!token) return;
      try {
        const today = new Date().toISOString().split('T')[0];
        const res = await fetch(`${API_URL}/api/sprints/daily-count?date=${today}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setDailySprintCount(data.count || 0);
        }
      } catch (e) {
        console.log('Failed to fetch daily sprint count:', e);
      }
    };
    fetchDailySprintCount();
  }, [token, API_URL]);

  // Handle successful quick capture - refresh commitments
  const handleQuickCaptureSuccess = useCallback(() => {
    invalidateCommitmentAllowance(user);
    // Refresh commitments from the server
    const fetchCommitments = async () => {
      try {
        const token = localStorage.getItem('ultradia-token');
        const response = await fetch(`${API_URL}/api/commitments`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (response.ok) {
          const data = await response.json();
          setCommitments(data);
        }
      } catch (err) {
        console.error('Failed to refresh commitments:', err);
      }
    };
    fetchCommitments();
  }, [API_URL, setCommitments, user]);

  // Auto-assign sprint based on deadline/priority
  const autoAssignSprint = (priority, deadline) => {
    const currentSprint = getCurrentSprint();
    
    // If high priority or urgent deadline, assign to current or next sprint
    if (priority === 'peak' || priority === 'high') {
      if (currentSprint) return currentSprint.id;
      // Find next available sprint (day-start aware)
      const nextId = getNextSprintId();
      if (nextId) return nextId;
    }
    
    // Default to first available sprint
    return currentSprint?.id || 1;
  };

  // Check for context switch cost before switching tasks - ALPHA: Disabled
  const checkContextSwitch = async (fromTaskId, toTaskId) => {
    // Skip context switch warning for alpha users
    if (!ALPHA_FEATURES.CONTEXT_SWITCH_WARNING) return true;
    
    if (!fromTaskId || !toTaskId || fromTaskId === toTaskId) return true;
    
    try {
      const response = await fetch(`${API_URL}/api/cognitive/context-switch`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from_task_id: fromTaskId,
          to_task_id: toTaskId
        })
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.should_warn) {
          setContextSwitchWarning({
            ...data,
            pendingTaskId: toTaskId
          });
          return false; // Don't proceed, show warning
        }
      }
    } catch (err) {
      console.error('Context switch check failed:', err);
    }
    return true; // Proceed
  };

  // Handle context switch decision
  const handleContextSwitchProceed = async () => {
    try {
      await fetch(`${API_URL}/api/cognitive/context-switch/proceed`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ proceeded: true })
      });
      
      // Get the pending task and start it
      const taskId = contextSwitchWarning.pendingTaskId;
      setContextSwitchWarning(null);
      
      // Find and start the task
      const task = commitments.find(c => c.id === taskId);
      if (task) {
        actuallyStartTask(task);
      }
    } catch (err) {
      console.error('Failed to record context switch:', err);
    }
  };

  const handleContextSwitchCancel = async () => {
    try {
      await fetch(`${API_URL}/api/cognitive/context-switch/proceed`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ proceeded: false })
      });
    } catch (err) {
      console.error('Failed to record context switch:', err);
    }
    setContextSwitchWarning(null);
  };

  // Get "What's Next" task - prioritizes Google Tasks by deadline, then local commitments
  const getWhatsNext = () => {
    const currentSprint = getCurrentSprint();
    return getWhatsNextTask({
      commitments,
      googleTasks,
      googleTasksConnected,
      launchCommitmentId,
      currentSprint,
    });
  };

  // Up-to-3 commitments the user states before starting a sprint (shown live in
  // the running timer; also persisted as real commitments tagged to the sprint).
  const [sessionCommitments, setSessionCommitments] = useState([]);

  // Open sprint setup modal when clicking What's Next
  const handleWhatsNextClick = (task) => {
    if (onRequestSprintLaunch) {
      onRequestSprintLaunch(task);
      return;
    }
    setPendingTask(task);
    setShowSprintSetup(true);
  };

  // --- Sprint intention assistant ("coach") ---
  // ONE bounded AI call that picks the open commitment most worth the next
  // sprint and sharpens it into a concrete intention. Honest failure: the
  // backend 503s rather than fabricating, and we surface that as coachError.
  const [coachSuggestion, setCoachSuggestion] = useState(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState(null);

  const requestCoachSuggestion = async () => {
    if (!hasProAccess(user)) {
      setCoachError('AI Coach is a Pro feature. Your solo Sprint is ready whenever you are.');
      return;
    }
    if (coachLoading) return;
    setCoachLoading(true);
    setCoachError(null);
    setCoachSuggestion(null);
    try {
      const res = await fetch(`${API_URL}/api/focus/suggest-intention`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ duration_minutes: selectedDuration }),
      });
      if (!res.ok) throw new Error(`suggest-intention ${res.status}`);
      const data = await res.json();
      if (data.suggestion) {
        setCoachSuggestion(data.suggestion);
      } else {
        setCoachError('Nothing to suggest yet. Add a commitment first.');
      }
    } catch (err) {
      console.error('Coach suggestion failed:', err);
      setCoachError('Your coach is unavailable right now. Try again in a moment.');
    } finally {
      setCoachLoading(false);
    }
  };

  const startCoachSuggestion = () => {
    if (!hasProAccess(user)) return;
    if (!coachSuggestion) return;
    const match = commitments.find(
      (c) => c.id === coachSuggestion.commitment_id && !c.completed
    );
    // Keep the matched commitment's id so the start path still marks it
    // in_progress; the sharpened intention becomes the sprint's title.
    const base = match || { id: null, priority: 'high', estimatedMins: selectedDuration };
    handleWhatsNextClick({
      ...base,
      title: coachSuggestion.intention || (match && match.title) || 'Focused sprint',
    });
    setCoachSuggestion(null);
  };

  const dismissCoachSuggestion = () => {
    setCoachSuggestion(null);
    setCoachError(null);
  };

  // Start task with selected duration from modal. Now also captures the up-to-3
  // commitments the user states for this sprint: they're shown live in the
  // running timer AND persisted as real commitments tagged to the sprint slot.
  const sprintStartInFlightRef = useRef(false);
  const handleSprintStart = async (task, duration, breakTime, sprintCommitments = []) => {
    if (sprintStartInFlightRef.current) return;
    sprintStartInFlightRef.current = true;
    try {
      return await startResolvedSprint(task, duration, breakTime, sprintCommitments);
    } finally {
      sprintStartInFlightRef.current = false;
    }
  };
  const startResolvedSprint = async (task, duration, breakTime, sprintCommitments = []) => {
    if (sprintCompletionRef.current) return;
    if (task.saveCommitment && !task.id) {
      const ownerVersion = sprintOwnerVersionRef.current;
      // Retain this key on the pending task so retrying never spends twice.
      task = { ...task, commitmentKey: task.commitmentKey || createIdempotencyKey() };
      try {
        task = await resolveFirstSprintCommitment(task, { apiUrl: API_URL, token, duration });
        if (sprintOwnerVersionRef.current !== ownerVersion) return;
        setCommitments(prev => prev.some(c => c.id === task.id) ? prev : [...prev, task]);
        queryClient.invalidateQueries({ queryKey: ['commitments'] });
        invalidateCommitmentAllowance(user);
      } catch (error) {
        if (sprintOwnerVersionRef.current !== ownerVersion) return;
        setPendingTask(task);
        setShowSprintSetup(true);
        toast.error(error.message || 'Could not save your Commitment.', {
          description: 'Your Commitment is not confirmed saved. Try again, or start a personal timer without saving it.',
          action: {
            label: 'Start timer only',
            onClick: () => {
              if (sprintOwnerVersionRef.current !== ownerVersion) return;
              handleSprintStart({ ...task, saveCommitment: false }, duration, breakTime, sprintCommitments);
            },
          },
        });
        return;
      }
    }
    setSelectedDuration(duration);
    setSelectedBreak(breakTime);
    // Use the global timer context to start the task
    const started = await globalStartTask(task, duration, breakTime);
    if (!started) return false;
    // Track analytics
    analytics.sprintStarted(duration, task.title);

    const clean = (sprintCommitments || []).map((c) => (c || '').trim()).filter(Boolean).slice(0, 3);
    setSessionCommitments(clean);

    // Best-effort: mirror this solo sprint into the unified /api/sprints model
    // (Sprint owns Room). Additive only, never blocks the local timer flow.
    openUnifiedSprint({ ...task, sprintCommitments: clean }, duration, breakTime);

    // Mark the active task in_progress (moved here so every start path runs it).
    if (!task.isGoogleTask && task.id && token) {
      try {
        await fetch(`${API_URL}/api/commitments/${task.id}`, {
          method: 'PUT',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ started_at: new Date().toISOString(), status: 'in_progress' }),
        });
      } catch (error) {
        console.error('Failed to update task start time:', error);
      }
    }

    // Persist any NEW commitment lines (not the active task itself) as real
    // commitments tagged to the current sprint, so they also surface in
    // Results / the Commitments list.
    const slot = (getCurrentSprint()?.id) || task.sprintSlot || 1;
    const taskTitle = (task.title || '').trim();
    const newOnes = clean.filter((c) => c !== taskTitle);
    if (token && newOnes.length) {
      const repeatedPayloads = new Map();
      for (const title of newOnes) {
        const commitmentPayload = {
          title,
          priority: 'high',
          category: 'admin',
          sprint_slot: slot,
          estimated_minutes: duration,
        };
        const fingerprint = JSON.stringify(commitmentPayload);
        const occurrence = repeatedPayloads.get(fingerprint) || 0;
        repeatedPayloads.set(fingerprint, occurrence + 1);
        const operationId = `${fingerprint}#${occurrence}`;
        let operationRef = sprintCommitmentOperationRefs.current.get(operationId);
        if (!operationRef) {
          operationRef = { current: null };
          sprintCommitmentOperationRefs.current.set(operationId, operationRef);
        }
        try {
          const resp = await fetch(`${API_URL}/api/commitments`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...commitmentPayload,
              idempotency_key: stableIdempotencyKey(operationRef, commitmentPayload),
            }),
          });
          if (resp.ok) {
            const saved = await resp.json();
            sprintCommitmentOperationRefs.current.delete(operationId);
            setCommitments((prev) => [...prev, { id: saved.id, title, priority: 'high', category: 'admin', sprintSlot: slot, estimatedMins: duration, completed: false }]);
            await invalidateCommitmentAllowance(user);
          } else {
            const error = await readApiError(resp, 'Could not save this Sprint commitment.');
            toast.error(error.message, {
              description: error.code === 'commitment_daily_limit'
                ? 'Your Sprint is running as planned. This extra Commitment can be added with tomorrow’s Free allowance or Pro.'
                : undefined,
              action: error.status === 402 || error.code === 'commitment_daily_limit' || error.code === 'pro_required'
                ? { label: 'Explore Pro', onClick: () => {
                  trackUpgradeIntent({ feature_key: 'commitments', surface: 'commitment_limit' });
                  navigate('/pick-plan');
                } }
                : undefined,
            });
          }
        } catch (error) {
          console.error('Failed to save sprint commitment:', error);
          toast.error(error?.message || 'Could not save this Sprint commitment.');
        }
      }
    }

    setShowSprintSetup(false);
    setPendingTask(null);
    return true;
  };

  // Every "start a sprint" path now flows through the setup + commitments popup
  // (including starting an existing committed task), so the ritual is identical
  // whether on the Focus page or in a Sprint Room.
  const startTask = (task) => {
    if (onRequestSprintLaunch) {
      onRequestSprintLaunch(task);
      return;
    }
    setPendingTask(task);
    setShowSprintSetup(true);
  };

  // --- One-tap sprint handoff (onboarding activation and home quick-start) ---
  // A launch intent can either start a first sprint directly from onboarding or
  // open the sprint setup popup from the authenticated home. Both paths resolve
  // the real commitment before handing off to the normal start flow.
  const commitmentsRef = useRef(commitments);
  useEffect(() => { commitmentsRef.current = commitments; }, [commitments]);
  const autoStartFirstSprintRef = useRef(false);
  useEffect(() => {
    if (autoStartFirstSprintRef.current) return;
    let payload = null;
    try {
      const raw = localStorage.getItem('ultradia-autostart-sprint');
      payload = raw ? JSON.parse(raw) : null;
    } catch (e) {
      payload = null;
    }
    if (!payload) return;

    // Only honor a FRESH intent (set in the last ~10 minutes). The intent is
    // written immediately before a hard-navigation to /focus, but the round trip
    // can include a full page reload, the first-run gate's /api/profile/me check,
    // and (on the "join a live room first" path) the user reading Screen 2 before
    // choosing "Sprint alone", so a too-tight window could drop a legitimate
    // start. The consume-once ref + key removal above already prevent any stale
    // double-fire, so this window only needs to reject genuinely abandoned intents.
    const ts = Number(payload.ts) || 0;
    if (!ts || Date.now() - ts > 600000) {
      autoStartFirstSprintRef.current = true;
      try { localStorage.removeItem('ultradia-autostart-sprint'); } catch (e) { /* noop */ }
      return;
    }

    const duration = DURATION_OPTIONS.includes(payload.duration) ? payload.duration : 90;
    const wantTitle = (payload.title || '').trim();
    // Give AppShell's commitments fetch a beat to land so we can attach the real
    // commitment id (marks it in_progress + lets them check it off after).
    const timer = setTimeout(() => {
      // Consume a fresh intent only when the delayed start actually runs.
      // React StrictMode mounts effects twice in development; consuming before
      // this timeout lets the first cleanup cancel the sole pending start.
      if (autoStartFirstSprintRef.current) return;
      autoStartFirstSprintRef.current = true;
      try { localStorage.removeItem('ultradia-autostart-sprint'); } catch (e) { /* noop */ }
      const list = commitmentsRef.current || [];
      const match = payload.commitmentId
        ? list.find((c) => String(c.id) === String(payload.commitmentId))
          || { id: payload.commitmentId, title: wantTitle }
        : wantTitle
        ? list.find((c) => c.id && (c.title || '').trim() === wantTitle && !c.completed && c.status !== 'completed')
        : null;
      const task = match
        || (wantTitle
          ? {
            id: null, title: wantTitle, priority: 'high', estimatedMins: duration, sprintSlot: 1,
            saveCommitment: true, commitmentKey: payload.commitmentKey || createIdempotencyKey(),
          }
          : getWhatsNext());
      if (!task) return; // nothing to start, leave the user on the page
      if (payload.openSetup) {
        setPendingTask(task);
        setShowSprintSetup(true);
        return;
      }
      analytics.onboardingSprintStarted({ duration_minutes: duration });
      // Drive the SAME start path a click on the Focus page uses. Passing the
      // title as the first sprint-commitment line mirrors SprintSetupModal's
      // handleStart([title, '', '']) so the running block's "this sprint's
      // commitments" surface shows it, no parallel start path is invented.
      const activeTitle = (task.title || '').trim();
      const sprintCommitments = activeTitle ? [activeTitle] : [];
      handleSprintStart({ ...task, preview_test: process.env.NODE_ENV === 'development' && payload.preview_test === true }, duration, selectedBreak, sprintCommitments);
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pauseTimer = () => {
    toggleTimer();
    analytics.sprintPaused(timeRemainingRef.current);
  };
  
  const resumeTimer = () => toggleTimer();

  const stopTask = () => {
    if (sprintCompletionRef.current) return;
    if (!window.confirm("Discard this Sprint? Its unsaved focus time will be lost. Your Commitment will stay open.")) return;
    analytics.sprintAbandoned(timeRemainingRef.current);
    abandonSprint();
    setSessionCommitments([]);
    // Best-effort: end the unified sprint (and its room), additive only.
    endUnifiedSprint();
  };

  // Build local-time + idempotency metadata for a sprint completion so the
  // backend can count it against the user's LOCAL day and the popup can render
  // honest stats. completion_event_id makes the server-side count at-most-once.
  const buildSprintMeta = (durationMinutes, taskTitle, completionEventId) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    let timezone = '';
    try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { timezone = ''; }
    const eventId = completionEventId || createIdempotencyKey();
    return {
      completion_event_id: eventId,
      timezone,
      local_date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      local_hour: now.getHours(),
      this_sprint_minutes: durationMinutes || null,
      // For the post-sprint accountability check-in ("what did you actually
      // finish?"), shown as context, never auto-submitted as the answer.
      task_title: taskTitle || null,
      commitment_id: !activeTask?.isGoogleTask ? (activeTask?.id || null) : null,
    };
  };

  const persistSprintCompletion = async (action) => {
    if (sprintCompletionRef.current?.saving) return null;
    const snapshot = sprintCompletionRef.current || createCompletionSnapshot(
      activeTask, getActiveTaskMinutes(), isTimerRunning, action,
      buildSprintMeta(getActiveTaskMinutes(), activeTask.title, activeTask.completionEventId), uid,
    );
    if (snapshot.ownerVersion === undefined) snapshot.ownerVersion = sprintOwnerVersionRef.current;
    await globalPauseTimer();
    if (!await setSprintCompletion({ ...snapshot, saving: true, error: null })) return null;
    try {
      const data = snapshot.saved || await saveCompletionSnapshot(snapshot, API_URL, token);
      if (!isCurrentCompletion(snapshot)) return null;
      const saved = { ...snapshot, saved: data, saving: true, error: null };
      if (!await setSprintCompletion(saved)) return null;
      if (!snapshot.saved) {
        // Success and celebrations follow the confirmed durable write.
        try { analytics.sprintCompleted(snapshot.durationMinutes, snapshot.task.title); } catch (_) {}
        if (data?.total_sprints_completed === 1) {
          try { analytics.firstSprintCompleted({ source: 'timer', duration_minutes: snapshot.durationMinutes }); } catch (_) {}
        }
        try {
          window.dispatchEvent(new CustomEvent('ultradia-sprint-completed', {
            detail: { totalSprints: data.total_sprints_completed ?? null },
          }));
        } catch (_) {}
        queryClient.invalidateQueries({ queryKey: ['profile'] });
        queryClient.invalidateQueries({ queryKey: ['execution-snapshot'] });
        queryClient.invalidateQueries({ queryKey: ['sprint-reflections'] });
        try { recordSprintCompletion?.(); } catch (_) {}
      }
      return saved;
    } catch (_) {
      if (!isCurrentCompletion(snapshot)) return null;
      await setSprintCompletion({
        ...snapshot, saving: false,
        error: "Couldn't save your Sprint. It's paused and still here. Try again.",
      });
      return null;
    }
  };

  const isCurrentCompletion = (snapshot) =>
    sprintOwnerVersionRef.current === snapshot.ownerVersion &&
    sprintCompletionRef.current?.meta.completion_event_id === snapshot.meta.completion_event_id;

  // Feedback describes the confirmed result, not an in-flight Commitment update.
  const showCompletionFeedback = (snapshot, commitmentDone = false) => {
    setLastSprintMeta({
      ...snapshot.meta,
      commitment_done: commitmentDone,
      commitment_open: !commitmentDone && !!snapshot.task.id,
      commitment_status: commitmentDone ? 'completed' : snapshot.task.id ? 'open' : null,
    });
    setShowBrainHealthPopup(true);
  };

  const markCompletionCommitmentDone = async (snapshot) => {
    const { task, durationMinutes } = snapshot;
    try {
      if (task.isGoogleTask && task.googleTaskId && task.listId) {
        const response = await completionFetch(`${API_URL}/api/tasks/lists/${task.listId}/tasks/${task.googleTaskId}`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'completed' }),
        });
        if (!response.ok) throw new Error('Commitment update failed');
        if (!isCurrentCompletion(snapshot)) return false;
        setGoogleTasks(prev => prev.filter(t => t.id !== task.googleTaskId));
      } else if (task.id) {
        const response = await completionFetch(`${API_URL}/api/commitments/${task.id}`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: 'completed', completed: true,
            duration_minutes: durationMinutes, completed_at: new Date().toISOString(),
          }),
        });
        if (!response.ok) throw new Error('Commitment update failed');
        if (!isCurrentCompletion(snapshot)) return false;
        setCommitments(prev => prev.map(c => c.id === task.id ? {
          ...c, completed: true, durationMinutes, completedAt: new Date().toISOString(),
        } : c));
        // Optional enrichment must never hold the completion controls hostage.
        if (peopleEnabled) {
          completionFetch(`${API_URL}/api/people/commitments/${task.id}/contacts`, {
            headers: { Authorization: `Bearer ${token}` },
          }).then(async response => {
            if (!response.ok) return;
            const { contacts } = await response.json();
            if (contacts?.length && sprintOwnerVersionRef.current === snapshot.ownerVersion) {
              setPendingPeopleNote({ contacts, commitmentId: task.id });
            }
          }).catch(() => {});
        }
      }
      if (!isCurrentCompletion(snapshot)) return false;
      // Report Commitment completion only after its separate write succeeds.
      queryClient.invalidateQueries({ queryKey: ['execution-snapshot'] });
      setLastSprintMeta(prev => prev?.completion_event_id === snapshot.meta.completion_event_id
        ? { ...prev, commitment_status: 'completed' } : prev);
      analytics.taskCompleted(task.isGoogleTask ? 'google_tasks' : 'manual');
      return true;
    } catch (_) {
      if (isCurrentCompletion(snapshot)) setSprintCompletion({
        ...snapshot, saving: false,
        error: "Your Sprint is saved. Couldn't mark your Commitment done. Try again.",
      });
      return false;
    }
  };

  // Finishing a Sprint is separate from finishing its Commitment.
  const finishSprint = async () => {
    if (!activeTask || completingRef.current) return;
    completingRef.current = true;
    try {
      const saved = await persistSprintCompletion('finish');
      if (!saved) return;
      showCompletionFeedback(saved);
      await setSprintCompletion(null);
      setSessionCommitments([]);
      endUnifiedSprint();
    } finally {
      completingRef.current = false;
    }
  };

  const completeTask = async () => {
    if (!activeTask) return;
    if (completingRef.current) return;
    completingRef.current = true;
    try {
      const saved = await persistSprintCompletion('complete');
      if (!saved) return;
      const markedDone = await markCompletionCommitmentDone(saved);
      if (!markedDone || !isCurrentCompletion(saved)) return;
      showCompletionFeedback(saved, true);
      await setSprintCompletion(null);
      setSessionCommitments([]);
      endUnifiedSprint();
    } finally {
      completingRef.current = false;
    }
  };

  // Completion always closes this Sprint. A new Sprint needs a fresh choice.
  const completeAndContinue = completeTask;


  // Skip current task and move to next one while keeping timer running
  // The task is NOT marked as complete - it goes back to the queue
  const skipTask = () => {
    if (!activeTask || sprintCompletionRef.current) return;
    
    const skippedTask = activeTask;
    
    // Track analytics
    analytics.taskSkipped && analytics.taskSkipped(skippedTask.title);
    
    // Get the next task (excluding the skipped one temporarily)
    const getNextTask = () => {
      // Google Tasks (not the one we're skipping)
      const remainingGoogleTasks = googleTasks.filter(t => t.id !== skippedTask.googleTaskId);
      if (googleTasksConnected && remainingGoogleTasks.length > 0) {
        const sorted = [...remainingGoogleTasks].sort((a, b) => {
          if (a.due && b.due) return new Date(a.due) - new Date(b.due);
          if (a.due) return -1;
          if (b.due) return 1;
          return 0;
        });
        const task = sorted[0];
        return {
          id: task.id,
          googleTaskId: task.id,
          title: task.title,
          isGoogleTask: true,
          listId: task.listId,
          due: task.due,
          startedAt: Date.now()
        };
      }
      
      // Local commitments (not completed, not the one we're skipping)
      const remainingCommitments = commitments.filter(c => !c.completed && c.id !== skippedTask.id);
      if (remainingCommitments.length > 0) {
        const priorityOrder = { peak: 0, high: 1, medium: 2, low: 3, High: 1, Med: 2, Low: 3 };
        const sorted = [...remainingCommitments].sort((a, b) => 
          (priorityOrder[a.priority] || 2) - (priorityOrder[b.priority] || 2)
        );
        const task = sorted[0];
        return {
          id: task.id,
          title: task.title,
          isGoogleTask: false,
          priority: task.priority,
          startedAt: Date.now()
        };
      }
      
      return null;
    };
    
    const nextTask = getNextTask();
    const outcome = resolveSkipOutcome(nextTask);

    if (outcome.action === 'switch') {
      // Switch to the next task WITHOUT resetting the timer.
      globalSwitchTask(outcome.nextTask);
    } else {
      // Continuation model (deliberate): skip-last is NOT a terminating path.
      // The skipped task was the only one, so the local timer keeps running with
      // the SAME task, therefore the unified sprint (and any attached room)
      // stays live to mirror it. endUnifiedSprint is intentionally NOT called.
      // Surface an explicit, user-visible continuation so the still-running
      // sprint isn't invisible.
      toast.info('No other Commitments to switch to. Your Sprint continues with this Commitment.');
    }
  };

  // AI Classification function
  const classifyTaskWithAI = async (taskTitle, taskDescription = '') => {
    if (!hasProAccess(user)) {
      setAiError('AI Commitment classification is part of Pro.');
      return;
    }
    if (!taskTitle.trim()) return;
    
    setAiLoading(true);
    setAiError(null);
    
    try {
      const response = await fetch(`${API_URL}/api/tasks/classify`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          task_description: taskDescription ? `${taskTitle} - ${taskDescription}` : taskTitle,
          context: null
        })
      });
      
      if (!response.ok) {
        throw new Error('Failed to classify task');
      }
      
      const classification = await response.json();
      setAiClassification(classification);
      setShowAiSuggestion(true);
      
    } catch (error) {
      console.error('AI classification error:', error);
      setAiError('Failed to get AI suggestions. Please try again or set manually.');
    } finally {
      setAiLoading(false);
    }
  };

  // Apply AI suggestion to the commitment
  const applyAiSuggestion = () => {
    if (!aiClassification) return;
    
    // Map AI priority to our priority system
    const priorityMap = {
      'NON_NEGOTIABLE': 'peak',
      'FLEXIBLE': 'medium'
    };
    
    // Map cognitive capacity to priority for additional context
    const cognitiveMap = {
      'HIGH': 'high',
      'MEDIUM': 'medium',
      'LOW': 'low'
    };
    
    // Determine priority - use cognitive capacity for more granularity
    let priority = cognitiveMap[aiClassification.cognitive_capacity] || 'medium';
    if (aiClassification.priority === 'NON_NEGOTIABLE' && priority !== 'peak') {
      priority = 'high';
    }
    
    setNewCommitment(prev => ({
      ...prev,
      priority: priority,
      sprintSlot: aiClassification.sprint
    }));
    
    setShowAiSuggestion(false);
  };

  const [addingCommitment, setAddingCommitment] = useState(false);
  
  const handleAddCommitment = async () => {
    if (!newCommitment.title.trim()) return;
    setAddingCommitment(true);
    setCommitmentCreateError(null);

    // Use category-based sprint assignment, or manual override if set
    const sprintSlot = newCommitment.sprintSlot || getSprintFromCategory(newCommitment.category);
    
    // Combine date and time into ISO string if date is selected
    let deadlineISO = null;
    if (newCommitment.deadlineDate) {
      const date = new Date(newCommitment.deadlineDate);
      if (newCommitment.deadlineTime) {
        const [hours, minutes] = newCommitment.deadlineTime.split(':');
        date.setHours(parseInt(hours), parseInt(minutes), 0, 0);
      } else {
        date.setHours(23, 59, 59, 0); // Default to end of day
      }
      deadlineISO = date.toISOString();
    }
    
    // Temporary ID supports responsive entry while the server validates the
    // authoritative daily allowance.
    const tempId = `commit_${Date.now()}`;
    const commitment = {
      id: tempId,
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

    setCommitments(prev => [...prev, commitment]);

    const token = localStorage.getItem('ultradia-token');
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
      setCommitments(prev => prev.map(c =>
        c.id === tempId ? { ...c, id: savedCommitment.id } : c
      ));
      await invalidateCommitmentAllowance(user);
      // Attach selected People contacts (fail-open, never blocks the commitment).
      if (hasProAccess(user) && peopleEnabled && selectedContactIds.length > 0 && savedCommitment.id) {
        try {
          await fetch(`${API_URL}/api/people/commitments/${savedCommitment.id}/contacts`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ contact_ids: selectedContactIds }),
          });
          queryClient.invalidateQueries({ queryKey: ['people-due-today', uid] });
        } catch (_e) { /* fail-open */ }
      }
    } catch (error) {
      setCommitments(prev => prev.filter(c => c.id !== tempId));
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
    setShowAddCommitment(false);
    setAiClassification(null);
    setShowAiSuggestion(false);
    setAiError(null);
    setAddingCommitment(false);
    
    // Track analytics
    analytics.taskCreated('manual');
  };

  const handleQuickAddCommitment = async (title, recurrence = 'none', scheduledDate = null, destination = 'upsprint') => {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) return null;
    if (!token) throw new Error('Your sign-in expired. Sign in again to add this Commitment.');
    const payload = {
      title: cleanTitle,
      description: '',
      priority: 'medium',
      category: 'admin',
      sprint_slot: 4,
      estimated_minutes: 45,
      recurrence: recurrence === 'none' ? null : recurrence,
      scheduled_date: scheduledDate || undefined,
      google_sync_excluded: destination !== 'google',
      ...(destination === 'google' ? { save_destination: 'google' } : {}),
    };
    const response = await fetch(`${API_URL}/api/commitments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw await readApiError(response, 'Could not add this Commitment.');
    const saved = await response.json();
    const created = {
      id: saved.id,
      title: saved.title || cleanTitle,
      description: saved.description || '',
      priority: saved.priority || 'medium',
      category: saved.category || 'admin',
      sprintSlot: saved.sprint_slot || 4,
      estimatedMins: saved.estimated_minutes || 45,
      completed: false,
      recurrence: saved.recurrence || payload.recurrence,
      scheduled_date: saved.scheduled_date || scheduledDate || null,
      deadline: saved.deadline || null,
      importedFromGoogle: saved.imported_from_google === true,
      google_task_id: saved.google_task_id || null,
      google_list_id: saved.google_list_id || null,
      googleSaveNotice: saved.google_save_notice || '',
    };
    setCommitments((previous) => [...previous, created]);
    await invalidateCommitmentAllowance(user);
    analytics.taskCreated('manual');
    return created;
  };

  const whatsNext = getWhatsNext();
  const currentSprint = getCurrentSprint();
  const todayCommitments = commitments.filter(c => !c.completed);
  const completedToday = commitments.filter(c => c.completed);
  
  // Combine local commitments with Google Tasks for display
  const pendingGoogleTasks = googleTasks.filter(t => t.status !== 'completed');
  const completedGoogleTasks = googleTasks.filter(t => t.status === 'completed');

  // Colors - Linear-inspired
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--section-tint)]';
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';


  return {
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
    commitmentAllowance: allowanceQuery.data,
    commitmentAllowanceLoading: allowanceQuery.isLoading,
    commitmentAllowanceError: allowanceQuery.error,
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
    handleWhatsNextClick,
    handleSprintStart,
    coachSuggestion,
    coachLoading,
    coachError,
    requestCoachSuggestion,
    startCoachSuggestion,
    dismissCoachSuggestion,
    startTask,
    sessionCommitments,
    unifiedSprintId,
    addRoomToSprint,
    addingRoomToSprint,
    pauseTimer,
    resumeTimer,
    stopTask,
    completeTask,
    completeAndContinue,
    finishSprint,
    isSavingSprint: !!sprintCompletion && !sprintCompletion.error,
    sprintCompletionError: sprintCompletion?.error || null,
    sprintSaveConfirmed: !!sprintCompletion?.saved,
    retrySprintCompletion: () => {
      const action = sprintCompletionRef.current?.action;
      if (action === 'complete') return completeTask();
      if (action === 'continue') return completeAndContinue();
      return finishSprint();
    },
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
    // People CRM additions:
    uid,
    selectedContactIds,
    setSelectedContactIds,
    pendingPeopleNote,
    setPendingPeopleNote,
  };
}
