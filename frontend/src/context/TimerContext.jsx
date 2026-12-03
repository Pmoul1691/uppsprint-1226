import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from 'react';
import { SPRINT_SCHEDULE, getCurrentSprintInSchedule, FOCUS_MINUTES, RECOVERY_MINUTES } from '../utils/constants';
import { isDndActive } from '../lib/dnd';
import { createIdempotencyKey } from '../lib/idempotency';
import { readSprintCheckpoint, writeSprintCheckpoint, clearSprintCheckpoint, withSprintLock, sprintCheckpointRevision, sprintCheckpointKey, SPRINT_CHECKPOINT_KEY } from './sprintPersistence';
import { advanceSprintClock } from './sprintClock';
import { unlockSprintAudio, playSprintChime } from '../lib/sprintChimes';
import { toast } from '../lib/toast';

const TimerContext = createContext(null);
const TimerTickContext = createContext(null);

export const useTimer = () => {
  const context = useContext(TimerContext);
  if (!context) {
    throw new Error('useTimer must be used within a TimerProvider');
  }
  return context;
};

// Per-second ticking values (timeRemaining + getProgress) live in their own
// context so ONLY the timer *display* re-renders each second, not every
// useTimer() consumer (FocusPage and its whole subtree used to re-render once a
// second). Display leaves (FloatingTimer, ActiveTimerCard, BrainHealthPopup)
// subscribe via useTimerTick; everyone else uses the stable useTimer().
export const useTimerTick = () => {
  const context = useContext(TimerTickContext);
  if (!context) {
    throw new Error('useTimerTick must be used within a TimerProvider');
  }
  return context;
};

// Helper to determine current sprint based on time (day-start aware).
const getCurrentSprintId = () => {
  const current = getCurrentSprintInSchedule();
  // Default to first sprint if outside the day's windows.
  return current ? current.id : 1;
};

// Helper to get default duration from saved settings
const getDefaultDuration = () => {
  return FOCUS_MINUTES;
};

// Helper to get default break duration from saved settings
const getDefaultBreakDuration = () => {
  return RECOVERY_MINUTES;
};

export const TimerProvider = ({ children, ownerId }) => {
  const [activeTask, setActiveTask] = useState(null);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [timeRemaining, setTimeRemaining] = useState(0);
  const [timerPhase, setTimerPhase] = useState('execution'); // 'execution' or 'recovery'
  const [selectedDuration, setSelectedDuration] = useState(() => getDefaultDuration());
  const [selectedBreak, setSelectedBreak] = useState(() => getDefaultBreakDuration());
  const [sprintStartTime, setSprintStartTime] = useState(null);
  // Pending saves must survive navigation between member tabs. Keep the retry
  // identity and frozen focus duration here, alongside the timer, not in a page.
  const sprintCompletionRef = useRef(null);
  const checkpointRef = useRef(null);
  const persistRef = useRef(() => {});
  const revisionRef = useRef(null);
  const reconcileRef = useRef(() => false);
  const transactionRef = useRef(action => action());
  const mountedRef = useRef(true);
  const [sprintCompletion, setSprintCompletionState] = useState(null);
  const setSprintCompletion = useCallback((completion) => transactionRef.current(() => {
    if (ownerRef.current && completion && !checkpointRef.current?.activeTask) return false;
    const currentTask = checkpointRef.current?.activeTask;
    if (ownerRef.current && completion && (completion.ownerId !== ownerRef.current ||
        completion.task?.id !== currentTask?.id ||
        completion.task?.startedAt !== currentTask?.startedAt)) return false;
    if (completion?.ownerVersion !== undefined &&
        completion.ownerVersion !== sprintOwnerVersionRef.current) return false;
    const previous = sprintCompletionRef.current;
    if (!completion && previous?.saved) {
      // Releasing a confirmed transaction is terminal in the SAME locked write.
      // Never publish an intermediate, resumable copy of the old segment.
      checkpointRef.current = null;
      runningClockRef.current = null;
      timeRemainingRef.current = 0;
      focusSecondsRef.current = 0;
      taskBaselineRef.current = 0;
      setActiveTask(null);
      setTimeRemaining(0);
      setIsTimerRunning(false);
      setTimerPhase('execution');
      setSprintStartTime(null);
    }
    if (previous && completion) {
      // Once frozen, retry inputs and a confirmed response only move forward.
      completion = { ...completion, task: previous.task, payload: previous.payload,
        meta: previous.meta, action: previous.action, durationMinutes: previous.durationMinutes,
        saved: previous.saved || completion.saved };
    }
    if (completion) {
      runningClockRef.current = null;
      setIsTimerRunning(false);
    }
    sprintCompletionRef.current = completion;
    setSprintCompletionState(completion);
    // Flush before the caller sends a request: a response may be lost even
    // before React commits the saving state.
    persistRef.current();
    return true;
  }, sprintCompletionRef.current?.meta?.completion_event_id), []);
  const [focusMetrics, setFocusMetrics] = useState({
    tabSwitches: 0,
    timeAway: 0, // seconds spent away from page
    lastVisibleTime: Date.now()
  });

  // Mirror of timeRemaining for event handlers / callbacks that need the latest
  // seconds WITHOUT subscribing to the per-second tick (keeps their identity
  // stable so the memoized stable context doesn't churn every second).
  const timeRemainingRef = useRef(timeRemaining);
  const runningClockRef = useRef(null);
  useEffect(() => {
    timeRemainingRef.current = timeRemaining;
  }, [timeRemaining]);

  // Focus counts unpaused execution, including work in other tabs/apps.
  // Recovery and manual pauses never count. Elapsed time is bounded by the
  // execution deadline, never inferred from a server record or task.startedAt.
  // taskBaselineRef marks the accumulator value when the current task started, so
  // multi-task "complete & continue" sprints attribute only each task's own time.
  const focusSecondsRef = useRef(0);
  const taskBaselineRef = useRef(0);
  const ownerRef = useRef(ownerId);
  const sprintOwnerVersionRef = useRef(0);
  const commandVersionRef = useRef(0);
  const hydratedRef = useRef(false);
  const applyCheckpoint = useCallback((restored) => {
    checkpointRef.current = restored;
    sprintCompletionRef.current = restored?.sprintCompletion || null;
    setSprintCompletionState(restored?.sprintCompletion || null);
    setActiveTask(restored?.activeTask || null);
    const catchUp = restored?.runningClock
      ? advanceSprintClock(restored.runningClock, Date.now(), restored.selectedBreak * 60)
      : null;
    runningClockRef.current = catchUp?.clock || null;
    if (restored && catchUp) {
      checkpointRef.current = { ...restored, timerPhase: catchUp.phase, timeRemaining: catchUp.remaining };
    }
    setIsTimerRunning(!!runningClockRef.current);
    timeRemainingRef.current = catchUp?.remaining ?? restored?.timeRemaining ?? 0;
    setTimeRemaining(timeRemainingRef.current);
    setTimerPhase(catchUp?.phase || restored?.timerPhase || 'execution');
    setSprintStartTime(restored?.sprintStartTime || null);
    if (restored) {
      setSelectedDuration(restored.selectedDuration);
      setSelectedBreak(restored.selectedBreak);
    }
    focusSecondsRef.current = Math.min(
      (restored?.selectedDuration || FOCUS_MINUTES) * 60,
      (restored?.focusSeconds || 0) + (catchUp?.executionSeconds || 0)
    );
    taskBaselineRef.current = restored?.taskBaseline || 0;
  }, []);
  useLayoutEffect(() => {
    if (hydratedRef.current && ownerRef.current === ownerId) return;
    if (hydratedRef.current) {
      if (ownerRef.current) clearSprintCheckpoint(ownerRef.current);
      sprintOwnerVersionRef.current += 1;
    }
    hydratedRef.current = true;
    ownerRef.current = ownerId;
    const restored = readSprintCheckpoint(ownerId, sprintOwnerVersionRef.current);
    applyCheckpoint(restored);
    revisionRef.current = sprintCheckpointRevision(ownerId);
  }, [ownerId, setSprintCompletion, applyCheckpoint]);

  persistRef.current = () => {
    if (!ownerId || !mountedRef.current || ownerRef.current !== ownerId) return;
    if (sprintCheckpointRevision(ownerId) !== revisionRef.current) return;
    if (!checkpointRef.current?.activeTask) {
      clearSprintCheckpoint(ownerId);
      revisionRef.current = sprintCheckpointRevision(ownerId);
      return;
    }
    writeSprintCheckpoint(ownerId, {
      ...checkpointRef.current,
      timeRemaining: timeRemainingRef.current,
      runningClock: runningClockRef.current,
      timerPhase: runningClockRef.current?.phase || checkpointRef.current?.timerPhase || 'execution',
      focusSeconds: focusSecondsRef.current,
      taskBaseline: taskBaselineRef.current,
      sprintCompletion: sprintCompletionRef.current,
    });
    revisionRef.current = sprintCheckpointRevision(ownerId);
  };
  reconcileRef.current = () => {
    if (sprintCheckpointRevision(ownerId) === revisionRef.current) return false;
    commandVersionRef.current += 1;
    const restored = readSprintCheckpoint(ownerId, sprintOwnerVersionRef.current);
    if (checkpointRef.current?.activeTask?.completionEventId !== restored?.activeTask?.completionEventId) {
      sprintOwnerVersionRef.current += 1;
      if (restored?.sprintCompletion) restored.sprintCompletion.ownerVersion = sprintOwnerVersionRef.current;
    }
    applyCheckpoint(restored);
    revisionRef.current = sprintCheckpointRevision(ownerId);
    return true;
  };
  transactionRef.current = (action, completionEventId) => {
    const owner = ownerId;
    const version = sprintOwnerVersionRef.current;
    const commandVersion = commandVersionRef.current;
    const unavailable = () => {
      if (mountedRef.current) toast.error(
        "Your Sprint hasn't changed. Allow browser storage, then try again.",
        { id: 'sprint-coordination-unavailable' },
      );
      return false;
    };
    try {
      const result = withSprintLock(owner, () => {
        if (!mountedRef.current || ownerRef.current !== owner) return false;
        const changed = reconcileRef.current();
        if (version !== sprintOwnerVersionRef.current) return false;
        // A stale click must not act on a different segment or undo a pause.
        // A response for the SAME frozen attempt may merge across harmless
        // checkpoint flushes, even while another tab is retrying that attempt.
        if ((changed || commandVersion !== commandVersionRef.current) &&
            (!completionEventId ||
             sprintCompletionRef.current?.meta?.completion_event_id !== completionEventId)) return false;
        const before = checkpointRef.current ? {
          ...checkpointRef.current, timeRemaining: timeRemainingRef.current,
          runningClock: runningClockRef.current, focusSeconds: focusSecondsRef.current,
          taskBaseline: taskBaselineRef.current, sprintCompletion: sprintCompletionRef.current,
        } : null;
        try { return action(); } catch (error) {
          applyCheckpoint(before);
          throw error;
        }
      });
      return result?.catch ? result.catch(unavailable) : result;
    } catch (_) { return unavailable(); }
  };

  useEffect(() => {
    const receive = event => {
      if (!event || event.type !== 'storage' || event.key === SPRINT_CHECKPOINT_KEY ||
          event.key === sprintCheckpointKey(ownerRef.current) || event.key === null) {
        reconcileRef.current();
      }
    };
    window.addEventListener('storage', receive);
    window.addEventListener('pageshow', receive);
    window.addEventListener('focus', receive);
    document.addEventListener('visibilitychange', receive);
    return () => {
      window.removeEventListener('storage', receive);
      window.removeEventListener('pageshow', receive);
      window.removeEventListener('focus', receive);
      document.removeEventListener('visibilitychange', receive);
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (sprintCompletionRef.current) {
      sprintCompletionRef.current.ownerVersion = sprintOwnerVersionRef.current;
    }
    const flush = () => transactionRef.current(() => persistRef.current());
    const hide = () => {
      if (document.hidden) flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hide);
    return () => {
      mountedRef.current = false;
      sprintOwnerVersionRef.current += 1;
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  // Track page visibility (tab switches / navigate away)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        // User navigated away or switched tab
        setFocusMetrics(prev => ({
          ...prev,
          tabSwitches: prev.tabSwitches + 1,
          lastVisibleTime: Date.now()
        }));
        console.log('User navigated away during sprint');
      } else {
        // User returned to page
        const timeAwayMs = Date.now() - focusMetrics.lastVisibleTime;
        const timeAwaySec = Math.round(timeAwayMs / 1000);
        setFocusMetrics(prev => ({
          ...prev,
          timeAway: prev.timeAway + timeAwaySec,
          lastVisibleTime: Date.now()
        }));
        console.log(`User returned after ${timeAwaySec} seconds`);
      }
    };

    // Only track when timer is running
    if (isTimerRunning) {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isTimerRunning, focusMetrics.lastVisibleTime]);

  // Reset focus metrics when sprint starts
  const resetFocusMetrics = useCallback(() => {
    setFocusMetrics({
      tabSwitches: 0,
      timeAway: 0,
      lastVisibleTime: Date.now()
    });
  }, []);

  // Refresh selected duration from settings (called after SprintSettings save)
  const refreshDurationFromSettings = useCallback(() => {
    if (!isTimerRunning) {
      setSelectedDuration(getDefaultDuration());
      setSelectedBreak(getDefaultBreakDuration());
    }
  }, [isTimerRunning]);

  // Get the current sprint ID for the UI
  const currentSprintId = getCurrentSprintId();

  const syncClock = useCallback(() => {
    const update = advanceSprintClock(runningClockRef.current, Date.now(), selectedBreak * 60);
    if (!update) return;
    runningClockRef.current = update.clock;
    timeRemainingRef.current = update.remaining;
    focusSecondsRef.current = Math.min(selectedDuration * 60, focusSecondsRef.current + update.executionSeconds);
    setTimeRemaining(update.remaining);
    setTimerPhase(update.phase);
    setIsTimerRunning(!!update.clock);
    if (checkpointRef.current) checkpointRef.current.timerPhase = update.phase;
    // A cue is owned only after its phase update is durably shared.
    persistRef.current();
    // Do not replay old alarms after a long suspension or closed-browser return.
    if (update.transition && Date.now() - update.transition.at < 15000) {
      playSprintChime(update.transition.kind);
      if (!isDndActive() && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(update.transition.kind === 'recovery' ? 'Recovery starts now' : 'Sprint finished', {
            body: update.transition.kind === 'recovery'
              ? 'Step away for your recovery break.' : 'Ready for your next Sprint?',
          });
        } catch (_) { /* Browser notification failures must not interrupt the clock. */ }
      }
    }
  }, [selectedBreak, selectedDuration]);

  useEffect(() => {
    if (!isTimerRunning) return undefined;
    const catchUp = () => transactionRef.current(syncClock);
    const interval = setInterval(catchUp, 1000);
    document.addEventListener('visibilitychange', catchUp);
    window.addEventListener('pageshow', catchUp);
    window.addEventListener('focus', catchUp);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', catchUp);
      window.removeEventListener('pageshow', catchUp);
      window.removeEventListener('focus', catchUp);
    };
  }, [isTimerRunning, syncClock]);

  // A restored running Sprint may not have audio permission in this document
  // until the member next clicks or types. Never block the clock on permission.
  useEffect(() => {
    if (!activeTask) return undefined;
    document.addEventListener('pointerdown', unlockSprintAudio);
    document.addEventListener('keydown', unlockSprintAudio);
    return () => {
      document.removeEventListener('pointerdown', unlockSprintAudio);
      document.removeEventListener('keydown', unlockSprintAudio);
    };
  }, [!!activeTask]);

  // Start a new sprint with a task
  const startTask = useCallback((task, duration = selectedDuration, breakDuration = selectedBreak) => {
    unlockSprintAudio();
    return transactionRef.current(() => {
    // Preserve Today’s explicit length choice inside the coordinated change.
    const chosenLength = [30, 45, 60, 75].includes(Number(task?.sprintLengthMin)) ? Number(task.sprintLengthMin) : null;
    duration = process.env.NODE_ENV === 'development' && task?.preview_test === true ? 5 : (chosenLength || FOCUS_MINUTES);
    breakDuration = RECOVERY_MINUTES;
    if (sprintCompletionRef.current) return false;
    unlockSprintAudio();
    runningClockRef.current = { phase: 'execution', deadline: Date.now() + duration * 60000, accountedAt: Date.now() };
    timeRemainingRef.current = duration * 60;
    focusSecondsRef.current = 0;
    taskBaselineRef.current = 0;
    const nextTask = {
      ...task,
      completionEventId: createIdempotencyKey(),
      startedAt: Date.now()
    };
    setActiveTask(nextTask);
    setSelectedDuration(duration);
    setSelectedBreak(breakDuration);
    setTimeRemaining(duration * 60);
    setTimerPhase('execution');
    setIsTimerRunning(true);
    setSprintStartTime(Date.now());
    checkpointRef.current = { activeTask: nextTask, selectedDuration: duration,
      selectedBreak: breakDuration, sprintStartTime: Date.now(), timerPhase: 'execution' };
    persistRef.current();
    resetFocusMetrics(); // Reset tracking for new sprint
    return true;
    });
  }, [selectedDuration, selectedBreak]);

  // Pause the timer
  const pauseTimer = useCallback(() => transactionRef.current(() => {
    syncClock();
    runningClockRef.current = null;
    setIsTimerRunning(false);
    persistRef.current();
  }), [syncClock]);

  // Resume the timer. Reads timeRemainingRef (not timeRemaining state) so this
  // callback's identity stays stable across ticks, otherwise toggleTimer (which
  // depends on it) would be recreated every second and defeat the memo split.
  const resumeTimer = useCallback(() => {
    unlockSprintAudio();
    return transactionRef.current(() => {
    if (!sprintCompletionRef.current && !runningClockRef.current &&
        checkpointRef.current?.activeTask && timeRemainingRef.current > 0) {
      unlockSprintAudio();
      runningClockRef.current = {
        phase: checkpointRef.current?.timerPhase || timerPhase,
        deadline: Date.now() + timeRemainingRef.current * 1000, accountedAt: Date.now(),
      };
      setIsTimerRunning(true);
      persistRef.current();
    }
    });
  }, [activeTask, timerPhase]);

  // Toggle timer running state
  const toggleTimer = useCallback(() => {
    if (isTimerRunning) {
      pauseTimer();
    } else {
      resumeTimer();
    }
  }, [isTimerRunning, pauseTimer, resumeTimer]);

  // Complete the current task/sprint
  const completeTask = useCallback(() => transactionRef.current(() => {
    if (sprintCompletionRef.current) return null;
    syncClock();
    runningClockRef.current = null;
    timeRemainingRef.current = 0;
    const completedTask = activeTask;
    // Active focus minutes for this task = accumulator delta since it started.
    const activeSec = Math.max(0, focusSecondsRef.current - taskBaselineRef.current);
    const duration = activeTask?.startedAt
      ? Math.max(1, Math.round(activeSec / 60))
      : selectedDuration;
    
    setActiveTask(null);
    setIsTimerRunning(false);
    setTimeRemaining(0);
    setTimerPhase('execution');
    setSprintStartTime(null);
    focusSecondsRef.current = 0;
    taskBaselineRef.current = 0;
    checkpointRef.current = null;
    persistRef.current();
    
    return { task: completedTask, durationMinutes: duration };
  }), [activeTask, selectedDuration, syncClock]);

  // Active focus minutes for the CURRENT task so far, without mutating any state.
  // Used by "complete & continue" to log the just-finished task before switching.
  const getActiveTaskMinutes = useCallback(() => {
    reconcileRef.current();
    const elapsed = advanceSprintClock(runningClockRef.current, Date.now(), selectedBreak * 60);
    const activeSec = Math.max(0, Math.min(selectedDuration * 60,
      focusSecondsRef.current + (elapsed?.executionSeconds || 0)) - taskBaselineRef.current);
    return activeTask?.startedAt ? Math.max(1, Math.round(activeSec / 60)) : selectedDuration;
  }, [activeTask, selectedDuration, selectedBreak]);

  // Switch to a new task WITHOUT resetting the timer
  const switchTask = useCallback((newTask) => transactionRef.current(() => {
    if (sprintCompletionRef.current) return null;
    syncClock();
    const completedTask = activeTask;
    // Per-task active focus minutes = accumulator delta since THIS task started.
    const activeSec = Math.max(0, focusSecondsRef.current - taskBaselineRef.current);
    const duration = activeTask?.startedAt
      ? Math.max(1, Math.round(activeSec / 60))
      : 0;
    // The next task's focus starts accruing from here.
    taskBaselineRef.current = focusSecondsRef.current;
    
    // Set the new task but keep timer running with same time remaining
    const nextTask = {
      ...newTask,
      completionEventId: createIdempotencyKey(),
      startedAt: Date.now()
    };
    setActiveTask(nextTask);
    checkpointRef.current = { ...checkpointRef.current, activeTask: nextTask };
    persistRef.current();
    // Timer continues counting down - don't reset timeRemaining or isTimerRunning
    
    return { task: completedTask, durationMinutes: duration };
  }), [activeTask, syncClock]);

  // Abandon/cancel the current sprint
  const abandonSprint = useCallback(() => transactionRef.current(() => {
    if (sprintCompletionRef.current) return;
    runningClockRef.current = null;
    timeRemainingRef.current = 0;
    setActiveTask(null);
    setIsTimerRunning(false);
    setTimeRemaining(0);
    setTimerPhase('execution');
    setSprintStartTime(null);
    focusSecondsRef.current = 0;
    taskBaselineRef.current = 0;
    checkpointRef.current = null;
    persistRef.current();
  }), []);

  // Skip the break phase
  const skipBreak = useCallback(() => transactionRef.current(() => {
    if (sprintCompletionRef.current) return;
    if (timerPhase === 'recovery') {
      runningClockRef.current = null;
      timeRemainingRef.current = 0;
      setTimerPhase('execution');
      setTimeRemaining(0);
      setIsTimerRunning(false);
      checkpointRef.current = { ...checkpointRef.current, timerPhase: 'execution' };
      persistRef.current();
    }
  }), [timerPhase]);

  // Format time as MM:SS
  const formatTime = useCallback((seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }, []);

  // Calculate progress percentage
  const getProgress = useCallback(() => {
    const totalSeconds = timerPhase === 'execution' 
      ? selectedDuration * 60 
      : selectedBreak * 60;
    if (totalSeconds === 0) return 0;
    return ((totalSeconds - timeRemaining) / totalSeconds) * 100;
  }, [timerPhase, selectedDuration, selectedBreak, timeRemaining]);

  // Stable context, everything EXCEPT the per-second tick. Memoized so its
  // identity only changes on real transitions (start/pause/phase/duration/etc.),
  // not every second. Consumers that need the latest seconds inside an event
  // handler read timeRemainingRef.current.
  const stableValue = useMemo(() => ({
    // State
    activeTask,
    isTimerRunning,
    timerPhase,
    selectedDuration,
    selectedBreak,
    sprintStartTime,
    currentSprintId,
    focusMetrics,  // Tab switch tracking
    timeRemainingRef,
    sprintCompletion,
    sprintCompletionRef,
    sprintOwnerVersionRef,
    setSprintCompletion,

    // Setters
    setActiveTask,
    setSelectedDuration,
    setSelectedBreak,

    // Actions
    startTask,
    switchTask,  // Switch task without resetting timer
    pauseTimer,
    resumeTimer,
    toggleTimer,
    completeTask,
    getActiveTaskMinutes,  // Read current task's active focus minutes (no mutation)
    abandonSprint,
    skipBreak,
    refreshDurationFromSettings,
    resetFocusMetrics,

    // Utilities
    formatTime,
  }), [
    activeTask, isTimerRunning, timerPhase, selectedDuration, selectedBreak,
    sprintCompletion, setSprintCompletion,
    sprintStartTime, currentSprintId, focusMetrics, timeRemainingRef,
    setActiveTask, setSelectedDuration, setSelectedBreak,
    startTask, switchTask, pauseTimer, resumeTimer, toggleTimer, completeTask,
    getActiveTaskMinutes, abandonSprint, skipBreak, refreshDurationFromSettings,
    resetFocusMetrics, formatTime,
  ]);

  // Ticking context, re-renders its subscribers every second by design.
  const tickValue = useMemo(() => ({
    timeRemaining,
    getProgress,
  }), [timeRemaining, getProgress]);

  return (
    <TimerContext.Provider value={stableValue}>
      <TimerTickContext.Provider value={tickValue}>
        {children}
      </TimerTickContext.Provider>
    </TimerContext.Provider>
  );
};

export default TimerContext;
