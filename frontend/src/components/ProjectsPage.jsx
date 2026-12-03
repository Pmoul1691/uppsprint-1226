import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "@/lib/toast";
import { authenticatedFetch } from "@/utils/session-handler";
import { PROJECT_COLORS, projectDotColor } from "@/utils/projectColors";

const API_URL = process.env.REACT_APP_BACKEND_URL;

const makeApplyKey = () => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `project-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

export default function ProjectsPage({ projects = [], onApplied, setActiveTab }) {
  const navigate = useNavigate();
  const [phase, setPhase] = useState("list");
  const [description, setDescription] = useState("");
  const [proposal, setProposal] = useState(null);
  const [projectName, setProjectName] = useState("");
  const [projectColor, setProjectColor] = useState("amber");
  const [existingProjectId, setExistingProjectId] = useState("");
  const [actions, setActions] = useState([]);
  const [error, setError] = useState("");
  const [appliedProject, setAppliedProject] = useState(null);
  const applyKeyRef = useRef(null);

  const selectedCount = useMemo(
    () => actions.filter((action) => action.selected).length,
    [actions]
  );

  const startNew = () => {
    setPhase("describe");
    setProposal(null);
    setActions([]);
    setError("");
    setExistingProjectId("");
    applyKeyRef.current = null;
  };

  const generate = async (event) => {
    event.preventDefault();
    if (description.trim().length < 3) return;
    setPhase("generating");
    setError("");
    try {
      const response = await authenticatedFetch(
        `${API_URL}/api/projects/propose`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ description: description.trim() }),
        },
        navigate
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "Please try again.");
      const next = data.proposal;
      setProposal(next);
      setProjectName(next.project_name || "");
      setActions((next.actions || []).map((action) => ({ ...action, selected: true })));
      applyKeyRef.current = makeApplyKey();
      setPhase("review");
    } catch (cause) {
      setError(cause.message || "The Project proposal could not be generated.");
      setPhase("describe");
    }
  };

  const updateAction = (index, field, value) => {
    setActions((current) => current.map((action, actionIndex) => (
      actionIndex === index ? { ...action, [field]: value } : action
    )));
  };

  const apply = async () => {
    const selected = actions.filter((action) => action.selected);
    if (!selected.length) {
      setError("Choose at least one Commitment to apply.");
      return;
    }
    setPhase("applying");
    setError("");
    try {
      const existingProject = projects.find((project) => project.project_id === existingProjectId);
      const response = await authenticatedFetch(
        `${API_URL}/api/projects/apply`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            apply_id: applyKeyRef.current || makeApplyKey(),
            name: existingProject?.name || projectName.trim(),
            actions: selected.map(({
              selected: _selected,
              action_id: _actionId,
              priority: _priority,
              ...action
            }) => ({
              ...action,
              estimated_minutes: Number(action.estimated_minutes),
            })),
          }),
        },
        navigate
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "Please try again.");
      setAppliedProject(data.project);
      await onApplied?.(data);
      setPhase("applied");
      toast.success("Project applied", {
        description: `${data.count} Commitment${data.count === 1 ? "" : "s"} added.`,
      });
    } catch (cause) {
      setError(cause.message || "The Project could not be applied.");
      setPhase("review");
    }
  };

  const colorOptions = Object.keys(PROJECT_COLORS);

  if (phase === "list") {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6" data-testid="projects-page">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold tracking-[0.18em] uppercase text-app-action">Projects</p>
            <h1 className="mt-1 text-3xl font-semibold text-[var(--ink)]">Group Commitments by outcome</h1>
            <p className="mt-2 max-w-2xl text-[var(--text-secondary)]">
              Describe a finite result. Claude will suggest the concrete Commitments and timeframes that can move it forward.
            </p>
          </div>
          <button
            type="button"
            onClick={startNew}
            className="min-h-11 shrink-0 rounded-full bg-app-action px-6 font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover"
          >
            New Project
          </button>
        </div>

        <div className="mt-8">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)]">Active Projects</h2>
          {projects.length ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {projects.map((project) => (
                <div key={project.project_id} className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5">
                  <div className="flex items-start gap-3">
                    <span
                      className="mt-1 h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: projectDotColor(project.color) }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold text-[var(--ink)]">{project.name}</h3>
                      {project.description && (
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">{project.description}</p>
                      )}
                      <p className="mt-3 text-xs font-semibold text-[var(--text-light)]">
                        {project.open_count || 0} open Commitment{project.open_count === 1 ? "" : "s"}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-3 rounded-2xl border border-dashed border-[var(--border-light)] bg-[var(--surface)] p-8 text-center">
              <p className="font-medium text-[var(--ink)]">No active Projects yet</p>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">Start with one outcome you want to finish.</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (phase === "applied") {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10" data-testid="project-applied" aria-live="polite">
        <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6 sm:p-8">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--status-success)]">Project applied</p>
          <h1 className="mt-2 text-3xl font-semibold text-[var(--ink)]">{appliedProject?.name}</h1>
          <p className="mt-3 text-[var(--text-secondary)]">
            {appliedProject?.open_count || selectedCount} Commitments are ready to work through.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setActiveTab("Commitments")}
              className="min-h-11 rounded-full bg-app-action px-6 font-semibold text-[var(--app-on-action)]"
            >
              Open Commitments
            </button>
            <button
              type="button"
              onClick={() => setPhase("list")}
              className="min-h-11 rounded-full border border-[var(--border-light)] px-6 font-semibold text-[var(--ink)]"
            >
              Back to Projects
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "describe" || phase === "generating") {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6" data-testid="project-intake">
        <button type="button" onClick={() => setPhase("list")} className="mb-5 min-h-11 text-sm font-semibold text-app-action">
          Back to Projects
        </button>
        <p className="text-xs font-bold tracking-[0.18em] uppercase text-app-action">New Project</p>
        <h1 className="mt-1 text-3xl font-semibold text-[var(--ink)]">What do you want to finish?</h1>
        <p className="mt-2 text-[var(--text-secondary)]">
          Write a sentence or a paragraph. Be clear about what done looks like.
        </p>
        <form onSubmit={generate} className="mt-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-6 sm:p-8">
          <label htmlFor="project-description" className="block text-sm font-semibold text-[var(--ink)]">
            Project outcome
          </label>
          <textarea
            id="project-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            rows={6}
            maxLength={2000}
            disabled={phase === "generating"}
            placeholder="For example: Clean and organize the garage so both cars fit and every tool has a labeled place."
            className="mt-2 w-full resize-none rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 text-[var(--ink)] focus:border-app-action focus:outline-none focus:ring-2 focus:ring-app-action/30 disabled:opacity-60"
          />
          <p className="mt-1 text-xs text-[var(--text-light)]">{description.length}/2000</p>
          {error && <p className="mt-4 text-sm text-[var(--status-error)]" role="alert">{error}</p>}
          <button
            type="submit"
            disabled={description.trim().length < 3 || phase === "generating"}
            className="mt-6 min-h-11 rounded-full bg-app-action px-6 font-semibold text-[var(--app-on-action)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {phase === "generating" ? "Building your proposal…" : "Build Project proposal"}
          </button>
          <p className="mt-3 text-xs text-[var(--text-light)]">Nothing changes until you review and apply the proposal.</p>
        </form>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6" data-testid="project-review">
      <button type="button" onClick={() => setPhase("describe")} className="mb-5 min-h-11 text-sm font-semibold text-app-action">
        Back to description
      </button>
      <div aria-live="polite">
        <p className="text-xs font-bold tracking-[0.18em] uppercase text-app-action">Project proposal</p>
        <h1 className="mt-1 text-3xl font-semibold text-[var(--ink)]">Review before applying</h1>
        <p className="mt-2 text-[var(--text-secondary)]">{proposal?.outcome_summary}</p>
        <p className="mt-2 text-sm font-medium text-[var(--text-secondary)]">
          Nothing changes until you review and apply this proposal.
        </p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
        <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5">
          <h2 className="font-semibold text-[var(--ink)]">Project details</h2>
          <fieldset className="mt-5">
            <legend className="text-sm font-semibold text-[var(--ink)]">Apply to</legend>
            <div className="mt-2 space-y-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-[var(--border-light)] px-3 text-sm text-[var(--ink)]">
                <input
                  type="radio"
                  name="project-destination"
                  value=""
                  checked={!existingProjectId}
                  disabled={phase === "applying"}
                  onChange={() => setExistingProjectId("")}
                  className="h-4 w-4 accent-[var(--app-action)]"
                />
                Create a new Project
              </label>
              {projects.map((project) => (
                <label
                  key={project.project_id}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-[var(--border-light)] px-3 text-sm text-[var(--ink)]"
                >
                  <input
                    type="radio"
                    name="project-destination"
                    value={project.project_id}
                    checked={existingProjectId === project.project_id}
                    disabled={phase === "applying"}
                    onChange={() => setExistingProjectId(project.project_id)}
                    className="h-4 w-4 accent-[var(--app-action)]"
                  />
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: projectDotColor(project.color) }} aria-hidden="true" />
                  {project.name}
                </label>
              ))}
            </div>
          </fieldset>
          {!existingProjectId && (
            <>
              <label className="mt-5 block text-sm font-semibold text-[var(--ink)]">
                Project name
                <input
                  value={projectName}
                  onChange={(event) => setProjectName(event.target.value)}
                  maxLength={60}
                  disabled={phase === "applying"}
                  className="mt-2 min-h-11 w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 text-[var(--ink)]"
                />
              </label>
              <fieldset className="mt-5">
                <legend className="text-sm font-semibold text-[var(--ink)]">Project color</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {colorOptions.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`${color} Project color`}
                      aria-pressed={projectColor === color}
                      disabled={phase === "applying"}
                      onClick={() => setProjectColor(color)}
                      className={`h-11 min-w-11 rounded-full border-2 p-2 ${
                        projectColor === color ? "border-app-action" : "border-transparent"
                      }`}
                    >
                      <span className="block h-full w-full rounded-full" style={{ backgroundColor: projectDotColor(color) }} />
                    </button>
                  ))}
                </div>
              </fieldset>
            </>
          )}
        </section>

        <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold text-[var(--ink)]">Proposed Commitments</h2>
            <span className="text-xs font-semibold text-[var(--text-secondary)]">{selectedCount} selected</span>
          </div>
          <div className="mt-4 space-y-3">
            {actions.map((action, index) => (
              <div key={action.action_id} className="rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)] p-4">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={action.selected}
                    disabled={phase === "applying"}
                    onChange={(event) => updateAction(index, "selected", event.target.checked)}
                    aria-label={`Include ${action.title}`}
                    className="mt-3 h-5 w-5 accent-[var(--app-action)]"
                  />
                  <div className="min-w-0 flex-1">
                    <input
                      value={action.title}
                      disabled={phase === "applying"}
                      onChange={(event) => updateAction(index, "title", event.target.value)}
                      aria-label={`Commitment ${index + 1} title`}
                      className="min-h-11 w-full rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 font-medium text-[var(--ink)]"
                    />
                    <textarea
                      value={action.description}
                      disabled={phase === "applying"}
                      onChange={(event) => updateAction(index, "description", event.target.value)}
                      aria-label={`Commitment ${index + 1} definition of done`}
                      rows={2}
                      className="mt-2 w-full resize-none rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-secondary)]"
                    />
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        type="number"
                        min="10"
                        max="180"
                        value={action.estimated_minutes}
                        disabled={phase === "applying"}
                        onChange={(event) => updateAction(index, "estimated_minutes", event.target.value)}
                        aria-label={`Commitment ${index + 1} estimated minutes`}
                        className="min-h-11 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]"
                      />
                      <input
                        value={action.timeframe}
                        disabled={phase === "applying"}
                        onChange={(event) => updateAction(index, "timeframe", event.target.value)}
                        aria-label={`Commitment ${index + 1} timeframe`}
                        className="min-h-11 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]"
                      />
                      <input
                        type="date"
                        value={action.target_date}
                        disabled={phase === "applying"}
                        onChange={(event) => updateAction(index, "target_date", event.target.value)}
                        aria-label={`Commitment ${index + 1} target date`}
                        className="min-h-11 rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {error && <p className="mt-5 text-sm text-[var(--status-error)]" role="alert">{error}</p>}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={apply}
          disabled={phase === "applying" || !selectedCount || (!existingProjectId && !projectName.trim())}
          className="min-h-11 rounded-full bg-app-action px-6 font-semibold text-[var(--app-on-action)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {phase === "applying" ? "Applying Project…" : `Apply ${selectedCount} Commitment${selectedCount === 1 ? "" : "s"}`}
        </button>
        <button
          type="button"
          onClick={() => setPhase("list")}
          disabled={phase === "applying"}
          className="min-h-11 rounded-full border border-[var(--border-light)] px-6 font-semibold text-[var(--ink)]"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}