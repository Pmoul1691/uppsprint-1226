import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Flame, Heart, Target, ThumbsUp, Zap, Sparkles } from 'lucide-react';

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Reaction keys match backend ALLOWED_REACTIONS. Icons are presentation only.
const REACTIONS = [
  { key: 'fire', icon: Flame, label: 'Strong' },
  { key: 'clap', icon: ThumbsUp, label: 'Nice' },
  { key: 'muscle', icon: Zap, label: 'Grit' },
  { key: 'check', icon: Check, label: 'Done' },
  { key: 'target', icon: Target, label: 'On point' },
];

const REACTION_BY_KEY = REACTIONS.reduce((acc, r) => ({ ...acc, [r.key]: r }), {});

// Simple "X minutes ago" / "Just now"
const timeAgo = (iso) => {
  if (!iso) return '';
  let dt;
  try { dt = new Date(iso); } catch { return ''; }
  const diff = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diff < 30) return 'Just now';
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return dt.toLocaleDateString();
};

const Avatar = ({ name, picture, size = 32 }) => {
  const initials = (name || '?').split(' ').map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
  if (picture) {
    return <img src={picture} alt={name} className="rounded-full object-cover flex-shrink-0" style={{ width: size, height: size }} />;
  }
  return (
    <div
      className="rounded-full bg-app-action/15 text-app-action font-semibold flex items-center justify-center flex-shrink-0"
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.4) }}
    >
      {initials || '?'}
    </div>
  );
};

const ReactionBar = ({ item, onToggle }) => {
  const [open, setOpen] = useState(false);
  const reactions = item.reactions || {};
  const my = item.my_reactions || [];
  const usedKeys = Object.keys(reactions).filter(k => reactions[k] > 0);

  return (
    <div className="flex items-center gap-2 mt-2 flex-wrap">
      {usedKeys.map(key => {
        const meta = REACTION_BY_KEY[key];
        const mine = my.includes(key);
        return (
          <button
            key={key}
            onClick={() => onToggle(key)}
            data-testid={`reaction-pill-${key}`}
            className={`min-h-11 text-xs flex items-center gap-1 px-3 py-1 rounded-full border transition-colors ${
              mine
                ? 'bg-app-action/15 border-app-action text-[var(--ink)]'
                : 'bg-[var(--surface)] border-[var(--line)] text-[var(--ink-2)] hover:border-app-action'
            }`}
          >
            {meta?.icon ? <meta.icon size={13} strokeWidth={1.5} aria-label={meta.label} /> : <Heart size={13} strokeWidth={1.5} aria-hidden="true" />}
            <span className="font-semibold tabular-nums">{reactions[key]}</span>
          </button>
        );
      })}
      <div className="relative">
        <button
          onClick={() => setOpen(!open)}
          data-testid="reaction-add-btn"
          className="min-h-11 text-xs px-3 py-1 rounded-full border border-dashed border-[var(--line-strong)] text-[var(--ink-3)] hover:text-[var(--ink)] hover:border-app-action transition-colors"
        >
          + react
        </button>
        {open && (
          <div className="absolute z-10 left-0 mt-1 flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2 py-1.5 shadow-lg">
            {REACTIONS.map(r => (
              <button
                key={r.key}
                onClick={() => { onToggle(r.key); setOpen(false); }}
                data-testid={`reaction-picker-${r.key}`}
                title={r.label}
                className={`flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--paper)] transition-colors ${
                  my.includes(r.key) ? 'bg-app-action/15' : ''
                }`}
              >
                <r.icon size={15} strokeWidth={1.5} aria-label={r.label} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const Comments = ({ feedId, initialCount, token }) => {
  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [count, setCount] = useState(initialCount || 0);

  const loadComments = useCallback(async () => {
    if (!token || !feedId) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/feed/${feedId}/comments`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setComments(data.comments || []);
        setCount((data.comments || []).length);
      }
    } finally {
      setLoading(false);
    }
  }, [feedId, token]);

  useEffect(() => { if (open) loadComments(); }, [open, loadComments]);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch(`${API_URL}/api/feed/${feedId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: trimmed }),
      });
      if (res.ok) {
        const newComment = await res.json();
        setComments(prev => [...prev, newComment]);
        setCount(prev => prev + 1);
        setText('');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mt-2">
      <button
        onClick={() => setOpen(!open)}
        data-testid={`comments-toggle-${feedId}`}
        className="flex min-h-11 items-center gap-1.5 text-xs font-medium text-[var(--ink-2)] transition-colors hover:text-[var(--ink)]"
      >
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
        {count} {count === 1 ? 'comment' : 'comments'}
        <span className="text-neutral-400">{open ? '▴' : '▾'}</span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="mt-3 space-y-3 border-l-2 border-[var(--line)] pl-3">
              {loading && comments.length === 0 && (
                <div className="text-xs text-[var(--ink-3)]">Loading…</div>
              )}
              {!loading && comments.length === 0 && (
                <div className="text-xs text-[var(--ink-3)]">No comments yet. Be the first.</div>
              )}
              {comments.map(c => (
                <div key={c.comment_id} className="flex items-start gap-2" data-testid={`comment-${c.comment_id}`}>
                  <Avatar name={c.user_name} picture={c.user_picture} size={24} />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-[var(--ink)]"><span className="font-semibold">{c.user_name}</span> <span className="ml-1 text-[var(--ink-3)]">{timeAgo(c.created_at)}</span></p>
                    <p className="whitespace-pre-wrap break-words text-sm text-[var(--ink)]">{c.text}</p>
                  </div>
                </div>
              ))}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
                  placeholder="Add a comment…"
                  data-testid={`comment-input-${feedId}`}
                  className="flex-1 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)] focus:border-app-action focus:outline-none"
                  maxLength={1000}
                />
                <button
                  onClick={submit}
                  disabled={!text.trim() || submitting}
                  data-testid={`comment-submit-${feedId}`}
                  className="text-xs font-semibold text-[var(--ink)] disabled:cursor-not-allowed disabled:text-[var(--ink-3)]"
                >
                  Send
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const FeedItemCard = ({ item, currentUserId, onReact, token }) => {
  const isMilestone = item.action_type === 'milestone';
  const isCommitment = item.action_type === 'commitment_post';
  const isSprint = item.action_type === 'sprint';

  const verb = isCommitment
    ? <span className="text-[var(--ink-2)]">commits to</span>
    : isMilestone
      ? <span className="text-app-action font-semibold">milestone:</span>
      : null;

  const cardClass = isMilestone
    ? 'bg-[var(--surface)] border-[var(--accent-wash)]'
    : 'bg-[var(--surface)] border-[var(--line)]';

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={`rounded-2xl border p-4 ${cardClass}`}
      data-testid={`feed-item-${item.feed_id}`}
    >
      <div className="flex items-start gap-3">
        <Avatar name={item.user_name} picture={item.user_picture} size={36} />
        <div className="flex-1 min-w-0">
          <p className="text-sm">
            <span className="font-semibold text-[var(--ink)]">{item.user_name}</span>{' '}
            {verb && <>{verb}{' '}</>}
            <span className="text-[var(--ink)]">{item.action}</span>
            {isMilestone && <Sparkles className="ml-1 inline h-4 w-4 text-[var(--app-action)]" strokeWidth={1.5} aria-hidden="true" />}
          </p>
          <p className="mt-0.5 text-xs text-[var(--ink-3)]">{timeAgo(item.created_at)}{isSprint && ' · Sprint'}</p>

          <ReactionBar item={item} onToggle={(emoji) => onReact(item.feed_id, emoji)} />
          <Comments feedId={item.feed_id} initialCount={item.comment_count || 0} token={token} />
        </div>
      </div>
    </motion.div>
  );
};

const CommitmentComposer = ({ onPost, disabled }) => {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef(null);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || submitting || disabled) return;
    setSubmitting(true);
    try {
      const ok = await onPost(trimmed);
      if (ok) setText('');
    } finally {
      setSubmitting(false);
      inputRef.current?.focus();
    }
  };

  return (
    <div
      className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4"
      data-testid="commitment-composer"
    >
      <p className="text-[11px] uppercase tracking-widest text-app-action font-semibold mb-2">
        Post a commitment
      </p>
      <textarea
        ref={inputRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit();
        }}
        placeholder="What are you committing to right now?"
        rows={2}
        maxLength={500}
        disabled={disabled}
        data-testid="commitment-input"
        className="w-full resize-none rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)] focus:border-app-action focus:outline-none disabled:opacity-60"
      />
      <div className="flex items-center justify-between mt-2.5">
        <p className="text-xs text-[var(--ink-3)]">{text.length}/500 · ⌘ + Enter to post</p>
        <button
          onClick={submit}
          disabled={!text.trim() || submitting || disabled}
          data-testid="commitment-submit"
          className="rounded-full bg-app-action px-4 py-1.5 text-xs font-medium text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover disabled:cursor-not-allowed disabled:bg-[var(--line)] disabled:text-[var(--ink-3)]"
        >
          {submitting ? 'Posting…' : 'Post to Circle'}
        </button>
      </div>
    </div>
  );
};

const TYPE_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'sprint', label: 'Sprints' },
  { key: 'commitment_post', label: 'Commitments' },
  { key: 'milestone', label: 'Milestones' },
];

/**
 * LiveCircleFeed
 * - Polls /api/feed/hydrated/{circle_id} (or /api/feed/hydrated when circleId is null)
 * - Top-of-list commitment composer
 * - Reactions + comments per item
 * - Filter pills (all / sprint / commitment / milestone)
 * - Auto-refresh every 20s
 */
const LiveCircleFeed = ({ circleId = null, isDarkMode = false }) => {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [posting, setPosting] = useState(false);

  const token = typeof window !== 'undefined' ? localStorage.getItem('ultradia-token') : null;

  const fetchFeed = useCallback(async () => {
    if (!token) return;
    try {
      const url = circleId
        ? `${API_URL}/api/feed/hydrated/${circleId}`
        : `${API_URL}/api/feed/hydrated`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setItems(data.items || []);
        setError('');
      } else if (res.status === 403) {
        setError('You are not a member of this Circle yet.');
      } else {
        setError('Could not load the feed');
      }
    } catch (e) {
      setError('Could not load the feed');
    } finally {
      setLoading(false);
    }
  }, [token, circleId]);

  useEffect(() => {
    fetchFeed();
    const id = setInterval(fetchFeed, 20000); // 20s polling
    return () => clearInterval(id);
  }, [fetchFeed]);

  const handlePost = async (text) => {
    if (!token) return false;
    setPosting(true);
    try {
      const res = await fetch(`${API_URL}/api/feed/post`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        await fetchFeed();
        return true;
      }
      const data = await res.json().catch(() => ({}));
      setError(data.detail || 'Could not post commitment');
      return false;
    } finally {
      setPosting(false);
    }
  };

  const handleReact = async (feedId, emoji) => {
    if (!token) return;
    // Optimistic local update for snappy UX
    setItems(prev => prev.map(it => {
      if (it.feed_id !== feedId) return it;
      const my = new Set(it.my_reactions || []);
      const reactions = { ...(it.reactions || {}) };
      if (my.has(emoji)) {
        my.delete(emoji);
        reactions[emoji] = Math.max(0, (reactions[emoji] || 0) - 1);
      } else {
        my.add(emoji);
        reactions[emoji] = (reactions[emoji] || 0) + 1;
      }
      return { ...it, my_reactions: Array.from(my), reactions };
    }));

    try {
      const res = await fetch(`${API_URL}/api/feed/${feedId}/react`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ emoji }),
      });
      if (res.ok) {
        const data = await res.json();
        setItems(prev => prev.map(it =>
          it.feed_id === feedId
            ? { ...it, reactions: data.reactions, my_reactions: data.my_reactions }
            : it
        ));
      } else {
        // revert via refresh
        fetchFeed();
      }
    } catch {
      fetchFeed();
    }
  };

  const filtered = filter === 'all'
    ? items
    : items.filter(i => i.action_type === filter);

  return (
    <div className="space-y-4" data-testid="live-circle-feed">
      <CommitmentComposer onPost={handlePost} disabled={posting} />

      <div className="flex items-center gap-2 flex-wrap">
        {TYPE_FILTERS.map(f => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            data-testid={`feed-filter-${f.key}`}
          className={`min-h-11 text-xs px-3 py-1 rounded-full border transition-colors ${
              filter === f.key
                ? 'bg-app-action text-[var(--app-on-action)] border-app-action'
                : 'bg-[var(--surface)] text-[var(--ink-2)] border-[var(--line)] hover:border-app-action'
            }`}
          >
            {f.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-[var(--ink-3)]">Auto-refreshes every 20s</span>
      </div>

      {error && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2" data-testid="feed-error">
          {error}
        </div>
      )}

      {loading && items.length === 0 && (
        <div className="py-12 text-center text-sm text-[var(--ink-3)]">Loading the feed…</div>
      )}

      {!loading && filtered.length === 0 && !error && (
        <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)] py-12 text-center text-sm text-[var(--ink-2)]" data-testid="feed-empty">
          {filter === 'all'
            ? 'Quiet so far today. Post a commitment above to get the day moving.'
            : `No ${TYPE_FILTERS.find(t => t.key === filter)?.label.toLowerCase()} yet.`}
        </div>
      )}

      <AnimatePresence initial={false}>
        {filtered.map(item => (
          <FeedItemCard
            key={item.feed_id}
            item={item}
            onReact={handleReact}
            token={token}
          />
        ))}
      </AnimatePresence>
    </div>
  );
};

export default LiveCircleFeed;
