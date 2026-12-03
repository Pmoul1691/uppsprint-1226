export default function GroupWeekSummary({ members = [], isCurrent = false }) {
  const totals = members.reduce((counts, member) => {
    const commitments = member.commitments || [];
    counts.shared += commitments.length;
    counts.complete += commitments.filter(commitment => commitment.completed).length;
    if (commitments.length) counts.participating += 1;
    return counts;
  }, { shared: 0, complete: 0, participating: 0 });

  return <section
    aria-label="Shared weekly progress"
    data-testid="group-week-summary"
    className="rounded-3xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6"
  >
    <h3 className="text-lg font-semibold">{isCurrent ? 'This week' : 'Selected week'}</h3>
    <dl className="mt-4 grid grid-cols-3 gap-3">
      <div>
        <dt className="text-xs font-medium text-[var(--text-secondary)]">Shared</dt>
        <dd className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl" data-testid="group-total-shared">{totals.shared}</dd>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">Commitments</p>
      </div>
      <div>
        <dt className="text-xs font-medium text-[var(--text-secondary)]">Complete</dt>
        <dd className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl" data-testid="group-total-complete">{totals.complete} of {totals.shared}</dd>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">shared work</p>
      </div>
      <div>
        <dt className="text-xs font-medium text-[var(--text-secondary)]">Participating</dt>
        <dd className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl" data-testid="group-total-participating">{totals.participating}</dd>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">members sharing</p>
      </div>
    </dl>
    <p className="mt-4 text-xs leading-5 text-[var(--text-secondary)]">
      Only Commitments shared in this space are counted.
    </p>
  </section>;
}
