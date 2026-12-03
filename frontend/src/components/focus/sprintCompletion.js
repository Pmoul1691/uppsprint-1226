// A completion is one immutable attempt, including retries after a lost response.
// Its snapshot lives in TimerContext so changing tabs cannot discard the retry key.
export function createCompletionSnapshot(task, durationMinutes, wasRunning, action, meta, ownerId) {
  return {
    task: JSON.parse(JSON.stringify(task)),
    durationMinutes,
    wasRunning,
    action,
    ownerId,
    meta: { ...meta },
    payload: {
      sprint_number: 1,
      date: new Date().toISOString().split('T')[0],
      duration_minutes: durationMinutes,
      completion_event_id: meta.completion_event_id,
      timezone: meta.timezone,
      local_date: meta.local_date,
      local_hour: meta.local_hour,
    },
    saving: true,
    error: null,
  };
}

export async function saveCompletionSnapshot(snapshot, apiUrl, token) {
  if (!token) throw new Error('Sign in again to save your Sprint. Your timer is still here.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${apiUrl}/api/sprints/quick-complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot.payload),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Sprint save failed');
    const data = await response.json();
    if (!data?.log_id) throw new Error('Sprint save was not confirmed');
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function completionFetch(url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}