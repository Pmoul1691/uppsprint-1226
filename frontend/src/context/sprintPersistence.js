// One browser-local, authenticated-owner checkpoint. Never restore from server live records.
export const SPRINT_CHECKPOINT_KEY = 'upsprint-member-sprint-v1';
export const SPRINT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const COMPLETION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const numberIn = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const taskValid = task => task && typeof task === 'object' &&
  typeof task.title === 'string' && task.title.length <= 10000 &&
  numberIn(task.startedAt, 1, Number.MAX_SAFE_INTEGER);
export const sprintCheckpointKey = ownerId =>
  ownerId ? `${SPRINT_CHECKPOINT_KEY}:${encodeURIComponent(ownerId)}` : SPRINT_CHECKPOINT_KEY;

function checkpointRaw(ownerId) {
  const scoped = localStorage.getItem(sprintCheckpointKey(ownerId));
  if (scoped || !ownerId) return scoped;
  const legacy = localStorage.getItem(SPRINT_CHECKPOINT_KEY);
  if (!legacy) return null;
  try { return JSON.parse(legacy).ownerId === ownerId ? legacy : null; } catch (_) { return null; }
}

export function clearSprintCheckpoint(ownerId) {
    const saved = checkpointRaw(ownerId);
    if (ownerId && saved) {
      try { if (JSON.parse(saved).ownerId !== ownerId) return; } catch (_) { /* Discard corrupt own data. */ }
    }
    const legacy = localStorage.getItem(SPRINT_CHECKPOINT_KEY);
    let legacyOwner;
    try { legacyOwner = legacy && JSON.parse(legacy).ownerId; } catch (_) { /* Leave unknown legacy owners alone. */ }
    if (!ownerId || legacyOwner === ownerId) {
      localStorage.removeItem(SPRINT_CHECKPOINT_KEY);
    }
    localStorage.removeItem(sprintCheckpointKey(ownerId));
    try {
      const savedOwner = saved && JSON.parse(saved).ownerId;
      if (typeof savedOwner === 'string') localStorage.removeItem(`ultradia-unified-sprint-id:${savedOwner}`);
    } catch (_) { /* Auxiliary room mapping is not the timer checkpoint. */ }
}

export function writeSprintCheckpoint(ownerId, state) {
  if (!ownerId || !state?.activeTask) {
    clearSprintCheckpoint(ownerId);
    return;
  }
    localStorage.setItem(sprintCheckpointKey(ownerId), JSON.stringify({
      ...state, version: 1, ownerId, savedAt: Date.now(),
    }));
    try {
      const legacy = localStorage.getItem(SPRINT_CHECKPOINT_KEY);
      if (legacy && JSON.parse(legacy).ownerId === ownerId) localStorage.removeItem(SPRINT_CHECKPOINT_KEY);
    } catch (_) { /* Scoped checkpoint was committed; legacy cleanup can retry later. */ }
}

export function readSprintCheckpoint(ownerId, ownerVersion = 0) {
  if (!ownerId) return null;
  try {
    const raw = checkpointRaw(ownerId);
    if (!raw) return null;
    const s = JSON.parse(raw);
    // Another signed-in tab must never delete this member's checkpoint.
    if (s.ownerId !== ownerId) {
      localStorage.removeItem(sprintCheckpointKey(ownerId));
      return null;
    }
    const p = s.sprintCompletion;
    const age = Date.now() - s.savedAt;
    if (!ownerId || s.version !== 1 || s.ownerId !== ownerId ||
        !numberIn(age, 0, p ? COMPLETION_MAX_AGE_MS : SPRINT_MAX_AGE_MS) ||
        !taskValid(s.activeTask) ||
        !['execution', 'recovery'].includes(s.timerPhase) ||
        !numberIn(s.selectedDuration, 1, 180) || !numberIn(s.selectedBreak, 1, 180) ||
        !numberIn(s.timeRemaining, 0, (s.timerPhase === 'execution' ? s.selectedDuration : s.selectedBreak) * 60) ||
        !numberIn(s.focusSeconds, 0, 180 * 60) ||
        !numberIn(s.taskBaseline, 0, s.focusSeconds) ||
        !numberIn(s.sprintStartTime, 1, Number.MAX_SAFE_INTEGER)) throw new Error('Invalid checkpoint');
    if (p) {
      if (p.ownerId !== ownerId || !taskValid(p.task) ||
          p.task.id !== s.activeTask.id || p.task.startedAt !== s.activeTask.startedAt ||
          !['finish', 'complete', 'continue'].includes(p.action) ||
          !numberIn(p.durationMinutes, 1, 180) ||
          !p.meta || typeof p.meta.completion_event_id !== 'string' ||
          !p.meta.completion_event_id || p.meta.completion_event_id.length > 200 ||
          p.payload?.completion_event_id !== p.meta.completion_event_id ||
          p.payload.duration_minutes !== p.durationMinutes ||
          p.payload.sprint_number !== 1 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(p.payload.date) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(p.payload.local_date) ||
          typeof p.payload.timezone !== 'string' ||
          !numberIn(p.payload.local_hour, 0, 23) ||
          (p.saved && (typeof p.saved.log_id !== 'string' || !p.saved.log_id))) {
        throw new Error('Invalid completion');
      }
      // In-flight promises do not survive a browser restart. Keep the frozen
      // payload and confirmed response, but require an explicit retry.
      s.sprintCompletion = {
        ...p, ownerVersion, saving: false, wasRunning: false,
        error: p.saved
          ? "Your Sprint is saved. Retry to finish updating your Commitment."
          : "Your Sprint is paused. Retry saving when you're ready.",
      };
    }
    // Legacy checkpoints have no deadline and still restore paused. Pending
    // saves always stay paused and retain their frozen completion payload.
    if (s.runningClock != null) {
      const c = s.runningClock;
      if (p) s.runningClock = null;
      else if (!['execution', 'recovery'].includes(c.phase) || c.phase !== s.timerPhase ||
          !numberIn(c.deadline, 1, Number.MAX_SAFE_INTEGER) ||
          !numberIn(c.accountedAt, 1, s.savedAt) ||
          c.deadline < c.accountedAt ||
          c.deadline - c.accountedAt > (c.phase === 'execution' ? s.selectedDuration : s.selectedBreak) * 60000 + 1000) {
        throw new Error('Invalid running clock');
      }
    }
    // Older checkpoints predate segment identity. Derive the same key in every
    // restored tab rather than making each copy look like new focused work.
    if (!s.activeTask.completionEventId) {
      const taskKey = String(s.activeTask.id || 'intention').replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 48);
      s.activeTask.completionEventId = p?.meta?.completion_event_id ||
        `restored:${s.sprintStartTime}:${s.activeTask.startedAt}:${taskKey}`;
    }
    return s;
  } catch (_) {
    try { clearSprintCheckpoint(ownerId); } catch (_) { /* Hydration cannot write in locked-down storage. */ }
    return null;
  }
}

// All read/modify/write operations (including phase cues) run inside a member-
// scoped lock. Do not replace this with a localStorage lease: two processes can
// both read an expired lease before either writes it.
export function withSprintLock(ownerId, action) {
  if (ownerId && typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(`upsprint-member-sprint:${encodeURIComponent(ownerId)}`, action);
  }
  if (!ownerId) return action();
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Browser coordination unavailable'));
  }
  // IndexedDB read/write transactions also serialize across browser processes.
  // Keep the callback synchronous so the transaction covers the entire change.
  return new Promise((resolve, reject) => {
    let blocked = false;
    const open = indexedDB.open('upsprint-sprint-coordination', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('mutex');
    open.onerror = () => reject(new Error('Browser coordination unavailable'));
    open.onblocked = () => { blocked = true; reject(new Error('Browser coordination blocked')); };
    open.onsuccess = () => {
      const db = open.result;
      if (blocked) { db.close(); return; }
      const tx = db.transaction('mutex', 'readwrite');
      let result = false;
      tx.objectStore('mutex').get('checkpoint').onsuccess = () => {
        try { result = action(); } catch (error) { tx.abort(); reject(error); }
      };
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onabort = tx.onerror = () => { db.close(); reject(new Error('Browser coordination interrupted')); };
    };
  });
}

export function sprintCheckpointRevision(ownerId) {
  try { return checkpointRaw(ownerId); } catch (_) { return null; }
}