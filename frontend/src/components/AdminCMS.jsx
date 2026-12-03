import { useState, useEffect } from 'react';
import { deferWithUndo } from '@/lib/undoableAction';

const API = process.env.REACT_APP_BACKEND_URL;

const POST_TYPES = [
  { value: 'blog', label: 'Blog' },
  { value: 'media', label: 'Media / Press' },
  { value: 'video', label: 'Video' },
  { value: 'podcast', label: 'Podcast' },
];

const EMPTY_POST = {
  title: '',
  excerpt: '',
  content: '',
  type: 'blog',
  embed_url: '',
  embed_type: '',
  thumbnail_url: '',
  tags: [],
  source_name: '',
  published: true,
};

export default function AdminCMS({ token }) {
  const [posts, setPosts] = useState([]);
  const [editing, setEditing] = useState(null); // null = list, object = form
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tagInput, setTagInput] = useState('');

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const fetchPosts = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/posts/admin/all`, { headers });
      if (res.ok) {
        const data = await res.json();
        setPosts(data.posts || []);
      }
    } catch (err) {
      console.error('Failed to fetch posts:', err);
    }
    setLoading(false);
  };

  useEffect(() => { fetchPosts(); }, []);

  const savePost = async () => {
    if (!editing?.title?.trim()) return;
    setSaving(true);
    try {
      const isNew = !editing.post_id;
      const url = isNew ? `${API}/api/posts` : `${API}/api/posts/${editing.post_id}`;
      const method = isNew ? 'POST' : 'PUT';
      const res = await fetch(url, { method, headers, body: JSON.stringify(editing) });
      if (res.ok) {
        setEditing(null);
        fetchPosts();
      }
    } catch (err) {
      console.error('Save failed:', err);
    }
    setSaving(false);
  };

  const deletePost = async (postId) => {
    if (!(await deferWithUndo('Post deleted.'))) return;
    try {
      await fetch(`${API}/api/posts/${postId}`, { method: 'DELETE', headers });
      fetchPosts();
    } catch (err) {
      console.error('Delete failed:', err);
    }
  };

  const addTag = () => {
    const t = tagInput.trim().toLowerCase();
    if (t && !editing.tags.includes(t)) {
      setEditing({ ...editing, tags: [...editing.tags, t] });
    }
    setTagInput('');
  };

  const removeTag = (tag) => {
    setEditing({ ...editing, tags: editing.tags.filter(t => t !== tag) });
  };

  // ---- Editor View ----
  if (editing) {
    return (
      <div data-testid="cms-editor" className="space-y-5">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-heading font-semibold text-[var(--text-primary)]">
            {editing.post_id ? 'Edit Post' : 'New Post'}
          </h3>
          <button onClick={() => setEditing(null)} className="text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]" data-testid="cms-back-btn">
            &larr; Back
          </button>
        </div>

        {/* Title */}
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Title *</label>
          <input
            value={editing.title}
            onChange={e => setEditing({ ...editing, title: e.target.value })}
            placeholder="Post title"
            className="w-full px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:border-[var(--app-action)] bg-[var(--surface)]"
            data-testid="cms-title-input"
          />
        </div>

        {/* Type + Source */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Type</label>
            <select
              value={editing.type}
              onChange={e => setEditing({ ...editing, type: e.target.value })}
              className="w-full px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:border-[var(--app-action)] bg-[var(--surface)]"
              data-testid="cms-type-select"
            >
              {POST_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Source</label>
            <input
              value={editing.source_name}
              onChange={e => setEditing({ ...editing, source_name: e.target.value })}
              placeholder="e.g. TechCrunch, Forbes"
              className="w-full px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:border-[var(--app-action)] bg-[var(--surface)]"
              data-testid="cms-source-input"
            />
          </div>
        </div>

        {/* Excerpt */}
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Excerpt</label>
          <textarea
            value={editing.excerpt}
            onChange={e => setEditing({ ...editing, excerpt: e.target.value })}
            placeholder="Short description for card preview"
            rows={2}
            className="w-full px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:border-[var(--app-action)] bg-[var(--surface)] resize-none"
            data-testid="cms-excerpt-input"
          />
        </div>

        {/* Content */}
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Content (Markdown/HTML)</label>
          <textarea
            value={editing.content}
            onChange={e => setEditing({ ...editing, content: e.target.value })}
            placeholder="Full post content..."
            rows={6}
            className="w-full px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:border-[var(--app-action)] bg-[var(--surface)] resize-y font-mono"
            data-testid="cms-content-input"
          />
        </div>

        {/* Embed URL */}
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Embed / Link URL</label>
          <input
            value={editing.embed_url}
            onChange={e => setEditing({ ...editing, embed_url: e.target.value })}
            placeholder="https://youtube.com/watch?v=... or article link"
            className="w-full px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:border-[var(--app-action)] bg-[var(--surface)]"
            data-testid="cms-embed-url-input"
          />
        </div>

        {/* Thumbnail URL */}
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Thumbnail URL</label>
          <input
            value={editing.thumbnail_url}
            onChange={e => setEditing({ ...editing, thumbnail_url: e.target.value })}
            placeholder="https://example.com/image.jpg"
            className="w-full px-3 py-2 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:border-[var(--app-action)] bg-[var(--surface)]"
            data-testid="cms-thumbnail-input"
          />
          {editing.thumbnail_url && (
            <img src={editing.thumbnail_url} alt="Preview" className="mt-2 h-24 rounded-lg object-cover border border-[var(--border-light)]" />
          )}
        </div>

        {/* Tags */}
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">Tags</label>
          <div className="flex gap-2 mb-2 flex-wrap">
            {editing.tags.map(tag => (
              <span key={tag} className="text-xs bg-[var(--app-action-dim)] text-[var(--app-action)] px-2.5 py-1 rounded-full flex items-center gap-1">
                {tag}
                <button onClick={() => removeTag(tag)} className="hover:text-red-500">&times;</button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              value={tagInput}
              onChange={e => setTagInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), addTag())}
              placeholder="Add tag..."
              className="flex-1 px-3 py-1.5 border border-[var(--border-light)] rounded-lg text-sm focus:outline-none focus:border-[var(--app-action)] bg-[var(--surface)]"
              data-testid="cms-tag-input"
            />
            <button onClick={addTag} className="text-xs px-3 py-1.5 bg-[var(--section-tint)] border border-[var(--border-light)] rounded-lg hover:bg-[var(--bg-primary)]">Add</button>
          </div>
        </div>

        {/* Published toggle */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setEditing({ ...editing, published: !editing.published })}
            className={`relative w-10 h-5 rounded-full transition-colors ${editing.published ? 'bg-[var(--app-action)]' : 'bg-[var(--border-light)]'}`}
            data-testid="cms-published-toggle"
          >
            <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-[var(--surface)] shadow transition-transform ${editing.published ? 'translate-x-5' : 'translate-x-0.5'}`} />
          </button>
          <span className="text-sm text-[var(--text-secondary)]">{editing.published ? 'Published' : 'Draft'}</span>
        </div>

        {/* Actions */}
        <div className="flex gap-3 pt-2">
          <button
            onClick={savePost}
            disabled={saving || !editing.title.trim()}
            className="px-5 py-2 bg-[var(--app-action)] text-[var(--app-on-action)] rounded-lg text-sm font-medium hover:bg-[var(--app-action-hover)] disabled:opacity-50 transition-colors"
            data-testid="cms-save-btn"
          >
            {saving ? 'Saving...' : (editing.post_id ? 'Update' : 'Create Post')}
          </button>
          <button onClick={() => setEditing(null)} className="px-5 py-2 border border-[var(--border-light)] rounded-lg text-sm text-[var(--text-secondary)] hover:bg-[var(--section-tint)]">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // ---- List View ----
  return (
    <div data-testid="cms-list" className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-heading font-semibold text-[var(--text-primary)]">
          Media & Blog Posts
          <span className="text-sm font-normal text-[var(--text-light)] ml-2">({posts.length})</span>
        </h3>
        <button
          onClick={() => setEditing({ ...EMPTY_POST })}
          className="px-4 py-2 bg-[var(--app-action)] text-[var(--app-on-action)] rounded-lg text-sm font-medium hover:bg-[var(--app-action-hover)] transition-colors flex items-center gap-1.5"
          data-testid="cms-new-post-btn"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" strokeWidth="2" strokeLinecap="round"/></svg>
          New Post
        </button>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0,1,2].map(i => (
            <div key={i} className="bg-[var(--surface)] border border-[var(--border-light)] rounded-xl p-4 animate-pulse">
              <div className="h-4 bg-[var(--border-light)] rounded w-1/2 mb-2" />
              <div className="h-3 bg-[var(--border-light)] rounded w-1/4" />
            </div>
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="text-center py-16 text-[var(--text-secondary)]">
          <svg className="w-12 h-12 mx-auto mb-3 text-[var(--border-light)]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 12h10" strokeWidth="1.5" strokeLinecap="round"/></svg>
          <p className="text-sm mb-4">No posts yet. Create your first one!</p>
          <button
            onClick={() => setEditing({ ...EMPTY_POST })}
            className="px-4 py-2 bg-[var(--app-action)] text-[var(--app-on-action)] rounded-lg text-sm font-medium hover:bg-[var(--app-action-hover)]"
          >
            Create Post
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          {posts.map(post => (
            <div
              key={post.post_id}
              className="flex items-center justify-between bg-[var(--surface)] border border-[var(--border-light)] rounded-xl px-4 py-3 hover:border-[var(--app-action)] transition-colors"
              data-testid={`cms-post-row-${post.post_id}`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className={`w-2 h-2 rounded-full ${post.published ? 'bg-[var(--status-success)]' : 'bg-[var(--border-light)]'}`} />
                  <h4 className="text-sm font-medium text-[var(--text-primary)] truncate">{post.title}</h4>
                </div>
                <div className="flex items-center gap-3 text-xs text-[var(--text-light)]">
                  <span className="capitalize">{post.type}</span>
                  {post.source_name && <span>{post.source_name}</span>}
                  <span>{new Date(post.published_at).toLocaleDateString()}</span>
                </div>
              </div>
              <div className="flex items-center gap-1 ml-3">
                <button
                  onClick={() => setEditing({ ...post })}
                  className="p-2 hover:bg-[var(--section-tint)] rounded-lg transition-colors"
                  data-testid={`cms-edit-btn-${post.post_id}`}
                >
                  <svg className="w-4 h-4 text-[var(--text-secondary)]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </button>
                <button
                  onClick={() => deletePost(post.post_id)}
                  className="p-2 hover:bg-red-50 rounded-lg transition-colors"
                  data-testid={`cms-delete-btn-${post.post_id}`}
                >
                  <svg className="w-4 h-4 text-[var(--text-secondary)] hover:text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1 1h-4a1 1 0 00-1 1v3M4 7h16" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
