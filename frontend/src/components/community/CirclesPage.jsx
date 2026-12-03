import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import LiveCircleStatus from './LiveCircleStatus';
import CircleMessages from './CircleMessages';
import CircleDashboard from './CircleDashboard';
import CircleOverview from './CircleOverview';
import InlinePrompt from '../InlinePrompt';
import { toast } from '@/lib/toast';
import { CircleCardSkeleton, CirclesPageSkeleton } from '../ui/skeleton-loaders';
import { showError, showJoinRequestSent, showCopied } from '../../utils/toast-helpers';
import { EnhancedButton } from '../ui/enhanced-button';
import { deferWithUndo } from '@/lib/undoableAction';
import { BriefcaseBusiness, CircleDot, Dumbbell, Palette, Search, Sparkles, Target } from 'lucide-react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const CirclesPage = ({ isDarkMode, user }) => {
  const [activeTab, setActiveTab] = useState('overview');
  const [myCircles, setMyCircles] = useState([]);
  const [discoverCircles, setDiscoverCircles] = useState([]);
  const [selectedCircle, setSelectedCircle] = useState(null);
  const [showDashboard, setShowDashboard] = useState(null); // Circle ID for dashboard
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [requestMessage, setRequestMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [circleTypeFilter, setCircleTypeFilter] = useState('all');
  // Client-side pagination for the Discover list (20-item default + Load more).
  const [discoverVisible, setDiscoverVisible] = useState(20);
  
  // Inline prompts state
  const [dismissedPrompts, setDismissedPrompts] = useState(() => {
    const saved = localStorage.getItem('ultradia-dismissed-prompts');
    return saved ? JSON.parse(saved) : {};
  });
  
  const dismissPrompt = (promptId) => {
    const updated = { ...dismissedPrompts, [promptId]: true };
    setDismissedPrompts(updated);
    localStorage.setItem('ultradia-dismissed-prompts', JSON.stringify(updated));
  };

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  // Check if user is Pro/Trial or higher (can access circles)
  const canAccessCircles = user?.subscription_tier === 'trial' || user?.subscription_tier === 'pro' || user?.subscription_tier === 'coaching';
  const isTrial = user?.subscription_tier === 'trial';

  const fetchMyCircles = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/api/circles?_t=${Date.now()}`, {
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Cache-Control': 'no-cache'
        }
      });
      if (res.ok) {
        const data = await res.json();
        setMyCircles(data);
      } else if (res.status === 401) {
        showError('Session expired', 'Please log in again');
      } else {
        console.error('Failed to fetch circles:', res.status);
      }
    } catch (err) {
      console.error('Error fetching circles:', err);
      showError('Connection error', 'Could not load your circles');
    }
  }, [API_URL, token]);

  const fetchDiscoverCircles = useCallback(async () => {
    if (!token || !canAccessCircles) return;
    try {
      const res = await fetch(`${API_URL}/api/circles/discover`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setDiscoverCircles(data);
      } else if (res.status === 403) {
        setError('Upgrade to Pro to discover and join circles');
      } else if (res.status === 401) {
        showError('Session expired', 'Please log in again');
      }
    } catch (err) {
      console.error('Error fetching discover circles:', err);
    }
  }, [API_URL, token, canAccessCircles]);

  const searchCircles = async (query) => {
    if (!token || !canAccessCircles) return;
    setIsSearching(true);
    try {
      const params = new URLSearchParams();
      if (query) params.append('q', query);
      if (circleTypeFilter !== 'all') params.append('circle_type', circleTypeFilter);
      
      const res = await fetch(`${API_URL}/api/circles/search?${params}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data);
      }
    } catch (err) {
      console.error('Error searching circles:', err);
    } finally {
      setIsSearching(false);
    }
  };

  // Debounced search
  useEffect(() => {
    if (activeTab === 'discover' && searchQuery) {
      const timer = setTimeout(() => searchCircles(searchQuery), 300);
      return () => clearTimeout(timer);
    } else if (activeTab === 'discover' && !searchQuery) {
      setSearchResults([]);
    }
  }, [searchQuery, circleTypeFilter, activeTab]);

  const fetchCircleDetail = async (circleId) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/detail`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSelectedCircle(data);
      }
    } catch (err) {
      console.error('Error fetching circle detail:', err);
    }
  };

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      await Promise.all([fetchMyCircles(), fetchDiscoverCircles()]);
      setLoading(false);
    };
    loadData();
  }, [fetchMyCircles, fetchDiscoverCircles]);

  const handleRequestJoin = async (circleId) => {
    if (!token || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/request`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ message: requestMessage })
      });

      if (res.ok) {
        // Update the discover list to show pending
        setDiscoverCircles(prev => 
          prev.map(c => c.circle_id === circleId ? { ...c, has_pending_request: true } : c)
        );
        setShowJoinModal(false);
        setRequestMessage('');
      } else {
        const data = await res.json();
        setError(data.detail || 'Failed to send join request');
      }
    } catch (err) {
      setError('Failed to send join request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveRequest = async (circleId, requestId) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/requests/${requestId}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ action: 'approve' })
      });

      if (res.ok) {
        // Refresh circle detail
        fetchCircleDetail(circleId);
      }
    } catch (err) {
      console.error('Error approving request:', err);
    }
  };

  const handleRejectRequest = async (circleId, requestId) => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/requests/${requestId}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ action: 'reject' })
      });

      if (res.ok) {
        fetchCircleDetail(circleId);
      }
    } catch (err) {
      console.error('Error rejecting request:', err);
    }
  };

  const handleLeaveCircle = async (circleId) => {
    if (!token) return;
    if (!(await deferWithUndo('You left this circle.'))) return;
    
    try {
      const res = await fetch(`${API_URL}/api/circles/${circleId}/leave`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (res.ok) {
        setSelectedCircle(null);
        fetchMyCircles();
      } else {
        const data = await res.json();
        setError(data.detail || 'Failed to leave circle');
      }
    } catch (err) {
      setError('Failed to leave circle');
    }
  };

  // Styling
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[#6B6B7B]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[#E4E4EB]';

  if (loading) {
    return (
      <div className={`member-page min-h-screen ${bgColor} py-8 px-4`}>
        <div className="max-w-6xl mx-auto">
          <CirclesPageSkeleton isDarkMode={isDarkMode} />
        </div>
      </div>
    );
  }

  return (
    <div className={`member-page min-h-screen ${bgColor} py-8 px-4`} data-testid="circles-page">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className={`font-heading text-4xl font-semibold leading-[1.04] tracking-[-0.035em] ${textPrimary}`}>Sprint Rooms</h1>
            <p className={`mt-3 text-base ${textSecondary}`}>Async accountability circles and live Sprint Rooms. Work alongside other members.</p>
          </div>
          <div className="flex items-center gap-3">
            {canAccessCircles && (
              <button
                onClick={() => setActiveTab('discover')}
                className={`px-5 py-2.5 rounded-full text-sm font-semibold transition-colors ${isDarkMode ? 'border border-neutral-700 text-white hover:bg-[#292a2d]' : 'border border-[#DCDCE4] bg-white text-[var(--ink)] hover:border-[#C4C4CE]'}`}
                data-testid="find-circle-btn"
              >
                Find a Circle
              </button>
            )}
            {canAccessCircles && (
              <button
                onClick={() => setShowCreateModal(true)}
                className={`px-5 py-2.5 rounded-full text-sm font-semibold transition-colors ${isDarkMode ? 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover' : 'bg-[#0B0B12] text-white hover:bg-[#23232E]'}`}
                data-testid="create-circle-btn"
              >
                + Start a Circle
              </button>
            )}
          </div>
        </div>

        {/* Trial notice */}
        {isTrial && (
                  <div className={`rounded-2xl p-6 mb-8 border ${isDarkMode ? 'bg-[var(--warning-wash)] border-[var(--warning)]' : 'bg-[var(--warning-wash)] border-[var(--warning)]'}`}>
            <div className="flex items-start justify-between">
              <div>
                <h3 className={`text-lg font-semibold mb-2 ${isDarkMode ? 'text-blue-400' : 'text-blue-700'}`}>
                  You're on a 10-Day Pro Trial
                </h3>
                <p className={`text-sm ${textSecondary}`}>
                  Experience the full community features. During your trial, you can join <strong>Trial Circles</strong> to see how accountability works. Upgrade to Pro to access all circles.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Free tier notice */}
        {!canAccessCircles && (
          <div className="rounded-2xl p-6 mb-8 bg-app-action/10 border border-app-action/25">
            <h3 className="text-lg font-semibold mb-2 text-app-action">
              Upgrade to Pro to Join Circles
            </h3>
            <p className={`text-sm ${textSecondary}`}>
              Circles are available for Pro and Coaching tier members. Upgrade to discover circles, send join requests, and collaborate with other <span className="text-app-action">Ultradians</span>.
            </p>
          </div>
        )}

        {/* Error Display */}
        {error && (
          <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-red-500">
            {error}
            <button onClick={() => setError(null)} className="ml-4 underline">Dismiss</button>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-2 mb-8">
          <button
            onClick={() => setActiveTab('overview')}
            className={`px-5 py-2.5 rounded-full text-sm font-medium transition-colors ${
              activeTab === 'overview'
                ? 'bg-app-action text-[var(--app-on-action)]'
                : (isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043]' : 'border border-[#DCDCE4] bg-white text-[#4A4A5A] hover:border-[#C4C4CE]')
            }`}
            data-testid="tab-overview"
          >
            Overview
          </button>
          <button
            onClick={() => setActiveTab('my-circles')}
            className={`px-5 py-2.5 rounded-full text-sm font-medium transition-colors ${
              activeTab === 'my-circles'
                ? 'bg-app-action text-[var(--app-on-action)]'
                : (isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043]' : 'border border-[#DCDCE4] bg-white text-[#4A4A5A] hover:border-[#C4C4CE]')
            }`}
            data-testid="tab-my-circles"
          >
            My Circles ({myCircles.length})
          </button>
          {canAccessCircles && (
            <button
              onClick={() => setActiveTab('discover')}
              className={`px-5 py-2.5 rounded-full text-sm font-medium transition-colors ${
                activeTab === 'discover'
                  ? 'bg-app-action text-[var(--app-on-action)]'
                  : (isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043]' : 'border border-[#DCDCE4] bg-white text-[#4A4A5A] hover:border-[#C4C4CE]')
              }`}
              data-testid="tab-discover"
            >
              Discover
            </button>
          )}
        </div>

        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <CircleOverview
            isDarkMode={isDarkMode}
            user={user}
            myCircles={myCircles}
            onViewCircle={(circle) => setShowDashboard(circle)}
            onCreateCircle={() => setShowCreateModal(true)}
            onDiscoverCircles={() => setActiveTab('discover')}
          />
        )}

        {/* My Circles Tab */}
        {activeTab === 'my-circles' && (
          <div>
            {/* Quick Actions Bar */}
            {canAccessCircles && (
              <div className={`rounded-xl p-4 mb-6 flex flex-wrap items-center justify-between gap-4 ${isDarkMode ? 'bg-[#292a2d] border border-[#3c4043]' : 'bg-[var(--surface)] border border-[var(--border-light)]'}`}>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setActiveTab('discover')}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium bg-[var(--status-error)] text-white hover:bg-[var(--status-error)] transition-colors shadow-lg shadow-[#EA4335]/25"
                    data-testid="discover-circles-btn"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                    </svg>
                    Find a Circle
                  </button>
                  <button
                    onClick={() => setShowCreateModal(true)}
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-medium ${isDarkMode ? 'bg-[#3c4043] text-[#9AA0A6] hover:bg-[#3c4043]' : 'bg-gray-100 text-neutral-500 hover:bg-gray-200'}`}
                    data-testid="create-circle-btn"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    Create Circle
                  </button>
                </div>
                <span className={`text-sm ${textSecondary}`}>
                  {myCircles.length === 0 ? 'Join a circle to start collaborating' : `${myCircles.length} circle${myCircles.length !== 1 ? 's' : ''} joined`}
                </span>
              </div>
            )}
            
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {myCircles.length === 0 ? (
                <div className={`col-span-full ${cardBg} rounded-[24px] p-12 text-center border ${borderColor} relative`}>
                  <CircleDot className="mx-auto mb-4 h-10 w-10 text-[var(--ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                  <h3 className={`text-xl font-semibold mb-2 ${textPrimary}`}>You&rsquo;re not in a Circle yet</h3>
                  <p className={`${textSecondary} mb-6`}>
                    {canAccessCircles 
                      ? "Circles are small accountability groups. Find one to join, or start your own."
                      : "Upgrade to Pro to join and create Circles."}
                  </p>
                  {canAccessCircles && (
                    <div className="flex gap-3 justify-center relative">
                      <button
                        onClick={() => setActiveTab('discover')}
                        className="px-6 py-2.5 rounded-full text-sm font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
                        data-testid="discover-circles-btn"
                      >
                        Discover Circles
                      </button>
                      <button
                        onClick={() => setShowCreateModal(true)}
                        className={`px-6 py-2.5 rounded-full text-sm font-medium ${isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043]' : 'bg-gray-100 text-neutral-500 hover:bg-gray-200'}`}
                      >
                        Start a Circle
                      </button>
                    </div>
                  )}
                  
                  {/* Inline prompt for joining circle */}
                  {canAccessCircles && !dismissedPrompts['join-circle'] && (
                    <div className="mt-6">
                      <InlinePrompt
                        show={true}
                        message="Accountability increases goal completion by 65%. Find a circle that matches your goals!"
                        isDarkMode={isDarkMode}
                        position="top"
                        variant="info"
                        onDismiss={() => dismissPrompt('join-circle')}
                      />
                    </div>
                  )}
                </div>
              ) : (
              myCircles.map((circle, idx) => (
                <motion.div
                  key={circle.circle_id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  className={`${cardBg} rounded-[24px] overflow-hidden border ${borderColor} hover:border-app-action transition-all group`}
                  data-testid={`my-circle-${circle.circle_id}`}
                >
                  {/* Card Header with gradient */}
                  <div className="p-4 bg-gradient-to-r from-app-action/10 to-transparent">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        {/* Circle Icon */}
                        <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-2xl ${
                          isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--surface)]'
                        } shadow-sm`}>
                          {(() => {
                            const TypeIcon = circle.circle_type === 'professional' ? BriefcaseBusiness
                              : circle.circle_type === 'creative' ? Palette
                                : circle.circle_type === 'fitness' ? Dumbbell : Target;
                            return <TypeIcon className="h-6 w-6 text-[var(--app-action)]" strokeWidth={1.5} aria-hidden="true" />;
                          })()}
                        </div>
                        <div>
                          <h3 className={`font-semibold text-lg ${textPrimary} group-hover:text-app-action transition-colors`}>{circle.name}</h3>
                          <div className="flex items-center gap-2 mt-1">
                            {circle.role === 'owner' && (
                              <span className="text-xs px-2 py-0.5 rounded-full bg-app-action text-[var(--app-on-action)] font-medium">Leader</span>
                            )}
                            {/* Private Badge */}
                            {!circle.is_public && (
                              <span className={`text-xs px-2 py-0.5 rounded-full flex items-center gap-1 ${
                                isDarkMode ? 'bg-neutral-700 text-neutral-300' : 'bg-neutral-200 text-neutral-600'
                              }`}>
                                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                                </svg>
                                Private
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  {/* Card Body */}
                  <div className="px-4 pb-4">
                    <p className={`text-sm mb-4 line-clamp-2 ${textSecondary}`}>{circle.description || 'An accountability circle for focused productivity.'}</p>
                    
                    {/* Stats Row */}
                    <div className="grid grid-cols-3 gap-2 mb-4">
                      <div className={`text-center p-2 rounded-lg ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                        <div className="text-lg font-bold text-app-action">{circle.member_count || 0}</div>
                        <div className={`text-xs ${textSecondary}`}>members</div>
                      </div>
                      <div className={`text-center p-2 rounded-lg ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                        <div className="text-lg font-bold text-app-action">{circle.max_members || 8}</div>
                        <div className={`text-xs ${textSecondary}`}>max</div>
                      </div>
                      <div className={`text-center p-2 rounded-lg ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                        <div className="text-lg font-bold text-app-action">{circle.avg_completion_rate || '--'}%</div>
                        <div className={`text-xs ${textSecondary}`}>rate</div>
                      </div>
                    </div>
                    
                    {/* Established Date */}
                    {circle.created_at && (
                      <div className={`text-xs ${textSecondary} mb-3 flex items-center gap-1`}>
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                        Established {new Date(circle.created_at).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                      </div>
                    )}
                    
                    {/* Actions */}
                    <div className="flex gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowDashboard(circle);
                        }}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-sm font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-all"
                        data-testid={`view-live-${circle.circle_id}`}
                      >
                        <span className="w-2 h-2 rounded-full bg-[var(--surface)]"></span>
                        View Live
                      </button>
                      <button
                        onClick={() => fetchCircleDetail(circle.circle_id)}
                        className={`px-4 py-2.5 rounded-xl text-sm font-medium ${isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043]' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'} transition-all`}
                      >
                        Details
                      </button>
                    </div>
                  </div>
                </motion.div>
              ))
            )}
          </div>
          </div>
        )}

        {/* Discover Tab with Search */}
        {activeTab === 'discover' && canAccessCircles && (
          <div>
            {/* Search Bar and Filters */}
            <div className="mb-6">
              <div className="flex flex-col md:flex-row gap-4">
                <div className="flex-1 relative">
                  <svg 
                    className={`absolute left-4 top-1/2 transform -translate-y-1/2 w-5 h-5 ${textSecondary}`} 
                    fill="none" 
                    viewBox="0 0 24 24" 
                    stroke="currentColor"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search circles by name or description..."
                    className={`w-full pl-12 pr-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary}`}
                    data-testid="circle-search-input"
                  />
                </div>
                {!isTrial && (
                  <div className="flex gap-2">
                    <button
                      onClick={() => setCircleTypeFilter('all')}
                      className={`px-4 py-2 rounded-lg text-sm font-medium ${circleTypeFilter === 'all' ? 'bg-app-action text-[var(--app-on-action)]' : (isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6]' : 'bg-[var(--surface)] text-neutral-500')}`}
                    >
                      All
                    </button>
                    <button
                      onClick={() => setCircleTypeFilter('trial')}
                      className={`px-4 py-2 rounded-lg text-sm font-medium ${circleTypeFilter === 'trial' ? 'bg-app-action text-[var(--app-on-action)]' : (isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6]' : 'bg-[var(--surface)] text-neutral-500')}`}
                    >
                      Trial Circles
                    </button>
                    <button
                      onClick={() => setCircleTypeFilter('regular')}
                      className={`px-4 py-2 rounded-lg text-sm font-medium ${circleTypeFilter === 'regular' ? 'bg-app-action text-[var(--app-on-action)]' : (isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6]' : 'bg-[var(--surface)] text-neutral-500')}`}
                    >
                      Regular
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Start a Circle CTA */}
            <div className="rounded-xl p-4 mb-6 flex items-center justify-between bg-app-action/10 border border-app-action/25">
              <div>
                <h4 className="font-medium text-app-action">Don't see the right circle?</h4>
                <p className={`text-sm ${textSecondary}`}>Start your own and invite others to join.</p>
              </div>
              <button
                onClick={() => setShowCreateModal(true)}
                className="px-5 py-2.5 rounded-full text-sm font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
                data-testid="start-circle-cta"
              >
                Start a Circle
              </button>
            </div>

            {/* Search Results or Discover List */}
            {isSearching ? (
              <div className="flex justify-center py-12">
                <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-app-action"></div>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                {(searchQuery ? searchResults : discoverCircles).length === 0 ? (
                  <div className={`col-span-full ${cardBg} rounded-[24px] p-12 text-center border ${borderColor}`}>
                    {searchQuery
                      ? <Search className="mx-auto mb-4 h-10 w-10 text-[var(--ink-3)]" strokeWidth={1.5} aria-hidden="true" />
                      : <Sparkles className="mx-auto mb-4 h-10 w-10 text-[var(--app-action)]" strokeWidth={1.5} aria-hidden="true" />}
                    <h3 className={`text-xl font-semibold mb-2 ${textPrimary}`}>
                      {searchQuery ? 'No circles found' : 'No Circles to Discover'}
                    </h3>
                    <p className={`${textSecondary} mb-6`}>
                      {searchQuery 
                        ? `No circles match "${searchQuery}". Try a different search or start your own circle.`
                        : isTrial 
                          ? "No trial circles available right now. Start your own trial circle!" 
                          : "All available circles are full or you're already a member."}
                    </p>
                    <button
                      onClick={() => setShowCreateModal(true)}
                      className="px-6 py-2.5 rounded-full text-sm font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
                    >
                      Start a Circle
                    </button>
                  </div>
                ) : (
                  (searchQuery ? searchResults : discoverCircles).slice(0, discoverVisible).map((circle, idx) => (
                    <motion.div
                      key={circle.circle_id}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.05 }}
                      className={`${cardBg} rounded-[24px] p-6 border ${borderColor}`}
                      data-testid={`discover-circle-${circle.circle_id}`}
                    >
                      <div className="flex items-start justify-between mb-2">
                        <h3 className={`font-semibold text-lg ${textPrimary}`}>{circle.name}</h3>
                        <div className="flex gap-2">
                          {/* Private Badge */}
                          {!circle.is_public && (
                            <span className={`text-xs px-2 py-0.5 rounded-full flex items-center gap-1 ${
                              isDarkMode ? 'bg-neutral-700 text-neutral-300' : 'bg-neutral-200 text-neutral-600'
                            }`}>
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                              </svg>
                              Private
                            </span>
                          )}
                          {circle.circle_type === 'trial' && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-400">Trial</span>
                          )}
                        </div>
                      </div>
                      <p className={`text-xs mb-3 ${textSecondary}`}>Led by {circle.owner_name}</p>
                      <p className={`text-sm mb-4 line-clamp-2 ${textSecondary}`}>{circle.description}</p>
                      
                      {/* Performance Stats */}
                      <div className="grid grid-cols-3 gap-2 mb-4">
                        <div className={`text-center p-2 rounded-lg ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                          <div className="text-lg font-bold text-app-action">{circle.member_count}</div>
                          <div className={`text-xs ${textSecondary}`}>members</div>
                        </div>
                        <div className={`text-center p-2 rounded-lg ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                          <div className="text-lg font-bold text-app-action">{circle.avg_completion_rate || 0}%</div>
                          <div className={`text-xs ${textSecondary}`}>avg rate</div>
                        </div>
                        <div className={`text-center p-2 rounded-lg ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                          <div className="text-lg font-bold text-app-action">{circle.spots_available || (circle.max_members - circle.member_count)}</div>
                          <div className={`text-xs ${textSecondary}`}>spots</div>
                        </div>
                      </div>

                      {circle.has_pending_request ? (
                        <button
                          disabled
                          className={`w-full py-2.5 rounded-full text-sm font-medium ${isDarkMode ? 'bg-[#292a2d] text-neutral-400' : 'bg-gray-100 text-neutral-500'}`}
                        >
                          Request Pending...
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setSelectedCircle(circle);
                            setShowJoinModal(true);
                          }}
                          className="w-full py-2.5 rounded-full text-sm font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover transition-colors"
                          data-testid={`request-join-${circle.circle_id}`}
                        >
                          Request to Join
                        </button>
                      )}
                    </motion.div>
                  ))
                )}
              </div>
            )}
            {!isSearching && (searchQuery ? searchResults : discoverCircles).length > discoverVisible && (
              <div className="flex justify-center mt-6">
                <button
                  onClick={() => setDiscoverVisible((n) => n + 20)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-app-action text-app-action text-sm font-semibold px-6 py-2.5 hover:bg-[#F6ECED] transition-colors"
                  data-testid="circles-load-more"
                >
                  Load more Circles
                </button>
              </div>
            )}
          </div>
        )}

        {/* Circle Detail Modal */}
        <AnimatePresence>
          {selectedCircle && !showJoinModal && (
            <AccessibleDialog
              open
              onOpenChange={(next) => { if (!next) setSelectedCircle(null); }}
              title={selectedCircle.name || "Circle details"}
              overlayClassName="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
              className={`${cardBg} rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto`}
              testId="circle-detail-modal"
            >
                {/* Header */}
                <div className="flex items-start justify-between mb-6">
                  <div>
                    <h2 className={`text-2xl font-bold ${textPrimary}`}>{selectedCircle.name}</h2>
                    <p className={`${textSecondary}`}>{selectedCircle.description}</p>
                  </div>
                    <button
                    onClick={() => setSelectedCircle(null)}
                      aria-label="Close circle details"
                    className={`p-2 rounded-full ${isDarkMode ? 'hover:bg-[#292a2d]' : 'hover:bg-gray-100'}`}
                  >
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-3 gap-4 mb-6">
                  <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                    <div className="text-2xl font-bold text-app-action">{selectedCircle.member_count}</div>
                    <div className={`text-xs ${textSecondary}`}>Members</div>
                  </div>
                  <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                    <div className="text-2xl font-bold text-app-action">{selectedCircle.max_members}</div>
                    <div className={`text-xs ${textSecondary}`}>Max Members</div>
                  </div>
                  <div className={`p-4 rounded-xl text-center ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}>
                    <div className="text-2xl font-bold text-app-action">{selectedCircle.max_members - selectedCircle.member_count}</div>
                    <div className={`text-xs ${textSecondary}`}>Spots Left</div>
                  </div>
                </div>

                {/* Live Members Status - Real-time updates */}
                <LiveCircleStatus 
                  circleId={selectedCircle.circle_id} 
                  isDarkMode={isDarkMode} 
                />

                <div className="my-6" />

                {/* Circle Messages - Daily Digest */}
                <CircleMessages
                  circleId={selectedCircle.circle_id}
                  isDarkMode={isDarkMode}
                  user={user}
                />

                <div className="my-6" />

                {/* Static Members List (fallback) */}
                <h3 className={`text-sm uppercase tracking-wider mb-4 ${textSecondary}`}>All Members</h3>
                <div className="space-y-3 mb-6">
                  {selectedCircle.members?.map((member) => (
                    <div
                      key={member.user_id}
                      className={`flex items-center justify-between p-3 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'border border-[#F2F2F6] bg-white'}`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold ${
                          member.role === 'owner' 
                            ? 'bg-app-action text-[var(--app-on-action)]' 
                            : (isDarkMode ? 'bg-[#3c4043] text-[#9AA0A6]' : 'bg-gray-200 text-neutral-500')
                        }`}>
                          {member.name?.split(' ').map(n => n[0]).join('') || '?'}
                        </div>
                        <div>
                          <div className={`font-medium ${textPrimary}`}>{member.name}</div>
                          <div className={`text-xs ${textSecondary}`}>
                            {member.role === 'owner' ? 'Circle Leader' : 'Member'}
                          </div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-semibold text-app-action">{member.completion_rate}%</div>
                        <div className={`text-xs ${textSecondary}`}>{member.current_streak} day streak</div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Pending Requests (Leader only) */}
                {selectedCircle.is_leader && selectedCircle.pending_requests?.length > 0 && (
                  <>
                    <h3 className={`text-sm uppercase tracking-wider mb-4 ${textSecondary}`}>
                      Pending Requests ({selectedCircle.pending_requests.length})
                    </h3>
                    <div className="space-y-3 mb-6">
                      {selectedCircle.pending_requests.map((req) => (
                        <div
                          key={req.request_id}
                          className={`p-4 rounded-xl border ${borderColor} ${cardBg}`}
                        >
                          <div className="flex items-start justify-between mb-3">
                            <div className="flex items-center gap-3">
                              <div className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-semibold ${isDarkMode ? 'bg-[#3c4043] text-[#9AA0A6]' : 'bg-gray-200 text-neutral-500'}`}>
                                {req.user_profile?.name?.split(' ').map(n => n[0]).join('') || '?'}
                              </div>
                              <div>
                                <div className={`font-medium ${textPrimary}`}>{req.user_profile?.name}</div>
                                <div className={`text-xs ${textSecondary}`}>
                                  {req.user_profile?.completion_rate}% completion • {req.user_profile?.current_streak_days} day streak
                                </div>
                              </div>
                            </div>
                          </div>
                          {req.message && (
                            <p className={`text-sm mb-3 ${textSecondary}`}>"{req.message}"</p>
                          )}
                          <div className="flex gap-2">
                            <button
                              onClick={() => handleApproveRequest(selectedCircle.circle_id, req.request_id)}
                              className="flex-1 py-2 rounded-lg text-sm font-medium bg-green-600 text-white hover:bg-green-700"
                              data-testid={`approve-${req.request_id}`}
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => handleRejectRequest(selectedCircle.circle_id, req.request_id)}
                              className={`flex-1 py-2 rounded-lg text-sm font-medium ${isDarkMode ? 'bg-[#3c4043] text-[#9AA0A6] hover:bg-[#3c4043]' : 'bg-gray-100 text-neutral-500 hover:bg-gray-200'}`}
                              data-testid={`reject-${req.request_id}`}
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* Invite Code (Leader only) */}
                {selectedCircle.is_leader && selectedCircle.invite_code && (
                  <div className="p-4 rounded-xl mb-6 bg-app-action/10 border border-app-action/25">
                    <p className="text-sm font-medium mb-2 text-app-action">Invite Code</p>
                    <div className="flex items-center gap-2">
                      <code className={`flex-1 px-4 py-2 rounded-lg font-mono ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--surface)]'}`}>
                        {selectedCircle.invite_code}
                      </code>
                      <button
                        onClick={() => navigator.clipboard.writeText(selectedCircle.invite_code)}
                        className="px-4 py-2 rounded-lg text-sm font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover"
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                )}

                {/* Leave Circle Button (non-owners only) */}
                {!selectedCircle.is_leader && (
                  <button
                    onClick={() => handleLeaveCircle(selectedCircle.circle_id)}
                    className={`w-full py-3 rounded-xl text-sm font-medium ${isDarkMode ? 'bg-red-500/10 text-red-400 hover:bg-red-500/20' : 'bg-red-50 text-red-600 hover:bg-red-100'}`}
                  >
                    Leave Circle
                  </button>
                )}
            </AccessibleDialog>
          )}
        </AnimatePresence>

        {/* Join Request Modal */}
        <AnimatePresence>
          {showJoinModal && selectedCircle && (
            <AccessibleDialog
              open
              onOpenChange={(next) => {
                if (!next) {
                  setShowJoinModal(false);
                  setSelectedCircle(null);
                }
              }}
              title="Request to join circle"
              description={selectedCircle.name}
              overlayClassName="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
              className={`${cardBg} rounded-2xl p-6 w-full max-w-md`}
              testId="join-request-modal"
            >
                <h3 className={`text-xl font-bold mb-2 ${textPrimary}`}>Request to Join</h3>
                <p className={`text-lg font-semibold mb-6 text-app-action`}>{selectedCircle.name}</p>

                <div className="mb-6">
                  <label className={`text-sm font-medium block mb-2 ${textSecondary}`}>
                    Message to Circle Leader (optional)
                  </label>
                  <textarea
                    value={requestMessage}
                    onChange={(e) => setRequestMessage(e.target.value)}
                    placeholder="Introduce yourself and why you'd like to join..."
                    rows={3}
                    className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary} resize-none`}
                    data-testid="join-message-input"
                  />
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowJoinModal(false);
                      setSelectedCircle(null);
                    }}
                    aria-label="Cancel joining this circle"
                    className={`flex-1 py-3 rounded-xl font-medium ${isDarkMode ? 'bg-[#292a2d] text-[#9AA0A6]' : 'bg-gray-100 text-neutral-500'}`}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleRequestJoin(selectedCircle.circle_id)}
                    disabled={submitting}
                    className="flex-1 py-3 rounded-xl font-medium bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover disabled:opacity-50"
                    data-testid="submit-join-request"
                  >
                    {submitting ? 'Sending...' : 'Send Request'}
                  </button>
                </div>
            </AccessibleDialog>
          )}
        </AnimatePresence>

        {/* Create Circle Modal */}
        <AnimatePresence>
          {showCreateModal && (
            <CreateCircleModal
              isDarkMode={isDarkMode}
              onClose={() => setShowCreateModal(false)}
              onCreated={(circleName) => {
                setShowCreateModal(false);
                fetchMyCircles();
                setActiveTab('my-circles'); // Switch to My Circles tab to show the new circle
                toast.success('Circle created!', {
                  description: circleName ? `"${circleName}" is ready for members` : 'Your new circle is ready'
                });
              }}
            />
          )}
        </AnimatePresence>

        {/* Circle Dashboard Modal */}
        <AnimatePresence>
          {showDashboard && (
            <CircleDashboard
              circleId={showDashboard.circle_id}
              circleName={showDashboard.name}
              isDarkMode={isDarkMode}
              onClose={() => setShowDashboard(null)}
            />
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

// Create Circle Modal Component
const CreateCircleModal = ({ isDarkMode, onClose, onCreated }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [maxMembers, setMaxMembers] = useState(10);
  const [isPrivate, setIsPrivate] = useState(true); // Default to private (invite-only)
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-white';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[#6B6B7B]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[#E4E4EB]';

  const handleCreate = async () => {
    if (!name.trim()) {
      setError('Circle name is required');
      return;
    }
    
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/api/circles`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          max_members: maxMembers,
          circle_type: 'accountability',
          is_public: !isPrivate
        })
      });

      if (res.ok) {
        onCreated(name.trim()); // Pass the circle name for the toast
      } else {
        const data = await res.json();
        setError(data.detail || 'Failed to create circle');
      }
    } catch (err) {
      setError('Failed to create circle');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Create a Circle"
      overlayClassName="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
      className={`${cardBg} rounded-2xl p-6 w-full max-w-md`}
      testId="create-circle-modal"
    >
        <h3 className={`text-xl font-bold mb-6 ${textPrimary}`}>Create a Circle</h3>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-500/10 text-red-500 text-sm">
            {error}
          </div>
        )}

        <div className="space-y-4 mb-6">
          <div>
            <label className={`text-sm font-medium block mb-2 ${textSecondary}`}>Circle Name *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Morning Productivity Crew"
              className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary}`}
              data-testid="circle-name-input"
            />
          </div>

          <div>
            <label className={`text-sm font-medium block mb-2 ${textSecondary}`}>Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What's this circle about?"
              rows={3}
              className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary} resize-none`}
              data-testid="circle-desc-input"
            />
          </div>

          <div>
            <label className={`text-sm font-medium block mb-2 ${textSecondary}`}>Max Members</label>
            <select
              value={maxMembers}
              onChange={(e) => setMaxMembers(Number(e.target.value))}
              className={`w-full px-4 py-3 rounded-xl border ${borderColor} ${cardBg} ${textPrimary}`}
              data-testid="circle-max-members"
            >
              {[6, 8, 10, 12].map(n => (
                <option key={n} value={n}>{n} members</option>
              ))}
            </select>
            <p className={`text-xs mt-1 ${textSecondary}`}>
              Recommended: 8-12 members for optimal accountability
            </p>
          </div>

          {/* Privacy Toggle */}
          <div>
            <label className={`text-sm font-medium block mb-3 ${textSecondary}`}>Circle Visibility</label>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setIsPrivate(true)}
                className={`flex-1 p-4 rounded-xl border-2 transition-all ${
                  isPrivate 
                    ? 'border-app-action bg-app-action/10' 
                    : `border-transparent ${isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-100'}`
                }`}
                data-testid="privacy-private"
              >
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    isPrivate ? 'bg-app-action text-[var(--app-on-action)]' : (isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-gray-200 text-gray-500')
                  }`}>
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                    </svg>
                  </div>
                  <div className="text-left">
                    <p className={`font-medium ${isPrivate ? 'text-app-action' : textPrimary}`}>Private</p>
                    <p className={`text-xs ${textSecondary}`}>Invite only</p>
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setIsPrivate(false)}
                className={`flex-1 p-4 rounded-xl border-2 transition-all ${
                  !isPrivate 
                    ? 'border-app-action bg-app-action/10' 
                    : `border-transparent ${isDarkMode ? 'bg-[#292a2d]' : 'bg-gray-100'}`
                }`}
                data-testid="privacy-public"
              >
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                    !isPrivate ? 'bg-app-action text-[var(--app-on-action)]' : (isDarkMode ? 'bg-[#3c4043] text-neutral-400' : 'bg-gray-200 text-gray-500')
                  }`}>
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div className="text-left">
                    <p className={`font-medium ${!isPrivate ? 'text-app-action' : textPrimary}`}>Public</p>
                    <p className={`text-xs ${textSecondary}`}>Discoverable</p>
                  </div>
                </div>
              </button>
            </div>
            <p className={`text-xs mt-2 ${textSecondary}`}>
              {isPrivate 
                ? 'Only people with the invite link can join this circle.' 
                : 'Anyone can find and request to join this circle.'}
            </p>
          </div>
        </div>

        <div className="flex gap-3">
          <EnhancedButton
            onClick={onClose}
            variant="secondary"
            size="lg"
            fullWidth
            isDarkMode={isDarkMode}
            className="flex-1"
          >
            Cancel
          </EnhancedButton>
          <EnhancedButton
            onClick={handleCreate}
            disabled={!name.trim()}
            loading={submitting}
            variant="primary"
            size="lg"
            fullWidth
            isDarkMode={isDarkMode}
            className="flex-1"
            data-testid="create-circle-submit"
          >
            Create Circle
          </EnhancedButton>
        </div>
    </AccessibleDialog>
  );
};

export default CirclesPage;
