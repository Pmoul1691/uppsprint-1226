import React, { useState, useEffect } from 'react';
import { isFultonGraceHost } from '@/lib/fultonGraceHost';
import { EnhancedButton } from './ui/enhanced-button';
import { openBillingPortal } from '../lib/billingPortal';
import { BrandText } from './Logo';
import { authFetch } from '../lib/queryClient';
import ProFeatureGate from './ProFeatureGate';
import { hasProAccess } from '@/lib/planAccess';
import { deferWithUndo } from '@/lib/undoableAction';
import { Beaker, Trash2 } from 'lucide-react';

// Common timezones for the selector (moved from the retired Profile & Stats page)
const COMMON_TIMEZONES = [
  { value: 'America/New_York', label: 'Eastern Time (ET) - New York' },
  { value: 'America/Chicago', label: 'Central Time (CT) - Chicago' },
  { value: 'America/Denver', label: 'Mountain Time (MT) - Denver' },
  { value: 'America/Los_Angeles', label: 'Pacific Time (PT) - Los Angeles' },
  { value: 'America/Anchorage', label: 'Alaska Time - Anchorage' },
  { value: 'Pacific/Honolulu', label: 'Hawaii Time - Honolulu' },
  { value: 'Europe/London', label: 'GMT - London' },
  { value: 'Europe/Paris', label: 'Central European Time - Paris' },
  { value: 'Europe/Berlin', label: 'Central European Time - Berlin' },
  { value: 'Asia/Tokyo', label: 'Japan Standard Time - Tokyo' },
  { value: 'Asia/Shanghai', label: 'China Standard Time - Shanghai' },
  { value: 'Asia/Singapore', label: 'Singapore Time' },
  { value: 'Asia/Dubai', label: 'Gulf Standard Time - Dubai' },
  { value: 'Asia/Kolkata', label: 'India Standard Time' },
  { value: 'Australia/Sydney', label: 'Australian Eastern Time - Sydney' },
  { value: 'Australia/Perth', label: 'Australian Western Time - Perth' },
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
];

const NotificationSettings = ({ isDarkMode, user, setActiveTab, initialSection }) => {
  const fultonGrace = isFultonGraceHost();
  const isPro = hasProAccess(user);
  const [preferences, setPreferences] = useState({
    daily_digest: true,
    digest_time: "07:00",
    digest_include_sprints: true,
    digest_include_commitments: true,
    digest_include_circle: true,
    circle_activity: true,
    sprint_reminders: true,
    weekly_summary: true,
    meeting_report_emails: true,
    partner_match_alerts: true,
    cowork_session_reminders: true,
    daily_analysis: true,
    team_scoreboard: true,
    favorite_room_reminders: true,
    room_live_alerts: false,
    familiar_faces_alerts: false,
    announce_presence: true,
    member_messages: true,
  });
  const [isTeamLead, setIsTeamLead] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (loading || !initialSection) return;
    const frame = requestAnimationFrame(() => {
      const section = document.getElementById(initialSection);
      section?.scrollIntoView({ block: 'start' });
      section?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, initialSection]);
  const [saving, setSaving] = useState(false);
  const [testingSending, setTestingSending] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [demoMode, setDemoMode] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoStats, setDemoStats] = useState(null);
  const [smsPhone, setSmsPhone] = useState('');
  const [smsConsent, setSmsConsent] = useState(false);
  const [smsOptedOut, setSmsOptedOut] = useState(false);
  const [smsMorningEnabled, setSmsMorningEnabled] = useState(true);
  const [smsCheckinEnabled, setSmsCheckinEnabled] = useState(false);
  const [smsLiveNudgesEnabled, setSmsLiveNudgesEnabled] = useState(false);
  const [smsSessionRemindersEnabled, setSmsSessionRemindersEnabled] = useState(true);
  const [smsSaving, setSmsSaving] = useState(false);
  const [smsTesting, setSmsTesting] = useState(false);
  const [userTimezone, setUserTimezone] = useState('');
  const [detectedTimezone, setDetectedTimezone] = useState('');
  const [timezoneUpdating, setTimezoneUpdating] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  // Google Tasks sync (direction + last-synced), only shown when sync is on.
  const [taskSync, setTaskSync] = useState(null);
  const [deletePreview, setDeletePreview] = useState(null);
  const [showDeleteZone, setShowDeleteZone] = useState(false);
  const [connectedApps, setConnectedApps] = useState([]);
  const [connectedAppsLoading, setConnectedAppsLoading] = useState(true);
  const [connectedAppsError, setConnectedAppsError] = useState('');
  const [revokingGrantId, setRevokingGrantId] = useState(null);
  const [connectedAppsMessage, setConnectedAppsMessage] = useState('');
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;

  useEffect(() => {
    fetchPreferences();
    fetchDemoStatus();
    fetchTeamStatus();
    fetchSmsPrefs();
    if (isPro) {
      fetchTaskSyncSettings();
      fetchConnectedApps();
    } else {
      setConnectedAppsLoading(false);
    }
    // Timezone (moved from the retired Profile & Stats page)
    try { setDetectedTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || ''); } catch { /* noop */ }
    fetchTimezone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPro]);

  const fetchConnectedApps = async () => {
    if (!isPro) {
      setConnectedAppsLoading(false);
      return;
    }
    setConnectedAppsLoading(true);
    setConnectedAppsError('');
    try {
      const data = await authFetch('/api/mcp/connected-apps');
      const grants = Array.isArray(data)
        ? data
        : (data?.connected_apps || data?.apps || data?.grants || []);
      setConnectedApps(grants);
    } catch (error) {
      console.error('Error fetching connected apps:', error);
      setConnectedAppsError('We could not load your connected apps. Please try again.');
    } finally {
      setConnectedAppsLoading(false);
    }
  };

  const revokeConnectedApp = async (grant) => {
    if (!grant?.grant_id || revokingGrantId) return;
    const appName = grant.app_name || grant.name || 'this app';
    if (!(await deferWithUndo(`${appName} disconnected. This stops future Claude access to UpSprint through this app.`))) return;

    setRevokingGrantId(grant.grant_id);
    setConnectedAppsMessage('');
    setConnectedAppsError('');
    try {
      await authFetch(`/api/mcp/connected-apps/${encodeURIComponent(grant.grant_id)}`, {
        method: 'DELETE',
      });
      setConnectedAppsMessage(`${appName} is disconnected. Future Claude access is stopped.`);
      // Refetch after revocation so the local view reflects the server grant.
      await fetchConnectedApps();
    } catch (error) {
      console.error('Error revoking connected app:', error);
      setConnectedAppsError(`We could not disconnect ${appName}. Please try again.`);
    } finally {
      setRevokingGrantId(null);
    }
  };

  const formatConnectedAppDate = (value) => {
    if (!value) return 'Not available';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? 'Not available'
      : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const fetchTaskSyncSettings = async () => {
    if (!isPro) return;
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/tasks/sync-settings`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) setTaskSync(await response.json());
    } catch {
      // Not connected / transient, section simply stays hidden.
    }
  };

  const updateTaskSyncDirection = async (direction) => {
    if (!isPro) return;
    if (!taskSync) return;
    const prev = taskSync;
    setTaskSync({ ...taskSync, direction });
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/tasks/sync-settings`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !!prev.enabled, list_id: prev.list_id || '@default', direction }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (e) {
      console.error('Failed to update sync direction:', e);
      setTaskSync(prev);
    }
  };

  const lastSyncedLabel = (iso) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
    if (mins < 1) return 'Last synced just now';
    if (mins < 60) return `Last synced ${mins} min ago`;
    const hrs = Math.round(mins / 60);
    return `Last synced ${hrs} ${hrs === 1 ? 'hour' : 'hours'} ago`;
  };

  const fetchTimezone = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API_URL}/api/user/timezone`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUserTimezone(data.timezone || '');
      }
    } catch (err) {
      console.error('Error fetching timezone:', err);
    }
  };

  const updateTimezone = async (tz) => {
    if (!tz) return;
    setTimezoneUpdating(true);
    try {
      const token = localStorage.getItem('ultradia-token');
      const res = await fetch(`${API_URL}/api/user/timezone`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ timezone: tz })
      });
      if (res.ok) setUserTimezone(tz);
    } catch (err) {
      console.error('Error updating timezone:', err);
    } finally {
      setTimezoneUpdating(false);
    }
  };

  const fetchTeamStatus = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/teams/me`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!response.ok) return;
      const data = await response.json();
      // Team-scoreboard email is only meaningful for the team lead.
      setIsTeamLead(!!data?.team?.is_admin);
    } catch {
      // Non-team users: silently ignore. Toggle simply stays hidden.
    }
  };

  const fetchPreferences = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/notifications/preferences`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        // Merge defaults so older API responses missing new toggle keys
        // still produce a complete state object, avoids sending `undefined`
        // on the next PUT.
        setPreferences((prev) => ({ ...prev, ...(data.preferences || {}) }));
      }
    } catch (error) {
      console.error('Error fetching preferences:', error);
    } finally {
      setLoading(false);
    }
  };

  // One save action for the whole page: persists notification preferences AND
  // text-message settings together (previously two separate Save buttons).
  const handleSave = async () => {
    setSaving(true);
    setMessage({ type: '', text: '' });

    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/notifications/preferences`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(preferences)
      });

      if (!response.ok) {
        const error = await response.json();
        setMessage({ type: 'error', text: error.detail || 'Failed to save preferences' });
        return;
      }

      // Save SMS settings in the same action (only if the user has entered a
      // number or previously consented, otherwise the PUT is a no-op).
      if (smsPhone || smsConsent) {
        const ok = await saveSmsSettings();
        if (!ok) return; // saveSmsSettings surfaced its own error message
      }
      setMessage({ type: 'success', text: 'Preferences saved.' });
    } catch (error) {
      setMessage({ type: 'error', text: 'An error occurred while saving' });
    } finally {
      setSaving(false);
    }
  };

  const handleSendTestDigest = async () => {
    setTestingSending(true);
    setMessage({ type: '', text: '' });
    
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/notifications/test-digest`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          setMessage({ type: 'success', text: `Test digest sent to ${user?.email}! Check your inbox.` });
        } else {
          setMessage({ type: 'error', text: 'Failed to send test email' });
        }
      } else {
        setMessage({ type: 'error', text: 'Failed to send test email' });
      }
    } catch (error) {
      setMessage({ type: 'error', text: 'An error occurred' });
    } finally {
      setTestingSending(false);
    }
  };

  const fetchSmsPrefs = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/sms/preferences`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setSmsPhone(data.phone || '');
        setSmsConsent(!!data.sms_consent);
        setSmsOptedOut(!!data.sms_opted_out);
        setSmsMorningEnabled(data.sms_morning_enabled !== false);
        setSmsCheckinEnabled(!!data.sms_checkin_enabled);
        setSmsLiveNudgesEnabled(!!data.sms_live_nudges_enabled);
        setSmsSessionRemindersEnabled(data.sms_session_reminders_enabled !== false);
      }
    } catch (error) {
      console.error('Error fetching SMS preferences:', error);
    }
  };

  // Returns true on success. Called from the single page-level Save.
  const saveSmsSettings = async () => {
    setSmsSaving(true);
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/sms/preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({
          phone: smsPhone,
          sms_consent: smsConsent,
          sms_morning_enabled: smsMorningEnabled,
          sms_checkin_enabled: smsCheckinEnabled,
          sms_live_nudges_enabled: smsLiveNudgesEnabled,
          sms_session_reminders_enabled: smsSessionRemindersEnabled,
        })
      });
      const data = await response.json();
      if (response.ok) {
        setSmsPhone(data.phone || '');
        setSmsConsent(!!data.sms_consent);
        if (data.sms_consent) setSmsOptedOut(false);
        setSmsMorningEnabled(data.sms_morning_enabled !== false);
        setSmsCheckinEnabled(!!data.sms_checkin_enabled);
        setSmsLiveNudgesEnabled(!!data.sms_live_nudges_enabled);
        setSmsSessionRemindersEnabled(data.sms_session_reminders_enabled !== false);
        return true;
      }
      setMessage({ type: 'error', text: data.detail || 'Failed to save text settings' });
      return false;
    } catch (error) {
      setMessage({ type: 'error', text: 'An error occurred while saving' });
      return false;
    } finally {
      setSmsSaving(false);
    }
  };

  const handleTestSms = async () => {
    setSmsTesting(true);
    setMessage({ type: '', text: '' });
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/sms/test`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await response.json();
      if (response.ok) {
        setMessage({ type: 'success', text: 'Test text sent! Check your phone.' });
      } else {
        setMessage({ type: 'error', text: data.detail || 'Failed to send test text' });
      }
    } catch (error) {
      setMessage({ type: 'error', text: 'An error occurred' });
    } finally {
      setSmsTesting(false);
    }
  };

  const handleToggle = (key) => {
    setPreferences(prev => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const handleTimeChange = (e) => {
    setPreferences(prev => ({
      ...prev,
      digest_time: e.target.value
    }));
  };

  const fetchDemoStatus = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/demo/status`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setDemoMode(data.demo_mode);
      }
    } catch (err) {
      console.error('Failed to fetch demo status:', err);
    }
  };

  const handleGenerateDemo = async () => {
    if (!(await deferWithUndo('Generating demo data. Your real data is kept and comes back when you clear demo mode.'))) {
      return;
    }
    setDemoLoading(true);
    setDemoStats(null);
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/demo/generate`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        setDemoMode(true);
        setDemoStats(data.stats);
      }
    } catch (err) {
      console.error('Failed to generate demo data:', err);
    }
    setDemoLoading(false);
  };

  const handleClearDemo = async () => {
    setDemoLoading(true);
    setDemoStats(null);
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/demo/clear`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        setDemoMode(false);
      }
    } catch (err) {
      console.error('Failed to clear demo data:', err);
    }
    setDemoLoading(false);
  };

  // Loss preview, real counts of what deletion erases, fetched when the user
  // opens the danger zone.
  const fetchDeletePreview = async () => {
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/account/delete-preview`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) setDeletePreview(await response.json());
    } catch (err) {
      // Preview is best-effort; deletion still requires typed confirm.
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE' || deleteLoading) return;
    setDeleteLoading(true);
    setDeleteError('');
    try {
      const token = localStorage.getItem('ultradia-token');
      const response = await fetch(`${API_URL}/api/account/delete`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ confirm: 'DELETE' })
      });
      if (response.ok) {
        // Account is gone: wipe every trace of the session and hard-reload to
        // the public landing page (kills in-memory caches too).
        localStorage.clear();
        sessionStorage.clear();
        window.location.assign('/');
        return;
      }
      let detail = 'Something went wrong. Please try again or contact support.';
      try {
        const data = await response.json();
        if (data && data.detail) detail = data.detail;
      } catch (_) { /* non-JSON error body */ }
      setDeleteError(detail);
    } catch (err) {
      setDeleteError('Network error. Please check your connection and try again.');
    }
    setDeleteLoading(false);
  };

  if (loading) {
    return (
      <div className="member-page space-y-4" role="status" aria-label="Loading preferences">
        <div className="h-9 w-48 rounded-lg bg-[var(--paper)]" />
        <div className="h-24 rounded-2xl border border-[var(--line)] bg-[var(--surface)]" />
        <div className="h-36 rounded-2xl border border-[var(--line)] bg-[var(--surface)]" />
        <div className="h-44 rounded-2xl border border-[var(--line)] bg-[var(--surface)]" />
      </div>
    );
  }

  const ToggleSwitch = ({ enabled, onChange, label, description, testId }) => (
    <div className="flex items-center justify-between py-4" data-testid={testId ? `toggle-row-${testId}` : undefined}>
      <div className="flex-1 pr-4">
        <p className="font-medium text-[var(--ink)]">
          {label}
        </p>
        <p className="text-sm mt-0.5 text-[var(--ink-2)]">
          {description}
        </p>
      </div>
      <button
        onClick={onChange}
        className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
          enabled
            ? 'bg-app-action'
            : 'bg-[var(--paper)]'
        }`}
        role="switch"
        aria-checked={enabled}
        data-testid={testId ? `toggle-${testId}` : undefined}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-[var(--surface)] shadow ring-0 transition duration-200 ease-in-out ${
            enabled ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="member-page space-y-6" data-testid="notification-settings">
      {/* Header */}
      <div>
          <h1 className="text-2xl font-semibold text-[var(--ink)]">
          Preferences
        </h1>
        <p className="text-sm mt-1 text-[var(--ink-2)]">
          Notifications, texts, and your account.
        </p>
      </div>

      {/* Message */}
      {message.text && (
        <div className={`p-4 rounded-xl text-sm ${
          message.type === 'success'
            ? 'bg-status-recovery/15 text-[var(--status-recovery)]'
            : 'bg-[var(--error-wash)] text-[var(--error)]'
        }`}>
          {message.text}
        </div>
      )}

      {/* Timezone (moved here from the retired Profile & Stats page) */}
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" data-testid="timezone-section">
        <h2 className="text-lg font-semibold mb-1 text-[var(--ink)]">
          Timezone
        </h2>
        <p className="text-sm mb-4 text-[var(--ink-2)]">
          Used for your daily rhythm and for scheduling email digests in your local time.
        </p>
        <div className="flex items-center gap-3 flex-wrap">
          <select
            value={userTimezone}
            onChange={(e) => updateTimezone(e.target.value)}
            disabled={timezoneUpdating}
            className="px-4 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
            data-testid="timezone-select"
          >
            <option value="">Select timezone...</option>
            {COMMON_TIMEZONES.map(tz => (
              <option key={tz.value} value={tz.value}>{tz.label}</option>
            ))}
            {userTimezone && !COMMON_TIMEZONES.some(tz => tz.value === userTimezone) && (
              <option value={userTimezone}>{userTimezone}</option>
            )}
          </select>
          {detectedTimezone && detectedTimezone !== userTimezone && (
            <button
              onClick={() => updateTimezone(detectedTimezone)}
              disabled={timezoneUpdating}
              className="px-4 py-2 rounded-lg text-sm font-medium text-[var(--ink)] bg-[var(--paper)] hover:bg-[var(--line)] disabled:opacity-50"
              data-testid="use-detected-tz"
            >
              {timezoneUpdating ? 'Saving...' : `Use detected (${detectedTimezone})`}
            </button>
          )}
        </div>
      </div>

      {/* Connected apps */}
      <section
        id="connected-apps-section"
        tabIndex={-1}
        className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6"
        data-testid="connected-apps-section"
        aria-labelledby="connected-apps-heading"
      >
        {!isPro ? (
          <ProFeatureGate user={user} feature="connected app integrations" compact />
        ) : <>
        <h2 id="connected-apps-heading" className="text-lg font-semibold mb-1 text-[var(--ink)]">
          Connected apps
        </h2>
        <p className="text-sm mb-4 text-[var(--ink-2)]">
          See which apps can help you make progress with UpSprint, and keep control of their access.
          Revoking access stops future Claude access through that app.
        </p>

        {connectedAppsLoading && (
          <div className="text-sm py-3 text-[var(--ink-2)]" role="status">
            Loading connected apps…
          </div>
        )}

        {!connectedAppsLoading && connectedAppsError && (
          <div className="space-y-2" role="alert">
            <p className="text-sm text-[var(--status-error)]">{connectedAppsError}</p>
            <button
              type="button"
              onClick={fetchConnectedApps}
              className="text-sm font-semibold text-app-action hover:underline focus:outline-none focus:ring-2 focus:ring-[var(--app-action)] rounded"
              data-testid="connected-apps-retry"
            >
              Try again
            </button>
          </div>
        )}

        {!connectedAppsLoading && !connectedAppsError && connectedAppsMessage && (
          <p className="text-sm mb-3 text-[var(--status-recovery)]" role="status" aria-live="polite">
            {connectedAppsMessage}
          </p>
        )}

        {!connectedAppsLoading && !connectedAppsError && connectedApps.length === 0 && (
          <p className="text-sm py-2 text-[var(--ink-2)]" data-testid="connected-apps-empty">
            No apps are connected yet. When you connect one, you’ll see the access it has here.
          </p>
        )}

        {!connectedAppsLoading && !connectedAppsError && connectedApps.length > 0 && (
          <div className="space-y-3" data-testid="connected-apps-list">
            {connectedApps.map((grant) => {
              const appName = grant.app_name || grant.name || 'Connected app';
              const capabilities = grant.capabilities || grant.scopes || [];
              const capabilityList = Array.isArray(capabilities)
                ? capabilities
                : Object.keys(capabilities || {});
              return (
                <article
                  key={grant.grant_id}
                  className="rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4"
                  data-testid={`connected-app-${grant.grant_id}`}
                >
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex min-w-0 items-start gap-3">
                      <img
                        src={fultonGrace ? "/brands/fulton-grace-icon.png" : "/upsprint-logo-red-dots.svg"}
                        alt=""
                        aria-hidden="true"
                        className="h-10 w-10 shrink-0"
                        width="40"
                        height="40"
                      />
                      <div className="min-w-0">
                        <h3 className="font-semibold text-[var(--ink)]">
                          {appName}
                        </h3>
                      <dl className="mt-2 grid gap-x-5 gap-y-1 text-sm text-[var(--ink-2)] sm:grid-cols-2">
                        <div>
                          <dt className="inline font-medium">Connected: </dt>
                          <dd className="inline">{formatConnectedAppDate(grant.connected_at || grant.created_at)}</dd>
                        </div>
                        <div>
                          <dt className="inline font-medium">Last used: </dt>
                          <dd className="inline">{formatConnectedAppDate(grant.last_used_at)}</dd>
                        </div>
                      </dl>
                      <div className="mt-3">
                        <p className="text-xs font-semibold text-[var(--ink-3)]">
                          Access granted
                        </p>
                        {capabilityList.length > 0 ? (
                          <ul className="mt-1 flex flex-wrap gap-1.5 text-xs text-[var(--ink-2)]" aria-label={`${appName} capabilities`}>
                            {capabilityList.map((capability) => (
                              <li key={String(capability)} className="rounded-full bg-[var(--surface)] px-2 py-1">
                                {typeof capability === 'string' ? capability : (capability.name || capability.scope || String(capability))}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-sm text-[var(--ink-2)]">No specific capabilities listed.</p>
                        )}
                      </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => revokeConnectedApp(grant)}
                      disabled={revokingGrantId !== null}
                      className="flex-shrink-0 rounded-lg border border-[var(--line)] px-3 py-2 text-sm font-semibold text-[var(--ink)] transition-colors disabled:opacity-50 hover:bg-[var(--paper)] focus:outline-none focus:ring-2 focus:ring-[var(--app-action)]"
                      aria-label={`Revoke ${appName} access`}
                      data-testid={`revoke-connected-app-${grant.grant_id}`}
                    >
                      {revokingGrantId === grant.grant_id ? 'Disconnecting…' : 'Revoke access'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        </>}
      </section>

      {/* Daily Digest Section */}
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" data-testid="member-messages-settings">
        <h2 className="text-lg font-semibold mb-1 text-[var(--ink)]">Member messages</h2>
        <p className="mb-2 text-sm text-[var(--ink-2)]">
          Keep direct member messages quiet while you work. Messages are held during active focus and released during recovery.
        </p>
        <ToggleSwitch
          enabled={preferences.member_messages !== false}
          onChange={() => handleToggle('member_messages')}
          label="Allow member messages"
          description="Let members send you supportive notes. Focus protection always stays on."
          testId="member-messages"
        />
        <button onClick={() => setActiveTab && setActiveTab('Messages')} className="mt-2 text-sm font-semibold text-app-action hover:underline" data-testid="link-open-messages">
          Open member messages
        </button>
      </div>

      {/* Daily Digest Section */}
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
        <h2 className="text-lg font-semibold mb-4 text-[var(--ink)]">
          Daily Digest
        </h2>
        
        <ToggleSwitch
          enabled={preferences.daily_digest}
          onChange={() => handleToggle('daily_digest')}
          label="Enable Daily Digest"
          description="Receive a summary of your sprints, circle activity, and tomorrow's focus every morning."
        />

        {preferences.daily_digest && (
          <div className="mt-4 border-t border-[var(--line)] pt-4">
            <label className="mb-2 block text-sm font-medium text-[var(--ink)]">
              Delivery Time
            </label>
            <div className="flex items-center gap-3">
              <input
                type="time"
                value={preferences.digest_time}
                onChange={handleTimeChange}
                className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--ink)]"
                data-testid="digest-time-input"
              />
              <span className="text-sm text-[var(--ink-2)]">
                Your local time. The digest goes out at 7:00 AM by default.
              </span>
            </div>

            {/* What goes in the digest */}
            <div className="mt-4">
              <p className="mb-2 text-sm font-medium text-[var(--ink)]">
                What's in it
              </p>
              <div className="space-y-1.5">
                {[
                  ['digest_include_sprints', "Today's sprints and schedule"],
                  ['digest_include_commitments', 'Open commitments'],
                  ['digest_include_circle', 'Circle activity'],
                ].map(([key, label]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2 text-sm text-[var(--ink-2)]">
                    <input
                      type="checkbox"
                      checked={preferences[key] !== false}
                      onChange={() => handleToggle(key)}
                      className="h-4 w-4 rounded border-[var(--border-light)] accent-[var(--app-action)]"
                      data-testid={`checkbox-${key}`}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Visual digest preview + promoted test send */}
        <div className="mt-4 border-t border-[var(--line)] pt-4">
          <div className="mb-3 rounded-xl border border-[var(--line)] bg-[var(--paper)] p-4" data-testid="digest-preview">
            <p className="mb-2 text-xs font-medium text-[var(--ink-3)]">
              What tomorrow's digest looks like
            </p>
            <p className="text-sm font-semibold text-[var(--ink)]">
              Your day, decided once. {new Date(Date.now() + 86400000).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}
            </p>
            <div className="mt-2 space-y-1 text-xs text-[var(--ink-2)]">
              {preferences.digest_include_sprints !== false && <p>• Sprint 1 · Revenue Generation · 75 focus + 15 recovery</p>}
              {preferences.digest_include_commitments !== false && <p>• 3 open Commitments, grouped by Sprint slot</p>}
              {preferences.digest_include_circle !== false && <p>• What your circle shipped yesterday</p>}
              <p className="italic">• One line from the coach on what deserves your first sprint</p>
            </div>
          </div>
          <EnhancedButton
            onClick={handleSendTestDigest}
            loading={testingSending}
            variant="action"
            size="md"
            isDarkMode={isDarkMode}
            data-testid="send-test-digest-btn"
          >
            Send yourself a sample digest now
          </EnhancedButton>
          <p className="mt-2 text-xs text-[var(--ink-3)]">
            Sends a sample digest email to {user?.email}
          </p>
        </div>
      </div>

      {/* Morning channel coordination, the 7 AM email digest and the 7 AM
          morning-plan text otherwise both fire at once. */}
      {(smsConsent || smsPhone) && (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" data-testid="morning-channel-section">
          <h2 className="text-lg font-semibold mb-1 text-[var(--ink)]">
            Morning Plan Channel
          </h2>
          <p className="mb-3 text-sm text-[var(--ink-2)]">
            The morning email digest and the morning-plan text both go out around 7 AM.
            Which do you want?
          </p>
          <div className="space-y-2">
            {[
              ['email', 'Email only', preferences.daily_digest && !smsMorningEnabled],
              ['sms', 'Text only', !preferences.daily_digest && smsMorningEnabled],
              ['both', 'Both', preferences.daily_digest && smsMorningEnabled],
            ].map(([value, label, checked]) => (
              <label key={value} className="flex cursor-pointer items-center gap-2.5 text-sm text-[var(--ink-2)]">
                <input
                  type="radio"
                  name="morning-channel"
                  checked={!!checked}
                  onChange={() => {
                    setPreferences((prev) => ({ ...prev, daily_digest: value !== 'sms' }));
                    setSmsMorningEnabled(value !== 'email');
                  }}
                  className="h-4 w-4 accent-[var(--app-action)]"
                  data-testid={`morning-channel-${value}`}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Other Notifications */}
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
        <h2 className="text-lg font-semibold mb-4 text-[var(--ink)]">
          Activity Notifications
        </h2>
        
        <div className="divide-y divide-[var(--line)]">
          <ToggleSwitch
            enabled={preferences.circle_activity}
            onChange={() => handleToggle('circle_activity')}
            label="Circle Activity"
            description="Get notified when members of your circle post updates or complete sprints."
          />
          
          <ToggleSwitch
            enabled={preferences.sprint_reminders}
            onChange={() => handleToggle('sprint_reminders')}
            label="Sprint Reminders"
            description="Receive reminders before your scheduled sprints begin."
          />
          
          <ToggleSwitch
            enabled={preferences.weekly_summary}
            onChange={() => handleToggle('weekly_summary')}
            label="Weekly Progress"
            description="Get a weekly progress report and circle rankings."
          />

          <ToggleSwitch
            enabled={preferences.meeting_report_emails ?? true}
            onChange={() => handleToggle('meeting_report_emails')}
            label="Progress Report Emails"
            description="Receive your private post-Sprint Progress report and scheduled Progress digest."
            testId="meeting-report-emails"
          />

          <ToggleSwitch
            enabled={preferences.cowork_session_reminders ?? true}
            onChange={() => handleToggle('cowork_session_reminders')}
            label="Booked Sprint Reminder Emails"
            description="Receive an email shortly before a scheduled Sprint starts."
            testId="cowork-session-reminders"
          />

          <ToggleSwitch
            enabled={preferences.daily_analysis ?? true}
            onChange={() => handleToggle('daily_analysis')}
            label="Pete's Daily Calendar Read"
            description='Auto-runs at 6am and surfaces "Pete read your day" on your dashboard. Requires Google Calendar.'
            testId="daily-analysis"
          />

          {isTeamLead && (
            <ToggleSwitch
              enabled={preferences.team_scoreboard ?? true}
              onChange={() => handleToggle('team_scoreboard')}
              label="Weekly group progress report"
              description="Combined participation, Sprints, and completed Commitments, with no individual details. Sent Mondays at 8 AM in your account's timezone."
              testId="team-scoreboard"
            />
          )}
        </div>
      </div>

      {/* Sprint Room Alerts */}
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" data-testid="room-alerts-section">
        <h2 className="text-lg font-semibold mb-1 text-[var(--ink)]">
          Sprint Room Alerts
        </h2>
        <p className="mb-4 text-sm text-[var(--ink-2)]">
          Occasional emails when there's a live Sprint worth joining. At most one per day,
          never late at night.
        </p>

        <div className="divide-y divide-[var(--line)]">
          <ToggleSwitch
            enabled={preferences.room_live_alerts ?? false}
            onChange={() => handleToggle('room_live_alerts')}
            label="Your Rooms Are Live"
            description="Email me when a Room I've joined recently has people focusing in it."
            testId="room-live-alerts"
          />

          <ToggleSwitch
            enabled={preferences.familiar_faces_alerts ?? false}
            onChange={() => handleToggle('familiar_faces_alerts')}
            label="Familiar Faces"
            description="Email me when someone I've shared a Room with before is focusing right now."
            testId="familiar-faces-alerts"
          />

          <ToggleSwitch
            enabled={preferences.partner_match_alerts ?? true}
            onChange={() => handleToggle('partner_match_alerts')}
            label="Body-double partner match"
            description="Email me when someone books alongside you for a Sprint and you have a body-double partner."
            testId="partner-match-alerts"
          />

          <ToggleSwitch
            enabled={preferences.announce_presence ?? true}
            onChange={() => handleToggle('announce_presence')}
            label="Let Others Know I'm In"
            description="People you've shared a Room with may be told (by first name only) when you're in a Room. Turn off to stay unannounced."
            testId="announce-presence"
          />
        </div>
      </div>

      {/* Google Tasks sync direction, only when sync is enabled */}
      {taskSync?.enabled && isPro && (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" data-testid="google-tasks-sync-section">
          <h2 className="text-lg font-semibold mb-1 text-[var(--ink)]">
            Google Tasks Sync
          </h2>
          <p className="mb-4 text-sm text-[var(--ink-2)]">
            <BrandText>Choose which way your commitments and Google Tasks flow. Push-only: Google never changes or deletes your UpSprint.io commitments. Pull-only: Google is the source of truth. Google edits and deletions update your commitments, and nothing is sent to Google.</BrandText>
            {lastSyncedLabel(taskSync.last_synced_at) ? ` ${lastSyncedLabel(taskSync.last_synced_at)}.` : ''}
          </p>
          <div className="flex gap-2 flex-wrap">
            {[
              { id: 'bidirectional', label: 'Two-way' },
              { id: 'push', label: 'Push only (UpSprint.io → Google)' },
              { id: 'pull', label: 'Pull only (Google → UpSprint.io)' },
            ].map(opt => (
              <button key={opt.id} type="button" onClick={() => updateTaskSyncDirection(opt.id)}
                data-testid={`prefs-sync-direction-${opt.id}`}
                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                  (taskSync.direction || 'bidirectional') === opt.id
                    ? 'bg-app-action text-[var(--app-on-action)]'
                    : 'bg-[var(--paper)] text-[var(--ink-2)] hover:bg-[var(--line)]'
                }`}>
                <BrandText>{opt.label}</BrandText>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SMS Text Reminders */}
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6" data-testid="sms-reminders-section">
        <h2 className="text-lg font-semibold mb-1 text-[var(--ink)]">
          Text Reminders
        </h2>
        <p className="mb-4 text-sm text-[var(--ink-2)]">
          Optional. Add your number, agree to texts, then pick which ones you want. All times are your local time. Message and data rates may apply.{' '}
          <a href="/sms" target="_blank" rel="noopener noreferrer" className="text-app-action underline hover:opacity-80">
            View full opt-in page
          </a>
        </p>

        <label className="mb-2 block text-sm font-medium text-[var(--ink)]">
          Mobile number
        </label>
        <input
          type="tel"
          value={smsPhone}
          onChange={(e) => setSmsPhone(e.target.value)}
          placeholder="+1 555 123 4567"
          className="w-full max-w-xs rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--ink)]"
          data-testid="sms-phone-input"
        />

        <label className="flex items-start gap-3 mt-4 cursor-pointer">
          <input
            type="checkbox"
            checked={smsConsent}
            onChange={(e) => setSmsConsent(e.target.checked)}
            className="mt-1 h-4 w-4 flex-shrink-0 rounded border-[var(--border-light)] accent-[var(--app-action)]"
            data-testid="sms-consent-checkbox"
          />
          <span className="text-sm text-[var(--ink-2)]">
             <BrandText>I agree to receive text messages from UpSprint.io, including Sprint reminders and Sprint invitations, at the mobile number I provided. Consent is not a condition of signing up. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. See our </BrandText>
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline hover:text-[var(--ink)]">Privacy Policy</a>
            {' '}and{' '}
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline hover:text-[var(--ink)]">Terms</a>.
          </span>
        </label>

        {smsOptedOut && (
          <p className="text-xs mt-3 text-[var(--status-warning)]">
            You previously texted STOP. Re-check the box above and save to resubscribe.
          </p>
        )}

        {smsConsent && (
          <div className="mt-5 border-t border-[var(--line)] pt-4" data-testid="sms-categories">
            <p className="mb-1 text-sm font-medium text-[var(--ink)]">
              Which texts would you like?
            </p>
            <div className="divide-y divide-[var(--line)]">
              <ToggleSwitch
                enabled={smsMorningEnabled}
                onChange={() => setSmsMorningEnabled((v) => !v)}
                label="Morning plan"
                description="A weekday 7:00 AM text with your scheduled rooms and top focus for the day."
                testId="sms-morning"
              />
              <ToggleSwitch
                enabled={smsCheckinEnabled}
                onChange={() => setSmsCheckinEnabled((v) => !v)}
                label="Evening check-in"
                description="A weekday 6:00 PM text asking if you finished the day's commitments. Reply DONE, the numbers you did (e.g. 1,3), or N to mark them off."
                testId="sms-checkin"
              />
              <ToggleSwitch
                enabled={smsLiveNudgesEnabled}
                onChange={() => setSmsLiveNudgesEnabled((v) => !v)}
                label="Live-room nudges"
                description="An occasional text when a focus room is live right now and others are working. At most once a day."
                testId="sms-live-nudges"
              />
              <ToggleSwitch
                enabled={smsSessionRemindersEnabled}
                onChange={() => setSmsSessionRemindersEnabled((v) => !v)}
                label="Booked Sprint reminders"
                description="A text shortly before a scheduled Sprint starts."
                testId="sms-session-reminders"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 mt-5">
          <button
            onClick={handleTestSms}
            disabled={smsTesting || !smsPhone}
            className="rounded-lg bg-[var(--paper)] px-4 py-2 text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--line)] disabled:opacity-50"
            data-testid="send-test-sms-btn"
          >
            {smsTesting ? 'Sending...' : 'Send Test Text'}
          </button>
        </div>
        <p className="mt-2 text-xs text-[var(--ink-3)]">
          Text settings save with the Save Preferences button below. Save your number first,
          then send a test to confirm it works.
        </p>
      </div>

      {/* Save Button */}
      <div className="flex justify-end">
        <EnhancedButton
          onClick={handleSave}
          loading={saving}
          variant="action"
          size="md"
          isDarkMode={isDarkMode}
          data-testid="save-preferences-btn"
        >
          Save Preferences
        </EnhancedButton>
      </div>

      {/* Info */}
      <div className="text-center text-sm text-[var(--ink-3)]">
        <p>
          You can also unsubscribe from any email by clicking the unsubscribe link at the bottom of the email.
          For SMS, reply STOP anytime to unsubscribe.
        </p>
      </div>

      {/* Demo Mode Section, admin-only. Generating 30 days of fake sprint
          history into a real customer's account is a data-integrity bomb, so
          this never renders for non-admins (backend enforces it too). */}
      {user?.is_admin && (
      <div className="mt-8 rounded-2xl border-2 border-dashed border-[var(--line-strong)] bg-[var(--paper)] p-5">
        <div className="flex items-center gap-3 mb-3">
          <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${
            demoMode 
              ? 'bg-[var(--app-action-dim)] text-app-action'
              : 'bg-[var(--paper)] text-[var(--ink-2)]'
          }`}>
            <Beaker className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-semibold text-[var(--ink)]">
              Demo Mode
            </h3>
            <p className="text-xs text-[var(--ink-3)]">
              Generate sample data for demos and presentations
            </p>
          </div>
          {demoMode && (
            <span className="ml-auto px-2 py-0.5 rounded-full text-xs font-bold bg-[var(--app-action-dim)] text-app-action border border-app-action/30">
              ACTIVE
            </span>
          )}
        </div>

        <p className="mb-4 text-sm text-[var(--ink-2)]">
          {demoMode 
            ? 'Demo data is currently loaded. Your real data is preserved. Clearing demo mode will restore it.'
            : 'Fill your dashboard with 30 days of sample Sprints, Commitments, and analytics. Perfect for investor demos.'
          }
        </p>

        {demoStats && (
          <div className="mb-4 grid grid-cols-3 gap-3 rounded-xl bg-[var(--paper)] p-3">
            <div className="text-center">
              <div className="text-lg font-bold text-app-action">{demoStats.sprints}</div>
              <div className="text-xs text-[var(--ink-3)]">Sprints</div>
            </div>
            <div className="text-center">
              <div className="text-lg font-bold text-app-action">{demoStats.tasks_completed}</div>
              <div className="text-xs text-[var(--ink-3)]">Commitments completed</div>
            </div>
            <div className="text-center">
              <div className="text-lg font-bold text-app-action">{demoStats.max_streak}d</div>
              <div className="text-xs text-[var(--ink-3)]">Max Streak</div>
            </div>
          </div>
        )}

        <div className="flex gap-3">
          {demoMode ? (
            <EnhancedButton
              onClick={handleClearDemo}
              loading={demoLoading}
              variant="danger"
              size="md"
              fullWidth
              isDarkMode={isDarkMode}
              data-testid="clear-demo-btn"
            >
              Clear Demo Data
            </EnhancedButton>
          ) : (
            <EnhancedButton
              onClick={handleGenerateDemo}
              loading={demoLoading}
              variant="action"
              size="md"
              fullWidth
              isDarkMode={isDarkMode}
              data-testid="generate-demo-btn"
            >
              Generate Demo Data
            </EnhancedButton>
          )}
        </div>
      </div>
      )}

      {/* Danger Zone: Delete Account */}
      <div className="mt-8 rounded-2xl border border-[var(--error)] bg-[var(--error-wash)] p-5">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-status-error/15 text-[var(--status-error)]">
            <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div>
            <h3 className="font-semibold text-[var(--ink)]">
              Delete Account
            </h3>
            <p className="text-xs text-[var(--ink-3)]">
              Permanently erase your account and all data
            </p>
          </div>
        </div>

        <p className="mb-3 text-sm text-[var(--ink-2)]">
          This permanently deletes your account, sprints, plans, commitments, and history,
          and cancels any active subscription immediately. This cannot be undone.
        </p>

        {/* Alternatives first, most people who reach for delete actually want
            one of these. */}
        <div className="mb-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3" data-testid="delete-alternatives">
          <p className="mb-2 text-xs font-semibold text-[var(--ink-3)]">
            Before you delete: these keep your history intact
          </p>
          <ul className="space-y-1.5 text-sm text-[var(--ink-2)]">
            <li>
              • <strong>Turn off the noise.</strong> Switch off every notification above and
              stop by when you want to.
            </li>
            <li>
              {isPro ? (
                <>
                  • <strong>No subscription to cancel.</strong> Your Pro access is included,
                  so there is no payment or card to manage.
                </>
              ) : (
                <>
                  • <strong>Cancel or downgrade your subscription.</strong> Your account and
                  history stay. Billing stops.{' '}
                  <button
                    onClick={() => openBillingPortal()}
                    className="underline underline-offset-2 text-app-action hover:opacity-80"
                    data-testid="delete-alt-billing"
                  >
                    Manage subscription
                  </button>
                </>
              )}
            </li>
            <li>
              • <strong>Take a break.</strong> Nothing expires. Your streaks and stats will be
              here when you're back.
            </li>
          </ul>
        </div>

        {!showDeleteZone ? (
          <button
            onClick={() => { setShowDeleteZone(true); fetchDeletePreview(); }}
            className="text-sm font-medium text-[var(--status-error)] underline underline-offset-2 hover:opacity-80"
            data-testid="delete-account-reveal-btn"
          >
            I still want to permanently delete my account
          </button>
        ) : (
        <>
        {/* Loss preview, real counts */}
        {deletePreview && (
          <div className="mb-3 rounded-xl border border-[var(--error)] bg-[var(--surface)] p-3" data-testid="delete-loss-preview">
            <p className="mb-2 text-xs font-semibold text-[var(--error)]">
              You will permanently lose
            </p>
            <ul className="space-y-1 text-sm text-[var(--ink-2)]">
              <li>• {deletePreview.sprints_completed} completed Sprint{deletePreview.sprints_completed === 1 ? '' : 's'} of history</li>
              <li>• {deletePreview.commitments_total} Commitment{deletePreview.commitments_total === 1 ? '' : 's'} ({deletePreview.commitments_open} still open)</li>
              {deletePreview.plans > 0 && <li>• {deletePreview.plans} operating plan{deletePreview.plans === 1 ? '' : 's'}</li>}
              {deletePreview.cowork_bookings > 0 && <li>• {deletePreview.cowork_bookings} coworking booking{deletePreview.cowork_bookings === 1 ? '' : 's'}</li>}
              {deletePreview.circles > 0 && <li>• Your {deletePreview.circles} circle membership{deletePreview.circles === 1 ? '' : 's'}</li>}
              {deletePreview.has_active_subscription && (
                <li>• Your <strong>{deletePreview.subscription_tier || 'paid'}</strong> subscription, cancelled immediately with no refund for the remaining period</li>
              )}
            </ul>
          </div>
        )}

        <p className="mb-3 text-sm font-medium text-[var(--ink-2)]">
          Type <span className="font-mono font-bold text-[var(--status-error)]">DELETE</span> to confirm:
        </p>

        <input
          type="text"
          value={deleteConfirmText}
          onChange={(e) => { setDeleteConfirmText(e.target.value); setDeleteError(''); }}
          placeholder="DELETE"
          autoComplete="off"
          className="mb-3 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 font-mono text-sm text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--error)]"
          data-testid="delete-account-confirm-input"
        />

        {deleteError && (
          <p className="text-sm text-[var(--status-error)] mb-3" data-testid="delete-account-error">{deleteError}</p>
        )}

        <EnhancedButton
          onClick={handleDeleteAccount}
          loading={deleteLoading}
          variant="danger"
          size="md"
          fullWidth
          isDarkMode={isDarkMode}
          disabled={deleteConfirmText !== 'DELETE' || deleteLoading}
          data-testid="delete-account-btn"
        >
          Permanently Delete My Account
        </EnhancedButton>
        </>
        )}
      </div>
    </div>
  );
};

export default NotificationSettings;
