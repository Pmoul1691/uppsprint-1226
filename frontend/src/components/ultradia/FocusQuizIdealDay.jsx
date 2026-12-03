import { formatQuizTime } from "../../lib/focusQuiz.mjs";

const dayLabel = (minute, referenceMinute) =>
  Math.floor(minute / 1440) > Math.floor(referenceMinute / 1440) ? " next day" : "";

function clockRange(startMinute, endMinute) {
  return `${formatQuizTime(startMinute)}${dayLabel(startMinute, 0)} to ${formatQuizTime(endMinute)}${dayLabel(endMinute, 0)}`;
}

function Phase({ label, startMinute, endMinute, detail, testId, recovery = false }) {
  return (
    <div
      className={`rounded-xl px-3 py-3 ${recovery ? "bg-[color:var(--accent-dim)]" : "bg-[color:var(--section-tint)]"}`}
      data-testid={testId}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <strong className="text-xs font-semibold uppercase tracking-[0.1em] text-[color:var(--text-primary)]">{label}</strong>
        <span className="font-mono text-xs font-medium text-[color:var(--text-secondary)]">
          {clockRange(startMinute, endMinute)}
        </span>
      </div>
      {detail && <p className="mt-2 text-xs leading-5 text-[color:var(--text-secondary)]">{detail}</p>}
    </div>
  );
}

function FocusQuizIdealDay({ result, windowsDiffer }) {
  const startMinute = result.workWindow.startMinute;
  const stopMinute = result.workWindow.endMinute;

  return (
    <section
      className="mt-5 rounded-2xl border border-[color:var(--border-light)] bg-[color:var(--surface)] p-4 sm:p-6"
      data-testid="focus-quiz-ideal-day"
      aria-labelledby="focus-quiz-ideal-day-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[color:var(--accent)]">A suggested day map</p>
          <h3 id="focus-quiz-ideal-day-title" className="mt-2 font-display text-xl font-semibold tracking-[-0.035em] text-[color:var(--text-primary)]">
            Your ideal day
          </h3>
        </div>
        <span className="rounded-full bg-[color:var(--accent-dim)] px-3 py-1.5 text-xs font-semibold text-[color:var(--accent-hover)]" data-testid="focus-quiz-work-window">
          {result.workWindow.start} to {result.workWindow.end}{result.workWindow.nextDay ? " next day" : ""}
        </span>
      </div>

      {result.constrained && windowsDiffer ? (
        <p className="mt-3 text-sm leading-6 text-[color:var(--text-secondary)]">
          Your schedule sets this work window. Your natural rhythm suggests {result.naturalWindow.start} to {result.naturalWindow.end}, so the two windows differ.
        </p>
      ) : result.constrained ? (
        <p className="mt-3 text-sm leading-6 text-[color:var(--text-secondary)]">
          Your chosen start time matches the work window suggested by your natural rhythm.
        </p>
      ) : (
        <p className="mt-3 text-sm leading-6 text-[color:var(--text-secondary)]">
          This suggested eight-hour window follows your rhythm. Adjust it to fit your day.
        </p>
      )}
      <p className="mt-2 text-xs leading-5 text-[color:var(--text-secondary)]">
        Use this plan as a starting point in your local time. Adjust it to fit your day.
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-[color:var(--border-light)] px-3 py-3" data-testid="focus-quiz-day-start">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--text-secondary)]">Start your day</p>
          <p className="mt-1 font-display text-xl font-semibold tracking-[-0.04em] text-[color:var(--text-primary)]">{formatQuizTime(startMinute)}</p>
        </div>
        <div className="rounded-xl border border-[color:var(--border-light)] px-3 py-3" data-testid="focus-quiz-day-stop">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[color:var(--text-secondary)]">Finish work</p>
          <p className="mt-1 font-display text-xl font-semibold tracking-[-0.04em] text-[color:var(--text-primary)]">
            {formatQuizTime(stopMinute)}{dayLabel(stopMinute, startMinute)}
          </p>
        </div>
      </div>

      <p className="mt-3 text-xs leading-5 text-[color:var(--text-secondary)]">
        The planned cadence is 75 minutes of focus, then 15 minutes of recovery. Treat 75 minutes as an upper limit; shorter Sprints are fine while keeping the recovery.
      </p>
      <ol className="mt-4 divide-y divide-[color:var(--border-light)] border-y border-[color:var(--border-light)]" aria-label="Suggested workday timeline">
        {result.blocks.map((block) => {
          const isSprint = block.id.startsWith("sprint-");
          return (
            <li key={block.id} className="py-3" data-testid={`focus-quiz-day-block-${block.id}`}>
              {isSprint ? (
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-col gap-1 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)] sm:flex-row sm:items-start sm:gap-4 [&::-webkit-details-marker]:hidden">
                    <span className="shrink-0 font-mono text-xs font-medium text-[color:var(--text-secondary)] sm:w-32">
                      {clockRange(block.startMinute, block.endMinute)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <strong className="text-sm font-semibold text-[color:var(--text-primary)]">{block.title}</strong>
                        {block.preferred && <span className="text-[11px] font-medium text-[color:var(--accent)]">Good fit for demanding work</span>}
                        <span aria-hidden="true" className="ml-auto text-xs font-semibold text-[color:var(--accent)] group-open:rotate-180">⌄</span>
                      </span>
                      {block.purpose && <span className="mt-1 block text-xs leading-5 text-[color:var(--text-secondary)]">{block.purpose}</span>}
                    </span>
                  </summary>
                  <div className="mt-3 grid gap-2 sm:ml-36">
                    <ul className="space-y-1.5 pl-4 text-xs leading-5 text-[color:var(--text-secondary)]">
                      {block.steps.map((step, index) => (
                        <li key={`${block.id}-step-${index}`} className="list-disc">{step}</li>
                      ))}
                    </ul>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Phase
                        label="Up to 75-minute focus"
                        startMinute={block.startMinute}
                        endMinute={block.focusEndMinute}
                        detail={block.purpose}
                        testId="focus-quiz-sprint-focus"
                      />
                      <Phase
                        label="15-minute recovery"
                        startMinute={block.recoveryStartMinute}
                        endMinute={block.recoveryEndMinute}
                        detail={block.recoveryDescription}
                        testId="focus-quiz-sprint-recovery"
                        recovery
                      />
                    </div>
                    <p className="sr-only">75 minutes of focus, then 15 minutes of recovery.</p>
                  </div>
                </details>
              ) : (
                <div className="grid gap-1 sm:grid-cols-[8.5rem_1fr] sm:gap-4">
                  <span className="font-mono text-xs font-medium text-[color:var(--text-secondary)]">{clockRange(block.startMinute, block.endMinute)}</span>
                  <span>
                    <strong className="block text-sm font-semibold text-[color:var(--text-primary)]">{block.title}</strong>
                    <span className="mt-1 block text-xs leading-5 text-[color:var(--text-secondary)]">{block.description}</span>
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {result.incomeShare !== null && (
        <p className="mt-4 text-sm leading-6 text-[color:var(--text-primary)]" data-testid="focus-quiz-income-estimate">
          You estimate that {result.incomeShare}% of your workday goes toward income-related work, about {result.incomeHours} hours in an eight-hour day.
        </p>
      )}
      <p className="mt-4 text-xs leading-5 text-[color:var(--text-secondary)]">{result.incomeSuggestion}</p>
    </section>
  );
}

export default FocusQuizIdealDay;