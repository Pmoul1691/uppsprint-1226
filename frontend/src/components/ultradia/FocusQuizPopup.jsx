import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  QUIZ_ANSWERS_KEY,
  QUIZ_QUESTIONS,
  QUIZ_SEEN_KEY,
  QUIZ_VERSION,
  getFocusQuizResult,
  isAnswerComplete,
} from "../../lib/focusQuiz.mjs";
import FocusQuizQuestion from "./FocusQuizQuestion";
import FocusQuizResults from "./FocusQuizResults";
import { useSiteBrand } from "@/context/SiteBrandContext";
import { siteBrandStyle } from "@/lib/siteBrand";

const focusableSelector = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

const getValidAnswers = (candidate) => {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return {};
  return QUIZ_QUESTIONS.reduce((valid, question) => {
    if (isAnswerComplete(question, candidate)) valid[question.id] = candidate[question.id];
    return valid;
  }, {});
};

function FocusQuizPopup({ onStartFree, actionLabel = "Start free", brandOverride, triggerClassName }) {
  const inheritedBrand = useSiteBrand();
  const brand = brandOverride || inheritedBrand;
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState("intro");
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const [draftReset, setDraftReset] = useState(false);
  const [storageHydrated, setStorageHydrated] = useState(false);
  const dialogRef = useRef(null);
  const triggerRef = useRef(null);
  const hydrationStarted = useRef(false);

  const result = useMemo(() => {
    if (!QUIZ_QUESTIONS.every((question) => isAnswerComplete(question, answers))) return null;
    try {
      return getFocusQuizResult(answers);
    } catch {
      return null;
    }
  }, [answers]);

  const saveSeen = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(QUIZ_SEEN_KEY, "1");
    } catch {
      setStorageUnavailable(true);
    }
  }, []);

  const showPopup = useCallback((trigger) => {
    if (typeof document !== "undefined") triggerRef.current = trigger || document.activeElement;
    setStage(result ? "results" : "intro");
    setOpen(true);
    saveSeen();
  }, [result, saveSeen]);

  const closePopup = useCallback(() => {
    saveSeen();
    setOpen(false);
  }, [saveSeen]);

  useEffect(() => {
    if (typeof window === "undefined" || hydrationStarted.current) return;
    hydrationStarted.current = true;
    try {
      let saved = null;
      try {
        saved = JSON.parse(window.localStorage.getItem(QUIZ_ANSWERS_KEY) || "null");
      } catch (error) {
        if (error instanceof SyntaxError) setDraftReset(true);
        else throw error;
      }
      if (saved && saved.version === QUIZ_VERSION) {
        setAnswers(getValidAnswers(saved.answers));
      } else if (saved) {
        setDraftReset(true);
      }
    } catch {
      setStorageUnavailable(true);
    } finally {
      setStorageHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !storageHydrated) return;
    try {
      window.localStorage.setItem(
        QUIZ_ANSWERS_KEY,
        JSON.stringify({ version: QUIZ_VERSION, answers })
      );
    } catch {
      setStorageUnavailable(true);
    }
  }, [answers, storageHydrated]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const overlay = dialogRef.current?.closest('[data-testid="focus-quiz-overlay"]');
    const backgroundNodes = Array.from(document.body.children)
      .filter(node => node !== overlay && !["SCRIPT", "STYLE", "LINK"].includes(node.tagName))
      .map(node => ({ node, wasInert: node.inert }));
    backgroundNodes.forEach(({ node }) => { node.inert = true; });

    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePopup();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll(focusableSelector))
        .filter((item) => item.offsetParent !== null);
      if (!items.length) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      backgroundNodes.forEach(({ node, wasInert }) => { node.inert = wasInert; });
      if (triggerRef.current?.isConnected && typeof triggerRef.current.focus === "function") {
        triggerRef.current.focus({ preventScroll: true });
      } else {
        const main = document.querySelector("main");
        if (main) {
          if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
          main.focus({ preventScroll: true });
        }
      }
    };
  }, [open, closePopup]);

  useEffect(() => {
    if (!open) return undefined;
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current?.querySelector("[data-dialog-autofocus]")?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, stage, questionIndex]);

  const updateAnswer = (id, value) => {
    setAnswers((previous) => ({ ...previous, [id]: value }));
  };

  const beginOrResume = () => {
    if (result) {
      setStage("results");
      return;
    }
    const firstUnanswered = QUIZ_QUESTIONS.findIndex(
      (question) => !isAnswerComplete(question, answers)
    );
    setQuestionIndex(firstUnanswered < 0 ? 0 : firstUnanswered);
    setStage("quiz");
  };

  const goNext = () => {
    const question = QUIZ_QUESTIONS[questionIndex];
    if (!question || !isAnswerComplete(question, answers)) return;
    if (questionIndex === QUIZ_QUESTIONS.length - 1) {
      if (result) {
        setStage("results");
        saveSeen();
      }
      return;
    }
    setQuestionIndex((index) => index + 1);
  };

  const goBack = () => {
    if (questionIndex === 0) setStage("intro");
    else setQuestionIndex((index) => index - 1);
  };

  const retake = () => {
    setAnswers({});
    setQuestionIndex(0);
    setStage("quiz");
  };

  const handleStartFree = () => {
    closePopup();
    if (typeof onStartFree === "function") onStartFree();
  };

  const isPartialDraft = Object.keys(answers).length > 0 && !result;
  const dialog = open && typeof document !== "undefined" ? createPortal(
    <div
      className="theme-warm fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-[rgba(27,44,49,0.56)] px-3 py-3 backdrop-blur-[3px] sm:px-6 sm:py-6"
      data-entry-brand={brand.displayName}
      data-testid="focus-quiz-overlay"
      style={siteBrandStyle(brand)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="focus-quiz-title"
        aria-describedby="focus-quiz-description"
        tabIndex={-1}
        data-testid="focus-quiz-dialog"
        className="relative my-auto w-full max-w-2xl overflow-hidden rounded-[1.4rem] border border-[color:var(--border-light)] bg-[color:var(--bg-primary)] text-[color:var(--text-primary)] shadow-[var(--shadow-lg)] outline-none sm:rounded-[1.75rem]"
      >
        <div className="flex min-h-1.5 bg-[color:var(--section-tint)]" aria-hidden="true">
          {stage === "quiz" && <div className="bg-[color:var(--accent)] transition-[width] duration-300" style={{ width: `${((questionIndex + 1) / QUIZ_QUESTIONS.length) * 100}%` }} />}
        </div>
        <div className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain sm:max-h-[calc(100dvh-3rem)]">
          <div className="flex items-start justify-between gap-5 px-5 pb-2 pt-5 sm:px-8 sm:pt-7">
                <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.2em] text-[color:var(--accent)]">
                {brand.displayName} · Focus check-in
              </p>
              <p id="focus-quiz-description" className="mt-1 text-xs text-[color:var(--text-secondary)]">
                A short self-reflection. No account or email needed.
              </p>
            </div>
            <button
              type="button"
              data-testid="focus-quiz-close"
              aria-label="Close focus quiz"
              onClick={closePopup}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--border-light)] bg-[color:var(--surface)] text-xl leading-none text-[color:var(--text-primary)] transition hover:bg-[color:var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>

          {storageUnavailable && (
            <p role="status" className="mx-5 mt-2 rounded-lg border border-[color:var(--border-light)] bg-[color:var(--surface)] px-3 py-2 text-xs leading-5 text-[color:var(--text-secondary)] sm:mx-8">
              This browser is blocking local storage, so your answers and results cannot be saved here.
            </p>
          )}
          {draftReset && !storageUnavailable && (
            <p role="status" className="mx-5 mt-2 rounded-lg border border-[color:var(--border-light)] bg-[color:var(--surface)] px-3 py-2 text-xs leading-5 text-[color:var(--text-secondary)] sm:mx-8">
              Your saved answers couldn’t be read. You can start again.
            </p>
          )}

          <div className="px-5 pb-5 pt-4 sm:px-8 sm:pb-8 sm:pt-5">
            {stage === "intro" && (
              <>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[color:var(--accent)]">About 2 minutes · 9 questions</p>
                <h2 id="focus-quiz-title" data-dialog-autofocus tabIndex={-1} className="mt-3 max-w-xl font-display text-3xl font-semibold leading-[1.02] tracking-[-0.055em] text-[color:var(--text-primary)] sm:text-4xl">
                  Find your focus score and chronotype.
                </h2>
                <p className="mt-4 max-w-xl text-sm leading-6 text-[color:var(--text-secondary)]">
                  Get a self-reported focus score and a separate chronotype suggestion, plus a sample workday you can adapt. No pressure to sign up.
                </p>
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[color:var(--border-light)] bg-[color:var(--surface)] p-4">
                    <span className="font-mono text-xs text-[color:var(--accent)]">01 / Habits</span>
                    <p className="mt-2 text-sm font-semibold">Four small practices shape your score.</p>
                  </div>
                  <div className="rounded-xl border border-[color:var(--border-light)] bg-[color:var(--surface)] p-4">
                    <span className="font-mono text-xs text-[color:var(--accent)]">02 / Rhythm</span>
                    <p className="mt-2 text-sm font-semibold">Find out whether you lean morning, middle, or evening.</p>
                  </div>
                </div>
                <p className="mt-4 text-xs leading-5 text-[color:var(--text-secondary)]">
                  Answers are saved only in this browser so you can come back later. The income question never affects your score or chronotype.
                </p>
                <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <button type="button" onClick={closePopup} data-testid="focus-quiz-not-now" className="min-h-11 rounded-full px-5 text-sm font-semibold text-[color:var(--text-secondary)] transition hover:bg-[color:var(--section-tint)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
                    Not now
                  </button>
                  <button type="button" onClick={beginOrResume} data-testid="focus-quiz-start" className="inline-flex min-h-12 items-center justify-center gap-3 rounded-full bg-[color:var(--accent)] px-6 text-sm font-semibold text-[color:var(--action-text)] shadow-[var(--shadow-cta)] transition hover:bg-[color:var(--accent-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">
                    {result ? "Show my results" : isPartialDraft ? "Resume check-in" : "Start the check-in"} <span aria-hidden="true">→</span>
                  </button>
                </div>
              </>
            )}

            {stage === "quiz" && (
              <FocusQuizQuestion
                question={QUIZ_QUESTIONS[questionIndex]}
                index={questionIndex}
                total={QUIZ_QUESTIONS.length}
                answers={answers}
                onAnswer={updateAnswer}
                onBack={goBack}
                onNext={goNext}
              />
            )}

            {stage === "results" && result && (
              <FocusQuizResults
                result={result}
                onRetake={retake}
                onDone={closePopup}
                onStartFree={typeof onStartFree === "function" ? handleStartFree : null}
                actionLabel={actionLabel}
              />
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  ) : null;

  return (
    <>
      <button
        type="button"
        data-testid="focus-quiz-reopen"
        onClick={(event) => showPopup(event.currentTarget)}
        className={triggerClassName || "inline-flex min-h-10 items-center gap-2 rounded-full border border-[color:var(--border-light)] bg-[color:var(--surface)] px-4 py-2 text-sm font-semibold text-[color:var(--text-primary)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"}
      >
        {!triggerClassName && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[color:var(--accent)]" />}
        Take the focus check-in
      </button>
      {dialog}
    </>
  );
}

export default FocusQuizPopup;