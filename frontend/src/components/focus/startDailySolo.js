const API = process.env.REACT_APP_BACKEND_URL || '';

// Explicit solo entry points still need a server-owned daily Sprint so pause
// state, closing results, and Circle posting use the same path as Today.
export async function startDailySolo({ userId, scope, title, commitmentId, operationId, handoff = true, focusMinutes = null }) {
  const token = localStorage.getItem('ultradia-token') || '';
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const request = async (path, options = {}) => {
    const response = await fetch(`${API}/api/sprint-days/${path}`, {
      credentials: 'include', headers, ...options,
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.detail || 'Your Sprint could not be started. Try again.');
    return body;
  };
  const day = await request(`today?scope=${encodeURIComponent(scope)}`);
  const data = await request('start', { method: 'POST', body: JSON.stringify({
    scope, count: day.count || 2, mode: 'solo', intention: title,
    operation_id: operationId, ...(focusMinutes ? { focus_minutes: focusMinutes } : {}),
    ...(commitmentId ? { commitment_id: String(commitmentId) } : {}),
  }) });
  if (!data.session?.commitment_id || !data.session?.id) {
    throw new Error('Your Commitment was not confirmed. Refresh Today before trying again.');
  }
  if ((localStorage.getItem('ultradia-token') || '') !== token) {
    throw new Error('Your account changed. Open Today and start again.');
  }
  const session = { ...data.session, user_id: userId };
  localStorage.setItem('upsprint-stage1-session', JSON.stringify(session));
  if (handoff) {
    localStorage.setItem('ultradia-autostart-sprint', JSON.stringify({
      title, commitmentId: String(session.commitment_id), commitmentKey: String(session.id),
      duration: 75, ...(session.focus_duration_min === 5 ? { preview_test: true } : {}),
      ts: Date.now(),
    }));
  }
  return session;
}
