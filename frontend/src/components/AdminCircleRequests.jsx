import React, { useState, useEffect, useCallback } from 'react';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const AdminCircleRequests = ({ isDarkMode, isOpen, onClose }) => {
  const [requests, setRequests] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(null);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-token');

  const fetchRequests = useCallback(async () => {
    if (!token) return;
    
    setLoading(true);
    try {
      const [requestsRes, statsRes] = await Promise.all([
        fetch(`${API_URL}/api/admin/circle-requests`, {
          headers: { 'Authorization': `Bearer ${token}` }
        }),
        fetch(`${API_URL}/api/admin/circle-requests/stats`, {
          headers: { 'Authorization': `Bearer ${token}` }
        })
      ]);

      if (requestsRes.ok) {
        const data = await requestsRes.json();
        setRequests(data.requests || []);
      }
      
      if (statsRes.ok) {
        setStats(await statsRes.json());
      }
    } catch (err) {
      console.error('Failed to fetch requests:', err);
    } finally {
      setLoading(false);
    }
  }, [API_URL, token]);

  useEffect(() => {
    if (isOpen) {
      fetchRequests();
    }
  }, [isOpen, fetchRequests]);

  const handleAction = async (requestId, action) => {
    setProcessing(requestId);
    try {
      const response = await fetch(`${API_URL}/api/admin/circle-requests/${requestId}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ action })
      });

      if (response.ok) {
        // Remove from list
        setRequests(prev => prev.filter(r => r.request_id !== requestId));
        // Update stats
        if (stats) {
          setStats(prev => ({
            ...prev,
            pending: prev.pending - 1,
            [action === 'approve' ? 'approved' : 'rejected']: prev[action === 'approve' ? 'approved' : 'rejected'] + 1
          }));
        }
      }
    } catch (err) {
      console.error('Failed to process request:', err);
    } finally {
      setProcessing(null);
    }
  };

  // Theme
  const bgColor = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--text-primary)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  const cardBg = isDarkMode ? 'bg-neutral-900' : 'bg-[var(--section-tint)]';

  return (
    <AccessibleDialog
      open={isOpen}
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Circle Join Requests"
      description="Manage membership requests."
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      className={`w-full max-w-2xl max-h-[85vh] overflow-hidden rounded-2xl shadow-2xl ${bgColor} border ${borderColor}`}
    >
          {/* Header */}
          <div className={`px-6 py-4 border-b ${borderColor} flex items-center justify-between`}>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-app-action flex items-center justify-center">
                <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
              </div>
              <div>
                <h2 className={`text-lg font-bold ${textPrimary}`}>Circle Join Requests</h2>
                <p className={`text-sm ${textSecondary}`}>Manage membership requests</p>
              </div>
            </div>
              <button onClick={onClose} aria-label="Close Circle Join Requests" className={`p-2 rounded-lg ${isDarkMode ? 'hover:bg-neutral-800' : 'hover:bg-[var(--section-tint)]'} ${textSecondary}`}>
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Stats Bar */}
          {stats && (
            <div className={`px-6 py-3 border-b ${borderColor} flex items-center gap-6`}>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-[var(--status-warning)]" />
                <span className={`text-sm ${textSecondary}`}>Pending: <strong className={textPrimary}>{stats.pending}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-green-500" />
                <span className={`text-sm ${textSecondary}`}>Approved: <strong className={textPrimary}>{stats.approved}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-red-500" />
                <span className={`text-sm ${textSecondary}`}>Rejected: <strong className={textPrimary}>{stats.rejected}</strong></span>
              </div>
            </div>
          )}

          {/* Content */}
          <div className="p-6 overflow-y-auto max-h-[calc(85vh-160px)]">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <div className="w-8 h-8 border-2 border-app-action border-t-transparent rounded-full animate-spin" />
              </div>
            ) : requests.length === 0 ? (
              <div className="text-center py-12">
                <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center">
                  <svg className="w-8 h-8 text-green-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <p className={`font-medium ${textPrimary}`}>All caught up!</p>
                <p className={`text-sm ${textSecondary} mt-1`}>No pending join requests</p>
              </div>
            ) : (
              <div className="space-y-4">
                {requests.map((req) => (
                  <div key={req.request_id} className={`p-4 rounded-xl ${cardBg} border ${borderColor}`}>
                    <div className="flex items-start gap-4">
                      {/* User Avatar */}
                      <div className="flex-shrink-0">
                        {req.user_picture ? (
                          <img 
                            src={req.user_picture} 
                            alt={req.user_name} 
                            className="w-12 h-12 rounded-full object-cover"
                          />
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
                          <p className={`font-semibold ${textPrimary}`}>{req.user_name}</p>
                          <span className={`text-xs ${textSecondary}`}>{req.user_email}</span>
                        </div>
                        <p className={`text-sm ${textSecondary} mt-1`}>
                          Wants to join <span className="font-medium text-app-action">{req.circle_name}</span>
                        </p>
                        {req.message && (
                          <p className={`text-sm mt-2 p-2 rounded-lg ${isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'} ${textSecondary} italic`}>
                            "{req.message}"
                          </p>
                        )}
                        <p className={`text-xs ${textSecondary} mt-2`}>
                          Requested {new Date(req.created_at).toLocaleDateString('en-US', { 
                            month: 'short', 
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </p>
                      </div>
                      
                      {/* Actions */}
                      <div className="flex flex-col gap-2">
                        <button
                          onClick={() => handleAction(req.request_id, 'approve')}
                          disabled={processing === req.request_id}
                          className="px-4 py-2 rounded-lg bg-green-500 text-white text-sm font-medium hover:bg-green-600 transition-all disabled:opacity-50"
                        >
                          {processing === req.request_id ? '...' : 'Approve'}
                        </button>
                        <button
                          onClick={() => handleAction(req.request_id, 'reject')}
                          disabled={processing === req.request_id}
                          className={`px-4 py-2 rounded-lg border ${borderColor} text-sm font-medium ${isDarkMode ? 'hover:bg-neutral-800' : 'hover:bg-[var(--section-tint)]'} transition-all disabled:opacity-50 ${textSecondary}`}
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
    </AccessibleDialog>
  );
};

export default AdminCircleRequests;
