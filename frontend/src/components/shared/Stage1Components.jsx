import { Check, Circle, CircleAlert, Clock3, Minus } from 'lucide-react';
import { useSiteBrand } from '@/context/SiteBrandContext';
import { siteBrandStyle } from '@/lib/siteBrand';

const join = (...parts) => parts.filter(Boolean).join(' ');

export function Stage1Button({ children, variant = 'secondary', className = '', ...props }) {
  const classes = {
    primary: 'bg-app-action text-[var(--app-on-action)] hover:bg-app-action-hover border border-transparent',
    secondary: 'border border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--line-strong)]',
    quiet: 'bg-transparent text-[var(--ink-2)] hover:bg-[var(--section-tint)] hover:text-[var(--ink)]',
  };
  return <button className={join('inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 py-2 text-base font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] disabled:cursor-not-allowed disabled:opacity-50', classes[variant] || classes.secondary, className)} {...props}>{children}</button>;
}

export function InlineError({ children, className = '', ...props }) {
  return <p role="alert" className={join('flex items-start gap-2 text-sm leading-5 text-[var(--error)]', className)} {...props}>
    <CircleAlert size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden="true" />
    <span>{children}</span>
  </p>;
}

export function StatusPill({ children, tone = 'neutral', className = '', ...props }) {
  const tones = {
    neutral: 'bg-[var(--section-tint)] text-[var(--ink-2)]',
    action: 'bg-[var(--accent-wash)] text-[var(--app-action)]',
    recovery: 'bg-[var(--recovery-wash)] text-[var(--recovery-text)]',
    warning: 'bg-[var(--warning-wash)] text-[var(--warning)]',
    error: 'bg-[var(--error-wash)] text-[var(--error)]',
  };
  return <span className={join('inline-flex min-h-7 items-center gap-2 rounded-full px-3 py-1 text-xs font-medium', tones[tone] || tones.neutral, className)} {...props}>{tone === 'error' && <CircleAlert size={14} strokeWidth={1.5} aria-hidden="true" />}{children}</span>;
}

export function Stage1Input({ className = '', ...props }) {
  return <input className={join('min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-4 text-base text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--app-action)] focus:outline-none focus:ring-2 focus:ring-[var(--app-action-dim)]', className)} {...props} />;
}

export function EmptyState({ title, detail, action, className = '' }) {
  return <div className={join('rounded-2xl border border-dashed border-[var(--border-light)] bg-[var(--surface)] px-5 py-6', className)}>
    <p className="text-sm font-medium text-[var(--ink)]">{title}</p>
    {detail && <p className="mt-1 text-sm text-[var(--ink-2)]">{detail}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>;
}

export function CommitmentRow({ title, description, completed = false, onToggle, disabled = false, checkboxLabel, checkboxTestId, children, className = '' }) {
  return <div className={join('flex min-h-14 items-center gap-3', className)}>
    {onToggle && <label className="relative flex h-11 w-11 shrink-0 items-center justify-center">
      <input type="checkbox" checked={completed} disabled={disabled} onChange={onToggle} aria-label={checkboxLabel || title} data-testid={checkboxTestId}
        className="peer h-6 w-6 cursor-pointer appearance-none rounded-full border border-[var(--line-strong)] bg-transparent checked:border-[var(--recovery)] checked:bg-[var(--recovery)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] disabled:cursor-not-allowed disabled:opacity-50" />
      {completed ? <Check className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-white" size={14} strokeWidth={1.5} /> : <Circle className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-transparent peer-hover:text-[var(--app-action)]" size={13} strokeWidth={1.5} />}
    </label>}
    <div className="min-w-0 flex-1">
      <p className={join('break-words text-base font-medium leading-6', completed ? 'text-[var(--ink-3)]' : 'text-[var(--ink)]')}>{title}</p>
      {description && <p className="mt-0.5 text-sm text-[var(--ink-2)]">{description}</p>}
      {children}
    </div>
  </div>;
}

export function DayStrip({ count = 4, completed = 0, active = 1, selected, ariaLabel, skipped = [], onSelect, testIdPrefix = 'sprint', compact = false, className = '' }) {
  const total = Number.isFinite(Number(count)) ? Math.max(0, Math.floor(Number(count))) : 0;
  const blocks = Array.from({ length: Math.min(8, total) }, (_, index) => index + 1);
  return <div className={join('flex flex-wrap gap-2', className)} role="group" aria-label="Sprints today">
    {blocks.map((number) => {
      const isDone = number <= completed;
      const isActive = !isDone && number === active;
      const isSkipped = skipped.includes(number);
      const label = `Sprint ${number}${isDone ? ', done' : isActive ? ', now' : isSkipped ? ', skipped' : ', planned'}`;
      return <button key={number} type="button" aria-label={ariaLabel ? ariaLabel(number) : label}
        aria-pressed={selected === undefined ? undefined : selected === number} aria-current={isActive ? 'step' : undefined}
        data-testid={`${testIdPrefix}-${number}`}
        onClick={() => onSelect?.(number)} disabled={!onSelect}
        className={join(`relative shrink-0 ${compact && !onSelect ? 'h-8 w-8 rounded-md text-xs' : 'h-12 w-12 rounded-xl text-sm'} overflow-hidden border font-heading font-medium tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]`,
          isActive ? 'border-[var(--app-action)] bg-[var(--app-action)] text-[var(--app-on-action)]' :
            isDone ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]' :
              isSkipped ? 'border-dashed border-[var(--line-strong)] bg-[var(--paper)] text-[var(--ink-3)]' :
                'border-[var(--border-light)] bg-[var(--surface)] text-[var(--ink-2)]')}>
        <span className="relative z-10">{number}</span>
        <span aria-hidden="true" className="absolute inset-y-0 right-0 w-1 bg-[var(--recovery)]" />
        {isSkipped && <Minus className="absolute inset-0 m-auto h-4 w-4" strokeWidth={1.5} />}
      </button>;
    })}
    {total > blocks.length && <span className="inline-flex min-h-11 items-center text-sm text-[var(--ink-2)]" aria-label={`${total - blocks.length} more Sprints`}>{total - blocks.length} more</span>}
  </div>;
}

export function SprintGroup({ title, now = false, children, className = '' }) {
  return <section className={join('space-y-3', className)}>
    <div className="flex min-h-7 items-center gap-2">
      <h2 className="text-sm font-semibold text-[var(--ink)]">{title}</h2>
      {now && <StatusPill tone="action"><Clock3 size={13} strokeWidth={1.5} />Now</StatusPill>}
    </div>
    {children}
  </section>;
}

export function LeaderTable({ columns = [], rows = [], getKey = (_, index) => index, rowTestId }) {
  // The visual preview wraps JSX child expressions in spans. Native table
  // sections and rows cannot contain those wrappers, so pass mapped children
  // as props while keeping real table semantics.
  const brand = useSiteBrand();
  return <div role="region" className="overflow-x-auto rounded-2xl border border-[var(--border-light)] bg-[var(--surface)]" aria-label={`${brand.displayName} member activity`}>
    <table className="w-full border-collapse text-left text-sm">
      <thead className="bg-[var(--paper)] text-xs font-medium text-[var(--ink-2)]">
        <tr children={columns.map((column) => <th key={column.key} scope="col" className="px-4 py-3">{column.label}</th>)} />
      </thead>
      <tbody className="divide-y divide-[var(--border-light)]" children={[
        ...rows.map((row, index) => <tr key={getKey(row, index)} data-testid={rowTestId?.(row, index)} children={columns.map((column) =>
          <td key={column.key} className="px-4 py-3 text-[var(--ink)]">{column.render ? column.render(row) : row[column.key]}</td>
        )} />),
        !rows.length && <tr key="empty"><td colSpan={columns.length || 1} className="px-4 py-6 text-center text-[var(--ink-2)]">No activity to show yet.</td></tr>,
      ]} />
    </table>
  </div>;
}

export function ResultsSummary({ completedCount = 0, plannedCount = 0, skipped = [], className = '' }) {
  const planned = Math.max(0, Math.min(8, Number(plannedCount) || 0));
  const completed = Math.max(0, Math.floor(Number(completedCount) || 0));
  const stripCount = Math.min(8, Math.max(planned, completed));
  return <section className={join('space-y-4', className)} aria-label="Sprint results">
    <div>
      <p className="font-display text-3xl font-semibold leading-tight tracking-[-0.035em] text-[var(--ink)]">
        {planned > 0 ? `${completed} of ${planned} Sprints` : `${completed} Sprints completed`}
      </p>
      <p className="mt-1 text-sm text-[var(--ink-2)]">Completed today</p>
    </div>
    {stripCount > 0
      ? <DayStrip count={stripCount} completed={Math.min(completed, stripCount)} active={0} skipped={skipped} testIdPrefix="results-sprint" />
      : <EmptyState title="No Sprints planned" detail="Plan a Sprint to see your progress here." />}
  </section>;
}

export function PublicEntryFrame({ title, description, children, className = '', minHeight = true, showBrand = true, brandOverride }) {
  const resolvedBrand = useSiteBrand();
  const brand = brandOverride || resolvedBrand;
  return <main className={join(`${minHeight ? 'min-h-[100dvh]' : 'min-h-0'} bg-[var(--canvas)] px-6 py-10 text-[var(--ink)]`, className)}
    data-entry-brand={brand.displayName}
    style={{ ...siteBrandStyle(brand), '--app-action': 'var(--site-accent, var(--accent))' }}>
    <section className="mx-auto w-full max-w-[640px]">
      {showBrand && <div className="mb-8 flex items-center gap-3">
        <img src={brand.logo} alt="" className="h-8 w-auto max-w-12 object-contain" />
        <span className="font-display text-base font-semibold text-[var(--ink)]">{brand.displayName}</span>
      </div>}
      {(title || description) && <header className="mb-8">
        {title && <h1 className="font-display text-[28px] font-semibold leading-[34px]">{title}</h1>}
        {description && <p className="mt-2 text-base leading-6 text-[var(--ink-2)]">{description}</p>}</header>}
      {children}
    </section>
  </main>;
}
