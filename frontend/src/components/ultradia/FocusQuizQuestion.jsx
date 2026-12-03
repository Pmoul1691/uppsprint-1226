import React from "react";
import { isAnswerComplete } from "../../lib/focusQuiz.mjs";

function FocusQuizQuestion({ question, index, total, answers, onAnswer, onBack, onNext }) {
  if (!question) return null;
  const currentAnswer = answers[question.id];
  const incomeAnswered = isAnswerComplete(question, answers);
  const hasIncomeNumber = typeof currentAnswer === "number";
  const flexible = currentAnswer === "flexible";
  const fixedSelected = question.kind === "availability" &&
    typeof currentAnswer === "string" && currentAnswer !== "flexible";

  const renderIncome = () => (
    <div className="mt-7 space-y-5">
      <div className="rounded-2xl border border-[color:var(--border-light)] bg-[color:var(--surface)] p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor="focus-quiz-income-input" className="text-sm font-semibold text-[color:var(--text-primary)]">
            Your estimate
          </label>
          <output htmlFor="focus-quiz-income-input" className="font-mono text-lg font-semibold text-[color:var(--accent)]" aria-live="polite">
            {hasIncomeNumber ? `${currentAnswer}%` : "Choose a value"}
          </output>
        </div>
        <input
          id="focus-quiz-income-input"
          data-testid="focus-quiz-income-input"
          type="range"
          min="0"
          max="100"
          step="1"
          value={hasIncomeNumber ? currentAnswer : 0}
          onChange={(event) => onAnswer("incomeShare", Number(event.target.value))}
          onPointerDown={(event) => {
            if (!hasIncomeNumber) onAnswer("incomeShare", Number(event.currentTarget.value));
          }}
          aria-label="Percentage of workday spent on income-related work"
          aria-valuetext={hasIncomeNumber ? `${currentAnswer} percent` : "Not answered"}
          className="mt-5 block min-h-8 w-full cursor-pointer accent-[var(--accent)]"
        />
        <div className="mt-1 flex justify-between font-mono text-xs text-[color:var(--text-secondary)]">
          <span>0%</span><span>50%</span><span>100%</span>
        </div>
        <p className="mt-3 text-xs leading-5 text-[color:var(--text-secondary)]">
          Move the slider to make a numeric choice. Zero is a valid answer.
        </p>
        {!incomeAnswered && (
          <button
            type="button"
            data-testid="focus-quiz-income-zero"
            onClick={() => {
              document.getElementById("focus-quiz-income-input")?.focus();
              onAnswer("incomeShare", 0);
            }}
            className="mt-3 min-h-10 rounded-full border border-[color:var(--accent)] px-4 text-sm font-semibold text-[color:var(--accent-hover)] transition hover:bg-[color:var(--accent-dim)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            Use 0%
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {[
          ["not_sure", "Not sure", "focus-quiz-income-not-sure"],
          ["not_relevant", "Not relevant to my work", "focus-quiz-income-not-relevant"],
        ].map(([choice, label, testId]) => (
          <button
            key={choice}
            type="button"
            data-testid={testId}
            aria-pressed={currentAnswer === choice}
            onClick={() => onAnswer("incomeShare", choice)}
            className={`min-h-12 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
              currentAnswer === choice
                ? "border-[color:var(--accent)] bg-[color:var(--accent-dim)] text-[color:var(--text-primary)]"
                : "border-[color:var(--border-light)] bg-[color:var(--surface)] text-[color:var(--text-secondary)] hover:border-[color:var(--accent)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );

  const renderAvailability = () => (
    <div className="mt-7 space-y-3">
      <button
        type="button"
        data-testid="focus-quiz-availability-flexible"
        aria-pressed={flexible}
        onClick={() => onAnswer("availableStart", "flexible")}
        className={`flex min-h-14 w-full items-center justify-between gap-4 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
          flexible ? "border-[color:var(--accent)] bg-[color:var(--accent-dim)]" : "border-[color:var(--border-light)] bg-[color:var(--surface)] hover:border-[color:var(--accent)]"
        }`}
      >
        <span>My start time is flexible</span>
        <span className="text-xs text-[color:var(--text-secondary)]">Use a rhythm-based suggestion</span>
      </button>
      <div className={`rounded-xl border p-4 transition-colors ${fixedSelected ? "border-[color:var(--accent)] bg-[color:var(--accent-dim)]" : "border-[color:var(--border-light)] bg-[color:var(--surface)]"}`}>
        <button
          type="button"
          data-testid="focus-quiz-availability-fixed"
          aria-pressed={fixedSelected}
          onClick={() => {
            if (!fixedSelected) onAnswer("availableStart", "");
            document.getElementById("focus-quiz-start-time")?.focus();
          }}
          className="text-left text-sm font-medium text-[color:var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          I need to start at a specific time
        </button>
        <label htmlFor="focus-quiz-start-time" className="mt-3 block text-xs font-medium text-[color:var(--text-secondary)]">
          Your local workday start
        </label>
        <input
          id="focus-quiz-start-time"
          data-testid="focus-quiz-start-time"
          type="time"
          value={fixedSelected && /^([01]\d|2[0-3]):[0-5]\d$/.test(currentAnswer) ? currentAnswer : ""}
          onFocus={() => {
            if (!fixedSelected) onAnswer("availableStart", "");
          }}
          onChange={(event) => onAnswer("availableStart", event.target.value)}
          aria-label="Choose your local workday start time"
          className="mt-2 min-h-11 w-full max-w-xs rounded-lg border border-[color:var(--border-light)] bg-[color:var(--surface)] px-3 text-sm text-[color:var(--text-primary)] focus:border-[color:var(--accent)] focus:outline-none focus:ring-2 focus:ring-[color:var(--accent-dim)]"
        />
        {fixedSelected && !isAnswerComplete(question, answers) && (
          <p className="mt-2 text-xs text-[color:var(--text-secondary)]">Choose a start time to continue.</p>
        )}
      </div>
    </div>
  );

  const renderOptions = () => (
    <div role="radiogroup" aria-label={question.prompt} className="mt-7 grid gap-3">
      {question.options.map((option) => {
        const selected = currentAnswer === option.value;
        const optionId = `focus-quiz-option-${question.id}-${option.value}`;
        return (
          <label
            key={String(option.value)}
            htmlFor={optionId}
            className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)] ${
              selected ? "border-[color:var(--accent)] bg-[color:var(--accent-dim)]" : "border-[color:var(--border-light)] bg-[color:var(--surface)] hover:border-[color:var(--accent)]"
            }`}
          >
            <input
              id={optionId}
              data-testid={optionId}
              type="radio"
              name={`focus-quiz-${question.id}`}
              value={String(option.value)}
              checked={selected}
              onChange={() => onAnswer(question.id, option.value)}
              className="h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
            <span className="text-sm font-medium text-[color:var(--text-primary)]">{option.label}</span>
          </label>
        );
      })}
    </div>
  );

  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--text-secondary)]">
          Question {index + 1} of {total}
        </p>
        <span className="font-mono text-xs text-[color:var(--text-secondary)]">{Math.round(((index + 1) / total) * 100)}%</span>
      </div>
      <h2 id="focus-quiz-title" data-testid="focus-quiz-question" data-dialog-autofocus tabIndex={-1} className="mt-4 max-w-xl font-display text-2xl font-semibold leading-tight tracking-[-0.045em] text-[color:var(--text-primary)] sm:text-3xl">
        {question.prompt}
      </h2>
      {question.hint && <p className="mt-3 text-sm leading-6 text-[color:var(--text-secondary)]">{question.hint}</p>}
      {question.kind === "income" ? renderIncome() : null}
      {question.kind === "availability" ? renderAvailability() : null}
      {question.kind !== "income" && question.kind !== "availability" ? renderOptions() : null}
      <div className="mt-8 flex flex-col-reverse gap-3 border-t border-[color:var(--border-light)] pt-5 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onBack} data-testid="focus-quiz-back" className="min-h-11 rounded-full px-5 text-sm font-semibold text-[color:var(--text-secondary)] transition hover:bg-[color:var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
          Back
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={!isAnswerComplete(question, answers)}
          data-testid="focus-quiz-next"
          className="min-h-12 rounded-full bg-[color:var(--accent)] px-6 text-sm font-semibold text-[color:var(--action-text)] shadow-[var(--shadow-cta)] transition hover:bg-[color:var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
        >
          {index === total - 1 ? "Show my results" : "Next"}
        </button>
      </div>
    </>
  );
}

export default FocusQuizQuestion;