const steps = {
  entry: {
    title: 'Start in Rooms',
    copy: 'Choose a workspace to see its shared weekly view. Members decide which Commitments to share there.',
    action: 'Open Rooms',
  },
  spaces: {
    title: 'Choose a room',
    copy: 'Open a room to see its shared weekly view.',
    action: null,
  },
  join: {
    title: 'Join this room',
    copy: 'Join below to open its shared weekly view.',
    action: null,
  },
  progress: {
    title: 'Review shared progress',
    copy: 'This room shows shared weekly progress. Use its view, not personal Progress, for activity here.',
    action: null,
  },
  admin: {
    title: 'Workspace tools',
    copy: 'You can manage this room using the controls available to room managers below.',
    action: null,
  },
};

const CoachWalkthroughCallout = ({ step = 'entry', onComplete, onSkip, onContinue, onNext, nextLabel, saveError, onRetrySave }) => (
  <aside
    className="mb-5 rounded-2xl border border-[var(--app-action)]/25 bg-[var(--app-action-dim)] p-4 sm:p-5"
    aria-labelledby="coach-walkthrough-title"
    data-testid="coach-walkthrough-callout"
  >
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[.12em] text-app-action">Workspace walkthrough</p>
        <h2 id="coach-walkthrough-title" className="mt-1 text-lg font-semibold text-[var(--ink)]">{steps[step]?.title || steps.entry.title}</h2>
        <p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">
          {steps[step]?.copy || steps.entry.copy}
        </p>
        {saveError && <p role="alert" className="mt-2 text-sm text-[var(--status-error)]" data-testid="walkthrough-step-save-error">Your choice could not be saved. Retry to sync it across devices. <button type="button" onClick={onRetrySave} className="font-semibold underline underline-offset-2">Retry save</button></p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {steps[step]?.action && (
          <button type="button" onClick={onContinue} data-testid="walkthrough-continue" className="min-h-10 rounded-xl bg-app-action px-4 py-2 text-sm font-semibold text-white">
            {steps[step].action}
          </button>
        )}
        {nextLabel && <button type="button" onClick={onNext} data-testid="walkthrough-next" className="min-h-10 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--ink)]">{nextLabel}</button>}
        {onComplete && <button type="button" onClick={onComplete} data-testid="walkthrough-complete" className="min-h-10 rounded-xl px-3 py-2 text-sm font-semibold text-app-action">Done</button>}
        <button type="button" onClick={onSkip} data-testid="walkthrough-skip" className="min-h-10 rounded-xl px-3 py-2 text-sm text-[var(--text-secondary)] underline underline-offset-2">
          Skip
        </button>
      </div>
    </div>
  </aside>
);

export default CoachWalkthroughCallout;
