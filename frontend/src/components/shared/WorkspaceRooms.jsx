const primaryAction = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)] disabled:cursor-not-allowed disabled:opacity-50";
const secondaryAction = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)] disabled:cursor-not-allowed disabled:text-[var(--text-secondary)]";

export function WorkspaceRoomSection({
  title,
  headingId,
  description,
  action,
  children,
  className = "rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6",
  headerClassName = "mb-4 flex flex-wrap items-start justify-between gap-3",
  titleClassName = "font-display text-xl font-semibold text-[var(--ink)]",
  descriptionClassName = "mt-1 text-sm text-[var(--text-secondary)]",
  bodyClassName = "",
  testId,
  ariaLabelledBy,
}) {
  const labelledBy = ariaLabelledBy || headingId;
  return <section className={className} data-testid={testId} aria-labelledby={labelledBy}>
    {(title || description || action) && <div className={headerClassName}>
      <div className="min-w-0">
        {title && <h2 id={headingId} className={titleClassName}>{title}</h2>}
        {description && <p className={descriptionClassName}>{description}</p>}
      </div>
      {action}
    </div>}
    <div className={bodyClassName}>{children}</div>
  </section>;
}

export function WorkspaceRoomRow({
  testId,
  title,
  titleClassName = "font-semibold text-[var(--ink)]",
  meta,
  status,
  description,
  descriptionClassName = "mt-1 break-words text-sm text-[var(--text-secondary)]",
  joinLabel,
  joinTestId,
  joinIcon,
  onJoin,
  joinDisabled = false,
  joinPrimary = false,
  joinClassName,
  controls,
  className = "flex min-w-0 flex-col gap-3 border-t border-[var(--border-light)] py-4 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between",
  actionsClassName = "flex shrink-0 flex-wrap items-center gap-2",
}) {
  return <article className={className} data-testid={testId}>
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2"><p className={titleClassName}>{title}</p>{meta}{status}</div>
      {description && <div className={descriptionClassName}>{description}</div>}
    </div>
    <div className={actionsClassName}>
      {joinLabel && <button type="button" onClick={onJoin} disabled={joinDisabled} data-testid={joinTestId} className={joinClassName || (joinPrimary ? primaryAction : secondaryAction)}>
        {joinIcon}{joinLabel}
      </button>}
      {controls}
    </div>
  </article>;
}
