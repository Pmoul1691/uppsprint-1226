import { useEffect, useState } from "react";
import SprintPlansPage from "./SprintPlansPage";
import OperatingPlansPage from "./OperatingPlansPage";

export default function PlansPage({
  isDarkMode,
  user,
  setActiveTab,
  sprintPlansEnabled,
  operatingPlansEnabled,
  defaultMode,
  embedded = false,
}) {
  const firstAvailable = defaultMode === "operating" && operatingPlansEnabled
    ? "operating"
    : sprintPlansEnabled
      ? "goal"
      : "operating";
  const [mode, setMode] = useState(firstAvailable);

  useEffect(() => {
    if (mode === "goal" && !sprintPlansEnabled && operatingPlansEnabled) setMode("operating");
    if (mode === "operating" && !operatingPlansEnabled && sprintPlansEnabled) setMode("goal");
  }, [mode, sprintPlansEnabled, operatingPlansEnabled]);

  return (
    // In a side sheet the sheet title is the only big heading: the page intro
    // goes and inner headings shrink to section size.
    <div data-testid="plans-page" data-embedded={embedded ? "" : undefined}
      className={embedded ? "[&_h1]:mt-0 [&_h1]:text-lg [&_h1]:leading-snug [&_.plans-eyebrow]:hidden" : undefined}>
      <div className={`member-page ${embedded ? "pt-1" : "mx-auto w-full max-w-[640px] px-6 pt-6 sm:px-8"}`}>
        {!embedded && <div className="mb-4">
          <p className="text-xs font-bold tracking-[0.18em] uppercase text-app-action">Plans</p>
          <h1 className="mt-1 text-3xl font-semibold text-[var(--ink)]">Turn a goal into a work rhythm</h1>
          <p className="mt-2 max-w-2xl text-[var(--text-secondary)]">
            Plans map sustained work toward a measurable result. Choose a dated goal plan or build your recurring operating rhythm.
          </p>
        </div>}

        {sprintPlansEnabled && operatingPlansEnabled && (
          <div className="inline-flex rounded-full border border-[var(--border-light)] bg-[var(--surface)] p-1" aria-label="Plan type">
            <button
              type="button"
              aria-pressed={mode === "goal"}
              onClick={() => setMode("goal")}
              className={`min-h-11 rounded-full px-5 text-sm font-semibold transition-colors ${
                mode === "goal"
                  ? "bg-app-action text-[var(--app-on-action)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--ink)]"
              }`}
            >
              Goal plan
            </button>
            <button
              type="button"
              aria-pressed={mode === "operating"}
              onClick={() => setMode("operating")}
              className={`min-h-11 rounded-full px-5 text-sm font-semibold transition-colors ${
                mode === "operating"
                  ? "bg-app-action text-[var(--app-on-action)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--ink)]"
              }`}
            >
              Operating plan
            </button>
          </div>
        )}
      </div>

      {mode === "goal" && sprintPlansEnabled ? (
        <SprintPlansPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} />
      ) : operatingPlansEnabled ? (
        <OperatingPlansPage isDarkMode={isDarkMode} user={user} setActiveTab={setActiveTab} />
      ) : null}
    </div>
  );
}