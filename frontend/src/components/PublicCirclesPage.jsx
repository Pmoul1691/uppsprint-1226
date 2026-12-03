import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import MetaDescription from './MetaDescription';
import JsonLd from './JsonLd';
import { Search, Users, MapPin, Building2, ArrowRight, Lock, Check, Clock } from 'lucide-react';
import { setJoinIntent } from '../utils/joinIntent';
import { BrandWord, LogoMark } from './Logo';

const API_URL = process.env.REACT_APP_BACKEND_URL;

// Common company/work-type tags we surface as filter pills (matches against circle name).
// Each tag has aliases so variations match the circle name.
const BROKERAGE_TAGS = [
  { label: 'Startups', aliases: ['startup', 'startups'] },
  { label: 'Freelance', aliases: ['freelance', 'freelancer', 'solo'] },
  { label: 'Agencies', aliases: ['agency', 'agencies'] },
  { label: 'Remote', aliases: ['remote', 'distributed'] },
  { label: 'Students', aliases: ['student', 'students', 'grad'] },
  { label: 'Writers', aliases: ['writer', 'writers', 'authors'] },
];

// City tags we look for (front of circle name typically)
const CITY_TAGS = ['Phoenix', 'Charlotte', 'Nashville', 'Austin', 'Denver', 'Tampa'];


// Inline navigation (keeps page self-contained, mirrors HomePage nav style)
const Navigation = ({ onAuthClick }) => {
  const [isScrolled, setIsScrolled] = useState(false);
  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);
  return (
    <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${isScrolled ? 'bg-white/90 backdrop-blur-lg shadow-sm' : 'bg-transparent'}`}>
      <div className="max-w-7xl mx-auto px-6 md:px-12 flex items-center justify-between h-16">
        <a href="/" className="flex items-center gap-2">
          <LogoMark className="w-7 h-7 text-sm" />
          <BrandWord className="text-lg font-heading font-semibold" />
        </a>
        <div className="hidden md:flex items-center gap-6 text-sm">
          <a href="/why-ultradia" className="text-neutral-600 hover:text-neutral-900">The Method</a>
          <a href="/features" className="text-neutral-600 hover:text-neutral-900">Features</a>
          <a href="/circles" className="text-[color:var(--text-primary)] font-semibold">Circles</a>
          <a href="/blog" className="text-neutral-600 hover:text-neutral-900">Blog</a>
          <a href="/about" className="text-neutral-600 hover:text-neutral-900">About</a>
        </div>
        <button
          onClick={onAuthClick}
          className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-5 py-2 text-sm font-medium transition-all"
          data-testid="public-circles-nav-cta"
        >
          Start your free trial
        </button>
      </div>
    </nav>
  );
};


const InitialAvatar = ({ letter, idx }) => (
  <div
    className="w-7 h-7 rounded-full bg-gradient-to-br from-[var(--accent)] to-[var(--accent-hover)] flex items-center justify-center text-white text-[11px] font-semibold border-2 border-white"
    style={{ marginLeft: idx === 0 ? 0 : -6 }}
  >
    {letter}
  </div>
);


const CircleCard = ({ circle, onJoin, onOpen }) => {
  const fillPct = Math.min(100, Math.round((circle.member_count / circle.max_members) * 100));
  const isAlmostFull = fillPct >= 80;
  const status = circle.user_status || 'anonymous';

  // Per-status badge in top-right of card (visible to logged-in users)
  let statusBadge = null;
  if (status === 'member') {
    statusBadge = (
      <span className="text-[10px] uppercase tracking-wider text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full font-medium flex-shrink-0 mt-1 flex items-center gap-1">
        <Check className="w-3 h-3" /> Member
      </span>
    );
  } else if (status === 'pending') {
    statusBadge = (
      <span className="text-[10px] uppercase tracking-wider text-[color:var(--app-action)] bg-[#ffffff] border border-[var(--border-light)] px-2 py-0.5 rounded-full font-medium flex-shrink-0 mt-1 flex items-center gap-1">
        <Clock className="w-3 h-3" /> Pending
      </span>
    );
  } else if (isAlmostFull) {
    statusBadge = (
      <span className="text-[10px] uppercase tracking-wider text-[color:var(--status-error)] bg-[var(--g-red-tile)] border border-[var(--g-red-tile)] px-2 py-0.5 rounded-full font-medium flex-shrink-0 mt-1">
        Almost full
      </span>
    );
  }

  // Pick the right CTA per status
  let ctaButton;
  if (status === 'member') {
    ctaButton = (
      <button
        onClick={() => onOpen(circle)}
        className="mt-auto w-full bg-[var(--text-primary)] text-white hover:bg-[var(--text-primary)] rounded-full px-4 py-2.5 text-sm font-semibold transition-all flex items-center justify-center gap-2"
        data-testid={`public-circle-open-btn-${circle.circle_id}`}
      >
        Open Circle
        <ArrowRight className="w-4 h-4" />
      </button>
    );
  } else if (status === 'pending') {
    ctaButton = (
      <button
        disabled
        className="mt-auto w-full bg-[#ffffff] text-[color:var(--app-action)] border border-[var(--border-light)] rounded-full px-4 py-2.5 text-sm font-semibold cursor-not-allowed flex items-center justify-center gap-2"
        data-testid={`public-circle-pending-btn-${circle.circle_id}`}
      >
        <Clock className="w-4 h-4" />
        Pending review
      </button>
    );
  } else {
    ctaButton = (
      <button
        onClick={() => onJoin(circle)}
        disabled={circle.is_full}
        className="mt-auto w-full bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-4 py-2.5 text-sm font-medium transition-all disabled:bg-[var(--border-light)] disabled:text-[color:var(--text-light)] flex items-center justify-center gap-2"
        data-testid={`public-circle-join-btn-${circle.circle_id}`}
      >
        {circle.is_full ? 'Circle full' : (
          <>
            Request to join
            <ArrowRight className="w-4 h-4" />
          </>
        )}
      </button>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.4 }}
      className="bg-white rounded-2xl border border-[var(--border-light)] p-6 hover:shadow-lg hover:border-[var(--app-action)] transition-all flex flex-col"
      data-testid={`public-circle-card-${circle.circle_id}`}
    >
      <div className="flex items-start justify-between mb-3 gap-2">
        <h3 className="font-semibold text-[color:var(--text-primary)] text-lg leading-tight font-heading">{circle.name}</h3>
        {statusBadge}
      </div>
      {circle.description && (
        <p className="text-sm text-[color:var(--text-secondary)] leading-relaxed mb-5 line-clamp-3">
          {circle.description}
        </p>
      )}

      {/* Member visualization */}
      <div className="mb-4">
        <div className="flex items-center justify-between text-xs text-[color:var(--text-secondary)] mb-2">
          <span className="flex items-center gap-1">
            <Users className="w-3.5 h-3.5" />
            {circle.member_count} of {circle.max_members} members
          </span>
          <span>{fillPct}% full</span>
        </div>
        <div className="h-1.5 bg-[var(--ultradia-border-light)] rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[var(--accent)] to-[var(--accent-hover)] rounded-full transition-all"
            style={{ width: `${fillPct}%` }}
          />
        </div>
        {circle.sample_initials && circle.sample_initials.length > 0 && (
          <div className="flex items-center mt-3">
            {circle.sample_initials.slice(0, 6).map((l, i) => (
              <InitialAvatar key={i} letter={l} idx={i} />
            ))}
            {circle.member_count > circle.sample_initials.length && (
              <span className="text-xs text-[color:var(--text-secondary)] ml-2">
                +{circle.member_count - circle.sample_initials.length} more
              </span>
            )}
          </div>
        )}
      </div>

      <div className="text-xs text-[color:var(--text-light)] mb-4">
        Owned by <span className="text-[color:var(--text-primary)] font-medium">{circle.owner_first_name}</span>
        {circle.circle_type === 'private' && (
          <>
            <span className="mx-2">·</span>
            <span className="inline-flex items-center gap-1"><Lock className="w-3 h-3" /> Invite-only</span>
          </>
        )}
      </div>

      {ctaButton}
    </motion.div>
  );
};


const PublicCirclesPage = () => {
  const navigate = useNavigate();
  const [circles, setCircles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [cityFilter, setCityFilter] = useState(null);
  const [brokerageFilter, setBrokerageFilter] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const token = localStorage.getItem('ultradia-token');
        const res = await fetch(`${API_URL}/api/circles/public`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) setCircles(data);
        }
      } catch (_) {}
      finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, []);

  const filteredCircles = useMemo(() => {
    return circles.filter((c) => {
      const nameLower = c.name.toLowerCase();
      if (cityFilter && !nameLower.includes(cityFilter.toLowerCase())) return false;
      if (brokerageFilter) {
        const tag = BROKERAGE_TAGS.find((b) => b.label === brokerageFilter);
        const aliases = tag ? tag.aliases : [brokerageFilter.toLowerCase()];
        if (!aliases.some((a) => nameLower.includes(a))) return false;
      }
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return (
          nameLower.includes(q) ||
          (c.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [circles, searchQuery, cityFilter, brokerageFilter]);

  const handleJoin = async (circle) => {
    const token = localStorage.getItem('ultradia-token');

    // Logged-in fast path: skip /auth entirely. Submit the join request directly
    // and update the card UI to "Pending review" without a full refetch.
    if (token) {
      try {
        const res = await fetch(`${API_URL}/api/circles/${circle.circle_id}/request`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: `Hi! I'd love to join ${circle.name}.`,
          }),
        });

        // Optimistically flip the card to "pending" on 200 OR 409 (already pending/member)
        if (res.ok || res.status === 409) {
          setCircles((prev) =>
            prev.map((c) =>
              c.circle_id === circle.circle_id ? { ...c, user_status: 'pending' } : c
            )
          );
        }

        // Toast feedback (Toaster is mounted at App root)
        const { toast } = await import('sonner');
        if (res.ok) {
          toast.success(`Your request to join ${circle.name} is in.`, {
            description: "Pete personally reviews every Circle request.",
            duration: 6000,
          });
        } else if (res.status === 409) {
          toast.info(`You're already on track for ${circle.name}.`, { duration: 5000 });
        } else if (res.status === 423) {
          toast.message(`${circle.name} just hit cap.`, { duration: 5000 });
        } else if (res.status === 403) {
          toast.message(`You can join Circles once your trial starts.`, { duration: 5000 });
        } else {
          toast.error(`Couldn't queue your request.`, { duration: 4000 });
        }
      } catch (_) {
        const { toast } = await import('sonner');
        toast.error(`Network hiccup. Try again from the Circles tab.`);
      }
      return;
    }

    // Logged-out path: stash intent so post-signup JoinIntentHandler auto-submits.
    setJoinIntent(circle.circle_id, circle.name);
    navigate(`/auth?intent=join&circle=${encodeURIComponent(circle.name)}`);
  };

  const handleOpenCircle = (circle) => {
    // Member is taken into the dashboard with the Circle tab pre-selected.
    navigate(`/app?tab=Circle&circle=${circle.circle_id}`);
  };

  const totalMembers = circles.reduce((sum, c) => sum + (c.member_count || 0), 0);

  // Build SEO structured data. Each Circle is exposed as a Service item
  // inside an ItemList so Google can index them as rich-list entries.
  // Also include an Organization schema for the site root.
  const itemListSchema = useMemo(() => {
    if (!circles || circles.length === 0) return null;
    return {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
       name: 'Accountability Circles · UpSprint.io',
      description: 'Active accountability Circles running 90-minute focus blocks together.',
      numberOfItems: circles.length,
      itemListElement: circles.map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        item: {
          '@type': 'Service',
          serviceType: 'Accountability Circle',
          name: c.name,
          description: c.description || `${c.name}: accountability Circle for people doing focused work.`,
          provider: {
            '@type': 'Organization',
             name: 'UpSprint.io',
            url: 'https://upsprint.io',
          },
          url: `https://upsprint.io/circles`,
          audience: {
            '@type': 'BusinessAudience',
            audienceType: 'Professionals and Teams',
          },
        },
      })),
    };
  }, [circles]);

  const organizationSchema = useMemo(() => ({
    '@context': 'https://schema.org',
    '@type': 'Organization',
     name: 'UpSprint.io',
    url: 'https://upsprint.io',
    logo: 'https://upsprint.io/upsprint-logo-red-dots.svg',
    description: 'Collaborative accountability + transparent execution for people who want to work together. Built around the 90-minute Ultradian rhythm.',
    sameAs: [
      'https://twitter.com/ultradiaio',
      'https://www.linkedin.com/company/ultradia',
    ],
    founder: {
      '@type': 'Person',
      name: 'Peter Moulton',
      jobTitle: 'Founder',
    },
  }), []);

  return (
    <div className="min-h-screen bg-[#ffffff]">
      <MetaDescription
         title="Circles | Public Accountability Groups | UpSprint.io"
         description="Browse and join UpSprint.io circles: small accountability groups working in real time using 90-minute focus sprints."
        url="/circles"
        noSuffix
      />
      <JsonLd id="organization" data={organizationSchema} />
      {itemListSchema && <JsonLd id="circles-itemlist" data={itemListSchema} />}

      <Navigation onAuthClick={() => navigate('/auth')} />

      {/* Hero */}
      <section className="pt-20 pb-16 md:pt-40 md:pb-14 px-6 md:px-12">
        <div className="max-w-5xl mx-auto text-center">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <p className="font-body text-[11px] uppercase tracking-[0.25em] text-[color:var(--app-action)] mb-4">
              The directory · {circles.length} active Circles · {totalMembers}+ members
            </p>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-normal font-display text-[color:var(--text-primary)] tracking-tight leading-[1.05] mb-5">
              Find your Circle of people.<br />
              <span className="text-[color:var(--app-action)]">Then run with them.</span>
            </h1>
            <p className="text-lg md:text-xl text-[color:var(--text-secondary)] max-w-2xl mx-auto leading-relaxed">
              Six 90-minute sprints a day. Visible to peers who actually do the work.
              Filter by city or company and request to join the one that fits.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Filters */}
      <section className="px-6 md:px-12 mb-10">
        <div className="max-w-6xl mx-auto">
          <div className="bg-white border border-[var(--border-light)] rounded-2xl p-5">
            <div className="flex items-center gap-3 mb-4">
              <Search className="w-4 h-4 text-[color:var(--text-light)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by city, work, or what you're working on..."
                className="flex-1 bg-transparent outline-none text-sm text-[color:var(--text-primary)] placeholder-[var(--text-light)]"
                data-testid="public-circles-search-input"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <p className="text-[11px] uppercase tracking-wider text-[color:var(--text-light)] mr-2 flex items-center gap-1">
                <MapPin className="w-3 h-3" /> City
              </p>
              {CITY_TAGS.map((c) => (
                <button
                  key={c}
                  onClick={() => setCityFilter(cityFilter === c ? null : c)}
                  className={`text-xs px-3 py-1 rounded-full border transition-all ${
                    cityFilter === c
                      ? 'bg-[var(--text-primary)] text-white border-[var(--text-primary)]'
                      : 'bg-white text-[color:var(--text-secondary)] border-[var(--border-light)] hover:bg-[var(--bg-alt)]'
                  }`}
                  data-testid={`city-filter-${c}`}
                >
                  {c}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 mt-3">
              <p className="text-[11px] uppercase tracking-wider text-[color:var(--text-light)] mr-2 flex items-center gap-1">
                <Building2 className="w-3 h-3" /> Work
              </p>
              {BROKERAGE_TAGS.map((b) => (
                <button
                  key={b.label}
                  onClick={() => setBrokerageFilter(brokerageFilter === b.label ? null : b.label)}
                  className={`text-xs px-3 py-1 rounded-full border transition-all ${
                    brokerageFilter === b.label
                      ? 'bg-[var(--accent)] text-[color:var(--ink)] border-[var(--app-action)]'
                      : 'bg-white text-[color:var(--text-secondary)] border-[var(--border-light)] hover:bg-[var(--bg-alt)]'
                  }`}
                  data-testid={`brokerage-filter-${b.label}`}
                >
                  {b.label}
                </button>
              ))}
            </div>
            {(cityFilter || brokerageFilter || searchQuery) && (
              <div className="flex items-center justify-between mt-4 pt-3 border-t border-[var(--border-light)]">
                <p className="text-xs text-[color:var(--text-secondary)]">
                  {filteredCircles.length} {filteredCircles.length === 1 ? 'Circle' : 'Circles'} match your filters
                </p>
                <button
                  onClick={() => { setCityFilter(null); setBrokerageFilter(null); setSearchQuery(''); }}
                  className="text-xs text-[color:var(--app-action)] hover:underline"
                  data-testid="public-circles-clear-filters"
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Cards grid */}
      <section className="px-6 md:px-12 pb-16" data-testid="public-circles-grid-section">
        <div className="max-w-6xl mx-auto">
          {loading ? (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="bg-white rounded-2xl border border-[var(--border-light)] p-6 animate-pulse">
                  <div className="h-5 bg-[var(--section-tint)] rounded w-2/3 mb-3" />
                  <div className="h-3 bg-[var(--section-tint)] rounded w-full mb-2" />
                  <div className="h-3 bg-[var(--section-tint)] rounded w-5/6 mb-6" />
                  <div className="h-1.5 bg-[var(--section-tint)] rounded-full mb-3" />
                  <div className="h-9 bg-[var(--section-tint)] rounded-full" />
                </div>
              ))}
            </div>
          ) : filteredCircles.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[var(--border-light)] p-12 text-center">
              <p className="text-lg text-[color:var(--text-primary)] mb-2 font-heading">No Circles match those filters yet.</p>
              <p className="text-sm text-[color:var(--text-secondary)]">
                We're spinning up new ones every week. Start a free trial and we'll match you with a Circle by location and company manually.
              </p>
              <button
                onClick={() => navigate('/auth')}
                className="mt-5 bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-6 py-2.5 text-sm font-medium"
                data-testid="public-circles-empty-cta"
              >
                Start your free trial
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6" data-testid="public-circles-grid">
              {filteredCircles.map((c) => (
                <CircleCard key={c.circle_id} circle={c} onJoin={handleJoin} onOpen={handleOpenCircle} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Bottom social proof CTA */}
      <section className="px-6 md:px-12 pb-16">
        <div className="max-w-4xl mx-auto bg-gradient-to-br from-[#ffffff] to-[var(--bg-alt)] border border-[var(--border-light)] rounded-3xl p-10 md:p-14 text-center">
          <p className="text-[11px] uppercase tracking-[0.25em] text-[color:var(--app-action)] mb-3">Don't see your city or company?</p>
          <h2 className="text-2xl md:text-3xl font-normal font-display text-[color:var(--text-primary)] mb-4 tracking-tight">
            Start a 7-day trial and we'll match you to a Circle within 48 hours.
          </h2>
          <p className="text-base text-[color:var(--text-secondary)] mb-7 max-w-xl mx-auto leading-relaxed">
            Or spin up your own Circle for your team or company. Up to 15 members.
            Pete personally vets every new member.
          </p>
          <button
            onClick={() => navigate('/auth')}
            className="bg-[var(--accent)] text-[color:var(--ink)] hover:bg-[var(--accent-hover)] rounded-full px-8 py-3 text-base font-medium transition-all shadow-md shadow-[var(--app-action)]"
            data-testid="public-circles-bottom-cta"
          >
            Start your free trial
          </button>
        </div>
      </section>
    </div>
  );
};

export default PublicCirclesPage;
