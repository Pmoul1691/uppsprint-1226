export const UPGRADE_FEATURE_KEYS = ['progress', 'rooms', 'coach', 'integrations', 'planning', 'projects', 'people', 'commitments', 'other'];
export const UPGRADE_INTENT_SURFACES = ['feature_gate', 'commitment_allowance', 'commitment_limit', 'billing'];

const FEATURE_KEY_BY_LABEL = {
  'Progress and Results': 'progress',
  'Results and reports': 'progress',
  'shared Sprint Rooms': 'rooms',
  'Sprint Rooms': 'rooms',
  'joining Sprint Rooms': 'rooms',
  'shared room scheduling': 'rooms',
  'the AI Coach': 'coach',
  'Google Tasks integrations': 'integrations',
  'connected app integrations': 'integrations',
  'calendar integrations': 'integrations',
  'advanced planning': 'planning',
  'advanced Sprint durations': 'planning',
  'custom Sprint durations': 'planning',
  'project organization': 'projects',
  'Projects': 'projects',
  'contact-linked Commitments': 'people',
  'People and relationship tools': 'people',
  'unlimited new Commitments': 'commitments',
  'AI Commitment classification': 'other',
  'AI Commitment suggestions': 'other',
  'AI-powered Quick Capture': 'other',
  'Voice-to-Commitment capture': 'other',
};

export function mapProFeatureToUpgradeKey(featureLabel) {
  return Object.prototype.hasOwnProperty.call(FEATURE_KEY_BY_LABEL, featureLabel)
    ? FEATURE_KEY_BY_LABEL[featureLabel]
    : 'other';
}

export function trackUpgradeIntent({ feature_key = 'other', surface = 'feature_gate' } = {}) {
  try {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    const token = window.localStorage.getItem('ultradia-token');
    if (!token) return;
    const safeFeatureKey = UPGRADE_FEATURE_KEYS.includes(feature_key) ? feature_key : 'other';
    const safeSurface = UPGRADE_INTENT_SURFACES.includes(surface) ? surface : 'feature_gate';
    const apiUrl = process.env.REACT_APP_BACKEND_URL || '';
    const request = fetch(`${apiUrl}/api/analytics/upgrade-intent`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ feature_key: safeFeatureKey, surface: safeSurface }),
      keepalive: true,
    });
    if (request && typeof request.catch === 'function') request.catch(() => {});
  } catch {
    // Upgrade analytics must never interrupt a member action or navigation.
  }
}