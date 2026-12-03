import React, { useState } from "react";
import { ArrowRight, Check, CircleAlert, ListPlus } from "lucide-react";

export const RoomCurrentCommitment = ({
  task,
  busy = false,
  error = "",
  empty = false,
  onDone,
  onNext,
  onCreate,
  draftValue,
  onDraftChange,
  onTitleClick,
  label = "Working on",
}) => {
  const [localDraft, setLocalDraft] = useState("");
  const draft = draftValue ?? localDraft;
  const setDraft = onDraftChange || setLocalDraft;
  const title = task?.title || "";

  const submit = (event) => {
    event.preventDefault();
    const clean = draft.trim();
    if (clean && !busy) onCreate?.(clean);
  };

  return (
    <section className="w-full rounded-2xl border border-[var(--room-line)] bg-[var(--room-panel)] p-4 text-[var(--room-text)] sm:p-5" data-testid="room-current-commitment" aria-label="Current Commitment">
      {empty ? (
        <form onSubmit={submit} className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium text-[var(--room-secondary)]">
            <ListPlus size={17} aria-hidden="true" />
            <span>Choose one small next step</span>
          </div>
          <label className="sr-only" htmlFor="room-current-commitment-create">What’s next?</label>
          <input
            id="room-current-commitment-create"
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="What's next? Type a task and press Enter"
            maxLength={240}
            disabled={busy}
            data-testid="room-current-commitment-input"
            className="min-h-12 w-full rounded-[10px] border border-[var(--room-line)] bg-[var(--room-bg)] px-4 text-base text-[var(--room-text)] outline-none placeholder:text-[var(--room-muted)] focus:border-[var(--room-accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--room-accent)]"
          />
          <div className="flex min-h-11 items-center justify-between gap-3">
            <p className="text-xs text-[var(--room-secondary)]">Save a Commitment to work on.</p>
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--room-accent)] px-5 text-sm font-semibold text-[var(--room-accent-ink)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--room-accent)]"
              data-testid="room-current-commitment-create"
            >
              <ListPlus size={16} aria-hidden="true" />
              {busy ? "Adding…" : "Add"}
            </button>
          </div>
        </form>
      ) : title ? (
        <div className="space-y-4">
          <div>
            <p className="text-xs font-medium text-[var(--room-secondary)]">{label}</p>
            <h2 className="mt-2 break-words text-xl font-semibold leading-snug text-[var(--room-text)] sm:text-2xl" data-testid="room-current-commitment-title">
              {onTitleClick ? <button type="button" onClick={onTitleClick}
                className="min-h-11 text-left underline decoration-dotted underline-offset-4"
                aria-label={`Choose a Commitment. Current: ${title}`}>{title}</button> : title}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onDone}
              disabled={busy}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--room-accent)] px-5 text-sm font-semibold text-[var(--room-accent-ink)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--room-accent)]"
              data-testid="room-current-commitment-done"
            >
              <Check size={17} aria-hidden="true" />
              {busy ? "Saving…" : "Done"}
            </button>
            <button
              type="button"
              onClick={onNext}
              disabled={busy}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--room-line)] px-5 text-sm font-medium text-[var(--room-text)] hover:bg-[var(--room-panel-raised)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--room-accent)]"
              data-testid="room-current-commitment-next"
            >
              Next
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-[var(--room-secondary)]">Your current Commitment will appear here.</p>
      )}
      {error && (
        <p className="mt-3 flex items-start gap-2 text-sm text-[var(--room-danger)]" role="alert" data-testid="room-current-commitment-error">
          <CircleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </section>
  );
};

export default RoomCurrentCommitment;
