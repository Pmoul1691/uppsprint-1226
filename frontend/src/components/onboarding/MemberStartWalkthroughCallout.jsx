const MemberStartWalkthroughCallout = ({ onFindStartSprint, onSkip }) => (
  <aside
    className="mb-5 rounded-2xl border border-[var(--app-action)]/25 bg-[var(--app-action-dim)] p-4 sm:p-5"
    aria-labelledby="member-start-walkthrough-title"
    data-testid="member-start-walkthrough"
  >
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.12em] text-app-action">Start with one focused block</p>
        <h2 id="member-start-walkthrough-title" className="mt-1 text-lg font-semibold text-[var(--ink)]">Choose a Commitment, then start a Sprint</h2>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--text-secondary)]">
          On Today, use Start Sprint to choose or create a Commitment and work solo or in a Room. Focus for 75 minutes, then take 15 minutes of recovery.
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" onClick={onFindStartSprint} data-testid="walkthrough-find-start-sprint" className="min-h-10 rounded-xl bg-app-action px-4 py-2 text-sm font-semibold text-white">
          Find Start Sprint
        </button>
        <button type="button" onClick={onSkip} data-testid="walkthrough-skip" className="min-h-10 rounded-xl px-3 py-2 text-sm text-[var(--text-secondary)] underline underline-offset-2">
          Skip
        </button>
      </div>
    </div>
  </aside>
);

export default MemberStartWalkthroughCallout;
