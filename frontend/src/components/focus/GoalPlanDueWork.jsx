import { useQuery } from "@tanstack/react-query";
import { authFetch } from "../../lib/queryClient";

export const goalPlanUrgency = (urgency) => ["High", "Medium", "Low"].includes(urgency) ? urgency : "Medium";

const urgencyClasses = {
  High: "bg-[var(--g-red-tile)] text-[var(--g-red-dark)]",
  Medium: "bg-[var(--g-yellow-tile)] text-[#b06000]",
  Low: "bg-[var(--g-green-tile)] text-[var(--status-success)]",
};

// Read-only due-work surface. These objectives deliberately remain independent
// of commitments and SprintRoomContext: opening Plans is the only action here.
export default function GoalPlanDueWork({ userId, setActiveTab }) {
  const { data } = useQuery({
    queryKey: ["sprint-plan-due-work", userId || "anonymous"],
    enabled: !!userId,
    retry: false,
    queryFn: async () => {
      try {
        return await authFetch("/api/sprint-plans/today");
      } catch (error) {
        // Feature-gated members receive 404; this card must stay invisible.
        if (error.status === 404) return null;
        throw error;
      }
    },
  });
  const objectives = Array.isArray(data?.objectives) ? data.objectives : [];
  if (!objectives.length) return null;

  return (
    <section className="mb-6 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-4 shadow-sm" aria-labelledby="goal-plan-due-work-title" data-testid="goal-plan-due-work">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-app-action">Goal plans</p>
          <h2 id="goal-plan-due-work-title" className="mt-1 text-base font-semibold text-[var(--ink)]">Due work</h2>
        </div>
        <button type="button" data-testid="goal-plan-open-plans" onClick={() => setActiveTab && setActiveTab("Plans")} className="rounded-full border border-[var(--border-light)] px-3 py-1.5 text-sm font-semibold text-app-action hover:bg-[var(--g-blue-tile)]">
          Open plans
        </button>
      </div>
      <ol className="mt-3 space-y-2">
        {objectives.map((objective, index) => {
          const urgency = goalPlanUrgency(objective.urgency);
          return (
            <li key={objective.objective_id || `${objective.source_goal}-${index}`} data-testid={`goal-plan-due-objective-${objective.objective_id || index}`} className="rounded-xl bg-[var(--section-tint)] px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${urgencyClasses[urgency]}`}>{urgency}</span>
                <span className="text-xs font-medium text-[var(--text-secondary)]">{objective.source_goal}</span>
              </div>
              <p className="mt-1 text-sm font-medium text-[var(--ink)]">{objective.objective}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}