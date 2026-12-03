import { useEffect, useRef } from 'react';

/**
 * A Today panel expanded in place (?panel=...). Labelled region with a
 * Collapse button; it scrolls itself into view when it opens.
 */
export default function InPlacePanel({ id, title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);
  return (
    <section
      ref={ref}
      id={`today-panel-${id}`}
      role="region"
      aria-label={title}
      className="mb-5 min-w-0 overflow-x-hidden rounded-[24px] border border-[var(--border-light)] bg-[var(--surface)] p-3 sm:p-5"
      data-testid={`today-panel-${id}`}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-heading text-lg font-semibold tracking-[-0.02em] text-[var(--ink)]">{title}</h2>
        <button type="button" onClick={onClose} className="min-h-11 rounded-full px-4 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--section-tint)] hover:text-[var(--ink)]" data-testid={`today-panel-${id}-close`}>
          Collapse
        </button>
      </div>
      {children}
    </section>
  );
}
