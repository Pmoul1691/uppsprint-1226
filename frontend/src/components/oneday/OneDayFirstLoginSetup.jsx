import { useEffect, useRef, useState } from "react";
import { authFetch } from "@/lib/queryClient";
import { InlineError, Stage1Button, Stage1Input } from "@/components/shared/Stage1Components";

const WORK_CHOICES = [
  { value: "join_lounge", label: "Join OneDay Founders", detail: "Work beside other entrepreneurs now." },
  { value: "start_room", label: "Start my own room", detail: "Open a focused room for the work ahead." },
  { value: "work_private", label: "Work privately", detail: "Take the next step on your own." },
];

const CONTEXTS = [
  ["building_business", "Building my business"],
  ["studying_training", "Studying or training"],
  ["client_professional", "Client or professional work"],
  ["other", "Something else"],
];

const CONTINUE_LABELS = {
  join_lounge: "Continue to OneDay Founders",
  start_room: "Continue to my room",
  work_private: "Continue to private focus",
};

const dismissedKey = (userId) => `upsprint-oneday-setup-dismissed-${userId || "member"}`;
const wasDismissed = (userId) => {
  try { return Boolean(localStorage.getItem(dismissedKey(userId))); } catch { return false; }
};

export default function OneDayFirstLoginSetup({ user }) {
  const userId = user?.user_id || user?.id;
  const activeUserId = useRef(userId);
  const [loadedFor, setLoadedFor] = useState(null);
  const [state, setState] = useState("loading");
  const [setup, setSetup] = useState(null);
  const [title, setTitle] = useState("");
  const [workChoice, setWorkChoice] = useState("join_lounge");
  const [context, setContext] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    activeUserId.current = userId;
    setLoadedFor(userId);
    setState("loading");
    setSetup(null);
    setTitle("");
    setWorkChoice("join_lounge");
    setContext("");
    setError("");
    setSubmitting(false);
    setDismissed(wasDismissed(userId));

    authFetch("/api/oneday/setup")
      .then((result) => {
        if (!active || activeUserId.current !== userId) return;
        setSetup(result);
        setState(result?.eligible === false || result?.setup_completed ? "complete" : "ready");
      })
      .catch(() => {
        if (active && activeUserId.current === userId) setState("error");
      });
    return () => {
      active = false;
      if (activeUserId.current === userId) activeUserId.current = null;
    };
  }, [userId]);

  const dismiss = () => {
    try { localStorage.setItem(dismissedKey(userId), "true"); } catch { /* Dismiss for this render only. */ }
    setDismissed(true);
    authFetch("/api/oneday/setup/dismiss", { method: "POST" }).catch(() => {});
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!title.trim() || submitting) return;
    const submittingUserId = userId;
    setSubmitting(true);
    setError("");
    try {
      const result = await authFetch("/api/oneday/setup", {
        method: "POST",
        body: JSON.stringify({ commitment_title: title.trim(), work_choice: workChoice, ...(context ? { work_context: context } : {}) }),
      });
      if (activeUserId.current !== submittingUserId) return;
      const savedTitle = result?.commitment?.title || title.trim();
      window.dispatchEvent(new Event("oneday:setup-completed"));
      if (result?.next?.kind === "work_private") {
        try { localStorage.setItem("ultradia-autostart-sprint", JSON.stringify({ title: savedTitle, duration: 45, ts: Date.now() })); } catch { /* The persisted Commitment remains authoritative. */ }
      } else {
        try { localStorage.setItem("upsprint-room-commitment-intent", JSON.stringify({ title: savedTitle, ts: Date.now() })); } catch { /* The persisted Commitment remains authoritative. */ }
      }
      window.location.assign(result?.next?.url || "/oneday");
      setSetup(result);
    } catch {
      if (activeUserId.current !== submittingUserId) return;
      setError("We could not save that yet. Your work is still waiting for you.");
      setSubmitting(false);
    }
  };

  if (loadedFor !== userId || state === "loading") {
    return <div data-testid="oneday-setup-loading" className="mb-6 h-44 rounded-2xl border border-[var(--border-light)] bg-[var(--paper)]" aria-label="Loading your first step" />;
  }
  if (state === "error") {
    return (
      <section data-testid="oneday-setup-error" className="mb-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6">
        <p className="font-semibold text-[var(--ink)]">Your first step is still here.</p>
        <p className="mt-2 text-sm leading-5 text-[var(--ink-2)]">We could not load setup right now. The OneDay room is still available below.</p>
        <Stage1Button type="button" data-testid="button-retry-oneday-setup" onClick={() => window.location.reload()} variant="secondary" className="mt-4">
          Try again
        </Stage1Button>
      </section>
    );
  }
  if (state === "complete" || dismissed || setup?.eligible === false) return null;

  return (
    <section data-testid="oneday-first-login-setup" className="mb-6 overflow-hidden rounded-2xl border border-[var(--border-light)] bg-[var(--surface)]">
      <div className="p-5 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm text-[var(--ink-2)]">A one-minute start</p>
            <h2 className="mt-2 font-display text-[28px] font-semibold leading-[34px] tracking-[-0.025em] text-[var(--ink)]">
              What do you want to move forward today?
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-5 text-[var(--ink-2)]">
              Name one useful next step. We will get you into the right kind of focus, without waiting for a mentor.
            </p>
          </div>
          <Stage1Button type="button" variant="quiet" data-testid="button-dismiss-oneday-setup" onClick={dismiss} className="shrink-0 px-3 text-sm">
            Maybe later
          </Stage1Button>
        </div>

        <form onSubmit={submit} className="mt-6">
          <label htmlFor="oneday-commitment-title" className="text-sm font-medium text-[var(--ink)]">
            1. Name your first Commitment
          </label>
          <Stage1Input
            id="oneday-commitment-title"
            data-testid="input-oneday-commitment-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={160}
            placeholder="e.g. Send the first proposal to my client"
            className="mt-2"
          />
          {!title.trim() ? (
            <p className="mt-2 text-sm leading-5 text-[var(--ink-2)]">Choose one concrete action you can move forward today.</p>
          ) : (
            <div data-testid="oneday-setup-next-step" className="mt-3 rounded-xl bg-[var(--paper)] px-4 py-3">
              <p className="text-sm font-medium text-[var(--ink)]">Next, choose how you want to work.</p>
              <p className="mt-1 text-sm leading-5 text-[var(--ink-2)]">We will carry “{title.trim()}” into your Sprint so you can start right away.</p>
            </div>
          )}

          <fieldset className="mt-6">
            <legend className="text-sm font-medium text-[var(--ink)]">2. Choose how you want to work</legend>
            <div className="mt-3 grid gap-2 md:grid-cols-3">
              {WORK_CHOICES.map((choice) => (
                <label
                  key={choice.value}
                  data-testid={`choice-oneday-work-${choice.value}`}
                  className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border p-4 ${
                    workChoice === choice.value
                      ? "border-[var(--app-action)] bg-[var(--site-accent-wash,var(--accent-dim))]"
                      : "border-[var(--border-light)] bg-[var(--surface)]"
                  }`}
                >
                  <input
                    type="radio"
                    name="work-choice"
                    value={choice.value}
                    checked={workChoice === choice.value}
                    onChange={() => setWorkChoice(choice.value)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--app-action)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--app-action)]"
                  />
                  <span>
                    <span className="block text-sm font-medium text-[var(--ink)]">{choice.label}</span>
                    <span className="mt-1 block text-sm leading-5 text-[var(--ink-2)]">{choice.detail}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <label htmlFor="oneday-work-context" className="mt-6 block text-sm font-medium text-[var(--ink)]">
            What kind of work is this? <span className="font-normal text-[var(--ink-2)]">Optional</span>
          </label>
          <select
            id="oneday-work-context"
            data-testid="select-oneday-work-context"
            value={context}
            onChange={(event) => setContext(event.target.value)}
            className="mt-2 min-h-11 w-full rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-4 text-base text-[var(--ink)] focus:border-[var(--app-action)] focus:outline-none focus:ring-2 focus:ring-[var(--app-action-dim)] sm:max-w-md"
          >
            <option value="">Choose a context</option>
            {CONTEXTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>

          {error && <InlineError data-testid="oneday-setup-error-message" className="mt-4">{error}</InlineError>}
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Stage1Button type="submit" variant="primary" data-testid="button-submit-oneday-setup" disabled={!title.trim() || submitting}>
              {submitting ? "Saving your Commitment…" : CONTINUE_LABELS[workChoice]}
            </Stage1Button>
            <span className="text-sm text-[var(--ink-2)]">Your Commitment is saved before you continue.</span>
          </div>
        </form>
      </div>
    </section>
  );
}
