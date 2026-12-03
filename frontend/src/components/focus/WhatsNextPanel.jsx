import { formatCommitmentDue, isOverdue } from './whatsNext';
const WhatsNextPanel = ({
  activeTask,
  activeRoom = false,
  whatsNext,
  isDailyLaunch = false,
  onWhatsNext,
  onJoinRoom,
  onCreateRoom,
  onSoloSprint,
  onReturnToRoom,
}) => {
  if (activeTask && !activeRoom) return null;

  return (
    <section
      className={`relative mx-auto mb-8 max-w-3xl ${
        activeRoom ? 'rounded-[20px] border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-6' : 'pt-2 sm:pt-4'
      }`}
      data-testid="today-sprint-hero"
      aria-labelledby="today-sprint-title"
    >
      <div className="relative max-w-2xl">
        {!activeRoom && (
          <p className="mb-3 font-sans text-[13px] font-semibold uppercase tracking-[0.12em] text-app-action">
            {isDailyLaunch ? 'Today’s focus' : 'Today'}
          </p>
        )}
        <h2
          id="today-sprint-title"
          className={`font-semibold text-[var(--ink)] ${activeRoom ? 'mb-1 text-xl leading-tight sm:text-2xl' : 'mb-3'}`}
          style={activeRoom
            ? { fontFamily: 'var(--font-heading)', letterSpacing: '-0.025em' }
            : { fontFamily: 'var(--font-heading)', fontSize: 'clamp(2.25rem, 4.6vw, 3rem)', lineHeight: 1.04, letterSpacing: '-0.035em' }}
        >
          {activeRoom ? 'Your room is ready.' : 'Sprint together.'}
        </h2>
        <p className={`max-w-xl text-[var(--text-secondary)] ${activeRoom ? 'mb-4 text-sm leading-6' : 'text-base leading-7'}`}>
          {activeRoom ? 'Return to the room you already joined.' : 'Join a room and get into the work.'}
        </p>
        {activeRoom ? (
          <button
            type="button"
            onClick={onReturnToRoom}
            data-testid="today-return-to-room"
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-app-action px-5 py-2.5 font-sans text-sm font-semibold text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-app-action"
          >
            Return to your Room
          </button>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onJoinRoom}
                data-testid="today-join-room"
                className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[var(--ink)] px-5 py-3 font-sans text-[15px] font-semibold text-[var(--surface)] transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-app-action"
              >
                Join a Room
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                </svg>
              </button>
              <button
                type="button"
                onClick={onCreateRoom}
                data-testid="today-create-room"
                className="inline-flex min-h-12 items-center rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-5 py-3 font-sans text-[15px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-app-action"
              >
                Create a Room
              </button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onSoloSprint}
                data-testid="today-start-sprint"
                data-walkthrough-target="start-sprint"
                className="inline-flex min-h-11 items-center rounded-full px-1.5 py-2 font-sans text-[15px] font-medium text-[var(--ink)] underline decoration-[var(--border-light)] underline-offset-4 transition-colors hover:text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-app-action"
              >
                Sprint on my own
              </button>
            {whatsNext && (
            <button
              type="button"
              onClick={() => onWhatsNext?.()}
              data-testid="whats-next-button"
              className="inline-flex min-h-10 items-center rounded-full px-1.5 py-2 font-sans text-[15px] font-medium text-[var(--text-secondary)] underline decoration-[var(--border-light)] underline-offset-4 transition-colors hover:text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-app-action"
            >
              What’s next?
            </button>
            )}
            </div>
            {whatsNext && (
              <p className="mt-4 text-sm leading-6 text-[var(--text-secondary)]" data-testid="today-saved-commitment">
                <span className="font-semibold text-[var(--ink)]">Next:</span>{' '}
                {whatsNext.title}
                {isOverdue(whatsNext) && <span className="ml-2 inline-flex items-center rounded-full border border-app-action/30 px-2.5 py-0.5 text-xs font-semibold text-app-action">Overdue</span>}
                {formatCommitmentDue(whatsNext) && (
                  <span> · {formatCommitmentDue(whatsNext)}</span>
                )}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
};

export default WhatsNextPanel;
