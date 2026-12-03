import { useState, useEffect, useCallback, useRef } from 'react';
import PopupCloseButton from '../components/PopupCloseButton';
import { useNavigate } from 'react-router-dom';
import DashboardSwitcher from '@/components/DashboardSwitcher';
import TestimonialsTab from '../components/admin/TestimonialsTab';
import AdminCMS from '../components/AdminCMS';
import ChurnTab from '../components/admin/ChurnTab';
import StripeHealthTab from '../components/admin/StripeHealthTab';
import HotLeadsTab from '../components/admin/HotLeadsTab';
import VisitorsTab from '../components/admin/VisitorsTab';
import BroadcastTab from '../components/admin/BroadcastTab';
import QuickLaunchSummaryCard from '../components/admin/QuickLaunchSummaryCard';
import FocusPriceInterestSummaryCard from '../components/admin/FocusPriceInterestSummaryCard';
import EngagementOverviewTab from '../components/admin/EngagementOverviewTab';
import CoachingClientInvites from '../components/admin/CoachingClientInvites';
import CoachingClients from '../components/admin/CoachingClients';
import ProfileCompletionCampaign from '../components/admin/ProfileCompletionCampaign';
import AccountDeletionDialog from '../components/admin/AccountDeletionDialog';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import FreeToProFunnelPanel from '../components/admin/FreeToProFunnelPanel';
import RetentionReport from '../components/admin/RetentionReport';
import CustomerProgramOverview from '../components/admin/CustomerProgramOverview';
import WhiteLabelSpaces from '../components/admin/WhiteLabelSpaces';
import { hasCoachingClientAccess, hasPermanentProAccess } from './adminAccessPredicates';

function CircleLayerMetrics({ API_URL, token }) {
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/circle-layer/admin/metrics`, {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) throw new Error('Circle metrics are unavailable.');
      setMetrics(await response.json());
      setError('');
    } catch (err) { setError(err.message || 'Circle metrics are unavailable.'); }
  }, [API_URL, token]);
  useEffect(() => { load(); }, [load]);
  const rate = (item) => item?.rate == null ? '—' : `${(Number(item.rate) <= 1 ? Number(item.rate) * 100 : Number(item.rate)).toFixed(1)}%`;
  return <section className="mb-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6" data-testid="admin-circle-layer-metrics">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-app-action">Circle layer</p><h2 className="mt-1 text-lg font-semibold text-[var(--text-primary)]">Shared focus, at a glance</h2>
        {metrics?.week && <p className="mt-1 text-xs text-[var(--text-secondary)]">{metrics.week.start} – {metrics.week.end}</p>}
      </div>
      <button type="button" onClick={load} className="rounded-full border border-[var(--border-light)] px-3 py-2 text-xs font-semibold" data-testid="admin-circle-metrics-refresh">Refresh</button>
    </div>
    {error ? <p role="alert" className="mt-4 text-sm text-[var(--status-error)]">{error}</p> : !metrics ? <div className="mt-5 h-20 animate-pulse rounded-xl bg-[var(--section-tint)]" /> : <>
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl bg-[var(--section-tint)] p-3"><p className="text-2xl font-semibold">{metrics.active_members ?? '—'}</p><p className="text-xs text-[var(--text-secondary)]">Active members</p></div>
        <div className="rounded-xl bg-[var(--section-tint)] p-3"><p className="text-2xl font-semibold">{metrics.room_sprints ?? '—'}</p><p className="text-xs text-[var(--text-secondary)]">Room Sprints</p></div>
        <div className="rounded-xl bg-[var(--section-tint)] p-3"><p className="text-2xl font-semibold">{metrics.room_sprints_per_active_member ?? '—'}</p><p className="text-xs text-[var(--text-secondary)]">Room Sprints / active member</p></div>
        <div className="rounded-xl bg-[var(--section-tint)] p-3"><p className="text-2xl font-semibold">{rate(metrics.day7?.circle)}</p><p className="text-xs text-[var(--text-secondary)]">Day 7 return · Circle ({metrics.day7?.circle?.returned ?? '—'} / {metrics.day7?.circle?.eligible ?? '—'})</p></div>
        <div className="rounded-xl bg-[var(--section-tint)] p-3"><p className="text-2xl font-semibold">{rate(metrics.day7?.solo)}</p><p className="text-xs text-[var(--text-secondary)]">Day 7 return · solo ({metrics.day7?.solo?.returned ?? '—'} / {metrics.day7?.solo?.eligible ?? '—'})</p></div>
      </div>
      {metrics.definitions?.length > 0 && <ul className="mt-4 space-y-1 text-xs text-[var(--text-secondary)]">{metrics.definitions.map((definition, index) => <li key={`${index}-${definition}`}>{definition}</li>)}</ul>}
    </>}
  </section>;
}

// ---- Feedback Tab Component ----
const FeedbackTab = ({ token, API_URL, onUnreadChange }) => {
  const [feedbacks, setFeedbacks] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);
  const [screenshots, setScreenshots] = useState({});
  const [screenshotLoadingId, setScreenshotLoadingId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [lightbox, setLightbox] = useState(null);
  const INK = 'var(--ink)';

  const fetchFeedback = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_URL}/api/admin/feedback`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      setFeedbacks(data.feedbacks || []);
      setStats({
        total: data.total_count,
        unread: data.unread_count || 0,
        avg: data.average_rating,
        dist: data.rating_distribution,
        unread: data.unread_count || 0
      });
      if (onUnreadChange) onUnreadChange(data.unread_count || 0);
    } catch (e) {
      console.error('Feedback fetch error:', e);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token, onUnreadChange]);

  useEffect(() => { fetchFeedback(); }, [fetchFeedback]);

  const loadScreenshot = useCallback(async (feedbackId) => {
    if (Object.prototype.hasOwnProperty.call(screenshots, feedbackId)) return;
    setScreenshotLoadingId(feedbackId);
    try {
      const res = await fetch(`${API_URL}/api/admin/feedback/${feedbackId}/screenshot`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 404) {
        setScreenshots((current) => ({ ...current, [feedbackId]: null }));
        return;
      }
      if (!res.ok) throw new Error('Failed to fetch screenshot');
      const data = await res.json();
      setScreenshots((current) => ({ ...current, [feedbackId]: data.screenshot || null }));
    } catch (e) {
      console.error('Feedback screenshot fetch error:', e);
      setScreenshots((current) => ({ ...current, [feedbackId]: null }));
    } finally {
      setScreenshotLoadingId((current) => (current === feedbackId ? null : current));
    }
  }, [API_URL, token, screenshots]);

  const toggleExpanded = (feedback) => {
    const isExpanded = expandedId === feedback.feedback_id;
    setExpandedId(isExpanded ? null : feedback.feedback_id);
    if (!isExpanded && feedback.has_screenshot) {
      loadScreenshot(feedback.feedback_id);
    }
  };


  const categoryColor = {
    Bug: 'var(--status-error)',
    Idea: 'var(--app-action)',
    Confusing: 'var(--app-action-hover)',
    Praise: 'var(--status-success)',
    Other: 'var(--text-secondary)'
  };
  const STATUS_META = {
    unread: { label: 'Unread', cls: 'bg-red-100 text-red-700' },
    in_progress: { label: 'In progress', cls: 'bg-[var(--section-tint)] text-[var(--text-primary)]' },
    resolved: { label: 'Resolved', cls: 'bg-green-100 text-green-700' },
  };

  const setStatus = async (feedbackId, status) => {
    // Optimistic, revert on failure
    const prev = feedbacks;
    setFeedbacks((list) => list.map((f) => (f.feedback_id === feedbackId ? { ...f, status } : f)));
    setStats((s) => s && ({ ...s, unread: prev.reduce((n, f) => n + ((f.feedback_id === feedbackId ? status : (f.status || 'unread')) === 'unread' ? 1 : 0), 0) }));
    try {
      const res = await fetch(`${API_URL}/api/admin/feedback/${feedbackId}/status`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('failed');
    } catch (e) {
      setFeedbacks(prev);
    }
  };

  const visibleFeedbacks = statusFilter === 'all'
    ? feedbacks
    : feedbacks.filter((f) => (f.status || 'unread') === statusFilter);

  const downloadCSV = () => {
    const headers = ['Date', 'Email', 'Category', 'Message', 'Page', 'Status', 'Rating', 'Working Well', 'Frustrating', 'Feature Request', 'Feedback ID'];
    const escape = (val) => {
      if (val === 0) return '0';
      if (!val) return '';
      const s = String(val).replace(/"/g, '""');
      return s.includes(',') || s.includes('\n') || s.includes('"') ? `"${s}"` : s;
    };
    const rows = feedbacks.map(f => [
      escape(f.submitted_at || f.created_at || ''),
      escape(f.user_email || ''),
      escape(f.category || ''),
      escape(f.message),
      escape(f.page_url || ''),
      escape(f.status || 'new'),
      f.rating || '',
      escape(f.working_well),
      escape(f.frustrating),
      escape(f.feature_request),
      escape(f.feedback_id || '')
    ].join(','));

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ultradia-feedback-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatDate = (d) => {
    if (!d) return '-';
    try { return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
    catch { return d; }
  };

  if (loading) {
    return (
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center">
        <div className="animate-spin w-8 h-8 border-2 border-app-action border-t-transparent rounded-full mx-auto mb-3" />
        <p className="text-[var(--text-secondary)]">Loading feedback...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="feedback-tab">
      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-[var(--surface)] rounded-xl border border-[var(--border-light)] p-5 text-center">
          <p className="text-3xl font-bold text-[var(--text-primary)]" data-testid="feedback-total">{stats?.total || 0}</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1">Total Responses</p>
        </div>
        <div className="bg-[var(--surface)] rounded-xl border border-[var(--border-light)] p-5 text-center">
          <p className="text-3xl font-bold text-app-action" data-testid="feedback-unread">{stats?.unread || 0}</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1">Unread</p>
        </div>
        <div className="bg-[var(--surface)] rounded-xl border border-[var(--border-light)] p-5 text-center">
          <p className="text-3xl font-bold text-app-action">{stats?.avg || '-'}</p>
          <p className="text-sm text-[var(--text-secondary)] mt-1">Avg Rating</p>
        </div>
        <div className="bg-[var(--surface)] rounded-xl border border-[var(--border-light)] p-5 flex items-center justify-center">
          <button
            onClick={downloadCSV}
            disabled={feedbacks.length === 0}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-app-action text-white font-medium hover:bg-app-action-hover transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            data-testid="download-feedback-csv"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Download CSV
          </button>
        </div>
      </div>

      {/* Feedback List */}
      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden">
        <div className="p-5 border-b border-[var(--border-light)] flex items-center justify-between flex-wrap gap-3">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            All Feedback
            {(stats?.unread || 0) > 0 && (
              <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-semibold align-middle" data-testid="feedback-unread-count">
                {stats.unread} unread
              </span>
            )}
          </h2>
          <div className="flex items-center gap-1.5">
            {['all', 'unread', 'in_progress', 'resolved'].map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                data-testid={`feedback-filter-${s}`}
                className={`text-xs px-2.5 py-1 rounded-full font-medium transition-colors ${
                  statusFilter === s ? 'bg-[var(--text-primary)] text-[var(--surface)]' : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--bg-primary)]'
                }`}
              >
                {s === 'all' ? `All (${feedbacks.length})` : STATUS_META[s].label}
              </button>
            ))}
          </div>
        </div>
        {feedbacks.length === 0 ? (
          <div className="p-12 text-center">
            <svg className="w-12 h-12 mx-auto mb-3 text-[var(--border-light)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
            <p className="text-[var(--text-secondary)] font-medium">No feedback yet</p>
            <p className="text-sm text-[var(--text-light)] mt-1">Feedback from the widget will appear here</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-light)]">
            {visibleFeedbacks.map((fb) => {
              const isExpanded = expandedId === fb.feedback_id;
              const status = fb.status || 'unread';
              const st = STATUS_META[status] || STATUS_META.unread;
              const isNewGlobal = !!(fb.category || fb.message);
              return (
                <div key={fb.feedback_id} className="hover:bg-[var(--section-tint)] transition-colors">
                  <button
                    onClick={() => toggleExpanded(fb)}
                    className="w-full p-4 flex items-center gap-4 text-left"
                    data-testid={`feedback-row-${fb.feedback_id}`}
                  >
                    {isNewGlobal ? (
                      <span
                        className="text-[11px] font-semibold px-2 py-1 rounded-full flex-shrink-0"
                        style={{
                          backgroundColor: 'var(--app-action-dim)',
                          color: categoryColor[fb.category] || 'var(--text-secondary)',
                        }}
                      >
                        {fb.category || 'Other'}
                      </span>
                    ) : (
                      <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)] flex-shrink-0">Rating {fb.rating || 'Not rated'}</span>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[var(--text-primary)] text-sm truncate">{fb.user_email || 'Anonymous'}</span>
                        {!isNewGlobal && fb.rating && (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-app-action/10 text-app-action font-medium flex-shrink-0">{fb.rating}/5</span>
                        )}
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${st.cls}`} data-testid={`feedback-status-${fb.feedback_id}`}>{st.label}</span>
                      </div>
                      {fb.message && (
                        <p className="text-sm text-[var(--text-primary)] mt-0.5 truncate">{fb.message}</p>
                      )}
                      <p className="text-xs text-[var(--text-light)] mt-0.5">
                        {formatDate(fb.submitted_at || fb.created_at)}
                        {fb.page_url ? ` · ${fb.page_url}` : ''}
                      </p>
                    </div>
                    {fb.has_screenshot && (
                      <span
                        className="text-xs text-[var(--text-light)] flex-shrink-0"
                        aria-label="Has screenshot"
                        title="Has screenshot"
                      >
                        Image
                      </span>
                    )}
                    <svg className={`w-4 h-4 text-[var(--text-light)] transition-transform flex-shrink-0 ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                    </svg>
                  </button>
                  {isExpanded && (
                    <div className="px-4 pb-4 pt-0 ml-4 space-y-3">

                      {fb.message && (
                        <div>
                          <p className="text-xs font-semibold text-[var(--text-primary)] mb-1">Message</p>
                          <p className="text-sm text-[var(--text-primary)] bg-[var(--section-tint)] border border-[var(--border-light)] p-3 rounded-lg whitespace-pre-wrap">{fb.message}</p>
                        </div>
                      )}
                      {fb.has_screenshot && (
                        <div>
                          <p className="text-xs font-semibold text-[var(--text-primary)] mb-1">Screenshot</p>
                          {screenshotLoadingId === fb.feedback_id ? (
                            <p className="text-sm text-[var(--text-secondary)]">Loading screenshot…</p>
                          ) : screenshots[fb.feedback_id] ? (
                            <button type="button" onClick={() => setLightbox(screenshots[fb.feedback_id])}>
                              <img src={screenshots[fb.feedback_id]} alt="screenshot" className="max-h-48 rounded-lg border border-[var(--border-light)]" />
                            </button>
                          ) : (
                            <p className="text-sm text-[var(--text-secondary)]">Screenshot is no longer available.</p>
                          )}
                        </div>
                      )}
                      {fb.working_well && (
                        <div>
                          <p className="text-xs font-semibold text-[var(--text-primary)] mb-1">What's Working Well</p>
                          <p className="text-sm text-[var(--text-primary)] bg-[var(--section-tint)] border border-[var(--border-light)] p-3 rounded-lg">{fb.working_well}</p>
                        </div>
                      )}
                      {fb.frustrating && (
                        <div>
                          <p className="text-xs font-semibold text-[#DC143C] mb-1">What's Frustrating</p>
                          <p className="text-sm text-[var(--text-primary)] bg-[#FDF3F3] border border-[var(--border-light)] p-3 rounded-lg">{fb.frustrating}</p>
                        </div>
                      )}
                      {fb.feature_request && (
                        <div>
                          <p className="text-xs font-semibold text-app-action mb-1">Feature Request</p>
                          <p className="text-sm text-[var(--text-primary)] bg-[var(--section-tint)] border border-[var(--border-light)] p-3 rounded-lg">{fb.feature_request}</p>
                        </div>
                      )}
                      {!isNewGlobal && fb.sprints_completed !== undefined && (
                        <p className="text-xs text-[var(--text-light)]">Sprints completed: {fb.sprints_completed}</p>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        {['unread', 'in_progress', 'resolved'].map((s) => (
                          <button
                            key={s}
                            onClick={() => setStatus(fb.feedback_id, s)}
                            disabled={(fb.status || 'unread') === s}
                            data-testid={`feedback-set-${s}-${fb.feedback_id}`}
                            className={`text-xs px-3 py-1.5 rounded-full font-medium transition-colors ${
                              (fb.status || 'unread') === s
                                ? `${STATUS_META[s].cls} cursor-default`
                                : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--bg-primary)]'
                            }`}
                          >
                            {STATUS_META[s].label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Screenshot lightbox */}
      <AccessibleDialog
        open={Boolean(lightbox)}
        onOpenChange={(next) => { if (!next) setLightbox(null); }}
        title="Feedback screenshot"
        overlayClassName="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6"
        className="relative flex max-h-[90vh] max-w-[90vw] items-center justify-center"
        overlayTestId="feedback-lightbox"
      >
        {lightbox && <>
          <PopupCloseButton onClose={() => setLightbox(null)} label="Close screenshot" className="text-white hover:bg-white/10" />
          <img src={lightbox} alt="screenshot" className="max-h-[90vh] max-w-[90vw] rounded-lg" />
        </>}
      </AccessibleDialog>
    </div>
  );
};

const CustomerProgramBadge = ({ user }) => {
  const isOneDay = user.customer_program === 'oneday';
  const programName = isOneDay ? 'OneDay' : user.customer_program === 'upsprint' ? 'UpSprint' : 'Unassigned';
  const inactive = isOneDay && user.oneday_membership_status === 'inactive';
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--section-tint)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
      data-testid={`customer-program-${user.user_id}`}
      aria-label={inactive ? 'OneDay, Inactive' : programName}
    >
      {programName}
      {inactive && <span className="text-[var(--text-secondary)]">Inactive</span>}
    </span>
  );
};

const AdminPage = ({ user }) => {
  const [users, setUsers] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [customerProgram, setCustomerProgram] = useState('all');
  const [currentPage, setCurrentPage] = useState(0);
  const [totalUsers, setTotalUsers] = useState(0);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [usersRetry, setUsersRetry] = useState(0);
  const [sortBy, setSortBy] = useState('activity');
  const [failedLogins, setFailedLogins] = useState(null);
  const [showFailedLogins, setShowFailedLogins] = useState(false);
  const [circleRequests, setCircleRequests] = useState([]);
  const [circleRequestStats, setCircleRequestStats] = useState(null);
  const [showCircleRequests, setShowCircleRequests] = useState(true);
  const [processingRequest, setProcessingRequest] = useState(null);
  const [selectedUser, setSelectedUser] = useState(null);
  const [userDetail, setUserDetail] = useState(null);
  const [userDetailLoading, setUserDetailLoading] = useState(false);
  const [updatingSubscription, setUpdatingSubscription] = useState(false);
  const [accessBusy, setAccessBusy] = useState({});
  const [activeTab, setActiveTab] = useState('users');
  const [exportingCsv, setExportingCsv] = useState(false);
  const [feedbackUnread, setFeedbackUnread] = useState(0);
  const [signupRange, setSignupRange] = useState('7d');
  const [churnSort, setChurnSort] = useState(null); // null | 'asc' | 'desc'
  const [deletionUser, setDeletionUser] = useState(null);
  
  // Analytics state
  const [analyticsData, setAnalyticsData] = useState(null);
  const [featureUsage, setFeatureUsage] = useState(null);
  const [retentionData, setRetentionData] = useState(null);
  const [conversionData, setConversionData] = useState(null);
  const [activationData, setActivationData] = useState(null);
  const [registrationSources, setRegistrationSources] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  
  const pageSize = 20;
  const usersRequestGeneration = useRef(0);
  const usersTableRef = useRef(null);
  
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');
  const navigate = useNavigate();
  const resetUserListForRequest = () => {
    usersRequestGeneration.current += 1;
    setUsers([]);
    setTotalUsers(0);
    setUsersError('');
    setUsersLoading(true);
  };

  // Download a CSV of every user's data (admin-only endpoint)
  const exportUsersCsv = async () => {
    if (exportingCsv) return;
    setExportingCsv(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/users/export`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ultradia-users-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error('User CSV export failed:', err);
      alert('Export failed. Please try again.');
    } finally {
      setExportingCsv(false);
    }
  };

  // Check admin status
  useEffect(() => {
    const checkAdmin = async () => {
      try {
        const res = await fetch(`${API_URL}/api/admin/check`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (!data.is_admin) {
          navigate('/');
          return;
        }
        setIsAdmin(true);
      } catch (err) {
        console.error('Admin check failed:', err);
        navigate('/');
      }
    };
    
    if (token) {
      checkAdmin();
    } else {
      navigate('/auth');
    }
  }, [API_URL, token, navigate]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearchQuery(searchQuery), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // User browsing is server-driven so search and program filters include every page.
  useEffect(() => {
    if (!isAdmin || debouncedSearchQuery !== searchQuery) return undefined;

    const controller = new AbortController();
    let active = true;
    const requestGeneration = ++usersRequestGeneration.current;
    const params = new URLSearchParams({
      skip: String(currentPage * pageSize),
      limit: String(pageSize),
      sort_by: sortBy,
    });
    if (customerProgram !== 'all') params.set('customer_program', customerProgram);
    const search = debouncedSearchQuery.trim();
    if (search) params.set('search', search);

    const fetchUsers = async () => {
      setUsersLoading(true);
      setUsersError('');
      try {
        const response = await fetch(`${API_URL}/api/admin/users?${params.toString()}`, {
          headers: { 'Authorization': `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Users request failed (${response.status})`);
        const usersData = await response.json();
        if (!active || requestGeneration !== usersRequestGeneration.current) return;
        setUsers(Array.isArray(usersData.users) ? usersData.users : []);
        setTotalUsers(Number(usersData.total) || 0);
      } catch (err) {
        if (err.name !== 'AbortError' && active && requestGeneration === usersRequestGeneration.current) {
          console.error('Failed to fetch admin users:', err);
          setUsers([]);
          setTotalUsers(0);
          setUsersError('The member list could not be loaded. Please try again.');
        }
      } finally {
        if (active && requestGeneration === usersRequestGeneration.current) setUsersLoading(false);
      }
    };

    fetchUsers();
    return () => {
      active = false;
      controller.abort();
    };
  }, [API_URL, token, isAdmin, currentPage, pageSize, sortBy, customerProgram, searchQuery, debouncedSearchQuery, usersRetry]);

  // Fetch stats and request summaries independently from the paginated user list.
  useEffect(() => {
    if (!isAdmin) return undefined;
    let active = true;
    const fetchData = async () => {
      setLoading(true);
      try {
        const [statsRes, failedLoginsRes] = await Promise.all([
          fetch(`${API_URL}/api/admin/stats?range=${signupRange}`, {
            headers: { 'Authorization': `Bearer ${token}` }
          }),
          fetch(`${API_URL}/api/admin/failed-logins?hours=72`, {
            headers: { 'Authorization': `Bearer ${token}` }
          })
        ]);
        
        if (statsRes.ok) {
          const statsData = await statsRes.json();
          if (active) setStats(statsData);
        }
        
        if (failedLoginsRes.ok) {
          const failedData = await failedLoginsRes.json();
          if (active) setFailedLogins(failedData);
        }
        
        // Fetch circle requests
        const [circleReqRes, circleStatsRes] = await Promise.all([
          fetch(`${API_URL}/api/admin/circle-requests`, {
            headers: { 'Authorization': `Bearer ${token}` }
          }),
          fetch(`${API_URL}/api/admin/circle-requests/stats`, {
            headers: { 'Authorization': `Bearer ${token}` }
          })
        ]);
        
        if (circleReqRes.ok) {
          const circleData = await circleReqRes.json();
          if (active) setCircleRequests(circleData.requests || []);
        }
        
        if (circleStatsRes.ok) {
          const circleStats = await circleStatsRes.json();
          if (active) setCircleRequestStats(circleStats);
        }
      } catch (err) {
        console.error('Failed to fetch admin data:', err);
      } finally {
        if (active) setLoading(false);
      }
    };
    
    fetchData();
    return () => { active = false; };
  }, [API_URL, token, isAdmin, signupRange]);

  // Keep the feedback tab's unread badge in sync
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/admin/feedback`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setFeedbackUnread(data.unread_count || 0);
      } catch (err) {
        console.error('Failed to fetch feedback unread count:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [API_URL, token, isAdmin, activeTab]);

  // Fetch analytics when tab is selected
  useEffect(() => {
    const fetchAnalytics = async () => {
      if (!isAdmin || activeTab !== 'analytics') return;
      
      setAnalyticsLoading(true);
      try {
        const [featureRes, retentionRes, conversionRes, activationRes, sourcesRes] = await Promise.all([
          fetch(`${API_URL}/api/admin/analytics/feature-usage?days=30`, {
            headers: { 'Authorization': `Bearer ${token}` }
          }),
          fetch(`${API_URL}/api/admin/analytics/retention`, {
            headers: { 'Authorization': `Bearer ${token}` }
          }),
          fetch(`${API_URL}/api/admin/analytics/conversion`, {
            headers: { 'Authorization': `Bearer ${token}` }
          }),
          fetch(`${API_URL}/api/admin/analytics/activation-funnel`, {
            headers: { 'Authorization': `Bearer ${token}` }
          }),
          fetch(`${API_URL}/api/analytics/registrations/by-source`, {
            headers: { 'Authorization': `Bearer ${token}` }
          })
        ]);
        
        if (featureRes.ok) {
          setFeatureUsage(await featureRes.json());
        }
        if (retentionRes.ok) {
          setRetentionData(await retentionRes.json());
        }
        if (conversionRes.ok) {
          setConversionData(await conversionRes.json());
        }
        if (activationRes.ok) {
          setActivationData(await activationRes.json());
        }
        if (sourcesRes.ok) {
          setRegistrationSources(await sourcesRes.json());
        }
      } catch (err) {
        console.error('Failed to fetch analytics:', err);
      } finally {
        setAnalyticsLoading(false);
      }
    };
    
    fetchAnalytics();
  }, [API_URL, token, isAdmin, activeTab]);

  const retryAccessEmail = async (url) => {
    const response = await fetch(url, {
      method: 'PUT',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true })
    });
    if (!response.ok) return false;
    const data = await response.json();
    return data.email_status === 'sent';
  };

  const toggleAdmin = async (userId) => {
    const user = users.find((item) => item.user_id === userId);
    const busyKey = `admin:${userId}`;
    setAccessBusy(prev => ({ ...prev, [busyKey]: true }));
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${userId}/toggle-admin`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !Boolean(user?.is_admin) })
      });
      
      if (res.ok) {
        const data = await res.json();
        setUsers(prev => prev.map(u => 
          u.user_id === userId ? { ...u, is_admin: data.is_admin } : u
        ));
        if (data.is_admin && data.email_status !== 'sent') {
          const retried = await retryAccessEmail(`${API_URL}/api/admin/users/${userId}/toggle-admin`);
          if (!retried) window.alert('Admin access is active, but its access email could not be sent after an automatic retry.');
        }
      } else {
        const data = await res.json().catch(() => ({}));
        window.alert(data.detail || 'Admin access could not be updated.');
      }
    } catch (err) {
      console.error('Failed to toggle admin:', err);
      window.alert('Admin access could not be updated.');
    } finally {
      setAccessBusy(prev => ({ ...prev, [busyKey]: false }));
    }
  };

  const toggleTestFlag = async (userId) => {
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${userId}/test-flag`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(prev => prev.map(u =>
          u.user_id === userId ? { ...u, is_test_account: data.is_test_account } : u
        ));
      }
    } catch (err) {
      console.error('Failed to toggle test flag:', err);
    }
  };

  const toggleCoachingClient = async (userId) => {
    const user = users.find((item) => item.user_id === userId);
    const enabled = !hasCoachingClientAccess(user);
    const busyKey = `coaching:${userId}`;
    setAccessBusy(prev => ({ ...prev, [busyKey]: true }));
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${userId}/toggle-coaching-client`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(prev => prev.map(u =>
          u.user_id === userId
            ? { ...u, coaching_status: data.is_coaching_client ? 'active' : 'inactive', coaching_client_active: data.is_coaching_client, coach_id: data.is_coaching_client ? u.coach_id : null, customer_designation: data.is_coaching_client ? 'coaching_client' : null }
            : u
        ));
        if (data.is_coaching_client && data.email_status !== 'sent') {
          const retried = await retryAccessEmail(`${API_URL}/api/admin/users/${userId}/toggle-coaching-client`);
          if (!retried) window.alert('Coaching Client access is active, but its access email could not be sent after an automatic retry.');
        }
      } else {
        const data = await res.json().catch(() => ({}));
        window.alert(data.detail || 'Coaching Client access could not be updated.');
      }
    } catch (err) {
      console.error('Failed to toggle Coaching Client access:', err);
      window.alert('Coaching Client access could not be updated.');
    } finally {
      setAccessBusy(prev => ({ ...prev, [busyKey]: false }));
    }
  };

  const togglePermanentPro = async (userId) => {
    const user = users.find((item) => item.user_id === userId);
    const enabled = !hasPermanentProAccess(user);
    const busyKey = `pro:${userId}`;
    setAccessBusy(prev => ({ ...prev, [busyKey]: true }));
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${userId}/toggle-permanent-pro`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(prev => prev.map(u =>
          u.user_id === userId
            ? { ...u, is_permanent_pro: data.is_permanent_pro, is_permanent_member: data.is_permanent_pro, subscription_tier: data.subscription_tier }
            : u
        ));
        if (data.is_permanent_pro && data.email_status !== 'sent') {
          const retried = await retryAccessEmail(`${API_URL}/api/admin/users/${userId}/toggle-permanent-pro`);
          if (!retried) window.alert('Permanent Pro access is active, but its access email could not be sent after an automatic retry.');
        }
      } else {
        const data = await res.json().catch(() => ({}));
        window.alert(data.detail || 'Permanent Pro access could not be updated.');
      }
    } catch (err) {
      console.error('Failed to toggle permanent Pro access:', err);
      window.alert('Permanent Pro access could not be updated.');
    } finally {
      setAccessBusy(prev => ({ ...prev, [busyKey]: false }));
    }
  };

  const handleCircleRequest = async (requestId, action) => {
    setProcessingRequest(requestId);
    try {
      const res = await fetch(`${API_URL}/api/admin/circle-requests/${requestId}`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ action })
      });
      
      if (res.ok) {
        setCircleRequests(prev => prev.filter(r => r.request_id !== requestId));
        if (circleRequestStats) {
          setCircleRequestStats(prev => ({
            ...prev,
            pending: prev.pending - 1,
            [action === 'approve' ? 'approved' : 'rejected']: prev[action === 'approve' ? 'approved' : 'rejected'] + 1
          }));
        }
      }
    } catch (err) {
      console.error('Failed to process circle request:', err);
    } finally {
      setProcessingRequest(null);
    }
  };

  const openUserDetail = async (userId) => {
    setSelectedUser(userId);
    setUserDetailLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${userId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setUserDetail(data);
      }
    } catch (err) {
      console.error('Failed to fetch user detail:', err);
    } finally {
      setUserDetailLoading(false);
    }
  };

  const closeUserDetail = () => {
    setSelectedUser(null);
    setUserDetail(null);
  };

  const openAccountDeletion = (accountUser) => setDeletionUser(accountUser);
  const getDeletionPreview = useCallback(async () => {
    if (!deletionUser) return null;
    const res = await fetch(`${API_URL}/api/admin/users/${deletionUser.user_id}/delete-preview`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || 'The deletion preview could not be loaded.');
    return data;
  }, [API_URL, token, deletionUser]);
  const deleteAccount = useCallback(async (body) => {
    const res = await fetch(`${API_URL}/api/admin/users/${deletionUser.user_id}/delete`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.message || 'The account could not be deleted.');
    return data;
  }, [API_URL, token, deletionUser]);
  const finishAccountDeletion = () => {
    const deletedId = deletionUser?.user_id;
    setUsers((list) => list.filter((item) => item.user_id !== deletedId));
    setTotalUsers((count) => Math.max(0, count - 1));
    setStats((current) => current?.users ? { ...current, users: { ...current.users, total: Math.max(0, (current.users.total || 1) - 1) } } : current);
    if (selectedUser === deletedId) closeUserDetail();
    setDeletionUser(null);
  };

  const updateUserSubscription = async (userId, tier, isPermanent, notes = '') => {
    setUpdatingSubscription(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${userId}/subscription`, {
        method: 'PUT',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          subscription_tier: tier, 
          is_permanent: isPermanent,
          notes: notes
        })
      });
      
      if (res.ok) {
        // Refresh user detail
        await openUserDetail(userId);
        // Update users list
        setUsers(prev => prev.map(u => 
          u.user_id === userId ? { ...u, subscription_tier: tier, is_permanent_member: isPermanent } : u
        ));
      }
    } catch (err) {
      console.error('Failed to update subscription:', err);
    } finally {
      setUpdatingSubscription(false);
    }
  };

  const togglePermanentMembership = async (userId) => {
    setUpdatingSubscription(true);
    try {
      const res = await fetch(`${API_URL}/api/admin/users/${userId}/permanent`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (res.ok) {
        const data = await res.json();
        // Refresh user detail
        if (userDetail) {
          setUserDetail(prev => ({
            ...prev,
            user: { ...prev.user, is_permanent_member: data.is_permanent_member }
          }));
        }
        // Update users list
        setUsers(prev => prev.map(u => 
          u.user_id === userId ? { ...u, is_permanent_member: data.is_permanent_member } : u
        ));
      }
    } catch (err) {
      console.error('Failed to toggle permanent membership:', err);
    } finally {
      setUpdatingSubscription(false);
    }
  };

  const filteredUsers = (() => {
    if (!churnSort) return users;
    // Sort by days since last completed sprint; nulls (never ran) treated as most-stale.
    const val = (u) => (u.days_since_sprint == null ? Number.POSITIVE_INFINITY : u.days_since_sprint);
    return [...users].sort((a, b) =>
      churnSort === 'asc' ? val(a) - val(b) : val(b) - val(a)
    );
  })();
  const pageRangeStart = totalUsers === 0 ? 0 : currentPage * pageSize + 1;
  const pageRangeEnd = Math.min((currentPage + 1) * pageSize, totalUsers);

  const formatDate = (dateStr) => {
    if (!dateStr) return 'N/A';
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  if (!isAdmin) {
    return null;
  }

  return (
    <div className="min-h-screen bg-[var(--surface)]">
      {/* Header */}
      <header className="bg-[var(--surface)] border-b border-[var(--border-light)] sticky top-0 z-10">
        <DashboardSwitcher user={user} />
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button 
              onClick={() => navigate('/')}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
            </button>
            <h1 className="text-2xl font-medium text-[var(--text-primary)]">Admin Dashboard</h1>
          </div>
          <span className="px-3 py-1 bg-app-action/10 text-app-action rounded-full text-sm font-medium">
            Admin
          </span>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8">
        <>
          {activeTab !== 'retention' && <>
          <WhiteLabelSpaces API_URL={API_URL} token={token} />
          <CircleLayerMetrics API_URL={API_URL} token={token} />
          <CustomerProgramOverview
            API_URL={API_URL}
            token={token}
            onViewMembers={(program) => {
              resetUserListForRequest();
              setCustomerProgram(program);
              setCurrentPage(0);
              setUsersRetry((retry) => retry + 1);
              setActiveTab('users');
              window.requestAnimationFrame(() => usersTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
            }}
          />
          <details className="mb-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)]" data-testid="admin-legacy-details">
            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-5 py-4 text-sm font-semibold text-[var(--text-primary)] marker:hidden">
              <span>
                Financial, access and signup details
                <span className="ml-2 text-xs font-normal text-[var(--text-secondary)]">Legacy account totals, source classifications and signup ranges</span>
              </span>
              <span className="text-xs font-medium text-[var(--app-action)]">Expand details</span>
            </summary>
            <div className="border-t border-[var(--border-light)] p-4 sm:p-5">
            {/* Activation Health hero */}
            {stats?.activation_health && (() => {
              const ah = stats.activation_health;
              const below = ah.percentage < ah.target;
              const accent = below ? 'var(--status-error)' : 'var(--app-action)';
              return (
                <div
                  className="rounded-2xl border p-6 mb-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                  style={{ borderColor: accent, backgroundColor: `${accent}0d` }}
                  data-testid="activation-health-hero"
                >
                  <div>
                    <p className="text-xs font-bold tracking-[0.15em] uppercase" style={{ color: accent }}>
                      Activation Health
                    </p>
                    <p className="text-2xl font-bold mt-2" style={{ color: accent }}>
                       {ah.percentage}% of non-paying members ran a sprint in the last {ah.window_days} days
                    </p>
                    <p className="text-sm text-[var(--text-secondary)] mt-1">
                       Target: {ah.target}% · Currently: {ah.active}/{ah.non_paying_total ?? ah.beta_total ?? 0} non-paying members
                    </p>
                  </div>
                  <div className="flex-shrink-0">
                    <div
                      className="w-20 h-20 rounded-full flex items-center justify-center text-xl font-bold"
                      style={{ backgroundColor: `${accent}1a`, color: accent }}
                    >
                      {ah.percentage}%
                    </div>
                  </div>
                </div>
              );
            })()}

            {stats && (
              <>
              <div className="mb-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5" data-testid="admin-finance-summary">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--text-secondary)]">Business stage</p>
                    <h2 className="mt-1 text-xl font-semibold text-[var(--text-primary)]">
                      {stats.subscriptions.stage === 'prerevenue' ? 'Pre-revenue beta' : 'Revenue'}
                    </h2>
                    <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">
                      {stats.subscriptions.customer_paid === 0
                        ? `${stats.subscriptions.founder_paid || 0} founder-paid Stripe ${(stats.subscriptions.founder_paid || 0) === 1 ? 'account' : 'accounts'}. No external paying customers yet. Everyone else is in the beta cohort.`
                        : `${stats.subscriptions.customer_paid} external paying customers. Founder-paid Stripe activity remains separate.`}
                    </p>
                  </div>
                  <span className="w-fit rounded-full bg-[var(--section-tint)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)]">
                    Finance separated by source
                  </span>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[var(--border-light)] pt-4 md:grid-cols-5">
                  <div><p className="text-xs text-[var(--text-secondary)]">External customer revenue</p><p className="mt-1 text-2xl font-semibold text-[var(--text-primary)]" data-testid="admin-external-revenue-count">{stats.subscriptions.customer_paid ?? 0}</p><p className="text-xs text-[var(--text-light)]">paying customers</p></div>
                  <div><p className="text-xs text-[var(--text-secondary)]">Founder-paid Stripe</p><p className="mt-1 text-2xl font-semibold text-[var(--text-primary)]" data-testid="admin-founder-paid-count">{stats.subscriptions.founder_paid ?? 0}</p><p className="text-xs text-[var(--text-light)]">internal payer</p></div>
                   <div><p className="text-xs text-[var(--text-secondary)]">General beta</p><p className="mt-1 text-2xl font-semibold text-[var(--text-primary)]" data-testid="admin-beta-member-count">{stats.subscriptions.general_beta ?? stats.subscriptions.beta ?? 0}</p><p className="text-xs text-[var(--text-light)]">not revenue</p></div>
                   <div><p className="text-xs text-[var(--text-secondary)]">OneDay free</p><p className="mt-1 text-2xl font-semibold text-[var(--text-primary)]" data-testid="admin-oneday-free-count">{stats.subscriptions.oneday_free ?? 0}</p><p className="text-xs text-[var(--text-light)]">complimentary cohort access</p></div>
                  <div><p className="text-xs text-[var(--text-secondary)]">Stripe stage</p><p className="mt-1 text-2xl font-semibold text-[var(--text-primary)]" data-testid="admin-business-stage">{stats.subscriptions.stage === 'prerevenue' ? 'Pre-revenue' : 'Revenue'}</p><p className="text-xs text-[var(--text-light)]">current classification</p></div>
                </div>
                {stats.subscriptions.definition && <p className="mt-4 text-xs text-[var(--text-light)]" data-testid="admin-finance-definition">{stats.subscriptions.definition}</p>}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-6 mb-8">
                <div className="bg-[var(--surface)] rounded-2xl border border-app-action p-6">
                  <p className="text-sm text-[var(--text-secondary)] mb-1">Non-paying Members</p>
                  <p className="text-3xl font-bold text-app-action" data-testid="admin-beta-members">{stats.subscriptions.non_paying ?? stats.users.total}</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-2">
                    access and engagement cohort
                  </p>
                </div>

                <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                  <p className="text-sm text-[var(--text-secondary)] mb-1">Total Users</p>
                  <p className="text-3xl font-bold text-[var(--text-primary)]">{stats.users.total}</p>
                  <p className="text-xs text-app-action mt-2">
                    +{stats.users.today_signups} today
                  </p>
                </div>
                
                <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-sm text-[var(--text-secondary)]">Recent Signups</p>
                  </div>
                  <p className="text-3xl font-bold text-[var(--text-primary)]">
                    {stats.users.recent_signups ?? stats.users.recent_signups_7d}
                  </p>
                  <div className="flex gap-1 mt-2" data-testid="signup-range-toggle">
                    {['7d', '30d', 'ytd', 'all'].map((r) => (
                      <button
                        key={r}
                        onClick={() => setSignupRange(r)}
                        className={`text-xs px-2 py-0.5 rounded-full font-medium transition-colors ${
                          signupRange === r
                            ? 'bg-app-action text-white'
                            : 'bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[var(--bg-primary)]'
                        }`}
                      >
                        {r === 'ytd' ? 'YTD' : r === 'all' ? 'All' : r}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-4 mt-2 text-xs">
                    <span className="text-[var(--text-secondary)]">Google: {stats.users.google_auth}</span>
                    <span className="text-[var(--text-secondary)]">Email: {stats.users.email_auth}</span>
                  </div>
                </div>
                
                <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                  <p className="text-sm text-[var(--text-secondary)] mb-1">Access Tiers</p>
                  <div className="flex gap-3 mt-2">
                    <div>
                    <p className="text-xl font-bold text-app-action">{stats.subscriptions.pro ?? 0}</p>
                      <p className="text-xs text-[var(--text-secondary)]">Pro access</p>
                    </div>
                    <div>
                      <p className="text-xl font-bold text-[var(--text-primary)]">{stats.subscriptions.trial}</p>
                      <p className="text-xs text-[var(--text-secondary)]">Trial access</p>
                    </div>
                    <div>
                      <p className="text-xl font-bold text-[var(--text-light)]">{stats.subscriptions.free}</p>
                      <p className="text-xs text-[var(--text-secondary)]">Free access</p>
                    </div>
                  </div>
                </div>
                
                <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                  <p className="text-sm text-[var(--text-secondary)] mb-1">Activity</p>
                  <div className="space-y-1 mt-2">
                    <div className="flex justify-between">
                      <span className="text-sm text-[var(--text-secondary)]">Commitments</span>
                      <span className="font-medium text-[var(--text-primary)]">{stats.activity.total_commitments}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-sm text-[var(--text-secondary)]">Sprints</span>
                      <span className="font-medium text-[var(--text-primary)]">{stats.activity.total_sprints}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-sm text-[var(--text-secondary)]">Circles</span>
                      <span className="font-medium text-[var(--text-primary)]">{stats.activity.total_circles}</span>
                    </div>
                  </div>
                </div>
              </div>
              </>
            )}
            </div>
          </details>
          </>}

            {/* Navigation Tabs */}
            <div className="flex gap-2 mb-8 bg-[var(--surface)] p-2 rounded-xl border border-[var(--border-light)] overflow-x-auto">
              <button
                onClick={() => setActiveTab('users')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'users' 
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
                </svg>
                Users ({totalUsers})
              </button>
              <button
                onClick={() => setActiveTab('requests')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'requests' 
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                Circle Requests
                {circleRequests.length > 0 && (
                  <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                    activeTab === 'requests' ? 'bg-[var(--surface)] text-[#DC143C]' : 'bg-[#DC143C] text-white'
                  }`} data-testid="circle-requests-count">
                    {circleRequests.length}
                  </span>
                )}
              </button>
              <button
                onClick={() => setActiveTab('coaching')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'coaching' ? 'bg-app-action text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="coaching-tab-btn"
              >
                Coaching clients
              </button>
              <button
                onClick={() => setActiveTab('security')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'security' 
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
                Security
              </button>
              <button
                onClick={() => setActiveTab('analytics')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'analytics' 
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="analytics-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
                Analytics
              </button>
              <button
                onClick={() => setActiveTab('retention')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all ${
                  activeTab === 'retention'
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="retention-tab-btn"
              >
                Retention
              </button>
              <button
                onClick={() => setActiveTab('engagement')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'engagement'
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="engagement-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 19V5m0 14h16M8 16v-3m4 3V8m4 8v-6" />
                </svg>
                Engagement
              </button>
              <button
                onClick={() => setActiveTab('testimonials')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'testimonials' 
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="testimonials-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                </svg>
                Testimonials
              </button>
              <button
                onClick={() => setActiveTab('cms')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'cms' 
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="cms-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 12h10" />
                </svg>
                CMS
              </button>
              <button
                onClick={() => setActiveTab('feedback')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'feedback' 
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="feedback-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                </svg>
                Feedback
                {feedbackUnread > 0 && (
                  <span
                    className={`ml-1 min-w-[20px] h-5 px-1.5 inline-flex items-center justify-center rounded-full text-xs font-semibold ${
                      activeTab === 'feedback' ? 'bg-[var(--surface)] text-app-action' : 'bg-app-action text-white'
                    }`}
                    data-testid="feedback-unread-badge"
                  >
                    {feedbackUnread}
                  </span>
                )}
              </button>
              
              <button
                onClick={() => setActiveTab('churn')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'churn' 
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="churn-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                </svg>
                Churn
              </button>

              <button
                onClick={() => setActiveTab('stripe-health')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'stripe-health'
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="stripe-health-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Stripe Health
              </button>

              <button
                onClick={() => setActiveTab('hot-leads')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'hot-leads'
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="hot-leads-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17.657 18.657A8 8 0 016.343 7.343S7 9 9 10c0-2 .5-5 2.986-7C14 5 16.09 5.24 17 7.5c.5 1 .517 2.5.5 3.5-1 0-1.5-.34-2-1 0 1 1.5 2.5 2.157 4.657z" />
                </svg>
                Hot Leads
              </button>

              <button
                onClick={() => setActiveTab('visitors')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'visitors'
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="visitors-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                </svg>
                Visitors
              </button>

              <button
                onClick={() => setActiveTab('broadcast')}
                className={`flex-shrink-0 whitespace-nowrap px-6 py-3 rounded-lg font-medium transition-all flex items-center justify-center gap-2 ${
                  activeTab === 'broadcast'
                    ? 'bg-app-action text-white'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface)]'
                }`}
                data-testid="broadcast-tab-btn"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
                Broadcast
              </button>
            </div>

            {/* USERS TAB */}
            {activeTab === 'users' && (
              <div ref={usersTableRef} data-testid="admin-users-table" className="scroll-mt-24 bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden">
                <CoachingClientInvites API_URL={API_URL} token={token} />
                <ProfileCompletionCampaign API_URL={API_URL} token={token} />
                <div className="p-6 border-b border-[var(--border-light)]">
                  <div className="flex items-center justify-between flex-wrap gap-4">
                    <h2 className="text-lg font-semibold text-[var(--text-primary)]">All Users</h2>
                    <div className="flex items-center gap-4 flex-wrap">
                      <div className="flex items-center gap-2">
                        <label className="text-sm text-[var(--text-secondary)]">Sort by</label>
                        <select
                          value={sortBy}
                          onChange={(e) => { resetUserListForRequest(); setSortBy(e.target.value); setCurrentPage(0); }}
                          className="px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-app-action/50"
                        >
                          <option value="activity">Recent Activity</option>
                          <option value="created">Newest First</option>
                          <option value="name">Name</option>
                        </select>
                      </div>
                      <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                        Program
                        <select
                          aria-label="Customer program"
                          data-testid="customer-program-filter"
                          value={customerProgram}
                          onChange={(e) => { resetUserListForRequest(); setCustomerProgram(e.target.value); setCurrentPage(0); }}
                          className="px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-app-action/50"
                        >
                          <option value="all">All programs</option>
                          <option value="oneday">OneDay</option>
                          <option value="upsprint">UpSprint</option>
                        </select>
                      </label>
                      <input
                        type="text"
                        placeholder="Search by name or email..."
                        value={searchQuery}
                        onChange={(e) => { resetUserListForRequest(); setSearchQuery(e.target.value); setCurrentPage(0); }}
                        aria-label="Search users by name or email"
                        className="px-4 py-2 border border-[var(--border-light)] rounded-lg w-64 focus:outline-none focus:ring-2 focus:ring-app-action/50"
                      />
                      <button
                        onClick={exportUsersCsv}
                        disabled={exportingCsv}
                        className="flex items-center gap-2 px-4 py-2 bg-app-action text-white rounded-lg text-sm font-medium hover:bg-app-action-hover disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3" />
                        </svg>
                        {exportingCsv ? 'Exporting…' : 'Export all users CSV'}
                      </button>
                    </div>
                  </div>
                </div>
                
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-[var(--surface)]">
                      <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">User</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Customer program</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Auth</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Access and finance</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Stats</th>
                        <th
                          className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider cursor-pointer select-none hover:text-app-action"
                          onClick={() => setChurnSort((s) => (s === 'desc' ? 'asc' : s === 'asc' ? null : 'desc'))}
                          data-testid="churn-sort-header"
                        >
                          Churn Risk {churnSort === 'desc' ? '↓' : churnSort === 'asc' ? '↑' : ''}
                        </th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Last Active</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Joined</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Test</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Coaching</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Free Pro</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Admin</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-light)]">
                      {usersError ? (
                        <tr><td colSpan={12} className="px-6 py-8 text-center text-sm text-[var(--status-error)]" role="alert">
                          <p>{usersError}</p>
                          <button type="button" onClick={() => { resetUserListForRequest(); setUsersRetry((retry) => retry + 1); }} className="mt-3 rounded-lg border border-[var(--border-light)] px-3 py-1.5 text-[var(--text-primary)] hover:bg-[var(--surface)]">Retry member list</button>
                        </td></tr>
                      ) : usersLoading ? (
                        <tr><td colSpan={12} className="px-6 py-8 text-center text-sm text-[var(--text-secondary)]">Loading member list...</td></tr>
                      ) : filteredUsers.length === 0 ? (
                        <tr><td colSpan={12} className="px-6 py-8 text-center text-sm text-[var(--text-secondary)]">No users found.</td></tr>
                      ) : filteredUsers.map((user) => (
                        <tr 
                          key={user.user_id} 
                          className="hover:bg-theme-surface/50 cursor-pointer"
                          onClick={() => openUserDetail(user.user_id)}
                        >
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              {user.picture ? (
                                <img src={user.picture} alt="" className="w-10 h-10 rounded-full" />
                              ) : (
                                <div className="w-10 h-10 rounded-full bg-app-action/20 flex items-center justify-center text-app-action font-medium">
                                  {user.name?.charAt(0)?.toUpperCase() || '?'}
                                </div>
                              )}
                              <div>
                                <p className="font-medium text-[var(--text-primary)] flex items-center gap-2">
                                  {user.name}
                                  {user.is_test_account && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--section-tint)] text-[var(--text-secondary)] uppercase tracking-wide">Test</span>
                                  )}
                                </p>
                                <p className="text-sm text-[var(--text-secondary)]">{user.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4"><CustomerProgramBadge user={user} /></td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded text-xs font-medium ${
                              user.auth_type === 'google' 
                                ? 'bg-app-action/10 text-app-action'
                                : 'bg-[var(--section-tint)] text-[var(--text-primary)]'
                            }`}>
                              {user.auth_type || 'email'}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded text-xs font-medium ${
                              user.subscription_tier === 'pro' ? 'bg-app-action/20 text-app-action' :
                              user.subscription_tier === 'trial' ? 'bg-green-100 text-green-700' :
                              user.subscription_tier === 'coaching' ? 'bg-purple-100 text-purple-700' :
                              'bg-[var(--section-tint)] text-[var(--text-primary)]'
                            }`}>
                              <span>{user.subscription_tier || 'free'}</span>
                              <span className="ml-1 opacity-70">· {user.revenue_segment === 'customer_paid' ? 'customer paid' : user.revenue_segment === 'founder_paid' ? 'founder paid' : user.revenue_segment === 'test' ? 'test' : user.is_oneday_free_user ? 'OneDay free' : 'beta'}</span>
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="text-sm">
                              <span className="text-[var(--text-secondary)]">{user.commitment_count || 0} commits</span>
                              <span className="mx-2 text-[var(--border-light)]">|</span>
                              <span className="text-[var(--text-secondary)]">{user.sprint_count || 0} sprints</span>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-sm" data-testid={`churn-${user.user_id}`}>
                            {user.churn_risk ? (
                              <span className="px-2 py-1 rounded text-xs font-semibold bg-[#DC143C]/10 text-[#DC143C]">
                                high risk
                              </span>
                            ) : (
                              <span className="text-[var(--text-secondary)]">
                                {user.days_since_sprint == null ? '·' : `${user.days_since_sprint}d ago`}
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-sm">
                            <span className={`${
                              user.last_activity && new Date(user.last_activity) > new Date(Date.now() - 24*60*60*1000)
                                ? 'text-green-600 font-medium'
                                : 'text-[var(--text-secondary)]'
                            }`}>
                              {formatDate(user.last_activity)}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-sm text-[var(--text-secondary)]">
                            {formatDate(user.created_at)}
                          </td>
                          <td className="px-6 py-4">
                            <button
                              onClick={(e) => { e.stopPropagation(); toggleTestFlag(user.user_id); }}
                              title="Toggle test account"
                              className={`w-10 h-5 rounded-full transition-colors ${
                                user.is_test_account ? 'bg-[var(--text-secondary)]' : 'bg-[var(--border-light)]'
                              }`}
                              data-testid={`test-toggle-${user.user_id}`}
                            >
                              <span className={`block w-4 h-4 rounded-full bg-[var(--surface)] shadow transform transition-transform ${
                                user.is_test_account ? 'translate-x-5' : 'translate-x-0.5'
                              }`} />
                            </button>
                          </td>
                          <td className="px-6 py-4">
                            <button
                              onClick={(e) => { e.stopPropagation(); toggleCoachingClient(user.user_id); }}
                              title="Toggle Coaching Client access"
                              aria-label={`Toggle Coaching Client access for ${user.name || user.email}`}
                              aria-pressed={hasCoachingClientAccess(user)}
                              disabled={Boolean(accessBusy[`coaching:${user.user_id}`])}
                              className={`w-10 h-5 rounded-full transition-colors ${
                                hasCoachingClientAccess(user) ? 'bg-app-action' : 'bg-[var(--border-light)]'
                              } disabled:opacity-50 disabled:cursor-wait`}
                              data-testid={`coaching-toggle-${user.user_id}`}
                            >
                              <span className={`block w-4 h-4 rounded-full bg-[var(--surface)] shadow transform transition-transform ${
                                hasCoachingClientAccess(user) ? 'translate-x-5' : 'translate-x-0.5'
                              }`} />
                            </button>
                          </td>
                          <td className="px-6 py-4">
                            <button
                              onClick={(e) => { e.stopPropagation(); togglePermanentPro(user.user_id); }}
                              title="Toggle permanently free Pro access"
                              aria-label={`Toggle permanently free Pro access for ${user.name || user.email}`}
                              aria-pressed={hasPermanentProAccess(user)}
                              disabled={Boolean(accessBusy[`pro:${user.user_id}`])}
                              className={`w-10 h-5 rounded-full transition-colors ${
                                hasPermanentProAccess(user) ? 'bg-app-action' : 'bg-[var(--border-light)]'
                              } disabled:opacity-50 disabled:cursor-wait`}
                              data-testid={`permanent-pro-toggle-${user.user_id}`}
                            >
                              <span className={`block w-4 h-4 rounded-full bg-[var(--surface)] shadow transform transition-transform ${
                                hasPermanentProAccess(user) ? 'translate-x-5' : 'translate-x-0.5'
                              }`} />
                            </button>
                          </td>
                          <td className="px-6 py-4">
                            <button
                              onClick={(e) => { e.stopPropagation(); toggleAdmin(user.user_id); }}
                              title="Toggle admin access"
                              aria-label={`Toggle admin access for ${user.name || user.email}`}
                              aria-pressed={Boolean(user.is_admin)}
                              disabled={Boolean(accessBusy[`admin:${user.user_id}`])}
                              className={`w-10 h-5 rounded-full transition-colors ${
                                user.is_admin ? 'bg-app-action' : 'bg-[var(--border-light)]'
                              } disabled:opacity-50 disabled:cursor-wait`}
                            >
                              <span className={`block w-4 h-4 rounded-full bg-[var(--surface)] shadow transform transition-transform ${
                                user.is_admin ? 'translate-x-5' : 'translate-x-0.5'
                              }`} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                
                {/* Pagination */}
                <div className="px-6 py-4 border-t border-[var(--border-light)] flex items-center justify-between">
                  <p className="text-sm text-[var(--text-secondary)]">
                    Showing {pageRangeStart} - {pageRangeEnd} of {totalUsers} users
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => { resetUserListForRequest(); setCurrentPage(p => Math.max(0, p - 1)); }}
                      disabled={currentPage === 0 || usersLoading}
                      className="px-4 py-2 border border-[var(--border-light)] rounded-lg text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[var(--surface)]"
                    >
                      Previous
                    </button>
                    <button
                      onClick={() => { resetUserListForRequest(); setCurrentPage(p => p + 1); }}
                      disabled={usersLoading || (currentPage + 1) * pageSize >= totalUsers}
                      className="px-4 py-2 border border-[var(--border-light)] rounded-lg text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[var(--surface)]"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'coaching' && (
              <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6">
                <CoachingClients API_URL={API_URL} token={token} />
              </div>
            )}

            {/* CIRCLE REQUESTS TAB */}
            {activeTab === 'requests' && (
              <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden">
                <div className="p-6 border-b border-[var(--border-light)] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                      circleRequests.length > 0 ? 'bg-app-action/20' : 'bg-green-100'
                    }`}>
                      <svg className={`w-5 h-5 ${circleRequests.length > 0 ? 'text-app-action' : 'text-green-600'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                      </svg>
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-[var(--text-primary)]">Circle Join Requests</h2>
                      <p className="text-sm text-[var(--text-secondary)]">Approve or reject membership requests</p>
                    </div>
                  </div>
                  {circleRequestStats && (
                    <div className="flex items-center gap-3">
                      <span className="px-3 py-1 rounded-full text-sm font-medium bg-[var(--section-tint)] text-[var(--text-primary)]">
                        {circleRequestStats.pending} pending
                      </span>
                      <span className="text-sm text-[var(--text-secondary)]">
                        {circleRequestStats.approved} approved
                      </span>
                    </div>
                  )}
                </div>
                
                {circleRequests.length === 0 ? (
                  <div className="p-12 text-center">
                    <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-green-100 flex items-center justify-center">
                      <svg className="w-10 h-10 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <p className="text-xl font-medium text-[var(--text-primary)]">All caught up!</p>
                    <p className="text-[var(--text-secondary)] mt-1">No pending join requests</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-light)]">
                    {circleRequests.map((req) => (
                      <div key={req.request_id} className="p-6 hover:bg-theme-surface/50">
                        <div className="flex items-start gap-4">
                          <div className="flex-shrink-0">
                            {req.user_picture ? (
                              <img src={req.user_picture} alt={req.user_name} className="w-14 h-14 rounded-full object-cover" />
                            ) : (
                              <div className="w-14 h-14 rounded-full bg-app-action/20 flex items-center justify-center">
                                <span className="text-xl font-bold text-app-action">
                                  {req.user_name?.charAt(0) || '?'}
                                </span>
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-[var(--text-primary)] text-lg">{req.user_name}</p>
                              <span className="text-sm text-[var(--text-secondary)]">{req.user_email}</span>
                            </div>
                            <p className="text-[var(--text-secondary)] mt-1">
                              Wants to join <span className="font-semibold text-app-action">{req.circle_name}</span>
                            </p>
                            {req.message && (
                              <p className="mt-3 p-3 rounded-lg bg-[var(--surface)] text-[var(--text-secondary)] italic">
                                "{req.message}"
                              </p>
                            )}
                            <p className="text-xs text-[var(--text-light)] mt-3">
                              Requested {formatDate(req.created_at)}
                            </p>
                          </div>
                          <div className="flex gap-3">
                            <button
                              onClick={() => handleCircleRequest(req.request_id, 'approve')}
                              disabled={processingRequest === req.request_id}
                              className="px-6 py-3 rounded-lg bg-green-500 text-white font-medium hover:bg-green-600 transition-all disabled:opacity-50"
                            >
                              {processingRequest === req.request_id ? '...' : 'Approve'}
                            </button>
                            <button
                              onClick={() => handleCircleRequest(req.request_id, 'reject')}
                              disabled={processingRequest === req.request_id}
                              className="px-6 py-3 rounded-lg border border-[var(--border-light)] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface)] transition-all disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* SECURITY TAB */}
            {activeTab === 'security' && failedLogins && (
              <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden">
                <button
                  onClick={() => setShowFailedLogins(!showFailedLogins)}
                  className="w-full p-6 flex items-center justify-between hover:bg-[var(--surface)] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                      failedLogins.total_count > 0 ? 'bg-red-100' : 'bg-green-100'
                    }`}>
                      <svg className={`w-5 h-5 ${failedLogins.total_count > 0 ? 'text-red-600' : 'text-green-600'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m0 0v2m0-2h2m-2 0H10m9.374-9.373a9 9 0 11-12.728 0M15 9a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                    </div>
                    <div className="text-left">
                      <h3 className="font-semibold text-[var(--text-primary)]">Failed Login Attempts</h3>
                      <p className="text-sm text-[var(--text-secondary)]">Last 72 hours</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                      failedLogins.total_count > 0 ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
                    }`}>
                      {failedLogins.total_count} attempts
                    </span>
                    <svg className={`w-5 h-5 text-[var(--text-secondary)] transition-transform ${showFailedLogins ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </button>
                
                {showFailedLogins && failedLogins.total_count > 0 && (
                  <div className="border-t border-[var(--border-light)]">
                    {/* Summary Stats */}
                    <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 bg-[var(--surface)]">
                      {/* Most Targeted Emails */}
                      <div>
                        <h4 className="text-sm font-medium text-[var(--text-secondary)] mb-3">Most Targeted Emails</h4>
                        <div className="space-y-2">
                          {failedLogins.targeted_emails?.map((item, i) => (
                            <div key={i} className="flex items-center justify-between text-sm">
                              <span className="text-[var(--text-primary)] truncate max-w-[200px]">{item._id}</span>
                              <span className="text-red-600 font-medium">{item.count} attempts</span>
                            </div>
                          ))}
                          {(!failedLogins.targeted_emails || failedLogins.targeted_emails.length === 0) && (
                            <p className="text-sm text-[var(--text-light)]">No data</p>
                          )}
                        </div>
                      </div>
                      
                      {/* Suspicious IPs */}
                      <div>
                        <h4 className="text-sm font-medium text-[var(--text-secondary)] mb-3">Suspicious IPs</h4>
                        <div className="space-y-2">
                          {failedLogins.suspicious_ips?.map((item, i) => (
                            <div key={i} className="flex items-center justify-between text-sm">
                              <span className="text-[var(--text-primary)] font-mono text-xs">{item._id}</span>
                              <span className="text-red-600 font-medium">{item.count} attempts</span>
                            </div>
                          ))}
                          {(!failedLogins.suspicious_ips || failedLogins.suspicious_ips.length === 0) && (
                            <p className="text-sm text-[var(--text-light)]">No data</p>
                          )}
                        </div>
                      </div>
                    </div>
                    
                    {/* Recent Failed Logins Table */}
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead className="bg-[var(--surface)] border-t border-[var(--border-light)]">
                          <tr>
                            <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase">Time</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase">Email</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase">Reason</th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase">IP Address</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-light)]">
                          {failedLogins.failed_logins?.slice(0, 20).map((login, i) => (
                            <tr key={i} className="hover:bg-theme-surface/50">
                              <td className="px-6 py-3 text-sm text-[var(--text-secondary)]">
                                {formatDate(login.timestamp)}
                              </td>
                              <td className="px-6 py-3 text-sm text-[var(--text-primary)]">
                                {login.email}
                              </td>
                              <td className="px-6 py-3">
                                <span className={`px-2 py-1 rounded text-xs font-medium ${
                                  login.reason === 'wrong_password' ? 'bg-orange-100 text-orange-700' :
                                  login.reason === 'user_not_found' ? 'bg-red-100 text-red-700' :
                                  'bg-[var(--section-tint)] text-[var(--text-primary)]'
                                }`}>
                                  {login.reason?.replace(/_/g, ' ')}
                                </span>
                              </td>
                              <td className="px-6 py-3 text-sm text-[var(--text-secondary)] font-mono text-xs">
                                {login.ip_address}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
                
                {showFailedLogins && failedLogins.total_count === 0 && (
                  <div className="p-6 border-t border-[var(--border-light)] text-center">
                    <p className="text-[var(--text-secondary)]">No failed login attempts in the last 72 hours</p>
                  </div>
                )}
              </div>
            )}

            {/* ANALYTICS TAB */}
            {activeTab === 'retention' && <RetentionReport API_URL={API_URL} token={token} />}
            {activeTab === 'analytics' && (
              <div className="space-y-6" data-testid="analytics-tab-content">
                <FreeToProFunnelPanel API_URL={API_URL} token={token} />
                {analyticsLoading ? (
                  <div className="flex items-center justify-center py-20">
                    <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-app-action"></div>
                  </div>
                ) : (
                  <>
                    {/* Activation Funnel, source-of-truth (users/commitments/sprint_logs),
                        NOT the event-based conversion funnel. Demo accounts excluded. */}
                    {activationData && (
                      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-1">Activation Funnel</h2>
                        <p className="text-sm text-[var(--text-secondary)] mb-6">
                          {activationData.total_signups} real users (all time, demo excluded) · verified from actual activity
                        </p>
                        <div className="space-y-4">
                          {[
                            { key: 'signed_up', label: 'Signed Up', color: 'bg-app-action' },
                            { key: 'created_commitment', label: 'Added a Commitment', color: 'bg-indigo-500' },
                            { key: 'started_sprint', label: 'Started a Sprint', color: 'bg-purple-500' },
                            { key: 'completed_sprint', label: 'Completed a Sprint', color: 'bg-green-600' },
                          ].map((stage) => {
                            const count = activationData.funnel[stage.key] || 0;
                            const rate = activationData.conversion_rates[stage.key] || 0;
                            const denom = activationData.total_signups || 1;
                            const width = Math.max(3, (count / denom) * 100);
                            return (
                              <div key={stage.key} className="flex items-center gap-4">
                                <div className="w-40 text-sm text-[var(--text-secondary)]">{stage.label}</div>
                                <div className="flex-1 bg-[var(--section-tint)] rounded-full h-8 overflow-hidden">
                                  <div
                                    className={`${stage.color} h-full rounded-full flex items-center justify-end pr-3 transition-all duration-500`}
                                    style={{ width: `${width}%` }}
                                  >
                                    <span className="text-white text-sm font-medium">{count}</span>
                                  </div>
                                </div>
                                <div className="w-16 text-right">
                                  <span className="text-sm font-medium text-[var(--text-secondary)]">{rate}%</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Time-to-first metrics (median with p25–p75 spread) */}
                        {(() => {
                          const fmt = (h) => {
                            if (h === null || h === undefined) return '·';
                            if (h < 1) return `${Math.round(h * 60)}m`;
                            if (h < 48) return `${h.toFixed(1)}h`;
                            return `${(h / 24).toFixed(1)}d`;
                          };
                          const cards = [
                            { title: 'Time to First Commitment', d: activationData.time_to_first_commitment },
                            { title: 'Time to First Sprint', d: activationData.time_to_first_sprint },
                          ];
                          return (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-6 pt-6 border-t border-[var(--border-light)]">
                              {cards.map((c) => (
                                <div key={c.title} className="bg-[var(--section-tint)] rounded-xl p-4">
                                  <div className="text-sm text-[var(--text-secondary)] mb-1">{c.title}</div>
                                  <div className="text-3xl font-bold text-[var(--text-primary)]">
                                    {fmt(c.d?.median_hours)}
                                    <span className="text-sm font-normal text-[var(--text-light)] ml-1">median</span>
                                  </div>
                                  <div className="text-xs text-[var(--text-light)] mt-1">
                                    {fmt(c.d?.p25_hours)}–{fmt(c.d?.p75_hours)} typical range · n={c.d?.n ?? 0}
                                  </div>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Registrations by Source (acquisition channel) */}
                    {registrationSources && (
                      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-1">Registrations by Source</h2>
                        <p className="text-sm text-[var(--text-secondary)] mb-6">
                          {registrationSources.total} total completed registrations (all time)
                        </p>
                        <div className="space-y-3">
                          {Object.entries(registrationSources.by_source)
                            .sort((a, b) => b[1] - a[1])
                            .map(([source, count]) => {
                              const pct = registrationSources.total
                                ? Math.round((count / registrationSources.total) * 100)
                                : 0;
                              const label = source
                                .replace(/_/g, ' ')
                                .replace(/\b\w/g, (c) => c.toUpperCase());
                              return (
                                <div key={source} className="flex items-center gap-4">
                                  <div className="w-32 text-sm text-[var(--text-secondary)]">{label}</div>
                                  <div className="flex-1 bg-[var(--section-tint)] rounded-full h-8 overflow-hidden">
                                    <div
                                      className="bg-app-action h-full rounded-full flex items-center justify-end pr-3 transition-all duration-500"
                                      style={{ width: `${Math.max(3, pct)}%` }}
                                    >
                                      <span className="text-white text-sm font-medium">{count}</span>
                                    </div>
                                  </div>
                                  <div className="w-12 text-right text-sm text-[var(--text-secondary)]">{pct}%</div>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    )}

                    <FocusPriceInterestSummaryCard token={token} API_URL={API_URL} />

                    {/* Quick Launch Picks — inline Home actions */}
                    <QuickLaunchSummaryCard token={token} API_URL={API_URL} />

                    {/* Conversion Funnel */}
                    {conversionData && (
                      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-6">Conversion Funnel (Last 30 Days)</h2>
                        <div className="space-y-4">
                          {[
                            { key: 'visitors', label: 'Visitors', color: 'bg-app-action' },
                            { key: 'signup_started', label: 'Started Signup', color: 'bg-indigo-500' },
                            { key: 'registered', label: 'Registered', color: 'bg-purple-500' },
                            { key: 'first_sprint', label: 'First Sprint', color: 'bg-pink-500' },
                            { key: 'pricing_viewed', label: 'Viewed Pricing', color: 'bg-orange-500' },
                            { key: 'subscribed', label: 'First external payment', color: 'bg-green-500' },
                          ].map((stage, idx) => {
                            const count = conversionData.funnel[stage.key] || 0;
                            const rate = conversionData.conversion_rates[stage.key] || 0;
                            const maxCount = conversionData.funnel.visitors || 1;
                            const width = Math.max(5, (count / maxCount) * 100);
                            
                            return (
                              <div key={stage.key} className="flex items-center gap-4">
                                <div className="w-32 text-sm text-[var(--text-secondary)]">{stage.label}</div>
                                <div className="flex-1 bg-[var(--section-tint)] rounded-full h-8 overflow-hidden">
                                  <div 
                                    className={`${stage.color} h-full rounded-full flex items-center justify-end pr-3 transition-all duration-500`}
                                    style={{ width: `${width}%` }}
                                  >
                                    <span className="text-white text-sm font-medium">{count}</span>
                                  </div>
                                </div>
                                <div className="w-20 text-right">
                                  <span className={`text-sm font-medium ${idx === 0 ? 'text-[var(--text-light)]' : rate > 50 ? 'text-green-600' : rate > 20 ? 'text-[var(--text-primary)]' : 'text-red-600'}`}>
                                    {idx === 0 ? '-' : `${rate}%`}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Retention Metrics */}
                    {retentionData && (
                      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-6">User Retention</h2>
                        
                        {/* Retention Cards */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                          {Object.entries(retentionData.retention).map(([key, data]) => (
                            <div key={key} className="bg-[var(--surface)] rounded-xl p-4 text-center">
                              <div className={`text-3xl font-bold mb-1 ${
                                data.percentage >= 50 ? 'text-green-600' : 
                                data.percentage >= 25 ? 'text-[var(--text-primary)]' : 'text-red-600'
                              }`}>
                                {data.percentage}%
                              </div>
                              <div className="text-sm text-[var(--text-secondary)] capitalize">{key.replace('_', ' ')}</div>
                              <div className="text-xs text-[var(--text-light)] mt-1">
                                {data.retained}/{data.total} users
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Weekly Cohorts */}
                        <h3 className="text-md font-medium text-[var(--text-primary)] mb-4">Weekly Cohorts</h3>
                        <div className="overflow-x-auto">
                          <table className="w-full">
                            <thead className="bg-[var(--surface)]">
                              <tr>
                                <th className="px-4 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase">Cohort</th>
                                <th className="px-4 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase">Signups</th>
                                <th className="px-4 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase">Still Active</th>
                                <th className="px-4 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase">Retention</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border-light)]">
                              {retentionData.weekly_cohorts?.map((cohort, i) => (
                                <tr key={i} className="hover:bg-theme-surface/50">
                                  <td className="px-4 py-3 text-sm text-[var(--text-primary)]">{cohort.week}</td>
                                  <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">{cohort.signups}</td>
                                  <td className="px-4 py-3 text-sm text-[var(--text-secondary)]">{cohort.still_active}</td>
                                  <td className="px-4 py-3">
                                    <span className={`px-2 py-1 rounded text-xs font-medium ${
                                      cohort.retention_rate >= 50 ? 'bg-green-100 text-green-700' :
                                      cohort.retention_rate >= 25 ? 'bg-[var(--section-tint)] text-[var(--text-primary)]' :
                                      'bg-red-100 text-red-700'
                                    }`}>
                                      {cohort.retention_rate}%
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Most Active Users */}
                        {retentionData.most_active_users?.length > 0 && (
                          <div className="mt-8">
                            <h3 className="text-md font-medium text-[var(--text-primary)] mb-4">Most Active Users</h3>
                            <div className="space-y-2">
                              {retentionData.most_active_users.slice(0, 5).map((user, i) => (
                                <div key={i} className="flex items-center justify-between py-2 px-4 rounded-lg bg-[var(--surface)]">
                                  <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-full bg-app-action flex items-center justify-center text-white font-bold text-sm">
                                      {i + 1}
                                    </div>
                                    <div>
                                      <div className="text-sm font-medium text-[var(--text-primary)]">{user.name || user.email}</div>
                                      {user.name && <div className="text-xs text-[var(--text-light)]">{user.email}</div>}
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    <div className="text-sm font-medium text-app-action">{user.event_count} events</div>
                                    <div className="text-xs text-[var(--text-light)]">Last: {user.last_activity?.split('T')[0]}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Feature Usage */}
                    {featureUsage && (
                      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-6">Feature Usage (Last 30 Days)</h2>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {Object.entries(featureUsage.feature_usage).map(([feature, data]) => (
                            <div key={feature} className="border border-[var(--border-light)] rounded-xl p-4">
                              <div className="flex items-center justify-between mb-3">
                                <h3 className="font-medium text-[var(--text-primary)]">{feature}</h3>
                                <span className={`px-2 py-1 rounded text-xs font-medium ${
                                  data.total_events > 100 ? 'bg-green-100 text-green-700' :
                                  data.total_events > 20 ? 'bg-[var(--section-tint)] text-[var(--text-primary)]' :
                                  'bg-[var(--section-tint)] text-[var(--text-primary)]'
                                }`}>
                                  {data.total_events} events
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)] mb-3">
                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                </svg>
                                {data.unique_users} unique users
                              </div>
                              {Object.keys(data.breakdown).length > 0 && (
                                <div className="space-y-1">
                                  {Object.entries(data.breakdown).slice(0, 3).map(([event, count]) => (
                                    <div key={event} className="flex justify-between text-xs">
                                      <span className="text-[var(--text-light)] truncate">{event.replace(/_/g, ' ')}</span>
                                      <span className="text-[var(--text-secondary)] ml-2">{count}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>

                        {/* Daily Trend */}
                        {featureUsage.daily_trend?.length > 0 && (
                          <div className="mt-8">
                            <h3 className="text-md font-medium text-[var(--text-primary)] mb-4">Daily Activity Trend</h3>
                            <div className="flex items-end gap-1 h-32 overflow-x-auto pb-2">
                              {featureUsage.daily_trend.slice(-30).map((day, i) => {
                                const maxEvents = Math.max(...featureUsage.daily_trend.map(d => d.events)) || 1;
                                const height = Math.max(4, (day.events / maxEvents) * 100);
                                return (
                                  <div key={i} className="flex-1 min-w-[8px] flex flex-col items-center group relative">
                                    <div 
                                      className="w-full bg-app-action rounded-t transition-all hover:bg-app-action-hover"
                                      style={{ height: `${height}%` }}
                                    ></div>
                                    <div className="absolute bottom-full mb-2 hidden group-hover:block bg-[var(--bg-dark)] text-white text-xs px-2 py-1 rounded whitespace-nowrap z-10">
                                      {day.date}: {day.events} events, {day.unique_users} users
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            <div className="flex justify-between text-xs text-[var(--text-light)] mt-1">
                              <span>{featureUsage.daily_trend[0]?.date}</span>
                              <span>{featureUsage.daily_trend[featureUsage.daily_trend.length - 1]?.date}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* No Data State */}
                    {!featureUsage && !retentionData && !conversionData && (
                      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-12 text-center">
                        <svg className="w-16 h-16 mx-auto text-[var(--text-light)] mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                        </svg>
                        <h3 className="text-lg font-medium text-[var(--text-primary)] mb-2">No Analytics Data Yet</h3>
                        <p className="text-[var(--text-secondary)]">Analytics data will appear here as users interact with the app.</p>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ENGAGEMENT OVERVIEW TAB */}
            {activeTab === 'engagement' && (
              <EngagementOverviewTab token={token} API_URL={API_URL} />
            )}

            {/* TESTIMONIALS TAB */}
            {activeTab === 'testimonials' && (
              <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                <TestimonialsTab isDarkMode={false} />
              </div>
            )}

            {/* CMS TAB */}
            {activeTab === 'cms' && (
              <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6">
                <AdminCMS token={token} />
              </div>
            )}

            {/* FEEDBACK TAB */}
            {activeTab === 'feedback' && (
              <FeedbackTab token={token} API_URL={API_URL} onUnreadChange={setFeedbackUnread} />
            )}

            {activeTab === 'churn' && (
              <ChurnTab token={token} API_URL={API_URL} />
            )}

            {activeTab === 'stripe-health' && (
              <StripeHealthTab token={token} />
            )}

            {activeTab === 'hot-leads' && (
              <HotLeadsTab token={token} />
            )}

            {activeTab === 'visitors' && (
              <VisitorsTab token={token} API_URL={API_URL} />
            )}

            {activeTab === 'broadcast' && (
              <BroadcastTab token={token} API_URL={API_URL} />
            )}

            {/* Circle Join Requests Section */}
            {activeTab !== 'retention' && <>
            <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden mt-8">
              <button
                onClick={() => setShowCircleRequests(!showCircleRequests)}
                className="w-full p-6 flex items-center justify-between hover:bg-[var(--surface)] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                    circleRequests.length > 0 ? 'bg-app-action/20' : 'bg-green-100'
                  }`}>
                    <svg className={`w-5 h-5 ${circleRequests.length > 0 ? 'text-app-action' : 'text-green-600'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                  </div>
                  <div className="text-left">
                    <h3 className="font-semibold text-[var(--text-primary)]">Circle Join Requests</h3>
                    <p className="text-sm text-[var(--text-secondary)]">Approve or reject membership requests</p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  {circleRequestStats && (
                    <div className="flex items-center gap-3">
                      <span className="px-3 py-1 rounded-full text-sm font-medium bg-[var(--section-tint)] text-[var(--text-primary)]">
                        {circleRequestStats.pending} pending
                      </span>
                      <span className="text-sm text-[var(--text-secondary)]">
                        {circleRequestStats.approved} approved
                      </span>
                    </div>
                  )}
                  <svg className={`w-5 h-5 text-[var(--text-secondary)] transition-transform ${showCircleRequests ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                  </svg>
                </div>
              </button>
              
              {showCircleRequests && (
                <div className="border-t border-[var(--border-light)]">
                  {circleRequests.length === 0 ? (
                    <div className="p-8 text-center">
                      <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-green-100 flex items-center justify-center">
                        <svg className="w-8 h-8 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <p className="font-medium text-[var(--text-primary)]">All caught up!</p>
                      <p className="text-sm text-[var(--text-secondary)] mt-1">No pending join requests</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-light)]">
                      {circleRequests.map((req) => (
                        <div key={req.request_id} className="p-6 hover:bg-theme-surface/50">
                          <div className="flex items-start gap-4">
                            {/* User Avatar */}
                            <div className="flex-shrink-0">
                              {req.user_picture ? (
                                <img src={req.user_picture} alt={req.user_name} className="w-12 h-12 rounded-full object-cover" />
                              ) : (
                                <div className="w-12 h-12 rounded-full bg-app-action/20 flex items-center justify-center">
                                  <span className="text-lg font-bold text-app-action">
                                    {req.user_name?.charAt(0) || '?'}
                                  </span>
                                </div>
                              )}
                            </div>
                            
                            {/* Info */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-semibold text-[var(--text-primary)]">{req.user_name}</p>
                                <span className="text-sm text-[var(--text-secondary)]">{req.user_email}</span>
                              </div>
                              <p className="text-sm text-[var(--text-secondary)] mt-1">
                                Wants to join <span className="font-medium text-app-action">{req.circle_name}</span>
                              </p>
                              {req.message && (
                                <p className="text-sm mt-2 p-3 rounded-lg bg-[var(--surface)] text-[var(--text-secondary)] italic">
                                  "{req.message}"
                                </p>
                              )}
                              <p className="text-xs text-[var(--text-light)] mt-2">
                                Requested {formatDate(req.created_at)}
                              </p>
                            </div>
                            
                            {/* Actions */}
                            <div className="flex gap-2">
                              <button
                                onClick={() => handleCircleRequest(req.request_id, 'approve')}
                                disabled={processingRequest === req.request_id}
                                className="px-4 py-2 rounded-lg bg-green-500 text-white text-sm font-medium hover:bg-green-600 transition-all disabled:opacity-50"
                              >
                                {processingRequest === req.request_id ? '...' : 'Approve'}
                              </button>
                              <button
                                onClick={() => handleCircleRequest(req.request_id, 'reject')}
                                disabled={processingRequest === req.request_id}
                                className="px-4 py-2 rounded-lg border border-[var(--border-light)] text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--surface)] transition-all disabled:opacity-50"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Users Table */}
            <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] overflow-hidden">
              <div className="p-6 border-b border-[var(--border-light)]">
                <div className="flex items-center justify-between flex-wrap gap-4">
                  <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                    Users ({totalUsers})
                  </h2>
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-[var(--text-secondary)]">Sort by:</span>
                      <select
                        value={sortBy}
                        onChange={(e) => { resetUserListForRequest(); setSortBy(e.target.value); setCurrentPage(0); }}
                        className="px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-app-action/50"
                      >
                        <option value="activity">Last Activity</option>
                        <option value="created">Join Date</option>
                        <option value="name">Name</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                      Program
                      <select
                        aria-label="Customer program"
                        data-testid="customer-program-filter-other"
                        value={customerProgram}
                        onChange={(e) => { resetUserListForRequest(); setCustomerProgram(e.target.value); setCurrentPage(0); }}
                        className="px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-app-action/50"
                      >
                        <option value="all">All programs</option>
                        <option value="oneday">OneDay</option>
                        <option value="upsprint">UpSprint</option>
                      </select>
                    </label>
                    <input
                      type="text"
                      placeholder="Search by name or email..."
                      value={searchQuery}
                      onChange={(e) => { resetUserListForRequest(); setSearchQuery(e.target.value); setCurrentPage(0); }}
                      aria-label="Search users by name or email"
                      className="px-4 py-2 border border-[var(--border-light)] rounded-lg w-64 focus:outline-none focus:ring-2 focus:ring-app-action/50"
                    />
                  </div>
                </div>
              </div>
              
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-[var(--surface)]">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">User</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Customer program</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Auth</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Access and finance</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Stats</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Last Active</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Joined</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">Admin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-light)]">
                    {usersError ? (
                      <tr><td colSpan={8} className="px-6 py-8 text-center text-sm text-[var(--status-error)]" role="alert">
                        <p>{usersError}</p>
                        <button type="button" onClick={() => { resetUserListForRequest(); setUsersRetry((retry) => retry + 1); }} className="mt-3 rounded-lg border border-[var(--border-light)] px-3 py-1.5 text-[var(--text-primary)] hover:bg-[var(--surface)]">Retry member list</button>
                      </td></tr>
                    ) : usersLoading ? (
                      <tr><td colSpan={8} className="px-6 py-8 text-center text-sm text-[var(--text-secondary)]">Loading member list...</td></tr>
                    ) : filteredUsers.length === 0 ? (
                      <tr><td colSpan={8} className="px-6 py-8 text-center text-sm text-[var(--text-secondary)]">No users found.</td></tr>
                    ) : filteredUsers.map((user) => (
                      <tr 
                        key={user.user_id} 
                        className="hover:bg-theme-surface/50 cursor-pointer"
                        onClick={() => openUserDetail(user.user_id)}
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            {user.picture ? (
                              <img src={user.picture} alt="" className="w-10 h-10 rounded-full" />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-app-action/20 flex items-center justify-center text-app-action font-medium">
                                {user.name?.charAt(0)?.toUpperCase() || '?'}
                              </div>
                            )}
                            <div>
                              <p className="font-medium text-[var(--text-primary)]">{user.name}</p>
                              <p className="text-sm text-[var(--text-secondary)]">{user.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4"><CustomerProgramBadge user={user} /></td>
                        <td className="px-6 py-4">
                          <span className={`px-2 py-1 rounded text-xs font-medium ${
                            user.auth_type === 'google' 
                              ? 'bg-app-action/10 text-app-action'
                              : 'bg-[var(--section-tint)] text-[var(--text-primary)]'
                          }`}>
                            {user.auth_type || 'email'}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className={`px-2 py-1 rounded text-xs font-medium ${
                            user.subscription_tier === 'pro' ? 'bg-app-action/20 text-app-action' :
                            user.subscription_tier === 'trial' ? 'bg-green-100 text-green-700' :
                            user.subscription_tier === 'coaching' ? 'bg-purple-100 text-purple-700' :
                            'bg-[var(--section-tint)] text-[var(--text-primary)]'
                          }`}>
                            <span>{user.subscription_tier || 'free'}</span>
                            <span className="ml-1 opacity-70">· {user.revenue_segment === 'customer_paid' ? 'customer paid' : user.revenue_segment === 'founder_paid' ? 'founder paid' : user.revenue_segment === 'test' ? 'test' : user.is_oneday_free_user ? 'OneDay free' : 'beta'}</span>
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-sm">
                            <span className="text-[var(--text-secondary)]">{user.commitment_count || 0} commits</span>
                            <span className="mx-2 text-[var(--border-light)]">|</span>
                            <span className="text-[var(--text-secondary)]">{user.sprint_count || 0} sprints</span>
                            <span className="mx-2 text-[var(--border-light)]">|</span>
                            <span className="text-[var(--text-secondary)]">{user.circle_count || 0} circles</span>
                          </div>
                        </td>
                        <td className="px-6 py-4 text-sm">
                          <span className={`${
                            user.last_activity && new Date(user.last_activity) > new Date(Date.now() - 24*60*60*1000)
                              ? 'text-green-600 font-medium'
                              : user.last_activity && new Date(user.last_activity) > new Date(Date.now() - 7*24*60*60*1000)
                              ? 'text-app-action'
                              : 'text-[var(--text-secondary)]'
                          }`}>
                            {formatDate(user.last_activity)}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-sm text-[var(--text-secondary)]">
                          {formatDate(user.created_at)}
                        </td>
                        <td className="px-6 py-4">
                          <button
                            onClick={() => toggleAdmin(user.user_id)}
                            className={`w-10 h-5 rounded-full transition-colors relative ${
                              user.is_admin ? 'bg-app-action' : 'bg-[var(--border-light)]'
                            }`}
                          >
                            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-[var(--surface)] transition-transform ${
                              user.is_admin ? 'left-5' : 'left-0.5'
                            }`} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              
              {/* Pagination */}
              <div className="p-4 border-t border-[var(--border-light)] flex items-center justify-between">
                <p className="text-sm text-[var(--text-secondary)]">
                  Showing {pageRangeStart} - {pageRangeEnd} of {totalUsers}
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => { resetUserListForRequest(); setCurrentPage(p => Math.max(0, p - 1)); }}
                    disabled={currentPage === 0 || usersLoading}
                    className="px-4 py-2 border border-[var(--border-light)] rounded-lg text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[var(--surface)]"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => { resetUserListForRequest(); setCurrentPage(p => p + 1); }}
                    disabled={usersLoading || (currentPage + 1) * pageSize >= totalUsers}
                    className="px-4 py-2 border border-[var(--border-light)] rounded-lg text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-[var(--surface)]"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
            </>}
        </>
      </main>

      {/* User Detail Modal */}
      <AccessibleDialog
        open={Boolean(selectedUser)}
        onOpenChange={(next) => { if (!next) closeUserDetail(); }}
        title="Admin user details"
        overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
        className="bg-[var(--surface)] rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden"
      >
          {selectedUser && <>
            {userDetailLoading ? (
              <div className="flex items-center justify-center py-20">
                <div className="animate-spin w-8 h-8 border-2 border-app-action border-t-transparent rounded-full" />
              </div>
            ) : userDetail ? (
              <>
                {/* Header */}
                <div className="p-6 border-b border-[var(--border-light)] flex items-start justify-between">
                  <div className="flex items-center gap-4">
                    {userDetail.user.picture ? (
                      <img src={userDetail.user.picture} alt="" className="w-16 h-16 rounded-full" />
                    ) : (
                      <div className="w-16 h-16 rounded-full bg-app-action/20 flex items-center justify-center text-app-action text-2xl font-bold">
                        {userDetail.user.name?.charAt(0)?.toUpperCase() || '?'}
                      </div>
                    )}
                    <div>
                      <h2 className="text-xl font-bold text-[var(--text-primary)]">{userDetail.user.name}</h2>
                      <p className="text-[var(--text-secondary)]">{userDetail.user.email}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <CustomerProgramBadge user={userDetail.user} />
                        <span className={`px-2 py-1 rounded text-xs font-medium ${
                          userDetail.user.subscription_tier === 'pro' ? 'bg-app-action/20 text-app-action' :
                          userDetail.user.subscription_tier === 'trial' ? 'bg-green-100 text-green-700' :
                          userDetail.user.subscription_tier === 'coaching' ? 'bg-purple-100 text-purple-700' :
                          'bg-[var(--section-tint)] text-[var(--text-primary)]'
                        }`}>
                          {userDetail.user.subscription_tier?.toUpperCase()}
                        </span>
                        {userDetail.user.is_permanent_member && (
                          <span className="px-2 py-1 rounded text-xs font-medium bg-green-100 text-green-700">
                            PERMANENT
                          </span>
                        )}
                        {userDetail.user.is_admin && (
                          <span className="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">
                            ADMIN
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button onClick={closeUserDetail} aria-label="Close user details" className="p-2 hover:bg-[var(--surface)] rounded-lg">
                    <svg className="w-5 h-5 text-[var(--text-secondary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                {/* Content */}
                <div className="p-6 overflow-y-auto max-h-[calc(90vh-200px)]">
                  {/* Stats */}
                  <div className="grid grid-cols-4 gap-4 mb-6">
                    <div className="bg-[var(--surface)] rounded-xl p-4 text-center">
                      <p className="text-2xl font-bold text-[var(--text-primary)]">{userDetail.stats.total_commitments}</p>
                      <p className="text-xs text-[var(--text-secondary)]">Commitments</p>
                    </div>
                    <div className="bg-[var(--surface)] rounded-xl p-4 text-center">
                      <p className="text-2xl font-bold text-[var(--text-primary)]">{userDetail.stats.completion_rate}%</p>
                      <p className="text-xs text-[var(--text-secondary)]">Completion</p>
                    </div>
                    <div className="bg-[var(--surface)] rounded-xl p-4 text-center">
                      <p className="text-2xl font-bold text-[var(--text-primary)]">{userDetail.stats.total_sprints}</p>
                      <p className="text-xs text-[var(--text-secondary)]">Sprints</p>
                    </div>
                    <div className="bg-[var(--surface)] rounded-xl p-4 text-center">
                      <p className="text-2xl font-bold text-[var(--text-primary)]">{userDetail.stats.circles_joined}</p>
                      <p className="text-xs text-[var(--text-secondary)]">Circles</p>
                    </div>
                  </div>

                  {/* Subscription Management */}
                  <div className="bg-[var(--surface)] rounded-xl p-6 mb-6">
                    <h3 className="font-semibold text-[var(--text-primary)] mb-4">Subscription Management</h3>
                    
                    {/* Tier Selection */}
                    <div className="mb-4">
                      <label className="text-sm text-[var(--text-secondary)] mb-2 block">Change Tier</label>
                      <div className="flex gap-2">
                        {['free', 'trial', 'pro', 'coaching'].map((tier) => (
                          <button
                            key={tier}
                            onClick={() => updateUserSubscription(userDetail.user.user_id, tier, userDetail.user.is_permanent_member)}
                            disabled={updatingSubscription || userDetail.user.subscription_tier === tier}
                            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                              userDetail.user.subscription_tier === tier
                                ? tier === 'pro' ? 'bg-app-action text-white' :
                                  tier === 'coaching' ? 'bg-purple-500 text-white' :
                                  tier === 'trial' ? 'bg-green-500 text-white' :
                                  'bg-[var(--section-tint)]0 text-white'
                                : 'bg-[var(--surface)] border border-[var(--border-light)] hover:border-app-action text-[var(--text-secondary)]'
                            } disabled:opacity-50`}
                          >
                            {tier.charAt(0).toUpperCase() + tier.slice(1)}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Permanent Membership Toggle */}
                    <div className="flex items-center justify-between p-4 bg-[var(--surface)] rounded-lg border border-[var(--border-light)]">
                      <div>
                        <p className="font-medium text-[var(--text-primary)]">Permanent Membership</p>
                        <p className="text-sm text-[var(--text-secondary)]">User won't need to pay or renew</p>
                      </div>
                      <button
                        onClick={() => togglePermanentMembership(userDetail.user.user_id)}
                        disabled={updatingSubscription}
                        className={`w-14 h-7 rounded-full transition-colors relative ${
                          userDetail.user.is_permanent_member ? 'bg-green-500' : 'bg-[var(--border-light)]'
                        } disabled:opacity-50`}
                      >
                        <span className={`absolute top-1 w-5 h-5 rounded-full bg-[var(--surface)] transition-transform shadow ${
                          userDetail.user.is_permanent_member ? 'left-8' : 'left-1'
                        }`} />
                      </button>
                    </div>

                    {/* Quick Actions */}
                    <div className="flex gap-2 mt-4">
                      <button
                        onClick={() => updateUserSubscription(userDetail.user.user_id, 'pro', true, 'Admin granted permanent Pro access')}
                        disabled={updatingSubscription || (userDetail.user.subscription_tier === 'pro' && userDetail.user.is_permanent_member)}
                        className="flex-1 px-4 py-3 rounded-lg bg-app-action text-white font-medium hover:bg-app-action-hover transition-all disabled:opacity-50"
                      >
                        Grant Permanent Pro
                      </button>
                      <button
                        onClick={() => updateUserSubscription(userDetail.user.user_id, 'free', false, 'Admin revoked access')}
                        disabled={updatingSubscription || (userDetail.user.subscription_tier === 'free' && !userDetail.user.is_permanent_member)}
                        className="flex-1 px-4 py-3 rounded-lg border border-red-300 text-red-600 font-medium hover:bg-red-50 transition-all disabled:opacity-50"
                      >
                        Revoke to Free
                      </button>
                    </div>
                  </div>

                  {/* User Info */}
                  <div className="bg-[var(--surface)] rounded-xl p-6 mb-6">
                    <h3 className="font-semibold text-[var(--text-primary)] mb-4">User Information</h3>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-[var(--text-secondary)]">User ID</p>
                        <p className="font-mono text-xs text-[var(--text-primary)] break-all">{userDetail.user.user_id}</p>
                      </div>
                      <div>
                        <p className="text-[var(--text-secondary)]">Auth Type</p>
                        <p className="text-[var(--text-primary)]">{userDetail.user.auth_type || 'email'}</p>
                      </div>
                      <div>
                        <p className="text-[var(--text-secondary)]">Timezone</p>
                        <p className="text-[var(--text-primary)]">{userDetail.user.timezone}</p>
                      </div>
                      <div>
                        <p className="text-[var(--text-secondary)]">Joined</p>
                        <p className="text-[var(--text-primary)]">{formatDate(userDetail.user.created_at)}</p>
                      </div>
                      <div>
                        <p className="text-[var(--text-secondary)]">Last Active</p>
                        <p className="text-[var(--text-primary)]">{formatDate(userDetail.user.last_activity)}</p>
                      </div>
                      {userDetail.user.stripe_customer_id && (
                        <div>
                          <p className="text-[var(--text-secondary)]">Stripe Customer</p>
                          <p className="font-mono text-xs text-[var(--text-primary)]">{userDetail.user.stripe_customer_id}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Circles */}
                  {userDetail.circles.length > 0 && (
                    <div className="bg-[var(--surface)] rounded-xl p-6 mb-6">
                      <h3 className="font-semibold text-[var(--text-primary)] mb-4">Circles ({userDetail.circles.length})</h3>
                      <div className="flex flex-wrap gap-2">
                        {userDetail.circles.map((circle) => (
                          <span key={circle.circle_id} className="px-3 py-1 bg-[var(--surface)] border border-[var(--border-light)] rounded-full text-sm text-[var(--text-primary)]">
                            {circle.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Subscription History */}
                  {userDetail.subscription_history && userDetail.subscription_history.length > 0 && (
                    <div className="bg-[var(--surface)] rounded-xl p-6">
                      <h3 className="font-semibold text-[var(--text-primary)] mb-4">Subscription History</h3>
                      <div className="space-y-2">
                        {userDetail.subscription_history.map((entry, idx) => (
                          <div key={idx} className="flex items-center justify-between p-3 bg-[var(--surface)] rounded-lg text-sm">
                            <div>
                              <span className="text-[var(--text-secondary)]">{entry.old_tier}</span>
                              <span className="mx-2">→</span>
                              <span className="font-medium text-[var(--text-primary)]">{entry.new_tier}</span>
                              {entry.is_permanent && <span className="ml-2 text-green-600">(permanent)</span>}
                            </div>
                            <div className="text-right">
                              <p className="text-[var(--text-secondary)]">{formatDate(entry.changed_at)}</p>
                              <p className="text-xs text-[var(--text-light)]">by {entry.changed_by}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="mt-6 rounded-xl border border-[var(--status-error)]/25 bg-[var(--status-error)]/5 p-5">
                    <p className="text-sm font-semibold text-[var(--text-primary)]">Danger zone</p>
                    <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">Permanently delete the account and its associated data. This is separate from changing access or subscription status.</p>
                    <button type="button" data-testid={`button-delete-account-${userDetail.user.user_id}`} onClick={() => openAccountDeletion(userDetail.user)} className="mt-4 rounded-full border border-[var(--status-error)] px-4 py-2 text-sm font-semibold text-[var(--status-error)] hover:bg-[var(--status-error)] hover:text-white">Review account deletion</button>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-6 text-center text-[var(--text-secondary)]">
                Failed to load user details
              </div>
            )}
          </>}
      </AccessibleDialog>
      {deletionUser && (
        <AccountDeletionDialog
          user={deletionUser}
          getPreview={getDeletionPreview}
          deleteAccount={deleteAccount}
          onDeleted={finishAccountDeletion}
          onClose={() => setDeletionUser(null)}
        />
      )}
    </div>
  );
};

export default AdminPage;
