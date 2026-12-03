import { motion } from 'framer-motion';
import { useNavigate, Link } from 'react-router-dom';
import MetaDescription from './MetaDescription';
import JsonLd from './JsonLd';
import { BrandText, BrandWord, LogoMark } from './Logo';
import { comparisons } from '../data/comparisons';
import AeoFooterLinks from './ultradia/AeoFooterLinks';

const SITE = 'https://upsprint.io';

const BASE_RELATED = [
  { to: '/method', label: 'The Ultradian Method©' },
  { to: '/science', label: 'The Science' },
  { to: '/ultradian-rhythm-productivity', label: 'Ultradian Rhythm Productivity' },
];

/**
 * Data-driven marketing comparison page (e.g. /ultradia-vs-focusmate). Renders
 * an answer-first definition, a side-by-side comparison table, a "which should
 * you choose" verdict, a visible FAQ, and per-route BreadcrumbList + FAQPage
 * JSON-LD. Same brand chrome as the other landing pages; rendered anonymously
 * by the prerendered island and as a CRA route in dev.
 */
export default function ComparisonPage({ slug }) {
  const navigate = useNavigate();
  const data = comparisons[slug];
  if (!data) return null;

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: data.h1, item: SITE + data.path },
    ],
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: data.faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  return (
    <div className="theme-warm min-h-screen bg-[var(--bg-primary)] text-[color:var(--text-primary)]">
      <JsonLd data={breadcrumbSchema} />
      <JsonLd data={faqSchema} />
      <MetaDescription title={data.metaTitle} description={data.metaDescription} url={data.path} noSuffix />

      {/* Nav */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-white/90 backdrop-blur-lg border-b border-[var(--border-light)]">
        <div className="max-w-6xl mx-auto px-6 md:px-12 flex items-center justify-between h-16">
          <Link to="/" className="flex items-center gap-2">
            <LogoMark className="w-8 h-8 text-base" />
            <span className="text-lg font-heading font-semibold text-[color:var(--text-primary)]"><BrandWord>UpSprint.io</BrandWord></span>
          </Link>
          <div className="hidden md:flex items-center gap-8">
            <Link to="/method" className="text-sm text-[color:var(--text-secondary)] hover:text-[color:var(--text-primary)] transition-colors">The Method</Link>
            <Link to="/science" className="text-sm text-[color:var(--text-secondary)] hover:text-[color:var(--text-primary)] transition-colors">The Science</Link>
            <Link to="/pricing" className="text-sm text-[color:var(--text-secondary)] hover:text-[color:var(--text-primary)] transition-colors">Pricing</Link>
          </div>
          <button onClick={() => navigate('/auth?mode=signup')} className="bg-[var(--accent)] text-[color:var(--action-text)] hover:bg-[var(--accent-hover)] rounded-full px-5 py-2 text-sm font-medium transition-all" data-testid="comparison-nav-start-free">
          Start free
          </button>
        </div>
      </nav>

      {/* Hero + answer-first block */}
      <section className="pt-20 pb-12 md:pt-40 px-6 md:px-12">
        <div className="max-w-3xl mx-auto text-center">
          <motion.div initial={data.answerFirst ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <p className="text-[11px] uppercase tracking-[0.25em] text-[color:var(--app-action)] font-semibold mb-4">{data.eyebrow}</p>
            <h1 className="text-4xl md:text-5xl font-display font-normal text-[color:var(--text-primary)] leading-tight tracking-tight mb-6">
              <BrandText>{data.h1}</BrandText>
            </h1>
            {data.answerFirst && <p className="text-base text-left text-[color:var(--text-primary)] leading-relaxed rounded-2xl border border-[var(--border-light)] bg-[var(--bg-alt)] p-6 mb-6"><BrandText>{data.answer}</BrandText></p>}
            <p className="text-lg text-[color:var(--text-secondary)] max-w-2xl mx-auto"><BrandText>{data.subtitle}</BrandText></p>
            {!data.answerFirst && <p className="mt-4 text-sm text-[color:var(--text-secondary)]">Try UpSprint free for 7 days, including coworking Rooms. No card required. Subscribe to continue.</p>}
          </motion.div>
        </div>
        {!data.answerFirst && <div className="max-w-3xl mx-auto mt-10">
          <div className="bg-[var(--bg-alt)] border border-[var(--border-light)] rounded-2xl p-6">
            <p className="text-base text-[color:var(--text-primary)] leading-relaxed"><BrandText>{data.answer}</BrandText></p>
          </div>
        </div>}
      </section>

      {/* Comparison table */}
      <section className="px-6 md:px-12 pb-4">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] tracking-tight mb-6 text-center">
            <BrandText>{data.colA}</BrandText> vs <BrandText>{data.colB}</BrandText>{data.colC && <> and <BrandText>{data.colC}</BrandText></>} at a glance
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-light)]">
            <table className={`w-full text-left border-collapse ${data.colC ? 'min-w-[800px]' : 'min-w-[640px]'}`}>
              <thead>
                <tr className="bg-[var(--bg-alt)]">
                  <th className="p-4 text-sm font-semibold text-[color:var(--text-secondary)] w-1/4">Feature</th>
                  <th className="p-4 text-sm font-semibold text-[color:var(--app-action)]"><BrandText>{data.colA}</BrandText></th>
                  <th className="p-4 text-sm font-semibold text-[color:var(--text-primary)]"><BrandText>{data.colB}</BrandText></th>
                  {data.colC && <th className="p-4 text-sm font-semibold text-[color:var(--text-primary)]"><BrandText>{data.colC}</BrandText></th>}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={i} className="border-t border-[var(--border-light)]">
                    <th scope="row" className="p-4 text-sm font-medium text-[color:var(--text-primary)] align-top text-left"><BrandText>{r.label}</BrandText></th>
                    <td className="p-4 text-sm text-[color:var(--text-primary)] align-top bg-amber/[0.03]"><BrandText>{r.a}</BrandText></td>
                    <td className="p-4 text-sm text-[color:var(--text-secondary)] align-top"><BrandText>{r.b}</BrandText></td>
                    {data.colC && <td className="p-4 text-sm text-[color:var(--text-secondary)] align-top"><BrandText>{r.c}</BrandText></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {data.shortSection && <section className="px-6 md:px-12 pt-12">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal mb-6 tracking-tight">{data.shortSection.heading}</h2>
          <p className="text-base text-[color:var(--text-secondary)] leading-relaxed">{data.shortSection.body}</p>
        </div>
      </section>}

      {/* Verdict */}
      <section className="px-6 md:px-12 py-16">
        <div className={`max-w-4xl mx-auto grid ${data.colC ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-6`}>
          {[data.verdict.a, data.verdict.b, ...(data.verdict.c ? [data.verdict.c] : [])].map((v, i) => (
            <div key={i} className={`rounded-2xl p-6 border ${i === 0 ? 'border-[var(--app-action)] bg-amber/[0.04]' : 'border-[var(--border-light)] bg-white'}`}>
              <h3 className={`text-lg font-semibold mb-4 ${i === 0 ? 'text-[color:var(--app-action)]' : 'text-[color:var(--text-primary)]'}`}><BrandText>{v.title}</BrandText></h3>
              <ul className="space-y-3">
                {v.points.map((p, j) => (
                  <li key={j} className="flex gap-3 text-sm text-[color:var(--text-secondary)] leading-relaxed">
                    <span className={`mt-1 flex-shrink-0 ${i === 0 ? 'text-[color:var(--app-action)]' : 'text-[color:var(--status-success)]'}`}>&#10003;</span>
                    <span><BrandText>{p}</BrandText></span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="px-6 md:px-12 py-12 bg-[var(--bg-alt)]">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-display font-normal text-[color:var(--text-primary)] tracking-tight mb-8 text-center">
            Frequently asked questions
          </h2>
          <div className="space-y-6">
            {data.faqs.map((f, i) => (
              <div key={i} className="bg-white border border-[var(--border-light)] rounded-xl p-6">
                <h3 className="text-base font-semibold text-[color:var(--text-primary)] mb-2"><BrandText>{f.q}</BrandText></h3>
                <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed"><BrandText>{f.a}</BrandText></p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="px-6 md:px-12 py-14">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-3xl font-display font-normal text-[color:var(--text-primary)] tracking-tight mb-4">
            Interested in coworking Rooms?
          </h2>
          <p className="text-lg text-[color:var(--text-secondary)] mb-8">
            Drop into a live coworking room, pick the one task that matters, and finish it on the 90-minute rhythm, alongside people doing the same.
          </p>
           <button onClick={() => navigate('/auth?mode=signup')} className="bg-[var(--accent)] text-[color:var(--action-text)] hover:bg-[var(--accent-hover)] rounded-full px-10 py-4 text-lg font-medium transition-all shadow-lg shadow-[var(--app-action)] hover:-translate-y-0.5" data-testid="comparison-start-free">
           Start free
          </button>
          <p className="mt-4 text-sm text-[color:var(--text-secondary)]">Try UpSprint free for 7 days, including coworking Rooms. No card required. Subscribe to continue.</p>
        </div>
      </section>

      {/* Related */}
      <section className="px-6 md:px-12 pb-16">
        <div className="max-w-4xl mx-auto">
          <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--text-secondary)] mb-4 text-center">Keep reading</p>
          <div className="flex flex-wrap justify-center gap-3">
            {[...(data.related || []), ...BASE_RELATED].map((r) => (
              <Link key={r.to} to={r.to} className="text-sm text-[color:var(--app-action)] hover:underline border border-[var(--border-light)] rounded-full px-4 py-2">
                {r.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-10 px-6 md:px-12 border-t border-[var(--border-light)] bg-white">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <BrandWord className="font-heading font-medium text-sm" />
          <div className="flex items-center gap-6 text-xs text-neutral-500">
            <Link to="/" className="hover:text-neutral-900">Home</Link>
            <Link to="/method" className="hover:text-neutral-900">Method</Link>
            <Link to="/science" className="hover:text-neutral-900">Science</Link>
            <Link to="/pricing" className="hover:text-neutral-900">Pricing</Link>
            <Link to="/privacy" className="hover:text-neutral-900">Privacy</Link>
          </div>
          <p className="text-xs text-neutral-400">2026 <BrandWord /></p>
        </div>
        <div className="max-w-6xl mx-auto"><AeoFooterLinks /></div>
      </footer>
    </div>
  );
}
