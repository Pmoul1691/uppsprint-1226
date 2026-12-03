const API_URL = process.env.REACT_APP_BACKEND_URL || '';

async function request(path, options = {}) {
  const token = localStorage.getItem('ultradia-token');
  const response = await fetch(`${API_URL}/api/member-messages${path}`, {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const nested = detail?.detail;
    const message = typeof nested === 'string' ? nested : (nested?.detail || nested?.message || `Messaging request failed (${response.status})`);
    const error = new Error(message);
    error.status = response.status;
    error.focusHeld = Boolean(detail.focus_held || detail.code === 'focus_held');
    error.code = detail.code || nested?.code;
    error.retryAfterSeconds = detail.retry_after_seconds || nested?.retry_after_seconds;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

const list = (data, key) => Array.isArray(data) ? data : (data?.[key] || []);
export const searchMembers = (q, options) => request(`/directory?q=${encodeURIComponent(q)}`, options);
export const getConversations = (options) => request('/conversations', options);
export const createConversation = (recipient_user_id) => request('/conversations', {
  method: 'POST', body: JSON.stringify({ recipient_user_id }),
});
export const getConversationMessages = (id, options) => request(`/conversations/${id}/messages`, options);
export const sendConversationMessage = (id, content, options = {}) => request(`/conversations/${id}/messages`, {
  ...options,
  method: 'POST', body: JSON.stringify({ content }),
});
export const markConversationRead = (id) => request(`/conversations/${id}/read`, { method: 'POST' });
export const muteConversation = (id) => request(`/conversations/${id}/mute`, { method: 'POST' });
export const unmuteConversation = (id) => request(`/conversations/${id}/unmute`, { method: 'POST' });
export const getFavorites = (options) => request('/favorites', options);
export const addFavorite = (memberId) => request(`/favorites/${encodeURIComponent(memberId)}`, { method: 'POST' });
export const removeFavorite = (memberId) => request(`/favorites/${encodeURIComponent(memberId)}`, { method: 'DELETE' });
export const getBlocks = (options) => request('/blocks', options);
export const blockMember = (memberId) => request(`/blocks/${encodeURIComponent(memberId)}`, { method: 'POST' });
export const unblockMember = (memberId) => request(`/blocks/${encodeURIComponent(memberId)}`, { method: 'DELETE' });
export const reportConversation = (id, payload) => request(`/conversations/${id}/report`, {
  method: 'POST', body: JSON.stringify(payload),
});
export const getNotificationPreferences = () => {
  const token = localStorage.getItem('ultradia-token');
  return fetch(`${API_URL}/api/notifications/preferences`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).then(async (response) => {
    if (!response.ok) throw new Error(`Preferences request failed (${response.status})`);
    return response.json();
  });
};
export const isFocusHeldError = (error) => Boolean(
  error?.focusHeld || [409, 423, 425].includes(error?.status)
  || /focus|sprint.*active|messages.*held/i.test(error?.message || ''),
);
export { list };