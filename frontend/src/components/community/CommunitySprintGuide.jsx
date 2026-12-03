import React from "react";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

const CommunitySprintGuide = ({ onClose, onOpenCommunity }) => {
  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="How shared Sprints work"
      description="Sprint rooms give you a shared place to focus while you work on your own Commitment."
      overlayClassName="fixed inset-0 z-[100] grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
      className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-auto rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6 text-[var(--ink)] shadow-2xl sm:p-8"
      testId="community-sprint-guide"
    >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="m-0 text-xs font-bold uppercase tracking-[.16em] text-app-action">Focus alongside others</p>
            <h2 className="mb-3 mt-2 text-3xl font-normal tracking-tight">
              How shared Sprints work
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close room guide"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--border-light)] text-xl text-[var(--text-secondary)]"
          >
            ×
          </button>
        </div>
        <p className="m-0 leading-6 text-[var(--text-secondary)]">
          Sprint rooms give you a shared place to focus while you work on your own Commitment.
        </p>
        <div className="my-6 grid gap-4">
          {[
            ["Access a Sprint room", "See which Sprints are live or coming up, then join the one that fits your schedule."],
            ["Save your preferred room", "Choose a preferred room so it is ready when you plan your next focused block."],
            ["Schedule your Sprint", "Add yourself to an upcoming time so you know when and where you will focus."],
          ].map(([title, description], index) => (
            <div className="grid grid-cols-[2rem_1fr] gap-3" key={title}>
              <span className="grid h-8 w-8 place-items-center rounded-full bg-[var(--app-action-dim)] text-xs font-extrabold text-app-action">{index + 1}</span>
              <div>
                <strong className="block">{title}</strong>
                <p className="mb-0 mt-1 text-sm leading-5 text-[var(--text-secondary)]">{description}</p>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={onOpenCommunity}
          data-testid="room-sprint-guide-action"
          className="w-full rounded-full bg-app-action px-5 py-3 font-bold text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)]"
        >
          View rooms
        </button>
    </AccessibleDialog>
  );
};

export default CommunitySprintGuide;