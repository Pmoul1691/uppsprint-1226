import { useEffect, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import MetaDescription from '../MetaDescription';
import JsonLd from '../JsonLd';
import UltradiaNav from '../ultradia/UltradiaNav';
import UltradiaFooter from '../ultradia/UltradiaFooter';
import { articleBySlug } from '../../data/articles';
import { normalizeAuthor, normalizeTags } from './blogMeta';
import { BrandText } from '../Logo';
import { OpinlyContent } from '@opinly/react';
import { buildBlogPostingJsonLd, buildMetadata } from '@opinly/shared';
import { OPINLY_CONFIG, opinly, opinlyImageUrl } from '../../lib/opinly';
import OpinlyContentBoundary from './OpinlyContentBoundary';

const SITE = 'https://upsprint.io';
const OG_IMAGE = 'https://upsprint.io/og-image.png';

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function slugifyHeading(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function BlogCTA({ navigate }) {
  return (
    <section className="px-6 md:px-12 py-14">
      <div className="max-w-2xl mx-auto text-center">
        <h2 className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--ink)] mb-4">
          Put it into practice with a community.
        </h2>
        <p className="text-base leading-6 text-[color:var(--text-secondary)] mb-8">
          <BrandText>UpSprint.io</BrandText> turns the Ultradian Method© into a daily habit with live coworking rooms and real accountability. Free to start.
        </p>
        <button onClick={() => navigate('/auth?mode=signup')} className="min-h-11 bg-[var(--app-action)] text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)] rounded-full px-10 py-3 text-base font-medium transition-colors">
          Start your free trial
        </button>
        <p className="mt-4 text-sm text-[color:var(--text-secondary)]">No card required. $29/month for Pro after your trial.</p>
      </div>
    </section>
  );
}

/** Designed source-citation block. Replaces raw URLs in article prose. */
function SourceBlock({ sources }) {
  if (!sources?.length) return null;
  return (
    <div className="mt-10 border border-[var(--border-light)] bg-[var(--bg-alt)] rounded-2xl p-5" data-testid="article-sources">
      {sources.map((s, i) => (
        <p key={i} className={`text-sm text-[color:var(--text-secondary)] ${i > 0 ? 'mt-2' : ''}`}>
          <span className="text-sm font-medium text-[color:var(--text-secondary)] mr-2">Source</span>
          {s.domain}
          <span aria-hidden="true"> · </span>
          <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="text-[color:var(--accent)] hover:underline break-all">
            {s.label && s.label !== 'Read the full piece' ? s.label : s.url}
          </a>
        </p>
      ))}
    </div>
  );
}

/**
 * Renders a curated pillar article from src/data/articles, answer-first copy,
 * sourced key stats, a visible FAQ, and BlogPosting + BreadcrumbList + FAQPage
 * JSON-LD for rich results and AI answer engines.
 */
function StaticArticle({ article, navigate }) {
  const url = SITE + article.path;

  const blogPostingSchema = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: article.title,
    description: article.metaDescription,
    datePublished: article.dateISO,
    dateModified: article.dateISO,
    author: { '@type': 'Person', name: article.author },
    publisher: {
      '@type': 'Organization',
      name: 'UpSprint.io',
      logo: { '@type': 'ImageObject', url: OG_IMAGE },
    },
    image: OG_IMAGE,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE + '/blog' },
      { '@type': 'ListItem', position: 3, name: article.title, item: url },
    ],
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: article.faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  return (
    <div className="theme-warm public-page min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]">
      <JsonLd data={blogPostingSchema} />
      <JsonLd data={breadcrumbSchema} />
      <JsonLd data={faqSchema} />
      <MetaDescription title={article.metaTitle} description={article.metaDescription} url={article.path} noSuffix />

      <UltradiaNav />

      {/* Header */}
      <article className="pt-12 md:pt-20 pb-16 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <div>
            <Link to="/blog" className="text-sm text-[color:var(--accent)] hover:underline">&larr; All articles</Link>
            <h1 className="mt-4 font-heading text-[28px] font-semibold leading-[34px] sm:text-[40px] sm:leading-[44px] tracking-[-0.02em] text-[color:var(--ink)]">
              <BrandText>{article.title}</BrandText>
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[color:var(--text-secondary)]">
              <span>{normalizeAuthor(article.author)}</span>
              <span aria-hidden="true">&middot;</span>
              <time dateTime={article.dateISO}>{article.dateDisplay}</time>
              <span aria-hidden="true">&middot;</span>
              <span>{article.readingTime}</span>
            </div>
          </div>

          {/* Answer-first block, labeled so it reads as a designed element,
              not a duplicate of the opener. */}
          <div className="mt-8 bg-[var(--bg-alt)] border border-[var(--border-light)] rounded-2xl p-6">
            <p className="text-sm font-medium text-[color:var(--text-secondary)] mb-2">The short answer</p>
            <p className="text-base leading-6 text-[color:var(--ink)]"><BrandText>{article.answer}</BrandText></p>
          </div>

          {/* Key stats */}
          {article.keyStats?.length > 0 && (
            <div className="mt-8 grid sm:grid-cols-2 gap-4">
              {article.keyStats.map((s, i) => (
                <div key={i} className="border border-[var(--border-light)] bg-[var(--surface)] rounded-2xl p-5">
                  <div className="font-heading text-[28px] font-semibold leading-[34px] text-[color:var(--ink)]">{s.value}</div>
                  <p className="mt-1 text-sm text-[color:var(--ink)] leading-snug">{s.label}</p>
                  <p className="mt-2 text-xs text-[color:var(--text-secondary)]">Source: {s.source}</p>
                </div>
              ))}
            </div>
          )}

          {/* On this page (table of contents) */}
          {article.sections.length >= 3 && (
            <nav aria-label="On this page" className="mt-10 border border-[var(--border-light)] bg-[var(--surface)] rounded-2xl p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--text-secondary)] mb-3">On this page</p>
              <ul className="space-y-2">
                {article.sections.map((sec, i) => (
                  <li key={i}>
                    <a href={`#${slugifyHeading(sec.heading)}`} className="text-sm text-[color:var(--accent)] hover:underline">{sec.heading}</a>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          {/* Body */}
          <div className="mt-10 space-y-10">
            {article.sections.map((sec, i) => (
              <section key={i} id={slugifyHeading(sec.heading)} className="scroll-mt-24">
                <h2 className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--ink)] mb-4">{sec.heading}</h2>
                {sec.paragraphs?.map((p, j) => (
                  <p key={j} className="text-[color:var(--text-secondary)] leading-relaxed mb-4">{p}</p>
                ))}
                {sec.list?.length > 0 && (
                  <ul className="space-y-3 mt-2">
                    {sec.list.map((li, k) => (
                      <li key={k} className="flex gap-3 text-[color:var(--text-secondary)] leading-relaxed">
                        <Check size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-[color:var(--text-secondary)]" aria-hidden="true" />
                        <span>{li}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          {/* Key takeaways */}
          {article.keyTakeaways?.length > 0 && (
            <section aria-labelledby="key-takeaways" className="mt-12 bg-[var(--bg-alt)] border border-[var(--border-light)] rounded-2xl p-6">
              <h2 id="key-takeaways" className="font-heading text-xl font-semibold leading-7 text-[color:var(--ink)] mb-4">Key takeaways</h2>
              <ul className="space-y-3">
                {article.keyTakeaways.map((t, i) => (
                  <li key={i} className="flex gap-3 text-[color:var(--ink)] leading-relaxed">
                    <Check size={16} strokeWidth={1.5} className="mt-1 flex-shrink-0 text-[color:var(--text-secondary)]" aria-hidden="true" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </article>

      {/* FAQ */}
      <section className="px-6 md:px-12 py-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          <h2 className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--ink)] mb-8">Frequently asked questions</h2>
          <div className="space-y-6">
            {article.faqs.map((f, i) => (
              <div key={i} className="bg-[var(--surface)] border border-[var(--border-light)] rounded-xl p-6">
                <h3 className="text-base font-semibold text-[color:var(--ink)] mb-2"><BrandText>{f.q}</BrandText></h3>
                <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed"><BrandText>{f.a}</BrandText></p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Related reading, internal links that cluster the topic */}
      {article.related?.length > 0 && (
        <section className="px-6 md:px-12 py-12">
          <div className="max-w-3xl mx-auto">
            <h2 className="font-heading text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-[color:var(--ink)] mb-6">Related reading</h2>
            <ul className="space-y-3">
              {article.related.map((r, i) => (
                <li key={i} className="flex gap-3 leading-relaxed">
                  <ArrowRight size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-[color:var(--text-secondary)]" aria-hidden="true" />
                  <Link to={r.to} className="text-[color:var(--accent)] hover:underline font-medium">{r.label}</Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <BlogCTA navigate={navigate} />
      <UltradiaFooter />
    </div>
  );
}

/**
 * Renders a dynamic blog post fetched from the DB (GET /api/posts/by-slug/:slug).
 * The markdown body arrives pre-rendered as `body_html` from the backend (raw-URL
 * citation lines already extracted into `sources`) and is styled by the scoped
 * `.blog-prose` rules in index.css. Emits BlogPosting + BreadcrumbList JSON-LD
 * (the server also injects these for non-JS crawlers).
 */
function DynamicArticle({ post, navigate }) {
  const url = `${SITE}/blog/${post.slug}`;
  const image = post.thumbnail_url || OG_IMAGE;
  const description = post.excerpt || post.title;
  const dateDisplay = formatDate(post.published_at);
  const tags = normalizeTags(post.tags);
  const byline = normalizeAuthor(post.author_name);

  const blogPostingSchema = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description,
    datePublished: post.published_at,
    dateModified: post.updated_at || post.published_at,
    author: { '@type': 'Person', name: byline },
    publisher: {
      '@type': 'Organization',
      name: 'UpSprint.io',
      logo: { '@type': 'ImageObject', url: 'https://upsprint.io/upsprint-logo-red-dots.svg' },
    },
    image,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  };

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE + '/blog' },
      { '@type': 'ListItem', position: 3, name: post.title, item: url },
    ],
  };

  return (
    <div className="theme-warm public-page min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]">
      <JsonLd data={blogPostingSchema} />
      <JsonLd data={breadcrumbSchema} />
      <MetaDescription title={post.title} description={description} url={`/blog/${post.slug}`} />

      <UltradiaNav />

      <article className="pt-12 md:pt-20 pb-16 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <div>
            <Link to="/blog" className="text-sm text-[color:var(--accent)] hover:underline">&larr; All articles</Link>
            <h1 className="mt-4 font-heading text-[28px] font-semibold leading-[34px] sm:text-[40px] sm:leading-[44px] tracking-[-0.02em] text-[color:var(--ink)]">
              {post.title}
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[color:var(--text-secondary)]">
              <span>{byline}</span>
              {dateDisplay && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <time dateTime={post.published_at}>{dateDisplay}</time>
                </>
              )}
            </div>
            {tags.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {tags.map((t) => (
                  <span key={t} className="text-sm leading-5 px-3 py-1 rounded-full bg-[var(--bg-alt)] text-[color:var(--text-secondary)] font-medium">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>

          {image && image !== OG_IMAGE && (
            <img
              src={image}
              alt={post.title}
              className="mt-8 w-full rounded-2xl border border-[var(--border-light)]"
              loading="lazy"
            />
          )}

          {post.body_html && (
            <div
              className="blog-prose mt-10"
              dangerouslySetInnerHTML={{ __html: post.body_html }}
            />
          )}

          <SourceBlock sources={post.sources} />
        </div>
      </article>

      <BlogCTA navigate={navigate} />
      <UltradiaFooter />
    </div>
  );
}

function OpinlyArticle({ post, navigate }) {
  const meta = buildMetadata({ type: 'post', data: post }, OPINLY_CONFIG);
  const blogPostingSchema = buildBlogPostingJsonLd(post, OPINLY_CONFIG);
  const image = opinlyImageUrl(post.titleFile?.fileKey);
  const description = meta.description || post.metaDescription || post.description || post.title;
  const dateDisplay = formatDate(post.firstPublishedAt);
  const tags = normalizeTags((post.tags || []).map((tag) => tag.name));

  return (
    <div className="theme-warm public-page min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]">
      <JsonLd data={blogPostingSchema} />
      <MetaDescription
        title={meta.title}
        description={description}
        url={`/blog/${post.slug}`}
        canonicalUrl={meta.canonicalUrl}
        image={meta.ogImage || image}
        ogType={meta.ogType || 'article'}
        publishedTime={meta.publishedTime || post.firstPublishedAt}
        modifiedTime={meta.modifiedTime || post.modifiedAt}
        noSuffix
      />

      <UltradiaNav />
      <article className="pt-12 md:pt-20 pb-16 px-6 md:px-12">
        <div className="max-w-3xl mx-auto">
          <div>
            <Link to="/blog" className="text-sm text-[color:var(--accent)] hover:underline">&larr; All articles</Link>
            <h1 className="mt-4 font-heading text-[28px] font-semibold leading-[34px] sm:text-[40px] sm:leading-[44px] tracking-[-0.02em] text-[color:var(--ink)]">
              {post.title}
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[color:var(--text-secondary)]">
              {post.author?.name && <span>{normalizeAuthor(post.author.name)}</span>}
              {post.author?.name && dateDisplay && <span aria-hidden="true">&middot;</span>}
              {dateDisplay && <time dateTime={post.firstPublishedAt}>{dateDisplay}</time>}
            </div>
            {tags.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {tags.map((tag) => (
                  <span key={tag} className="text-sm leading-5 px-3 py-1 rounded-full bg-[var(--bg-alt)] text-[color:var(--text-secondary)] font-medium">{tag}</span>
                ))}
              </div>
            )}
          </div>

          {image && (
            <img
              src={image}
              alt={post.titleFile?.altText || ''}
              title={post.titleFile?.title || undefined}
              className="mt-8 w-full rounded-2xl border border-[var(--border-light)]"
            />
          )}

          <OpinlyContentBoundary>
            <div className="blog-prose mt-10">
              <OpinlyContent
                content={post.content}
                config={OPINLY_CONFIG}
                classNames={{
                  paragraph: 'mb-5',
                  heading: 'scroll-mt-24',
                  image: 'w-full h-auto rounded-2xl border border-[var(--border-light)]',
                  link: 'text-[color:var(--accent)] underline underline-offset-2',
                  blockquote: 'border-l-4 border-[var(--accent)] bg-[var(--bg-alt)]',
                  table: 'w-full',
                }}
              />
            </div>
          </OpinlyContentBoundary>
        </div>
      </article>

      <BlogCTA navigate={navigate} />
      <UltradiaFooter />
    </div>
  );
}

function ArticleStateShell({ children }) {
  return (
    <div className="theme-warm public-page min-h-[100dvh] bg-[var(--canvas)] text-[var(--ink)]">
      <UltradiaNav />
      <div className="pt-32 pb-20 px-6 md:px-12">
        <div className="max-w-3xl mx-auto text-center">{children}</div>
      </div>
      <UltradiaFooter />
    </div>
  );
}

/**
 * Article router: a curated pillar slug renders the static layout; anything else
 * is treated as a dynamic DB post and fetched from the API. Hooks run before any
 * early return, and the network fetch is guarded so prerender/SSR stays safe.
 */
export default function ArticleLayout({ slug: slugProp }) {
  const navigate = useNavigate();
  const params = useParams();
  const slug = slugProp || params.slug;
  const staticArticle = articleBySlug[slug];

  const [post, setPost] = useState(null);
  const [status, setStatus] = useState(staticArticle ? 'static' : 'loading');

  useEffect(() => {
    if (status !== 'notfound') return undefined;
    let el = document.querySelector('meta[name="robots"]');
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute('name', 'robots');
      document.head.appendChild(el);
    }
    const prev = el.getAttribute('content') || '';
    el.setAttribute('content', 'noindex, nofollow');
    return () => {
      el.setAttribute('content', prev);
    };
  }, [status]);

  useEffect(() => {
    if (staticArticle || typeof window === 'undefined' || !slug) return undefined;
    let active = true;
    setStatus('loading');

    const loadPost = async () => {
      try {
        const response = await fetch(`/api/posts/by-slug/${encodeURIComponent(slug)}`);
        const data = response.ok ? await response.json() : null;
        if (!active) return;
        if (data) {
          setPost(data);
          setStatus('found');
          return;
        }

        if (opinly) {
          const opinlyPost = await opinly.post(slug);
          if (!active) return;
          if (opinlyPost) {
            setPost(opinlyPost);
            setStatus('opinly');
            return;
          }
        }
        setStatus('notfound');
      } catch {
        if (active) setStatus('error');
      }
    };

    loadPost();
    return () => {
      active = false;
    };
  }, [slug, staticArticle]);

  if (staticArticle) {
    return <StaticArticle article={staticArticle} navigate={navigate} />;
  }

  if (status === 'found' && post) {
    return <DynamicArticle post={post} navigate={navigate} />;
  }

  if (status === 'opinly' && post) {
    return <OpinlyArticle post={post} navigate={navigate} />;
  }

  if (status === 'error') {
    return (
      <ArticleStateShell>
        <h1 className="font-heading text-[28px] font-semibold leading-[34px] text-[color:var(--ink)] mb-4">This article is temporarily unavailable</h1>
        <p role="alert" className="text-[color:var(--text-secondary)] mb-8">Please try again in a moment.</p>
          <button type="button" onClick={() => window.location.reload()} className="min-h-11 rounded-full bg-[var(--app-action)] px-6 py-2.5 font-medium text-[var(--app-on-action)]">
          Try again
        </button>
      </ArticleStateShell>
    );
  }

  if (status === 'notfound') {
    return (
      <ArticleStateShell>
        <h1 className="font-heading text-[28px] font-semibold leading-[34px] text-[color:var(--ink)] mb-4">Article not found</h1>
        <p className="text-[color:var(--text-secondary)] mb-8">This article may have been moved or unpublished.</p>
        <Link to="/blog" className="text-[color:var(--accent)] font-medium hover:underline">&larr; Back to the blog</Link>
      </ArticleStateShell>
    );
  }

  return (
    <ArticleStateShell>
      <div className="space-y-5 text-left" role="status">
        <p className="text-sm text-[var(--ink-2)]">Loading article…</p>
        <div aria-hidden="true" className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
          <div className="h-8 w-4/5 rounded-md bg-[var(--paper)]" />
          <div className="h-4 w-2/5 rounded-md bg-[var(--paper)]" />
          <div className="mt-8 h-4 w-full rounded-md bg-[var(--paper)]" />
          <div className="h-4 w-[92%] rounded-md bg-[var(--paper)]" />
          <div className="h-4 w-3/4 rounded-md bg-[var(--paper)]" />
        </div>
      </div>
    </ArticleStateShell>
  );
}
