import { mapProFeatureToUpgradeKey, trackUpgradeIntent } from './upgradeIntentAnalytics';

describe('upgrade intent analytics', () => {
  const originalApiUrl = process.env.REACT_APP_BACKEND_URL;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('ultradia-token', 'member-session');
    process.env.REACT_APP_BACKEND_URL = 'https://api.test';
    global.fetch = jest.fn().mockResolvedValue({});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalApiUrl === undefined) delete process.env.REACT_APP_BACKEND_URL;
    else process.env.REACT_APP_BACKEND_URL = originalApiUrl;
  });

  test.each([
    ['Progress and Results', 'progress'],
    ['shared Sprint Rooms', 'rooms'],
    ['the AI Coach', 'coach'],
    ['Google Tasks integrations', 'integrations'],
    ['advanced planning', 'planning'],
    ['project organization', 'projects'],
    ['People and relationship tools', 'people'],
    ['unlimited new Commitments', 'commitments'],
    ['unrecognized display copy', 'other'],
  ])('maps the fixed feature label %s to %s', (label, key) => {
    expect(mapProFeatureToUpgradeKey(label)).toBe(key);
  });

  test('sends only the whitelisted feature and surface with the session token', () => {
    trackUpgradeIntent({ feature_key: 'rooms', surface: 'feature_gate' });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledWith('https://api.test/api/analytics/upgrade-intent', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer member-session',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ feature_key: 'rooms', surface: 'feature_gate' }),
      keepalive: true,
    });
  });

  test('uses a relative endpoint when the backend base URL is unset', () => {
    delete process.env.REACT_APP_BACKEND_URL;
    trackUpgradeIntent({ feature_key: 'coach', surface: 'feature_gate' });

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/analytics/upgrade-intent',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ feature_key: 'coach', surface: 'feature_gate' }),
      }),
    );
  });

  test('rejects unapproved values and does not send without a session token', () => {
    trackUpgradeIntent({ feature_key: 'member@example.com', surface: 'https://private.test/path' });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://api.test/api/analytics/upgrade-intent',
      expect.objectContaining({ body: JSON.stringify({ feature_key: 'other', surface: 'feature_gate' }) }),
    );

    global.fetch.mockClear();
    localStorage.removeItem('ultradia-token');
    trackUpgradeIntent({ feature_key: 'coach', surface: 'feature_gate' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('silently handles fetch rejection and unavailable browser storage', () => {
    global.fetch.mockImplementation(() => Promise.reject(new Error('offline')));
    expect(() => trackUpgradeIntent({ feature_key: 'coach', surface: 'feature_gate' })).not.toThrow();
  });
});