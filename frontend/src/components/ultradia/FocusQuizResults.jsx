import React from "react";
import FocusQuizIdealDay from "./FocusQuizIdealDay";

function FocusQuizResults({ result, onRetake, onDone, onStartFree, actionLabel = "Start free" }) {
  if (!result) return null;
  const windowsDiffer = result.workWindow.start !== result.naturalWindow.start ||
    result.workWindow.end !== result.naturalWindow.end;
  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--accent)]">A useful starting point</p>
      <h2 id="focus-quiz-title" data-dialog-autofocus tabIndex={-1} className="mt-2 mb-5 font-display text-3xl font-semibold leading-tight tracking-[-0.055em] text-[color:var(--text-primary)] sm:text-4xl">
        Your focus, in context.
      </h2>
      <section data-testid="focus-quiz-result" aria-label="Your focus quiz results">
        <div className="grid gap-3 sm:grid-cols-[0.8fr_1.2fr]">
          <article className="rounded-2xl bg-[color:var(--bg-dark)] p-5 text-[color:var(--surface)] sm:p-6" data-testid="focus-quiz-score">
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[#c5d6d8]">Focus score</p>
            <div className="mt-4 flex items-baseline gap-2">
              <strong className="font-display text-6xl font-semibold leading-none tracking-[-0.07em]">{result.focusScore}</strong>
              <span className="text-sm text-[#c5d6d8]">/ 100</span>
            </div>
            <p className="mt-3 text-sm leading-6 text-[#e2ebec]">{result.focusLabel}</p>
          </article>
          <article className="rounded-2xl border border-[color:var(--border-light)] bg-[color:var(--surface)] p-5 sm:p-6" data-testid="focus-quiz-chronotype">
            <p className="text-xs font-semibold uppercase tracking-[0.15em] text-[color:var(--accent)]">Estimated chronotype</p>
            <h3 className="mt-3 font-display text-2xl font-semibold tracking-[-0.04em] text-[color:var(--text-primary)]">{result.chronotypeLabel}</h3>
            <p className="mt-2 text-sm leading-6 text-[color:var(--text-secondary)]">{result.chronotypeDescription}</p>
          </article>
        </div>

        <details className="mt-4 rounded-xl border border-[color:var(--border-light)] bg-[color:var(--surface)] px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-[color:var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
            How these results are worked out
          </summary>
          <p className="mt-3 text-sm leading-6 text-[color:var(--text-secondary)]">{result.scoringExplanation}</p>
        </details>

        <FocusQuizIdealDay result={result} windowsDiffer={windowsDiffer} />
        <p className="mt-4 text-xs leading-5 text-[color:var(--text-secondary)]">
          This is a practical reflection on your answers, not a validated assessment or diagnosis. Your answers stay in this browser.
        </p>
      </section>
      <div className="mt-6 flex flex-col-reverse gap-3 border-t border-[color:var(--border-light)] pt-5 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onRetake} data-testid="focus-quiz-retake" className="min-h-11 rounded-full px-5 text-sm font-semibold text-[color:var(--text-secondary)] transition hover:bg-[color:var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
          Retake quiz
        </button>
        <div className="flex flex-col gap-3 sm:flex-row">
          {onStartFree && (
            <button type="button" onClick={onStartFree} data-testid="focus-quiz-start-free" className="min-h-12 rounded-full border border-[color:var(--accent)] px-5 text-sm font-semibold text-[color:var(--accent-hover)] transition hover:bg-[color:var(--accent-dim)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">
              {actionLabel}
            </button>
          )}
          <button type="button" onClick={onDone} data-testid="focus-quiz-done" className="min-h-12 rounded-full bg-[color:var(--accent)] px-6 text-sm font-semibold text-[color:var(--action-text)] shadow-[var(--shadow-cta)] transition hover:bg-[color:var(--accent-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">
            Done
          </button>
        </div>
      </div>
    </>
  );
}

export default FocusQuizResults;