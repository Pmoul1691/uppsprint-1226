/**
 * Helpers for the post-signup "join intent" flow.
 *
 * When a logged-out visitor on /circles clicks "Request to join", we stash:
 *   sessionStorage["ultradia-join-intent"] = { circle_id, circle_name, ts }
 *
 * After they sign up and land in the app, JoinIntentHandler reads this,
 * fires POST /api/circles/{circle_id}/request, and shows a sonner toast.
 */

const KEY = 'ultradia-join-intent';
const MAX_AGE_MS = 30 * 60 * 1000; // 30 minutes

export const setJoinIntent = (circle_id, circle_name) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ circle_id, circle_name, ts: Date.now() }));
  } catch (_) {}
};

export const getJoinIntent = () => {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.circle_id || !parsed?.ts) return null;
    if (Date.now() - parsed.ts > MAX_AGE_MS) {
      sessionStorage.removeItem(KEY);
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
};

export const clearJoinIntent = () => {
  try {
    sessionStorage.removeItem(KEY);
  } catch (_) {}
};
