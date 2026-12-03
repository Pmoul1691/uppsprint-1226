import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const CoachDashboard = ({ coach, onLogout }) => {
  const [activeTab, setActiveTab] = useState('clients');
  const [clients, setClients] = useState([]);
  const [selectedClient, setSelectedClient] = useState(null);
  const [clientActivity, setClientActivity] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showAdminPanel, setShowAdminPanel] = useState(false);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = localStorage.getItem('ultradia-coach-token');

  const fetchClients = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/coach/clients`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setClients(data);
      }
    } catch (err) {
      console.error('Error fetching clients:', err);
    }
  }, [API_URL, token]);

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/coach/dashboard/stats`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setStats(data);
      }
    } catch (err) {
      console.error('Error fetching stats:', err);
    }
  }, [API_URL, token]);

  const fetchClientDetail = async (userId) => {
    try {
      const res = await fetch(`${API_URL}/api/coach/clients/${userId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSelectedClient(data);
        
        // Also fetch activity
        const actRes = await fetch(`${API_URL}/api/coach/clients/${userId}/activity`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (actRes.ok) {
          const actData = await actRes.json();
          setClientActivity(actData);
        }
      }
    } catch (err) {
      console.error('Error fetching client detail:', err);
    }
  };

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      await Promise.all([fetchClients(), fetchStats()]);
      setLoading(false);
    };
    loadData();
  }, [fetchClients, fetchStats]);

  const formatTimeAgo = (dateStr) => {
    if (!dateStr) return 'Never';
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);

    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#202124] flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-[var(--app-action)]"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#202124]" data-testid="coach-dashboard">
      {/* Header */}
      <header className="bg-[#202124] border-b border-neutral-800">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 bg-[var(--app-action)] rounded-xl flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
            <div>
              <h1 className="text-lg font-semibold text-white">Coach Dashboard</h1>
              <p className="text-xs text-neutral-400">{coach?.name}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowAdminPanel(true)}
              className="px-4 py-2 rounded-lg text-sm font-medium bg-[#292a2d] text-[#9AA0A6] hover:bg-[#3c4043] transition-colors"
              data-testid="admin-panel-btn"
            >
              Admin Panel
            </button>
            <button
              onClick={onLogout}
              className="px-4 py-2 rounded-lg text-sm font-medium text-neutral-400 hover:text-white transition-colors"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Stats Cards */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            <div className="bg-[#202124] rounded-2xl p-5 border border-neutral-800">
              <div className="text-3xl font-bold text-[var(--app-action)]">{stats.total_clients}</div>
              <div className="text-sm text-neutral-400">Total Clients</div>
            </div>
            <div className="bg-[#202124] rounded-2xl p-5 border border-neutral-800">
              <div className="text-3xl font-bold text-green-400">{stats.active_today}</div>
              <div className="text-sm text-neutral-400">Active Today</div>
            </div>
            <div className="bg-[#202124] rounded-2xl p-5 border border-neutral-800">
              <div className="text-3xl font-bold text-white">{stats.total_sprints_completed}</div>
              <div className="text-sm text-neutral-400">Sprints Completed</div>
            </div>
            <div className="bg-[#202124] rounded-2xl p-5 border border-neutral-800">
              <div className="text-3xl font-bold text-white">{stats.average_completion_rate}%</div>
              <div className="text-sm text-neutral-400">Avg Completion</div>
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Client List */}
          <div className="lg:col-span-1">
            <h2 className="text-sm uppercase tracking-wider text-neutral-400 mb-4">Your Clients</h2>
            <div className="space-y-3">
              {clients.length === 0 ? (
                <div className="bg-[#202124] rounded-2xl p-8 text-center border border-neutral-800">
                  <div className="text-4xl mb-3">👥</div>
                  <p className="text-neutral-400">No clients assigned yet</p>
                </div>
              ) : (
                clients.map((client) => (
                  <motion.div
                    key={client.user_id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    onClick={() => fetchClientDetail(client.user_id)}
                    className={`bg-[#202124] rounded-xl p-4 border cursor-pointer transition-all ${
                      selectedClient?.user_id === client.user_id
                        ? 'border-[var(--app-action)]'
                        : 'border-neutral-800 hover:border-[#3c4043]'
                    }`}
                    data-testid={`client-${client.user_id}`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-[#292a2d] flex items-center justify-center text-sm font-semibold text-[#9AA0A6]">
                        {client.name?.split(' ').map(n => n[0]).join('') || '?'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-white truncate">{client.name}</div>
                        <div className="text-xs text-neutral-400">
                          {client.completion_rate}% completion • Last active {formatTimeAgo(client.last_active)}
                        </div>
                      </div>
                    </div>
                  </motion.div>
                ))
              )}
            </div>
          </div>

          {/* Client Detail */}
          <div className="lg:col-span-2">
            {selectedClient ? (
              <div className="space-y-6">
                {/* Client Header */}
                <div className="bg-[#202124] rounded-2xl p-6 border border-neutral-800">
                  <div className="flex items-start justify-between mb-6">
                    <div className="flex items-center gap-4">
                      <div className="w-16 h-16 rounded-full bg-[var(--app-action)] flex items-center justify-center text-2xl font-bold text-white">
                        {selectedClient.name?.split(' ').map(n => n[0]).join('') || '?'}
                      </div>
                      <div>
                        <h3 className="text-xl font-semibold text-white">{selectedClient.name}</h3>
                        <p className="text-sm text-neutral-400">{selectedClient.email}</p>
                        {selectedClient.title && (
                          <p className="text-sm text-[var(--app-action)]">{selectedClient.title}</p>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => setSelectedClient(null)}
                      className="p-2 rounded-lg hover:bg-[#292a2d] text-neutral-400"
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>

                  {/* Stats Grid */}
                  <div className="grid grid-cols-3 gap-4">
                    <div className="bg-[#292a2d] rounded-xl p-4 text-center">
                      <div className="text-2xl font-bold text-[var(--app-action)]">{selectedClient.statistics?.total_sprints_completed}</div>
                      <div className="text-xs text-neutral-400">Sprints</div>
                    </div>
                    <div className="bg-[#292a2d] rounded-xl p-4 text-center">
                      <div className="text-2xl font-bold text-[var(--app-action)]">{selectedClient.statistics?.completion_rate}%</div>
                      <div className="text-xs text-neutral-400">Completion</div>
                    </div>
                    <div className="bg-[#292a2d] rounded-xl p-4 text-center">
                      <div className="text-2xl font-bold text-[var(--app-action)]">{selectedClient.statistics?.current_streak_days}</div>
                      <div className="text-xs text-neutral-400">Day Streak</div>
                    </div>
                  </div>

                  {/* Circles */}
                  {selectedClient.circles?.length > 0 && (
                    <div className="mt-4">
                      <p className="text-xs text-neutral-400 mb-2">Circles:</p>
                      <div className="flex flex-wrap gap-2">
                        {selectedClient.circles.map((circle, idx) => (
                          <span key={idx} className="px-3 py-1 rounded-full text-xs bg-[#292a2d] text-[#9AA0A6]">
                            {circle}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Activity Feed */}
                <div className="bg-[#202124] rounded-2xl p-6 border border-neutral-800">
                  <h4 className="text-sm uppercase tracking-wider text-neutral-400 mb-4">Recent Activity</h4>
                  {clientActivity.length === 0 ? (
                    <p className="text-neutral-400 text-center py-8">No recent activity</p>
                  ) : (
                    <div className="space-y-3 max-h-96 overflow-y-auto">
                      {clientActivity.map((item, idx) => (
                        <div key={idx} className="flex items-start gap-3 p-3 rounded-lg bg-[#292a2d]">
                          <div className={`w-2 h-2 rounded-full mt-2 ${
                            item.action_type === 'sprint' ? 'bg-[var(--app-action)]' :
                            item.action_type === 'commitment' ? 'bg-green-400' :
                            item.action_type === 'milestone' ? 'bg-purple-400' :
                            'bg-[#5f6368]'
                          }`} />
                          <div className="flex-1">
                            <p className="text-sm text-white">{item.action}</p>
                            <p className="text-xs text-[#5f6368]">{formatTimeAgo(item.created_at)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recent Commitments */}
                <div className="bg-[#202124] rounded-2xl p-6 border border-neutral-800">
                  <h4 className="text-sm uppercase tracking-wider text-neutral-400 mb-4">Recent Commitments</h4>
                  {selectedClient.recent_commitments?.length === 0 ? (
                    <p className="text-neutral-400 text-center py-8">No commitments yet</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedClient.recent_commitments?.map((c, idx) => (
                        <div key={idx} className="flex items-center gap-3 p-3 rounded-lg bg-[#292a2d]">
                          <div className={`w-5 h-5 rounded-full flex items-center justify-center ${
                            c.completed ? 'bg-green-500' : 'bg-[#3c4043]'
                          }`}>
                            {c.completed && (
                              <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                              </svg>
                            )}
                          </div>
                          <span className={`text-sm ${c.completed ? 'text-neutral-400 line-through' : 'text-white'}`}>
                            {c.text}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-[#202124] rounded-2xl p-12 text-center border border-neutral-800">
                <div className="text-5xl mb-4">👈</div>
                <p className="text-neutral-400">Select a client to view their details</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Admin Panel Modal */}
      <AnimatePresence>
        {showAdminPanel && (
          <AdminPanel 
            onClose={() => setShowAdminPanel(false)} 
            token={token}
            onRefresh={() => {
              fetchClients();
              fetchStats();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

// Admin Panel Component
const AdminPanel = ({ onClose, token, onRefresh }) => {
  const [activeSection, setActiveSection] = useState('coaches');
  const [coaches, setCoaches] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddCoach, setShowAddCoach] = useState(false);
  const [newCoach, setNewCoach] = useState({ email: '', name: '', title: 'Coach', bio: '' });
  const [error, setError] = useState('');

  const API_URL = process.env.REACT_APP_BACKEND_URL;

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const [coachRes, usersRes] = await Promise.all([
          fetch(`${API_URL}/api/coach/admin/coaches`, {
            headers: { 'Authorization': `Bearer ${token}` }
          }),
          fetch(`${API_URL}/api/coach/admin/users`, {
            headers: { 'Authorization': `Bearer ${token}` }
          })
        ]);

        if (coachRes.ok) setCoaches(await coachRes.json());
        if (usersRes.ok) setUsers(await usersRes.json());
      } catch (err) {
        console.error('Error fetching admin data:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [API_URL, token]);

  const handleAddCoach = async () => {
    if (!newCoach.email.endsWith('@ultradianpartners.com')) {
      setError('Email must be @ultradianpartners.com');
      return;
    }

    try {
      const res = await fetch(`${API_URL}/api/coach/admin/coaches`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(newCoach)
      });

      if (res.ok) {
        const data = await res.json();
        setCoaches([...coaches, data.coach]);
        setShowAddCoach(false);
        setNewCoach({ email: '', name: '', title: 'Coach', bio: '' });
        setError('');
      } else {
        const data = await res.json();
        setError(data.detail || 'Failed to add coach');
      }
    } catch (err) {
      setError('Failed to add coach');
    }
  };

  const handleAssignUser = async (userId, coachId) => {
    try {
      const res = await fetch(`${API_URL}/api/coach/admin/assign`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ user_id: userId, coach_id: coachId })
      });

      if (res.ok) {
        setUsers(users.map(u => 
          u.user_id === userId ? { ...u, coach_id: coachId } : u
        ));
        onRefresh();
      }
    } catch (err) {
      console.error('Error assigning user:', err);
    }
  };

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Coach admin panel"
      overlayClassName="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4"
      className="bg-[#202124] rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden"
      testId="admin-panel"
    >
        {/* Header */}
        <div className="p-6 border-b border-neutral-800 flex items-center justify-between">
          <h2 className="text-xl font-semibold text-white">Admin Panel</h2>
          <button onClick={onClose} aria-label="Close coach admin panel" className="p-2 rounded-lg hover:bg-[#292a2d] text-neutral-400">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-neutral-800">
          <button
            onClick={() => setActiveSection('coaches')}
            className={`px-6 py-3 text-sm font-medium ${activeSection === 'coaches' ? 'text-[var(--app-action)] border-b-2 border-[var(--app-action)]' : 'text-neutral-400'}`}
          >
            Coaches ({coaches.length})
          </button>
          <button
            onClick={() => setActiveSection('users')}
            className={`px-6 py-3 text-sm font-medium ${activeSection === 'users' ? 'text-[var(--app-action)] border-b-2 border-[var(--app-action)]' : 'text-neutral-400'}`}
          >
            Users ({users.length})
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto max-h-[60vh]">
          {loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-[var(--app-action)]"></div>
            </div>
          ) : activeSection === 'coaches' ? (
            <div>
              {/* Add Coach Button */}
              <div className="mb-6">
                {showAddCoach ? (
                  <div className="bg-[#292a2d] rounded-xl p-4 space-y-4">
                    {error && <p className="text-red-400 text-sm">{error}</p>}
                    <div className="grid grid-cols-2 gap-4">
                      <input
                        type="email"
                        value={newCoach.email}
                        onChange={(e) => setNewCoach({ ...newCoach, email: e.target.value })}
                        placeholder="email@ultradianpartners.com"
                        className="px-4 py-2 rounded-lg bg-[#202124] border border-[#3c4043] text-white text-sm"
                        data-testid="new-coach-email"
                      />
                      <input
                        type="text"
                        value={newCoach.name}
                        onChange={(e) => setNewCoach({ ...newCoach, name: e.target.value })}
                        placeholder="Coach Name"
                        className="px-4 py-2 rounded-lg bg-[#202124] border border-[#3c4043] text-white text-sm"
                        data-testid="new-coach-name"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={handleAddCoach}
                        className="px-4 py-2 rounded-lg text-sm font-medium bg-[var(--app-action)] text-[var(--app-on-action)]"
                        data-testid="save-coach-btn"
                      >
                        Add Coach
                      </button>
                      <button
                        onClick={() => setShowAddCoach(false)}
                        className="px-4 py-2 rounded-lg text-sm font-medium bg-[#3c4043] text-[#9AA0A6]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setShowAddCoach(true)}
                    className="px-4 py-2 rounded-lg text-sm font-medium bg-[var(--app-action)] text-[var(--app-on-action)]"
                    data-testid="add-coach-btn"
                  >
                    + Add Coach
                  </button>
                )}
              </div>

              {/* Coaches List */}
              <div className="space-y-3">
                {coaches.map((c) => (
                  <div key={c.coach_id} className="flex items-center justify-between p-4 rounded-xl bg-[#292a2d]">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-[var(--app-action)] flex items-center justify-center text-sm font-semibold text-white">
                        {c.name?.split(' ').map(n => n[0]).join('') || '?'}
                      </div>
                      <div>
                        <div className="font-medium text-white">{c.name}</div>
                        <div className="text-xs text-neutral-400">{c.email}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-sm text-neutral-400">{c.clients_count} clients</span>
                      <span className={`text-xs px-2 py-1 rounded-full ${c.is_active ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
                        {c.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {users.map((u) => (
                <div key={u.user_id} className="flex items-center justify-between p-4 rounded-xl bg-[#292a2d]">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#3c4043] flex items-center justify-center text-sm font-semibold text-[#9AA0A6]">
                      {u.name?.split(' ').map(n => n[0]).join('') || '?'}
                    </div>
                    <div>
                      <div className="font-medium text-white">{u.name}</div>
                      <div className="text-xs text-neutral-400">{u.email}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="text-xs text-neutral-400">{u.completion_rate}% completion</span>
                    <select
                      value={u.coach_id || ''}
                      onChange={(e) => handleAssignUser(u.user_id, e.target.value)}
                      className="px-3 py-1.5 rounded-lg text-sm bg-[#202124] border border-[#3c4043] text-white"
                      data-testid={`assign-coach-${u.user_id}`}
                    >
                      <option value="">No Coach</option>
                      {coaches.map((c) => (
                        <option key={c.coach_id} value={c.coach_id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
    </AccessibleDialog>
  );
};

export default CoachDashboard;
