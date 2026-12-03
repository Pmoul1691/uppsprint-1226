import { useCallback, useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Activity, Clock3, GitCompareArrows, Users } from 'lucide-react';
import MetaDescription from '../MetaDescription';
import JsonLd from '../JsonLd';
import UltradiaNav from '../ultradia/UltradiaNav';
import UltradiaFooter from '../ultradia/UltradiaFooter';
import { articles } from '../../data/articles';
import { normalizeAuthor, normalizeTags } from './blogMeta';
import { BrandText } from '../Logo';
import { opinly, opinlyImageUrl } from '../../lib/opinly';

const SITE = 'https://upsprint.io';
const ARTICLE_VISUALS = {
  science: {
    eyebrow: 'The rhythm',
    metric: '90 / 15',
    caption: 'Focus and recovery',
    tone: 'bg-[var(--paper)]',
    Icon: Activity,
  },
  method: {
    eyebrow: 'The practice',
    metric: 'One sprint',
    caption: 'One Commitment and a timer',
    tone: 'bg-[var(--paper)]',
    Icon: Clock3,
  },
  comparison: {
    eyebrow: 'The comparison',
    metric: '90 min',
    caption: 'A longer focus block',
    tone: 'bg-[var(--paper)]',
    Icon: GitCompareArrows,
  },
  explainer: {
    eyebrow: 'The room',
    metric: 'Work together',
    caption: 'Quiet shared presence',
    tone: 'bg-[var(--paper)]',
    Icon: Users,
  },
};

function getArticleVisual(article) {
  const value = `${article.path} ${article.title}`.toLowerCase();
  if (value.includes('science') || value.includes('cycle') || value.includes('rhythm')) return ARTICLE_VISUALS.science;
  if (value.includes(' vs ') || value.includes('alternative') || value.includes('compare')) return ARTICLE_VISUALS.comparison;
  if (value.includes('how') || value.includes('sprint') || value.includes('method')) return ARTICLE_VISUALS.method;
  return ARTICLE_VISUALS.explainer;
}

function ArticleVisual({ article }) {
  if (article.image) {
    return (
      <img
        src={article.image}
        alt=""
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover"
      />
    );
  }

  const visual = getArticleVisual(article);
  const Icon = visual.Icon;
  return (
    <div className={`absolute inset-0 p-7 md:p-8 flex flex-col justify-between ${visual.tone}`} aria-hidden="true">
      <div className="flex items-center justify-between text-[color:var(--text-secondary)]">
        <span className="text-[10px] font-bold uppercase tracking-[0.22em]">{visual.eyebrow}</span>
        <Icon size={30} strokeWidth={1.5} />
      </div>
      <div>
        <p className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--text-primary)]">
          {visual.metric}
        </p>
        <p className="mt-2 text-sm text-[color:var(--text-secondary)]">{visual.caption}</p>
        <div className="mt-6 h-px w-full bg-[var(--line)]" />
      </div>
    </div>
  );
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

// Static pillar guides -> unified list-item shape. Byline convention is
// "Pete Moulton" everywhere (see blogMeta.js).
const STATIC_ITEMS = articles.map((a) => ({
  key: a.slug,
  path: a.path,
  title: a.title,
  excerpt: a.excerpt,
  dateISO: a.dateISO,
  dateDisplay: a.dateDisplay,
  byline: normalizeAuthor(a.author),
  meta: a.readingTime,
  tags: [],
}));

/**
 * Blog / resource hub index. Lists the curated pillar guides (src/data/articles)
 * merged with dynamic posts published to the DB (GET /api/posts?type=blog),
 * newest-first. Rendered by both the CRA /blog route and the prerendered island
 * route; the dynamic fetch is window-guarded so prerender stays static.
 */
export default function BlogIndex() {
  const navigate = useNavigate();
  const [dynamicItems, setDynamicItems] = useState([]);
  const [opinlyItems, setOpinlyItems] = useState([]);
  const [opinlyCursor, setOpinlyCursor] = useState(null);
  const [opinlyHasMore, setOpinlyHasMore] = useState(false);
  const [opinlyStatus, setOpinlyStatus] = useState(opinly ? 'loading' : 'disabled');

  const loadOpinlyPage = useCallback(async (cursor = null) => {
    if (!opinly) return;
    setOpinlyStatus('loading');
    try {
      const page = await opinly.posts({ limit: 12, ...(cursor ? { cursor } : {}) });
      const items = page.data.map((post) => ({
        key: `opinly-${post.slug}`,
        path: `/blog/${post.slug}`,
        title: post.title,
        excerpt: post.description,
        dateISO: post.firstPublishedAt,
        dateDisplay: formatDate(post.firstPublishedAt),
        byline: normalizeAuthor(post.author?.name),
        meta: '',
        tags: normalizeTags((post.tags || []).map((tag) => tag.name)),
        image: opinlyImageUrl(post.image?.fileKey),
      }));
      setOpinlyItems((current) => {
        const known = new Set(current.map((item) => item.path));
        return [...current, ...items.filter((item) => !known.has(item.path))];
      });
      setOpinlyCursor(page.next_cursor);
      setOpinlyHasMore(Boolean(page.has_more && page.next_cursor));
      setOpinlyStatus('ready');
    } catch {
      setOpinlyStatus('error');
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let active = true;
    fetch('/api/posts?type=blog&limit=100')
      .then((r) => (r.ok ? r.json() : { posts: [] }))
      .then((data) => {
        if (!active) return;
        const items = (data.posts || []).map((p) => ({
          key: p.post_id || p.slug,
          path: `/blog/${p.slug}`,
          title: p.title,
          excerpt: p.excerpt,
          dateISO: p.published_at,
          dateDisplay: formatDate(p.published_at),
          byline: normalizeAuthor(p.author_name),
          meta: '',
          tags: normalizeTags(p.tags),
          image: p.featured_image_url || p.thumbnail_url || '',
        }));
        setDynamicItems(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !opinly) return;
    loadOpinlyPage();
  }, [loadOpinlyPage]);

  // Merge all sources, de-dupe by path. Curated pillars win, then existing DB
  // posts, then Opinly, so adding the CMS cannot shadow an established route.
  const seen = new Set(STATIC_ITEMS.map((i) => i.path));
  const uniqueDynamic = dynamicItems.filter((item) => {
    if (seen.has(item.path)) return false;
    seen.add(item.path);
    return true;
  });
  const uniqueOpinly = opinlyItems.filter((item) => {
    if (seen.has(item.path)) return false;
    seen.add(item.path);
    return true;
  });
  const merged = [...STATIC_ITEMS, ...uniqueDynamic, ...uniqueOpinly].sort(
    (a, b) => new Date(b.dateISO).getTime() - new Date(a.dateISO).getTime()
  );

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE + '/blog' },
    ],
  };

  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: merged.map((a, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: SITE + a.path,
      name: a.title,
    })),
  };

  return (
    <div className="theme-warm public-page min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]">
      <JsonLd data={breadcrumbSchema} />
      <JsonLd data={itemListSchema} />
      <MetaDescription
        title="The UpSprint.io Blog | Focus and Execution"
         description="Plain-language research and practical notes on focused Sprints, recovery, accountability, and finishing important work."
        url="/blog"
        noSuffix
      />

      <UltradiaNav />

      {/* Hero */}
      <section className="pt-14 pb-10 md:pt-24 px-6 md:px-12">
        <div className="max-w-3xl mx-auto text-center">
          <div>
            <p className="text-xs font-semibold text-[color:var(--text-secondary)] mb-4">Read this, then use it</p>
            <h1 className="font-heading text-[28px] font-semibold leading-[34px] sm:text-[40px] sm:leading-[44px] tracking-[-0.02em] text-[color:var(--ink)] mb-6">
              The <BrandText>UpSprint.io</BrandText> Blog
            </h1>
            <p className="text-base leading-6 text-[color:var(--text-secondary)] max-w-2xl mx-auto">
              Plain-language research and practical ways to choose a Commitment, protect a focused Sprint, and recover before you go again.
            </p>
          </div>
        </div>
      </section>

      {/* Article list */}
      <section className="px-6 md:px-12 pb-14">
        <div className="max-w-5xl mx-auto">
          {merged.length === 0 && (
            <div className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-10 text-center">
              <h2 className="font-heading text-xl font-semibold leading-7 text-[color:var(--ink)]">More practical guidance is on the way.</h2>
              <p className="mt-3 text-[color:var(--text-secondary)]">Check back soon for new ways to focus and follow through.</p>
            </div>
          )}
          <div className="grid md:grid-cols-2 gap-6">
          {merged.map((a, index) => (
            <Link
              key={a.key}
              to={a.path}
              className={`group block overflow-hidden bg-[var(--surface)] border border-[var(--border-light)] rounded-2xl hover:border-[var(--line-strong)] transition-colors ${index === 0 ? 'md:col-span-2 md:grid md:grid-cols-[1.05fr_1fr]' : ''}`}
            >
              <div className="aspect-[16/9] md:aspect-auto md:min-h-52 bg-[var(--section-tint)] relative overflow-hidden">
                <ArticleVisual article={a} />
              </div>
              <div className="p-6 md:p-8">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[color:var(--text-secondary)] mb-3">
                {a.dateDisplay && <time dateTime={a.dateISO}>{a.dateDisplay}</time>}
                {a.dateDisplay && a.byline && <span aria-hidden="true">&middot;</span>}
                {a.byline && <span>{a.byline}</span>}
                {a.meta && <span aria-hidden="true">&middot;</span>}
                {a.meta && <span>{a.meta}</span>}
              </div>
              <h2 className="text-xl font-heading font-semibold leading-7 text-[color:var(--ink)] mb-2">{a.title}</h2>
              <p className="text-sm text-[color:var(--text-secondary)] leading-5 line-clamp-3">{a.excerpt}</p>
              {a.tags?.length > 0 && (
                <p className="mt-4 text-xs text-[color:var(--text-secondary)]">
                  Topics: {a.tags.slice(0, 2).join(', ')}
                </p>
              )}
              <span className="inline-block mt-5 text-sm text-[color:var(--accent)] font-semibold">Read it →</span>
              </div>
            </Link>
          ))}
          </div>

          <div className="mt-8 text-center" aria-live="polite">
            {opinlyStatus === 'loading' && (
              <p className="text-sm text-[color:var(--text-secondary)]">Loading the latest articles…</p>
            )}
            {opinlyStatus === 'error' && (
              <div role="alert">
                <p className="text-sm text-[color:var(--text-secondary)]">Some recent articles could not be loaded.</p>
                <button type="button" onClick={() => loadOpinlyPage(opinlyCursor)} className="mt-3 text-sm font-semibold text-[color:var(--accent)] hover:underline">
                  Try again
                </button>
              </div>
            )}
            {opinlyStatus === 'ready' && opinlyHasMore && (
              <button type="button" onClick={() => loadOpinlyPage(opinlyCursor)} className="min-h-11 rounded-full border border-[var(--line-strong)] px-6 py-3 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] hover:bg-[var(--bg-alt)]">
                Load more articles
              </button>
            )}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-6 md:px-12 py-14 bg-[var(--bg-alt)]">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--ink)] mb-4">
              What deserves your next Sprint?
          </h2>
          <p className="text-base leading-6 text-[color:var(--text-secondary)] mb-8">
            A live room gives you quiet company, one shared timer, and a clear finish.
          </p>
          <button onClick={() => navigate('/auth?mode=signup')} className="min-h-11 bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] rounded-full px-10 py-3 text-base font-medium transition-colors">
            Start your free trial
          </button>
          <p className="mt-4 text-sm text-[color:var(--text-secondary)]">No card required. $29/month for Pro after your trial.</p>
        </div>
      </section>

      <UltradiaFooter />
    </div>
  );
}
