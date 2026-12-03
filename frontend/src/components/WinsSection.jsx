import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

const API_URL = process.env.REACT_APP_BACKEND_URL;

const StarRow = ({ count = 5 }) => (
  <div className="flex gap-1 mb-4" aria-label={`${count} stars`}>
    {Array.from({ length: 5 }).map((_, i) => (
      <svg
        key={i}
        viewBox="0 0 24 24"
        className={`w-4 h-4 ${i < count ? 'fill-app-action text-app-action' : 'fill-theme-border/40 text-theme-border/40'}`}
      >
        <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
      </svg>
    ))}
  </div>
);

const Initial = ({ name }) => {
  const letter = (name || '?').charAt(0).toUpperCase();
  return (
    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-app-action to-app-action-hover flex items-center justify-center text-[var(--app-on-action)] font-semibold text-base">
      {letter}
    </div>
  );
};

const WinsSection = () => {
  const [wins, setWins] = useState([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(`${API_URL}/api/testimonials`);
        if (res.ok) {
          const data = await res.json();
          // Endpoint returns either an array OR { testimonials: [] }
          const list = Array.isArray(data) ? data : (data.testimonials || []);
          if (!cancelled) setWins(list.slice(0, 6));
        }
      } catch (_) {
        // Silent fail. Section will hide if no data.
      } finally {
        if (!cancelled) setLoaded(true);
      }
    };
    load();
    return () => { cancelled = true; };
  }, []);

  // Hide section entirely when no published testimonials. Avoids "We have no fans" vibe.
  if (loaded && wins.length === 0) {
    return null;
  }

  return (
    <section
      className="py-24 md:py-32 px-6 md:px-12 bg-[var(--surface)] border-t border-theme-border/30"
      data-testid="wins-section"
    >
      <div className="max-w-6xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="text-center mb-14"
        >
          <p className="font-body text-[11px] uppercase tracking-[0.25em] text-app-action mb-4">
            Real wins from the Circle
          </p>
          <h2 className="text-3xl md:text-4xl font-normal text-[var(--ink)] tracking-tight font-heading mb-4">
            People who showed up. Got more done.
          </h2>
          <p className="text-base md:text-lg text-[var(--text-secondary)] max-w-2xl mx-auto">
            Not testimonials. Receipts. Here's what happened when these members ran the
            90-minute rhythm with people who held them to it.
          </p>
        </motion.div>

        {!loaded ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="bg-[var(--surface)] rounded-2xl border border-theme-border/40 p-6 animate-pulse">
                <div className="flex gap-1 mb-4">
                  {Array.from({ length: 5 }).map((_, j) => (
                    <div key={j} className="w-4 h-4 bg-theme-border/30 rounded" />
                  ))}
                </div>
                <div className="space-y-2 mb-6">
                  <div className="h-4 bg-theme-border/30 rounded w-full" />
                  <div className="h-4 bg-theme-border/30 rounded w-5/6" />
                  <div className="h-4 bg-theme-border/30 rounded w-4/6" />
                </div>
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 bg-theme-border/30 rounded-full" />
                  <div className="space-y-2">
                    <div className="h-4 bg-theme-border/30 rounded w-24" />
                    <div className="h-3 bg-theme-border/30 rounded w-32" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {wins.map((w, i) => (
              <motion.div
                key={w.id || i}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08 }}
                className="bg-[var(--surface)] rounded-2xl border border-theme-border/40 p-6 hover:shadow-lg hover:border-app-action/60 transition-all duration-300"
                data-testid={`win-card-${i}`}
              >
                <StarRow count={w.rating || 5} />
                <p className="text-[var(--ink)] leading-relaxed mb-6 text-[15px]">
                  &ldquo;{w.content}&rdquo;
                </p>
                <div className="flex items-center gap-3">
                  {w.avatar_url ? (
                    <img
                      src={w.avatar_url}
                      alt={w.name}
                      className="w-11 h-11 rounded-full object-cover"
                    />
                  ) : (
                    <Initial name={w.name} />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-[var(--ink)] truncate">{w.name}</p>
                    <p className="text-xs text-[var(--text-secondary)] truncate">
                      {w.role}
                      {w.company && <span className="text-app-action"> · {w.company}</span>}
                    </p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default WinsSection;
