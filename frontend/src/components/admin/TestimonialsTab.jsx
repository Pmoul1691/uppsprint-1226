import React, { useState, useEffect } from 'react';
import { Star, Plus, Pencil, Trash2, Check, X, ArrowUpCircle } from 'lucide-react';
import { deferWithUndo } from '@/lib/undoableAction';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';

const API_URL = process.env.REACT_APP_BACKEND_URL;

const TestimonialsTab = ({ isDarkMode }) => {
  const [testimonials, setTestimonials] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    role: '',
    company: '',
    content: '',
    avatar_url: '',
    rating: 5
  });
  const [saving, setSaving] = useState(false);
  const [promoting, setPromoting] = useState(null); // feedback_id being promoted
  const [error, setError] = useState(null);

  const token = localStorage.getItem('ultradia-token');

  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--text-primary)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-[#333]' : 'border-[var(--border-light)]';
  const inputBg = isDarkMode ? 'bg-[#292a2d] text-white' : 'bg-[var(--surface)] text-[var(--text-primary)]';

  useEffect(() => {
    fetchAll();
  }, []);

  const fetchAll = async () => {
    setLoading(true);
    await Promise.all([fetchTestimonials(), fetchCandidates()]);
    setLoading(false);
  };

  const fetchTestimonials = async () => {
    try {
      const res = await fetch(`${API_URL}/api/admin/testimonials`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) setTestimonials(await res.json());
    } catch (e) {
      console.error('Error fetching testimonials:', e);
    }
  };

  const fetchCandidates = async () => {
    try {
      const res = await fetch(`${API_URL}/api/admin/feedback/testimonial-candidates`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) setCandidates(await res.json());
    } catch (e) {
      console.error('Error fetching candidates:', e);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const url = editingId
        ? `${API_URL}/api/admin/testimonials/${editingId}`
        : `${API_URL}/api/admin/testimonials`;
      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(formData)
      });
      if (res.ok) {
        await fetchTestimonials();
        resetForm();
      } else {
        const data = await res.json();
        setError(data.detail || 'Failed to save testimonial');
      }
    } catch (e) {
      setError('Network error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFeatured = async (id) => {
    try {
      const res = await fetch(`${API_URL}/api/admin/testimonials/${id}/toggle-featured`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        await fetchTestimonials();
      } else {
        const data = await res.json();
        alert(data.detail || 'Failed to toggle featured status');
      }
    } catch (e) {
      console.error('Error toggling featured:', e);
    }
  };

  const handleDelete = async (id) => {
    if (!(await deferWithUndo('Testimonial deleted.'))) return;
    try {
      const res = await fetch(`${API_URL}/api/admin/testimonials/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) await fetchAll();
    } catch (e) {
      console.error('Error deleting testimonial:', e);
    }
  };

  const handleEdit = (testimonial) => {
    setFormData({
      name: testimonial.name,
      role: testimonial.role,
      company: testimonial.company || '',
      content: testimonial.content,
      avatar_url: testimonial.avatar_url || '',
      rating: testimonial.rating
    });
    setEditingId(testimonial.id);
    setShowForm(true);
  };

  const handlePromote = async (candidate) => {
    setPromoting(candidate.feedback_id);
    try {
      const res = await fetch(`${API_URL}/api/admin/feedback/${candidate.feedback_id}/promote-to-testimonial`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        await fetchAll();
      } else {
        const data = await res.json();
        alert(data.detail || 'Failed to promote');
      }
    } catch (e) {
      console.error('Error promoting feedback:', e);
    } finally {
      setPromoting(null);
    }
  };

  const resetForm = () => {
    setFormData({ name: '', role: '', company: '', content: '', avatar_url: '', rating: 5 });
    setEditingId(null);
    setShowForm(false);
    setError(null);
  };

  const featuredCount = testimonials.filter(t => t.is_featured).length;
  const pendingCandidates = candidates.filter(c => !c.already_promoted);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-app-action"></div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className={`text-xl font-semibold ${textPrimary}`}>Testimonials</h2>
          <p className={`text-sm ${textSecondary}`}>
            {featuredCount}/6 featured · {testimonials.length} total
            {pendingCandidates.length > 0 && (
              <span className="ml-2 px-2 py-0.5 bg-[var(--section-tint)] text-[var(--text-primary)] rounded-full text-xs font-medium">
                {pendingCandidates.length} from feedback waiting
              </span>
            )}
          </p>
        </div>
        <button
          onClick={() => setShowForm(true)}
          className="flex items-center gap-2 px-4 py-2 bg-app-action text-white rounded-lg hover:bg-app-action-hover transition-colors"
        >
          <Plus className="w-4 h-4" />
          Add Testimonial
        </button>
      </div>

      {/* ── From User Feedback ── */}
      {pendingCandidates.length > 0 && (
        <div>
          <h3 className={`text-sm font-semibold uppercase tracking-wide mb-3 ${textSecondary}`}>
            From User Feedback, click to promote
          </h3>
          <div className="space-y-3">
            {pendingCandidates.map((c) => (
              <div
                key={c.feedback_id}
                className={`${cardBg} rounded-xl border-2 border-dashed ${isDarkMode ? 'border-[#444]' : 'border-[var(--border-light)]'} p-4`}
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-full bg-[var(--section-tint)] flex items-center justify-center flex-shrink-0">
                    <span className="text-[var(--text-primary)] font-semibold">
                      {(c.user_email || 'U').charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`text-sm font-medium ${textPrimary}`}>
                        {c.user_email || 'Anonymous'}
                      </span>
                      <div className="flex gap-0.5">
                        {[...Array(5)].map((_, i) => (
                          <Star
                            key={i}
                            className={`w-3 h-3 ${i < c.rating ? 'fill-app-action text-app-action' : isDarkMode ? 'text-neutral-300' : 'text-[var(--border-light)]'}`}
                          />
                        ))}
                      </div>
                      <span className={`text-xs ${textSecondary}`}>
                        {c.sprints_completed > 0 ? `${c.sprints_completed} sprints` : ''}
                      </span>
                    </div>
                    <p className={`text-sm ${textPrimary} line-clamp-2`}>
                      "{c.working_well}"
                    </p>
                  </div>
                  <button
                    onClick={() => handlePromote(c)}
                    disabled={promoting === c.feedback_id}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-app-action text-white text-xs font-medium rounded-lg hover:bg-app-action-hover disabled:opacity-50 transition-colors shrink-0"
                    title="Create a testimonial from this feedback"
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                    {promoting === c.feedback_id ? 'Promoting…' : 'Promote'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Form Modal */}
      <AccessibleDialog
        open={showForm}
        onOpenChange={(next) => { if (!next) resetForm(); }}
        title={editingId ? 'Edit Testimonial' : 'Add New Testimonial'}
        overlayClassName="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
        className={`${cardBg} rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto`}
        dismissOnOutside={false}
      >
            <div className={`p-6 border-b ${borderColor}`}>
              <div className="flex items-center justify-between">
                <h3 className={`text-lg font-semibold ${textPrimary}`}>
                  {editingId ? 'Edit Testimonial' : 'Add New Testimonial'}
                </h3>
                <button onClick={resetForm} aria-label="Close testimonial form" className={textSecondary}>
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {error && (
                <div className="p-3 bg-red-100 text-red-700 rounded-lg text-sm">{error}</div>
              )}
              <div>
                <label className={`block text-sm font-medium mb-1 ${textPrimary}`}>Name *</label>
                <input type="text" value={formData.name}
                  onChange={(e) => setFormData({...formData, name: e.target.value})}
                  className={`w-full px-3 py-2 rounded-lg border ${borderColor} ${inputBg}`} required />
              </div>
              <div>
                <label className={`block text-sm font-medium mb-1 ${textPrimary}`}>Role *</label>
                <input type="text" value={formData.role}
                  onChange={(e) => setFormData({...formData, role: e.target.value})}
                  placeholder="e.g., Founder, CEO, Developer"
                  className={`w-full px-3 py-2 rounded-lg border ${borderColor} ${inputBg}`} required />
              </div>
              <div>
                <label className={`block text-sm font-medium mb-1 ${textPrimary}`}>Company</label>
                <input type="text" value={formData.company}
                  onChange={(e) => setFormData({...formData, company: e.target.value})}
                  className={`w-full px-3 py-2 rounded-lg border ${borderColor} ${inputBg}`} />
              </div>
              <div>
                <label className={`block text-sm font-medium mb-1 ${textPrimary}`}>Testimonial *</label>
                <textarea value={formData.content}
                  onChange={(e) => setFormData({...formData, content: e.target.value})}
                  rows={4} className={`w-full px-3 py-2 rounded-lg border ${borderColor} ${inputBg}`} required />
              </div>
              <div>
                <label className={`block text-sm font-medium mb-1 ${textPrimary}`}>Avatar URL</label>
                <input type="url" value={formData.avatar_url}
                  onChange={(e) => setFormData({...formData, avatar_url: e.target.value})}
                  placeholder="https://..."
                  className={`w-full px-3 py-2 rounded-lg border ${borderColor} ${inputBg}`} />
              </div>
              <div>
                <label className={`block text-sm font-medium mb-2 ${textPrimary}`}>Rating</label>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button key={star} type="button"
                      onClick={() => setFormData({...formData, rating: star})} className="p-1">
                      <Star className={`w-6 h-6 ${star <= formData.rating ? 'fill-app-action text-app-action' : isDarkMode ? 'text-neutral-600' : 'text-[var(--border-light)]'}`} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-3 pt-4">
                <button type="button" onClick={resetForm}
                  className={`flex-1 px-4 py-2 rounded-lg border ${borderColor} ${textPrimary}`}>
                  Cancel
                </button>
                <button type="submit" disabled={saving}
                  className="flex-1 px-4 py-2 bg-app-action text-white rounded-lg hover:bg-app-action-hover disabled:opacity-50">
                  {saving ? 'Saving...' : (editingId ? 'Update' : 'Create')}
                </button>
              </div>
            </form>
      </AccessibleDialog>

      {/* ── Published Testimonials ── */}
      <div>
        {testimonials.length > 0 && (
          <h3 className={`text-sm font-semibold uppercase tracking-wide mb-3 ${textSecondary}`}>
            Published Testimonials
          </h3>
        )}
        {testimonials.length === 0 ? (
          <div className={`${cardBg} rounded-2xl border ${borderColor} p-8 text-center`}>
            <Star className={`w-12 h-12 mx-auto mb-4 ${textSecondary}`} />
            <h3 className={`text-lg font-semibold mb-2 ${textPrimary}`}>No testimonials yet</h3>
            <p className={textSecondary}>
              {pendingCandidates.length > 0
                ? 'Promote feedback above, or add one manually.'
                : 'Add your first testimonial or collect feedback from users.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {testimonials.map((testimonial) => (
              <div
                key={testimonial.id}
                className={`${cardBg} rounded-xl border ${borderColor} p-4 ${testimonial.is_featured ? 'ring-2 ring-app-action/50' : ''}`}
              >
                <div className="flex items-start gap-4">
                  <button
                    onClick={() => handleToggleFeatured(testimonial.id)}
                    className={`mt-1 w-5 h-5 rounded border-2 flex items-center justify-center transition-colors shrink-0 ${testimonial.is_featured ? 'bg-app-action border-app-action' : `${borderColor} hover:border-app-action`}`}
                    title={testimonial.is_featured ? 'Click to unfeature' : 'Click to feature'}
                  >
                    {testimonial.is_featured && <Check className="w-3 h-3 text-white" />}
                  </button>
                  {testimonial.avatar_url ? (
                    <img src={testimonial.avatar_url} alt={testimonial.name}
                      className="w-12 h-12 rounded-full object-cover" />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-app-action/30 to-app-action/10 flex items-center justify-center flex-shrink-0">
                      <span className="text-app-action font-semibold text-lg">{testimonial.name.charAt(0)}</span>
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <h4 className={`font-semibold ${textPrimary}`}>{testimonial.name}</h4>
                      <div className="flex gap-0.5">
                        {[...Array(5)].map((_, i) => (
                          <Star key={i} className={`w-3 h-3 ${i < testimonial.rating ? 'fill-app-action text-app-action' : isDarkMode ? 'text-neutral-300' : 'text-[var(--border-light)]'}`} />
                        ))}
                      </div>
                      {testimonial.is_featured && (
                        <span className="text-xs bg-app-action/20 text-app-action px-2 py-0.5 rounded-full">Featured</span>
                      )}
                      {testimonial.source_feedback_id && (
                        <span className={`text-xs px-2 py-0.5 rounded-full ${isDarkMode ? 'bg-[#333] text-neutral-400' : 'bg-[var(--section-tint)] text-[var(--text-secondary)]'}`}>
                          From feedback
                        </span>
                      )}
                    </div>
                    <p className={`text-sm ${textSecondary} mb-2`}>
                      {testimonial.role}{testimonial.company && ` at ${testimonial.company}`}
                    </p>
                    <p className={`text-sm ${textPrimary} line-clamp-2`}>"{testimonial.content}"</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => handleEdit(testimonial)}
                      className={`p-2 rounded-lg ${isDarkMode ? 'hover:bg-[#333]' : 'hover:bg-[var(--section-tint)]'}`} title="Edit">
                      <Pencil className={`w-4 h-4 ${textSecondary}`} />
                    </button>
                    <button onClick={() => handleDelete(testimonial.id)}
                      className={`p-2 rounded-lg ${isDarkMode ? 'hover:bg-red-500/20' : 'hover:bg-red-50'}`} title="Delete">
                      <Trash2 className="w-4 h-4 text-red-500" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className={`p-4 rounded-xl ${isDarkMode ? 'bg-[#292a2d]' : 'bg-[var(--section-tint)]'}`}>
        <p className={`text-sm ${textSecondary}`}>
          <strong>Tip:</strong> Check the box next to a testimonial to feature it on the public page.
          Up to 6 can be featured at a time. Promoted feedback is editable, update the name and role before featuring.
        </p>
      </div>
    </div>
  );
};

export default TestimonialsTab;
