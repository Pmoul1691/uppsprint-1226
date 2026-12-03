import { useRef, useState } from "react";
import { toast } from "@/lib/toast";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";

const makeApplyId = () => {
  try {
    return crypto.randomUUID();
  } catch {
    return `project-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
};

const todayYmd = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const inputClass =
  "w-full rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--ink)] placeholder-[var(--text-light)] focus:border-app-action focus:outline-none focus:ring-2 focus:ring-app-action/30";

export default function PlanningPage({
  isDarkMode,
  user,
  setActiveTab,
  onProjectApplied,
  sprintPlansEnabled = false,
  operatingPlansEnabled = false,
}) {
  const [mode, setMode] = useState("projects");
  const [description, setDescription] = useState("");
  const [proposal, setProposal] = useState(null);
  const [selected, setSelected] = useState({});
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const applyIdRef = useRef(makeApplyId());

  const tone = isDarkMode
    ? {
        card: "bg-[#292a2d] border-[#3c4043]",
        input: "bg-[#202124] border-[#3c4043] text-white",
        text: "text-white",
        muted: "text-neutral-400",
      }
    : {
        card: "bg-[var(--surface)] border-[var(--border-light)]",
        input: "bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)]",
        text: "text-[var(--ink)]",
        muted: "text-[var(--text-secondary)]",
      };

  const generate = async (event) => {
    event.preventDefault();
    const clean = description.trim();
    if (clean.length < 3) return;
    setGenerating(true);
    setError("");
    try {
      const token = localStorage.getItem("ultradia-token");
      const response = await fetch(`${API_URL}/api/projects/generate`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ description: clean }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "We couldn't build that proposal.");
      setProposal(data.proposal);
      setSelected(Object.fromEntries((data.proposal.actions || []).map((_, i) => [i, true])));
      applyIdRef.current = makeApplyId();
    } catch (err) {
      setError(err.message || "We couldn't build that proposal. Your description is still here—try again.");
    } finally {
      setGenerating(false);
    }
  };

  const updateAction = (index, patch) => {
    setProposal((current) => ({
      ...current,
      actions: current.actions.map((action, i) => (i === index ? { ...action, ...patch } : action)),
    }));
  };

  const removeAction = (index) => {
    setProposal((current) => ({
      ...current,
      actions: current.actions.filter((_, i) => i !== index),
    }));
    setSelected((current) => {
      const next = {};
      Object.keys(current).forEach((key) => {
        const n = Number(key);
        if (n < index) next[n] = current[key];
        if (n > index) next[n - 1] = current[key];
      });
      return next;
    });
  };

  const apply = async () => {
    const actions = (proposal?.actions || [])
      .filter((_, index) => selected[index])
      .map(({ title, description: detail, estimated_minutes, target_date, timeframe }) => ({
        title,
        description: detail,
        estimated_minutes,
        target_date,
        timeframe,
      }));
    if (!proposal || !actions.length || applying) return;
    setApplying(true);
    setError("");
    try {
      const token = localStorage.getItem("ultradia-token");
      const response = await fetch(`${API_URL}/api/projects/apply`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          apply_id: applyIdRef.current,
          name: proposal.project_name,
          actions,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "We couldn't save this project.");
      await onProjectApplied?.();
      toast.success("Project ready", {
        description: `${data.count || actions.length} Commitments added to ${data.project?.name || proposal.project_name}.`,
      });
      setProposal(null);
      setSelected({});
    } catch (err) {
      setError(err.message || "We couldn't finish applying this project. Nothing was lost—try again.");
    } finally {
      setApplying(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6" data-testid="planning-page">
      <header className="mb-6">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-app-action">Planning</p>
        <h1 className={`mt-1 text-3xl font-semibold ${tone.text}`}>Turn an outcome into focused work</h1>
        <p className={`mt-2 max-w-2xl ${tone.muted}`}>
          Use a Project to finish a bounded result. Use a Plan to map a measurable goal across time.
        </p>
      </header>

      <div className={`mb-6 grid grid-cols-2 rounded-2xl border p-1 ${tone.card}`} role="tablist" aria-label="Planning paths">
        {[
          ["projects", "Projects"],
          ["plans", "Plans"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            onClick={() => setMode(value)}
            className={`rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
              mode === value ? "bg-app-action text-[var(--app-on-action)]" : tone.muted
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "projects" ? (
        <section aria-labelledby="projects-heading">
          <div className="mb-5">
            <h2 id="projects-heading" className={`text-xl font-semibold ${tone.text}`}>Projects</h2>
            <p className={`mt-1 text-sm ${tone.muted}`}>
              A finite result with a clear finish line—like “Clean the garage” or “Launch the new website.”
              We’ll suggest concrete Commitments for your review.
            </p>
          </div>

          {!proposal && (
            <form onSubmit={generate} className={`rounded-2xl border p-5 shadow-sm sm:p-7 ${tone.card}`}>
              <label htmlFor="project-description" className={`mb-2 block text-sm font-semibold ${tone.text}`}>
                What result do you want to finish?
              </label>
              <textarea
                id="project-description"
                data-testid="project-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={1000}
                rows={5}
                placeholder="Describe the result in plain language. For example: Clean the garage, sort the tools, donate unused items, and make room for the bikes."
                className={`${inputClass} resize-none ${tone.input}`}
              />
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className={`text-xs ${tone.muted}`}>{description.length}/1000</span>
                <button
                  type="submit"
                  disabled={generating || description.trim().length < 3}
                  data-testid="project-generate"
                  className="rounded-full bg-app-action px-5 py-2.5 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {generating ? "Drafting actions…" : "Suggest project actions"}
                </button>
              </div>
            </form>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-[var(--status-error)]/30 bg-[var(--g-red-tile)] p-4 text-sm text-[var(--status-error)]" role="alert">
              {error}
            </div>
          )}

          {proposal && (
            <div className={`rounded-2xl border p-5 shadow-sm sm:p-7 ${tone.card}`} data-testid="project-review">
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className={`text-xs font-bold uppercase tracking-wide ${tone.muted}`}>Review before saving</p>
                  <label htmlFor="project-name" className={`mt-2 block text-sm font-semibold ${tone.text}`}>Project name</label>
                  <input
                    id="project-name"
                    value={proposal.project_name}
                    onChange={(event) => setProposal({ ...proposal, project_name: event.target.value })}
                    className={`mt-1 max-w-xl ${inputClass} ${tone.input}`}
                  />
                  <p className={`mt-2 text-sm ${tone.muted}`}>{proposal.summary}</p>
                </div>
                <button type="button" onClick={() => setProposal(null)} className={`text-sm font-medium ${tone.muted} hover:text-app-action`}>
                  Start over
                </button>
              </div>

              <div className="space-y-3">
                {proposal.actions.map((action, index) => (
                  <div key={action.action_id || index} className={`rounded-xl border p-4 ${tone.input}`}>
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={!!selected[index]}
                        onChange={(event) => setSelected({ ...selected, [index]: event.target.checked })}
                        aria-label={`Include ${action.title}`}
                        className="mt-1 h-4 w-4 accent-[var(--app-action)]"
                      />
                      <div className="min-w-0 flex-1 space-y-2">
                        <label className={`block text-xs font-semibold ${tone.muted}`}>Commitment</label>
                        <input value={action.title} onChange={(event) => updateAction(index, { title: event.target.value })} className={inputClass} />
                        <label className={`block text-xs ${tone.muted}`}>
                          Definition of done
                          <textarea
                            value={action.description || ""}
                            onChange={(event) => updateAction(index, { description: event.target.value })}
                            rows={2}
                            className={`mt-1 resize-none ${inputClass}`}
                          />
                        </label>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <label className={`text-xs ${tone.muted}`}>
                            Focus minutes
                            <input
                              type="number"
                              min="5"
                              max="180"
                              value={action.estimated_minutes}
                              onChange={(event) => updateAction(index, { estimated_minutes: Number(event.target.value) })}
                              className={`mt-1 ${inputClass}`}
                            />
                          </label>
                          <label className={`text-xs ${tone.muted}`}>
                            Target date
                            <input
                              type="date"
                              min={todayYmd()}
                              value={action.target_date || ""}
                              onChange={(event) => updateAction(index, { target_date: event.target.value || null })}
                              className={`mt-1 ${inputClass}`}
                            />
                          </label>
                          <label className={`text-xs ${tone.muted}`}>
                            Timeframe
                            <input
                              value={action.timeframe || ""}
                              onChange={(event) => updateAction(index, { timeframe: event.target.value })}
                              className={`mt-1 ${inputClass}`}
                              placeholder="This week"
                            />
                          </label>
                        </div>
                      </div>
                      <button type="button" onClick={() => removeAction(index)} className="text-xs font-semibold text-[var(--status-error)] hover:underline">
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-6 flex flex-col-reverse gap-3 border-t border-[var(--border-light)] pt-5 sm:flex-row sm:items-center sm:justify-between">
                <p className={`text-xs ${tone.muted}`}>Uncheck anything you don’t want to turn into a Commitment.</p>
                <button
                  type="button"
                  onClick={apply}
                  disabled={applying || !proposal.actions.some((_, index) => selected[index])}
                  data-testid="project-apply"
                  className="rounded-full bg-app-action px-6 py-3 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {applying ? "Saving project…" : "Apply selected actions"}
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        <section aria-labelledby="plans-heading">
          <div className="mb-5">
            <h2 id="plans-heading" className={`text-xl font-semibold ${tone.text}`}>Plans</h2>
            <p className={`mt-1 max-w-2xl text-sm ${tone.muted}`}>
              A sustained path toward a measurable financial or educational goal. Your saved Sprint Plans and My Plan records stay where they are.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <PlanChoice
              title="Financial goal"
              example="Make $100,000 this year"
              description="Build a durable goal plan with phases, weekly milestones, and focused daily actions."
              button="Open goal planner"
              disabled={!sprintPlansEnabled}
              onClick={() => {
                try { sessionStorage.setItem("ultradia-plan-goal-type", "financial"); } catch {}
                setActiveTab("Sprint Plans");
              }}
              tone={tone}
            />
            <PlanChoice
              title="Educational goal"
              example="Complete my certification by December"
              description="Map study, practice, and milestone work into dated focus objectives."
              button="Open goal planner"
              disabled={!sprintPlansEnabled}
              onClick={() => {
                try { sessionStorage.setItem("ultradia-plan-goal-type", "educational"); } catch {}
                setActiveTab("Sprint Plans");
              }}
              tone={tone}
            />
          </div>
          {!sprintPlansEnabled && (
            <p role="status" className={`mt-3 text-sm ${tone.muted}`}>
              Goal Plans are not available for this account yet. You can still create Projects above.
            </p>
          )}
          <div className={`mt-5 rounded-2xl border p-5 ${tone.card}`}>
            <p className={`font-semibold ${tone.text}`}>Already using My Plan?</p>
            <p className={`mt-1 text-sm ${tone.muted}`}>
              Keep your existing operating-plan calculator and saved data. It remains available as the financial planning workspace.
            </p>
            {operatingPlansEnabled ? (
              <button type="button" onClick={() => setActiveTab("My Plan")} className="mt-4 text-sm font-semibold text-app-action hover:underline">
                Open My Plan →
              </button>
            ) : (
              <p role="status" className={`mt-3 text-sm ${tone.muted}`}>
                My Plan is not available for this account yet.
              </p>
            )}
          </div>
        </section>
      )}
    </main>
  );
}

function PlanChoice({ title, example, description, button, onClick, tone, disabled = false }) {
  return (
    <article className={`rounded-2xl border p-5 shadow-sm sm:p-6 ${tone.card}`}>
      <p className="text-xs font-bold uppercase tracking-wide text-app-action">{title}</p>
      <h3 className={`mt-2 text-lg font-semibold ${tone.text}`}>{example}</h3>
      <p className={`mt-2 text-sm ${tone.muted}`}>{description}</p>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className="mt-5 rounded-full border border-app-action px-4 py-2 text-sm font-semibold text-app-action hover:bg-app-action/5 disabled:cursor-not-allowed disabled:opacity-45"
      >
        {disabled ? "Not available yet" : button}
      </button>
    </article>
  );
}