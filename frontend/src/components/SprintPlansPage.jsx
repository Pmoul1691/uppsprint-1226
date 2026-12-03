import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from '@/lib/toast';
import { authenticatedFetch } from "@/utils/session-handler";
import { AiLoadingState, AiSkeleton } from "@/components/ui/AiCallState";
import { deferWithUndo } from '@/lib/undoableAction';

// Last-known-good plan cache: when a network hiccup breaks the initial load,
// members keep their last plan instead of getting dumped back into intake.
// SECURITY: scoped per user, a shared browser must never show member A's
// goal/objectives to member B after an account switch.
const PLAN_CACHE_KEY = "ultradia-sprint-plan-cache-v3";
const readPlanCache = (userId) => {
  try {
    const raw = localStorage.getItem(PLAN_CACHE_KEY);
    const cached = raw ? JSON.parse(raw) : null;
    if (!cached || cached.user_id !== userId || !userId) return null;
    const plans = Array.isArray(cached.plans) ? cached.plans.filter((p) => p?.status !== "archived") : [];
    return { plans, selectedPlanId: plans.some((p) => p.plan_id === cached.selected_plan_id) ? cached.selected_plan_id : plans[0]?.plan_id || null };
  } catch (e) { return null; }
};
const writePlanCache = (userId, plans, selectedPlanId) => {
  try {
    if (!userId) return;
    localStorage.setItem(PLAN_CACHE_KEY, JSON.stringify({
      user_id: userId,
      selected_plan_id: selectedPlanId,
      plans: (plans || []).filter((p) => p?.status !== "archived"),
    }));
  } catch (e) { /* quota, cache is best-effort */ }
};

/**
 * SprintPlansPage, goal-oriented, AI-generated daily sprint plans.
 *
 * Flow (all server-side AI in one call):
 *   intake (goal + target date + days/week)
 *     -> POST /api/sprint-plans (draft) -> POST /{id}/generate
 *     -> verdict "realistic"/"ambitious"  => status "active"  (render timeline)
 *     -> verdict "unrealistic"            => status "needs_confirmation"
 *                                            (feasibility gate: confirm or revise)
 *
 * Editing is surgical: a single objective is PATCHed in place (no plan re-flow);
 * "Regenerate" re-runs the one model call and replaces the objective set.
 *
 * This page is gated server-side (404 when out of cohort); the nav entry is only
 * shown when GET /api/sprint-plans/config returns enabled.
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;
const preferredGoalType = () => {
  try {
    const value = sessionStorage.getItem("ultradia-plan-goal-type");
    sessionStorage.removeItem("ultradia-plan-goal-type");
    return value === "educational" ? value : "financial";
  } catch {
    return "financial";
  }
};

// ---- date helpers (parse YYYY-MM-DD as a LOCAL date, never UTC) ------------- #
const parseYmd = (s) => {
  if (!s || typeof s !== "string") return null;
  const [y, m, d] = s.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
};
const todayYmd = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const fmtDate = (s, opts = { weekday: "short", month: "short", day: "numeric" }) => {
  const d = parseYmd(s);
  return d ? d.toLocaleDateString(undefined, opts) : s;
};
const daysBetween = (fromYmd, toYmd) => {
  const a = parseYmd(fromYmd);
  const b = parseYmd(toYmd);
  if (!a || !b) return null;
  return Math.round((b - a) / 86400000);
};

const VERDICT_META = {
  realistic: { label: "Realistic", cls: "bg-[var(--g-green-tile)] text-[var(--status-success)] border-[#ceead6]", dot: "bg-[var(--status-success)]" },
  ambitious: { label: "Ambitious", cls: "bg-[var(--g-yellow-tile)] text-[var(--warning)] border-[#feefc3]", dot: "bg-[var(--status-warning)]" },
  unrealistic: { label: "Unrealistic", cls: "bg-[var(--g-red-tile)] text-[var(--g-red-dark)] border-[var(--g-red-tile)]", dot: "bg-[var(--status-error)]" },
};
const phaseForPlan = (p) => {
  if (!p || p.status === "draft") return "intake";
  if (p.status === "generating") return "generating";
  if (p.status === "needs_confirmation") return "gate";
  return p.status === "active" ? "timeline" : "intake";
};
export const isCurrentPlanHydration = (requestId, latestRequestId, selectedId, responsePlanId) =>
  requestId === latestRequestId && selectedId === responsePlanId;

// --------------------------------------------------------------------------- #
export default function SprintPlansPage({ isDarkMode, user, setActiveTab }) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [plans, setPlans] = useState([]);
  const [selectedPlanId, setSelectedPlanId] = useState(null);
  const [newPlanMode, setNewPlanMode] = useState(false);
  const [loadedForUserId, setLoadedForUserId] = useState(null);
  const [phase, setPhase] = useState("loading"); // loading | intake | generating | gate | timeline
  const [busyMsg, setBusyMsg] = useState("");

  const userId = user?.user_id || null;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const selectedPlanIdRef = useRef(null);
  const hydrationRequestRef = useRef(0);
  const planOperationRef = useRef(0);
  const selectPlanId = useCallback((id) => {
    selectedPlanIdRef.current = id;
    setSelectedPlanId(id);
  }, []);

  const plan = plans.find((p) => p.plan_id === selectedPlanId) || null;
  const apply = useCallback((p) => {
    if (!p) {
      selectPlanId(null);
      setPhase("intake");
      return;
    }
    setPlans((previous) => {
      const next = previous.some((item) => item.plan_id === p.plan_id)
        ? previous.map((item) => item.plan_id === p.plan_id ? { ...item, ...p } : item)
        : [p, ...previous];
      writePlanCache(userId, next, p.plan_id);
      return next;
    });
    setNewPlanMode(false);
    selectPlanId(p.plan_id);
    setPhase(phaseForPlan(p));
  }, [selectPlanId, userId]);
  const applyIfSelected = useCallback((p) => {
    if (p?.plan_id && selectedPlanIdRef.current === p.plan_id) apply(p);
  }, [apply]);

  const loadPlans = useCallback(async (preferredPlanId, expectedOperationId) => {
    const requestedUserId = userId;
    setLoading(true);
    try {
      const r = await authenticatedFetch(`${API_URL}/api/sprint-plans/list`, {}, navigate);
      // 404 = out of cohort / feature off: keep it invisible on direct navigation.
      if (r.status === 404) { navigate("/"); return; }
      if (!r.ok) throw new Error("load failed");
      const data = await r.json();
      if (userIdRef.current !== requestedUserId || (expectedOperationId != null && expectedOperationId !== planOperationRef.current)) return;
      const nextPlans = Array.isArray(data.plans) ? data.plans.filter((p) => p?.status !== "archived") : [];
      const chosenId = nextPlans.some((p) => p.plan_id === preferredPlanId)
        ? preferredPlanId
        : nextPlans.some((p) => p.plan_id === selectedPlanIdRef.current)
          ? selectedPlanIdRef.current
          : nextPlans[0]?.plan_id || null;
      setPlans(nextPlans);
      selectPlanId(chosenId);
      writePlanCache(userId, nextPlans, chosenId);
      const chosen = nextPlans.find((p) => p.plan_id === chosenId);
      setPhase(phaseForPlan(chosen));
      setLoadedForUserId(userId);
    } catch (e) {
      if (userIdRef.current !== requestedUserId || (expectedOperationId != null && expectedOperationId !== planOperationRef.current)) return;
      // Last known good: a transient load failure should never look like
      // "your plan is gone", fall back to the cached active plan.
      const cached = readPlanCache(userId);
      if (cached?.plans.length) {
        setPlans(cached.plans);
        selectPlanId(cached.selectedPlanId);
        const cachedPlan = cached.plans.find((p) => p.plan_id === cached.selectedPlanId);
        setPhase(phaseForPlan(cachedPlan));
        toast.error("Showing your last saved plan", { description: "Couldn't refresh from the server just now." });
      } else {
        setPlans([]);
        selectPlanId(null);
        setPhase("intake");
      }
      setLoadedForUserId(userId);
    } finally {
      setLoading(false);
    }
  }, [navigate, selectPlanId, userId]);

  useEffect(() => {
    loadPlans();
    return () => {
      hydrationRequestRef.current += 1;
      planOperationRef.current += 1;
    };
  }, [loadPlans]);

  const loadPlan = useCallback(async (planId, operationId) => {
    const r = await authenticatedFetch(`${API_URL}/api/sprint-plans/${planId}`, {}, navigate);
    if (!r.ok) throw new Error("load failed");
    const data = await r.json();
    if (operationId == null || (operationId === planOperationRef.current && selectedPlanIdRef.current === planId)) apply(data.plan);
  }, [apply, navigate]);

  const handlePlanSelect = useCallback(async (summary) => {
    // The list is intentionally compact; hydrate the selected plan so timeline,
    // objectives, and calendar state always belong to the selected plan.
    planOperationRef.current += 1;
    const requestId = ++hydrationRequestRef.current;
    apply(summary);
    try {
      const r = await authenticatedFetch(`${API_URL}/api/sprint-plans/${summary.plan_id}`, {}, navigate);
      if (!r.ok) throw new Error("load failed");
      const data = await r.json();
      // A late detail response must never steal focus from a newer selection.
      if (isCurrentPlanHydration(requestId, hydrationRequestRef.current, selectedPlanIdRef.current, summary.plan_id)) apply(data.plan);
    } catch (e) {
      if (requestId === hydrationRequestRef.current) toast.error("Couldn't refresh that plan", { description: "Showing the last saved details." });
    }
  }, [apply, navigate]);

  // generation (shared by new-plan create+generate and revise+generate)
  const runGenerate = useCallback(async (planId, existingOperationId) => {
    const operationId = existingOperationId ?? ++planOperationRef.current;
    setPhase("generating");
    setBusyMsg("Designing your Sprint Plan…");
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/sprint-plans/${planId}/generate`,
        { method: "POST" },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (operationId !== planOperationRef.current) return;
        toast.error("Couldn't build the plan", { description: data.detail || "Please try again." });
        // fall back to showing the plan as-is (draft) so the user can retry
       await loadPlans(planId, operationId);
        return;
      }
       if (operationId !== planOperationRef.current) return;
       apply(data.plan);
       await loadPlan(planId, operationId).catch(() => {});
    } catch (e) {
      if (operationId !== planOperationRef.current) return;
      toast.error("Network error", { description: "Couldn't reach the planner. Try again." });
       await loadPlans(planId, operationId);
    }
  }, [apply, loadPlan, loadPlans, navigate]);

  const handleCreate = useCallback(async ({ goal, goal_type, target_date, days_per_week }) => {
    const operationId = ++planOperationRef.current;
    setPhase("generating");
    setBusyMsg("Setting up your plan…");
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/sprint-plans`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal, goal_type, target_date, days_per_week }) },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (operationId !== planOperationRef.current) return;
      if (!r.ok) {
        toast.error(r.status === 409 ? "Active plan limit reached" : "Couldn't create the plan", {
          description: r.status === 409 ? "Archive an active plan before starting another." : data.detail || "Check your inputs and try again.",
        });
        setPhase("intake");
        return;
      }
       apply(data.plan);
       await runGenerate(data.plan.plan_id, operationId);
    } catch (e) {
      if (operationId !== planOperationRef.current) return;
      toast.error("Network error", { description: "Couldn't create the plan. Try again." });
      setPhase("intake");
    }
  }, [apply, navigate, runGenerate]);

  const handleRevise = useCallback(async ({ goal, goal_type, target_date, days_per_week }) => {
    if (!plan) return;
    const operationId = ++planOperationRef.current;
    setPhase("generating");
    setBusyMsg("Reworking your plan…");
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/sprint-plans/${plan.plan_id}/revise`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal, goal_type, target_date, days_per_week }) },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (operationId !== planOperationRef.current) return;
      if (!r.ok) {
        toast.error("Couldn't revise the plan", { description: data.detail || "Try again." });
        setPhase("gate");
        return;
      }
      await runGenerate(data.plan.plan_id, operationId);
    } catch (e) {
      if (operationId !== planOperationRef.current) return;
      toast.error("Network error", { description: "Couldn't revise. Try again." });
      setPhase("gate");
    }
  }, [plan, navigate, runGenerate]);

  const handleConfirm = useCallback(async () => {
    if (!plan) return;
    const operationId = ++planOperationRef.current;
    setPhase("generating");
    setBusyMsg("Building your plan…");
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/sprint-plans/${plan.plan_id}/confirm`,
        { method: "POST" },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (operationId !== planOperationRef.current) return;
      if (!r.ok) {
        toast.error("Couldn't confirm", { description: data.detail || "Try again." });
        setPhase("gate");
        return;
      }
      apply(data.plan);
      toast.success("Plan locked in", { description: "Your daily objectives are ready." });
    } catch (e) {
      if (operationId !== planOperationRef.current) return;
      toast.error("Network error", { description: "Try again." });
      setPhase("gate");
    }
  }, [plan, apply, navigate]);

  const handleRegenerate = useCallback(async () => {
    if (!plan) return;
    await runGenerate(plan.plan_id);
  }, [plan, runGenerate]);

  const handleStartAnother = useCallback(() => {
    hydrationRequestRef.current += 1;
    planOperationRef.current += 1;
    setNewPlanMode(true);
    selectPlanId(null);
    setPhase("intake");
  }, [selectPlanId]);

  const handleArchive = useCallback(async () => {
    if (!plan) return;
    if (!(await deferWithUndo('Plan archived.'))) return;
    const operationId = ++planOperationRef.current;
    try {
      const r = await authenticatedFetch(`${API_URL}/api/sprint-plans/${plan.plan_id}`, { method: "DELETE" }, navigate);
      if (operationId !== planOperationRef.current) return;
      if (!r.ok) throw new Error("archive failed");
      const next = plans.filter((item) => item.plan_id !== plan.plan_id);
      const nextId = next[0]?.plan_id || null;
      setPlans(next);
      selectPlanId(nextId);
      writePlanCache(userId, next, nextId);
      const nextPlan = next[0];
      setPhase(phaseForPlan(nextPlan));
      toast.success("Plan archived");
    } catch (e) {
      toast.error("Couldn't archive the plan", { description: "Try again." });
    }
  }, [plan, plans, navigate, selectPlanId, userId]);

  const handleRename = useCallback(async (goal) => {
    if (!plan || !goal.trim()) return;
    const operationId = ++planOperationRef.current;
    const r = await authenticatedFetch(`${API_URL}/api/sprint-plans/${plan.plan_id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal: goal.trim() }),
    }, navigate);
    const data = await r.json().catch(() => ({}));
    if (operationId !== planOperationRef.current) return;
    if (!r.ok) throw new Error(data.detail || "Couldn't rename plan");
    apply(data.plan);
  }, [apply, navigate, plan]);

  const handleObjectiveSaved = useCallback((updated) => {
    setPlans((all) => {
      const prev = all.find((item) => item.plan_id === updated.plan_id || item.daily_objectives?.some((o) => o.objective_id === updated.objective_id));
      if (!prev) return all;
      const next = {
        ...prev,
        daily_objectives: (prev.daily_objectives || []).map((o) =>
          o.objective_id === updated.objective_id ? { ...o, ...updated } : o
        ),
      };
      const result = all.map((item) => item.plan_id === prev.plan_id ? next : item);
      writePlanCache(userId, result, selectedPlanId);
      return result;
    });
  }, [userId, selectedPlanId]);

  // Done/Skip/Undo write-back: merge the updated objective AND the freshly
  // recomputed progress (server is the source of truth for streak/%/on-track).
  const handleObjectiveStatus = useCallback((updated, progress) => {
    setPlans((all) => {
      const prev = all.find((item) => item.daily_objectives?.some((o) => o.objective_id === updated.objective_id));
      if (!prev) return all;
      const next = {
        ...prev,
        daily_objectives: (prev.daily_objectives || []).map((o) =>
          o.objective_id === updated.objective_id ? { ...o, ...updated } : o
        ),
        progress: progress || prev.progress,
      };
      const result = all.map((item) => item.plan_id === prev.plan_id ? next : item);
      writePlanCache(userId, result, selectedPlanId);
      return result;
    });
  }, [userId, selectedPlanId]);

  // ---- render --------------------------------------------------------------- #
  const wrap = "max-w-5xl mx-auto px-4 sm:px-6 py-6";

  if (loading || phase === "loading" || loadedForUserId !== userId) {
    // Skeleton, not a bare spinner, the page shape is stable, show it.
    return (
      <div className={wrap} data-testid="sprint-plans-loading">
        <div className="max-w-2xl mx-auto pt-8">
          <AiSkeleton rows={4} testId="sprint-plans-skeleton" />
        </div>
      </div>
    );
  }

  if (phase === "generating") {
    return (
      <div className={wrap} data-testid="sprint-plans-generating">
        <PlanSwitcher plans={plans} selectedPlanId={selectedPlanId} onSelect={handlePlanSelect} onStartAnother={handleStartAnother} />
        <GeneratingState message={busyMsg} onRetry={loadPlans} />
      </div>
    );
  }

  if (phase === "intake") {
    return (
      <div className={wrap} data-testid="sprint-plans-intake">
        <PlanSwitcher plans={plans} selectedPlanId={selectedPlanId} onSelect={handlePlanSelect} onStartAnother={handleStartAnother} />
        <IntakeForm
          initial={newPlanMode ? null : plan && plan.status === "draft" ? plan : null}
          onSubmit={plan && plan.status === "draft" ? handleRevise : handleCreate}
        />
      </div>
    );
  }

  if (phase === "gate") {
    return (
      <div className={wrap} data-testid="sprint-plans-gate">
        <PlanSwitcher plans={plans} selectedPlanId={selectedPlanId} onSelect={handlePlanSelect} onStartAnother={handleStartAnother} />
        <FeasibilityGate plan={plan} onConfirm={handleConfirm} onRevise={handleRevise} onPlan={applyIfSelected} navigate={navigate} />
      </div>
    );
  }

  // timeline
  return (
    <div className={wrap} data-testid="sprint-plans-timeline">
      <PlanSwitcher plans={plans} selectedPlanId={selectedPlanId} onSelect={handlePlanSelect} onStartAnother={handleStartAnother} />
      <PlanTimeline
        plan={plan}
        onRegenerate={handleRegenerate}
        onArchive={handleArchive}
        onStartAnother={handleStartAnother}
        onRename={handleRename}
        onObjectiveSaved={handleObjectiveSaved}
        onObjectiveStatus={handleObjectiveStatus}
        onPlan={applyIfSelected}
        navigate={navigate}
      />
    </div>
  );
}

// --------------------------------------------------------------------------- #
// Intake form
// --------------------------------------------------------------------------- #
export function PlanSwitcher({ plans, selectedPlanId, onSelect, onStartAnother }) {
  if (!plans.length) return null;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-2 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-2" aria-label="Active plans">
      <span className="shrink-0 px-1 text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">Active plan</span>
      <div className="order-3 flex w-full min-w-0 gap-1 overflow-x-auto sm:order-none sm:flex-1" role="group" aria-label="Choose an active plan" data-testid="plan-switcher">
        {plans.map((item) => (
          <button key={item.plan_id} type="button" data-testid={`plan-switcher-option-${item.plan_id}`} aria-pressed={selectedPlanId === item.plan_id} onClick={() => onSelect(item)} className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${selectedPlanId === item.plan_id ? "bg-app-action text-[var(--app-on-action)]" : "text-[var(--ink)] hover:bg-[var(--section-tint)]"}`}>
            {item.goal}
          </button>
        ))}
      </div>
      <button type="button" data-testid="plan-switcher-start-another" onClick={onStartAnother} className="order-2 ml-auto shrink-0 rounded-full px-3 py-2 text-sm font-semibold text-app-action hover:bg-[var(--g-blue-tile)] sm:order-none sm:ml-0">
        Start another
      </button>
    </div>
  );
}

function IntakeForm({ initial, onSubmit }) {
  const [goalType, setGoalType] = useState(() => initial?.goal_type || preferredGoalType());
  const [goal, setGoal] = useState(initial?.goal || "");
  const [targetDate, setTargetDate] = useState(initial?.target_date || "");
  const [daysPerWeek, setDaysPerWeek] = useState(initial?.days_per_week || 3);
  const minDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  })();

  const valid = goal.trim().length >= 3 && targetDate && targetDate >= minDate && daysPerWeek >= 1;

  const submit = (e) => {
    e.preventDefault();
    if (!valid) return;
    onSubmit({ goal: goal.trim(), goal_type: goalType, target_date: targetDate, days_per_week: Number(daysPerWeek) });
  };

  return (
    <div>
      <div className="mb-6">
        <p className="plans-eyebrow text-xs font-bold tracking-[0.18em] uppercase text-app-action">Plans</p>
        <h1 className="mt-1 text-3xl font-semibold text-[var(--ink)]" style={{ fontFamily: "Roboto, sans-serif" }}>
          What measurable goal are you working toward?
        </h1>
        <p className="mt-2 text-[var(--text-secondary)] max-w-2xl">
          Choose a financial or educational goal and a target date. We’ll map phases, weekly milestones,
          and focused workday actions you can run inside a Sprint Room.
        </p>
        {!initial && <p className="mt-2 text-sm text-[var(--text-secondary)]">This creates a separate plan; your other active plans stay intact.</p>}
      </div>

      <form onSubmit={submit} className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6 sm:p-8 space-y-6 shadow-sm">
        <fieldset>
          <legend className="block text-sm font-semibold text-[var(--ink)] mb-2">Plan type</legend>
          <div className="grid grid-cols-2 gap-3" data-testid="intake-goal-type">
            {[
              ["financial", "Financial", "Make $100,000 this year"],
              ["educational", "Educational", "Complete my certification by December"],
            ].map(([value, label, example]) => (
              <button
                key={value}
                type="button"
                aria-pressed={goalType === value}
                onClick={() => setGoalType(value)}
                className={`min-h-11 rounded-xl border p-3 text-left transition-colors ${
                  goalType === value
                    ? "border-app-action bg-app-action/10"
                    : "border-[var(--border-light)] hover:border-app-action/40"
                }`}
              >
                <span className="block text-sm font-semibold text-[var(--ink)]">{label}</span>
                <span className="mt-1 block text-xs text-[var(--text-secondary)]">{example}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Your goal</label>
          <textarea
            data-testid="intake-goal"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            maxLength={500}
            rows={3}
            placeholder={goalType === "financial"
              ? "For example: Earn $100,000 in consulting revenue this year"
              : "For example: Complete my project-management certification by December"}
            className="w-full rounded-xl border border-[var(--border-light)] px-4 py-3 text-[var(--ink)] placeholder-[var(--text-light)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action resize-none"
          />
          <p className="mt-1 text-xs text-[var(--text-light)]">{goal.length}/500, be specific about the outcome.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Target date</label>
            <input
              data-testid="intake-target-date"
              type="date"
              value={targetDate}
              min={minDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-light)] px-4 py-3 text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action"
            />
          </div>
          <div>
            <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Sprint days per week</label>
            <div className="flex flex-wrap gap-2" data-testid="intake-days-per-week">
              {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setDaysPerWeek(n)}
                  className={`min-h-11 min-w-11 rounded-full text-sm font-semibold transition-colors ${
                    Number(daysPerWeek) === n
                      ? "bg-[#202124] text-white"
                      : "bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[#e8eaed]"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-[var(--text-light)]">
              3 = sustainable rhythm. Increase for aggressive timelines.
            </p>
          </div>
        </div>

        <PlanPreviewMock />

        <div className="pt-2">
          <button
            type="submit"
            data-testid="intake-submit"
            disabled={!valid}
            className="inline-flex items-center gap-2 rounded-full bg-app-action px-6 py-3 text-[var(--app-on-action)] font-semibold transition-colors hover:bg-app-action-hover disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Build my plan
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
            </svg>
          </button>
          <p className="mt-3 text-xs text-[var(--text-light)]">One AI call designs the roadmap. You can edit any workday action after.</p>
        </div>
      </form>
    </div>
  );
}

// --------------------------------------------------------------------------- #
// Static preview mock, shows the shape of a finished plan before commit so the
// intake screen isn't a blank leap of faith. Purely illustrative (no AI, no data).
// --------------------------------------------------------------------------- #
function PlanPreviewMock() {
  const rows = [
    { day: "Day 1", w: "w-4/5" },
    { day: "Day 2", w: "w-3/5" },
    { day: "Day 3", w: "w-2/3" },
  ];
  return (
    <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] p-5" data-testid="intake-preview-mock">
      <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-light)]">Preview</p>
      <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
        Once you build it, your plan lays out one focused Commitment per Sprint day, like this:
      </p>
      <ul className="mt-3 space-y-2" aria-hidden="true">
        {rows.map((r) => (
          <li key={r.day} className="flex items-center gap-3 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2.5">
            <span className="shrink-0 rounded-md bg-[var(--section-tint)] px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">
              {r.day}
            </span>
            <span className="flex-1 min-w-0 space-y-1.5">
              <span className={`block h-2.5 rounded-full bg-[#e8eaed] ${r.w}`} />
              <span className="block h-2 rounded-full bg-[#eef0f2] w-1/3" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --------------------------------------------------------------------------- #
// Generating state
// --------------------------------------------------------------------------- #
function GeneratingState({ message, onRetry }) {
  // Shared AI-call loading contract: progressive messages + honest 15s
  // timeout escape hatch (retry re-checks the server; generation itself keeps
  // running server-side, so a late success still lands on reload).
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="min-h-[44vh] flex flex-col justify-center">
      <AiLoadingState
        elapsed={elapsed}
        slow={elapsed >= 15}
        onRetry={onRetry}
        messages={[
          message || "Designing your Sprint Plan…",
          "Mapping your goal into phases and weekly milestones…",
          "Writing one focused Commitment per Sprint day…",
          "Almost there…",
        ]}
        testId="sprint-plans-generating-state"
      />
    </div>
  );
}

// --------------------------------------------------------------------------- #
// Feasibility gate (verdict === unrealistic)
// --------------------------------------------------------------------------- #
export function FeasibilityGate({ plan, onConfirm, onRevise, onPlan, navigate }) {
  const [showRevise, setShowRevise] = useState(false);
  const [updatingObjectiveId, setUpdatingObjectiveId] = useState(null);
  const f = plan?.feasibility || {};
  const meta = VERDICT_META[f.verdict] || VERDICT_META.unrealistic;
  const pendingObjectives = Array.isArray(plan?.pending_objectives)
    ? plan.pending_objectives
    : Array.isArray(plan?.daily_objectives) ? plan.daily_objectives : [];

  const updateUrgency = async (pendingObjectiveId, urgency) => {
    setUpdatingObjectiveId(pendingObjectiveId);
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/sprint-plans/${plan.plan_id}/pending-objectives/${pendingObjectiveId}`,
        { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ urgency }) },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.detail || "Try again.");
      onPlan(data.plan);
    } catch (e) {
      toast.error("Couldn't update urgency", { description: e.message || "Try again." });
    } finally {
      setUpdatingObjectiveId(null);
    }
  };

  if (showRevise) {
    return (
      <div>
        <button
          onClick={() => setShowRevise(false)}
          className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-app-action hover:underline"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Back
        </button>
        <h1 className="text-2xl font-semibold text-[var(--ink)] mb-1" style={{ fontFamily: "Roboto, sans-serif" }}>
          Adjust your plan
        </h1>
        <p className="text-[var(--text-secondary)] mb-6">Change any of these and we'll re-plan with one AI call.</p>
        <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6 sm:p-8 shadow-sm">
          <IntakeFormInline plan={plan} onSubmit={onRevise} submitLabel="Re-plan" />
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <p className="text-xs font-bold tracking-[0.18em] uppercase text-app-action">Feasibility check</p>
        <h1 className="mt-1 text-3xl font-semibold text-[var(--ink)]" style={{ fontFamily: "Roboto, sans-serif" }}>
          Let's be honest about this timeline
        </h1>
      </div>

      <div className="bg-[var(--surface)] rounded-2xl border border-[var(--border-light)] p-6 sm:p-8 shadow-sm">
        <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold uppercase tracking-wide ${meta.cls}`}>
          <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
          {meta.label}
        </span>

        <p className="mt-4 text-lg text-[var(--ink)] leading-relaxed">{f.note || "This goal may not fit the timeline you set."}</p>

        {f.suggested_adjustment && (
          <div className="mt-4 rounded-xl bg-[var(--g-blue-tile)] border border-[#d2e3fc] px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-app-action mb-1">Suggested change</p>
            <p className="text-sm text-[var(--ink)]">{f.suggested_adjustment}</p>
          </div>
        )}

        {pendingObjectives.length > 0 && (
          <section className="mt-5" aria-labelledby="pending-actions-heading">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="pending-actions-heading" className="text-sm font-bold text-[var(--ink)]">Generated workday actions</h2>
              <p className="text-xs text-[var(--text-light)]">Set urgency before building</p>
            </div>
            <div className="mt-2 space-y-2">
              {pendingObjectives.map((objective) => {
                const urgency = ["High", "Medium", "Low"].includes(objective.urgency) ? objective.urgency : "Medium";
                const objectiveId = objective.pending_objective_id || objective.objective_id;
                return (
                  <div key={objectiveId} className="flex flex-col gap-2 rounded-xl border border-[var(--border-light)] bg-[var(--section-tint)] px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm font-medium text-[var(--ink)]">{objective.objective}</p>
                    <label className="flex shrink-0 items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                      Urgency
                      <select
                        data-testid={`pending-objective-urgency-${objectiveId}`}
                        value={urgency}
                        disabled={updatingObjectiveId === objectiveId}
                        onChange={(e) => updateUrgency(objectiveId, e.target.value)}
                        className="rounded-lg border border-[var(--border-light)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--ink)] disabled:opacity-50"
                      >
                        <option value="High">High</option>
                        <option value="Medium">Medium</option>
                        <option value="Low">Low</option>
                      </select>
                    </label>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <div className="mt-5 grid grid-cols-3 gap-3 text-center">
          <GateStat label="Goal" value={plan.goal} small />
          <GateStat label="Target" value={fmtDate(plan.target_date)} />
          <GateStat label="Days/week" value={String(plan.days_per_week)} />
        </div>

        <div className="mt-6 flex flex-col sm:flex-row gap-3">
          <button
            data-testid="gate-revise"
            onClick={() => setShowRevise(true)}
            className="flex-1 rounded-full bg-app-action px-6 py-3 text-[var(--app-on-action)] font-semibold hover:bg-app-action-hover transition-colors"
          >
            Adjust the plan
          </button>
          <button
            data-testid="gate-confirm"
            onClick={onConfirm}
            className="flex-1 rounded-full border border-[var(--border-light)] px-6 py-3 text-[var(--ink)] font-semibold hover:bg-[var(--section-tint)] transition-colors"
          >
            Build it anyway
          </button>
        </div>
        <p className="mt-3 text-xs text-[var(--text-light)] text-center">
          You can stretch goals, just know it's a reach. "Build it anyway" keeps your inputs as-is.
        </p>
      </div>
    </div>
  );
}

function GateStat({ label, value, small }) {
  return (
    <div className="rounded-xl bg-[var(--section-tint)] border border-[var(--border-light)] px-3 py-3">
      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-light)]">{label}</p>
      <p className={`mt-1 font-semibold text-[var(--ink)] ${small ? "text-xs line-clamp-2" : "text-sm"}`}>{value}</p>
    </div>
  );
}

// Inline intake used inside the gate's revise panel (controlled by parent plan).
function IntakeFormInline({ plan, onSubmit, submitLabel = "Re-plan" }) {
  return <IntakeFieldset initial={plan} onSubmit={onSubmit} submitLabel={submitLabel} />;
}

function IntakeFieldset({ initial, onSubmit, submitLabel }) {
  const [goal, setGoal] = useState(initial?.goal || "");
  const [goalType, setGoalType] = useState(
    ["financial", "educational"].includes(initial?.goal_type) ? initial.goal_type : "financial"
  );
  const [targetDate, setTargetDate] = useState(initial?.target_date || "");
  const [daysPerWeek, setDaysPerWeek] = useState(initial?.days_per_week || 3);
  const minDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  })();
  const valid = goal.trim().length >= 3 && targetDate && targetDate >= minDate && daysPerWeek >= 1;
  const submit = (e) => {
    e.preventDefault();
    if (!valid) return;
    onSubmit({ goal: goal.trim(), goal_type: goalType, target_date: targetDate, days_per_week: Number(daysPerWeek) });
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset>
        <legend className="block text-sm font-semibold text-[var(--ink)] mb-2">Goal type</legend>
        <div className="grid grid-cols-2 gap-2">
          {[["financial", "Financial"], ["educational", "Educational"]].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={goalType === value}
              onClick={() => setGoalType(value)}
              className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${
                goalType === value
                  ? "border-app-action bg-app-action/10 text-app-action"
                  : "border-[var(--border-light)] text-[var(--text-secondary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Your goal</label>
        <textarea
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
          maxLength={500}
          rows={3}
          className="w-full rounded-xl border border-[var(--border-light)] px-4 py-3 text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action resize-none"
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Target date</label>
          <input
            type="date"
            value={targetDate}
            min={minDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="w-full rounded-xl border border-[var(--border-light)] px-4 py-3 text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action"
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-[var(--ink)] mb-1.5">Sprint days per week</label>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setDaysPerWeek(n)}
                className={`min-h-11 min-w-11 rounded-full text-sm font-semibold transition-colors ${
                  Number(daysPerWeek) === n ? "bg-[#202124] text-white" : "bg-[var(--section-tint)] text-[var(--text-secondary)] hover:bg-[#e8eaed]"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      </div>
      <button
        type="submit"
        disabled={!valid}
        className="rounded-full bg-app-action px-6 py-3 text-[var(--app-on-action)] font-semibold hover:bg-app-action-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        {submitLabel}
      </button>
    </form>
  );
}

// --------------------------------------------------------------------------- #
// Plan timeline (status === active)
// --------------------------------------------------------------------------- #
function UrgencyBadge({ urgency }) {
  const value = ["High", "Medium", "Low"].includes(urgency) ? urgency : "Medium";
  const classes = {
    High: "bg-[var(--g-red-tile)] text-[var(--g-red-dark)]",
    Medium: "bg-[var(--g-yellow-tile)] text-[var(--warning)]",
    Low: "bg-[var(--g-green-tile)] text-[var(--status-success)]",
  };
  return <span data-testid={`urgency-${value.toLowerCase()}`} className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${classes[value]}`}>{value}</span>;
}

function PlanTimeline({ plan, onRegenerate, onArchive, onStartAnother, onRename, onObjectiveSaved, onObjectiveStatus, onPlan, navigate }) {
  const [renaming, setRenaming] = useState(false);
  const [goal, setGoal] = useState(plan.goal);
  const [renameBusy, setRenameBusy] = useState(false);
  const f = plan.feasibility || {};
  const meta = VERDICT_META[f.verdict] || VERDICT_META.ambitious;
  const today = todayYmd();
  const objectives = plan.daily_objectives || [];
  const total = objectives.length;
  const done = objectives.filter((o) => o.status === "done").length;
  const daysLeft = daysBetween(today, plan.target_date);

  // Server-computed progress (streak, %, on-track) is authoritative; fall back
  // to a local count if it isn't present (e.g. an older cached response).
  const pr = plan.progress || {
    total,
    done,
    skipped: objectives.filter((o) => o.status === "skipped").length,
    pct_complete: total ? Math.round((done / total) * 100) : 0,
    streak: 0,
    days_remaining: daysLeft != null ? Math.max(daysLeft, 0) : null,
    on_track: null,
  };

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6">
        <div className="min-w-0">
          <p className="text-xs font-bold tracking-[0.18em] uppercase text-app-action">Your goal plan</p>
          {renaming ? (
            <form className="mt-1 flex gap-2" onSubmit={async (e) => {
              e.preventDefault();
              setRenameBusy(true);
              try { await onRename(goal); setRenaming(false); toast.success("Plan renamed"); }
              catch (e) { toast.error("Couldn't rename the plan", { description: e.message }); }
              finally { setRenameBusy(false); }
            }}>
              <label className="sr-only" htmlFor="plan-goal">Plan name</label>
              <input id="plan-goal" data-testid="plan-rename-input" value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={500} className="w-full rounded-lg border border-[var(--border-light)] px-3 py-2 text-xl font-semibold text-[var(--ink)]" />
              <button data-testid="plan-rename-save" disabled={renameBusy || !goal.trim()} className="rounded-full bg-app-action px-3 text-sm font-semibold text-[var(--app-on-action)] disabled:opacity-50">Save</button>
            </form>
          ) : (
            <h1 className="mt-1 text-2xl sm:text-3xl font-semibold text-[var(--ink)]" style={{ fontFamily: "Roboto, sans-serif" }}>{plan.goal}</h1>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${meta.cls}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
              {meta.label}
            </span>
            <span>·</span>
            <span>Target {fmtDate(plan.target_date, { month: "short", day: "numeric", year: "numeric" })}</span>
            {daysLeft != null && daysLeft >= 0 && (<><span>·</span><span>{daysLeft} day{daysLeft === 1 ? "" : "s"} left</span></>)}
            <span>·</span>
            <span>{plan.days_per_week}×/week</span>
            {plan.goal_type && plan.goal_type !== "general" && (
              <><span>·</span><span className="capitalize">{plan.goal_type}</span></>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            data-testid="plan-regenerate"
            onClick={onRegenerate}
            title="Re-run the planner (replaces all objectives)"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-light)] px-3 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)] transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Regenerate
          </button>
          <button
            data-testid="plan-rename"
            onClick={() => { setGoal(plan.goal); setRenaming(true); }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-light)] px-3 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)] transition-colors"
          >
            Rename
          </button>
          <button
            data-testid="plan-start-another"
            onClick={onStartAnother}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-light)] px-3 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)] transition-colors"
          >
            Start another
          </button>
          <button
            data-testid="plan-archive"
            onClick={onArchive}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-light)] px-3 py-2 text-sm font-semibold text-[var(--g-red-dark)] hover:bg-[var(--g-red-tile)] transition-colors"
          >
            Archive
          </button>
        </div>
      </div>

      {/* Progress strip */}
      <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 mb-6 shadow-sm" data-testid="plan-progress">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-[var(--ink)]">Progress</p>
            {pr.complete ? (
              <span className="rounded-full bg-[var(--g-green-tile)] text-[var(--status-success)] text-[10px] font-bold uppercase tracking-wide px-2 py-0.5">Complete</span>
            ) : pr.on_track === true ? (
              <span className="rounded-full bg-[var(--g-green-tile)] text-[var(--status-success)] text-[10px] font-bold uppercase tracking-wide px-2 py-0.5">On track</span>
            ) : pr.on_track === false ? (
              <span className="rounded-full bg-[var(--g-yellow-tile)] text-[var(--warning)] text-[10px] font-bold uppercase tracking-wide px-2 py-0.5">Behind</span>
            ) : null}
          </div>
          <p className="text-sm text-[var(--text-secondary)]">{pr.done} of {pr.total} objectives done</p>
        </div>
        <div className="h-2.5 rounded-full bg-[#e8eaed] overflow-hidden">
          <div className="h-full bg-app-action rounded-full transition-all" style={{ width: `${pr.pct_complete || 0}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-3">
          <ProgressStat label="Complete" value={`${pr.pct_complete || 0}%`} />
          <ProgressStat label="Streak" value={`${pr.streak || 0} day${pr.streak === 1 ? "" : "s"}`} accent={pr.streak > 0} />
          <ProgressStat label="Days left" value={pr.days_remaining != null ? String(pr.days_remaining) : "·"} />
        </div>
      </div>

      {/* Google Calendar sync (opt-in) */}
      <CalendarSync plan={plan} onPlan={onPlan} navigate={navigate} />

      {f.note && (
        <div className="rounded-xl bg-[var(--section-tint)] border border-[var(--border-light)] px-4 py-3 mb-6">
          <p className="text-sm text-[var(--text-secondary)]"><span className="font-semibold text-[var(--ink)]">Coach's read: </span>{f.note}</p>
        </div>
      )}

      {/* Phases */}
      {Array.isArray(plan.phases) && plan.phases.length > 0 && (
        <section className="mb-7">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)] mb-3">Phases</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {plan.phases.map((p, i) => (
              <div key={i} className="rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-4 shadow-sm">
                <p className="text-xs font-bold uppercase tracking-wide text-app-action">Phase {i + 1}</p>
                <div className="mt-1 flex items-center justify-between gap-2"><p className="font-semibold text-[var(--ink)]">{p.name}</p><UrgencyBadge urgency={p.urgency} /></div>
                {(p.start_date || p.end_date) && (
                  <p className="mt-0.5 text-xs text-[var(--text-light)]">{fmtDate(p.start_date)} – {fmtDate(p.end_date)}</p>
                )}
                {p.aim && <p className="mt-2 text-sm text-[var(--text-secondary)]">{p.aim}</p>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Weekly milestones */}
      {Array.isArray(plan.weekly_milestones) && plan.weekly_milestones.length > 0 && (
        <section className="mb-7">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)] mb-3">Weekly milestones</h2>
          <div className="space-y-2">
            {plan.weekly_milestones.map((m, i) => (
              <div key={i} className="rounded-xl border border-[var(--border-light)] bg-[var(--surface)] p-4 shadow-sm flex items-start gap-3">
                <div className="shrink-0 w-16 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-light)]">Week of</p>
                  <p className="text-sm font-semibold text-[var(--ink)]">{fmtDate(m.week_start, { month: "short", day: "numeric" })}</p>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2"><p className="font-medium text-[var(--ink)]">{m.milestone}</p><UrgencyBadge urgency={m.urgency} /></div>
                  {m.target_metric && <p className="mt-0.5 text-xs text-app-action font-semibold">Target: {m.target_metric}</p>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Daily objectives */}
      <section>
        <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--text-secondary)] mb-3">Workday actions</h2>
        <div className="space-y-3">
          {objectives.map((o) => (
            <ObjectiveCard
              key={o.objective_id}
              objective={o}
              planId={plan.plan_id}
              isToday={o.date === today}
              onSaved={onObjectiveSaved}
              onStatus={onObjectiveStatus}
              navigate={navigate}
            />
          ))}
          {objectives.length === 0 && (
            <p className="text-sm text-[var(--text-light)]">No objectives yet. Try regenerating the plan.</p>
          )}
        </div>
      </section>
    </div>
  );
}

// --------------------------------------------------------------------------- #
// Objective card with inline editor (PATCH single objective, no re-flow)
// --------------------------------------------------------------------------- #
function ObjectiveCard({ objective: o, planId, isToday, onSaved, onStatus, navigate }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [objective, setObjective] = useState(o.objective);
  const [dod, setDod] = useState(o.definition_of_done);
  const [why, setWhy] = useState(o.why_today || "");
  const [est, setEst] = useState(o.est_minutes || 75);
  const [urgency, setUrgency] = useState(["High", "Medium", "Low"].includes(o.urgency) ? o.urgency : "Medium");

  const setStatus = async (status) => {
    setStatusBusy(true);
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/sprint-plans/${planId}/objectives/${o.objective_id}/status`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error("Couldn't update", { description: data.detail || "Try again." });
        return;
      }
      onStatus && onStatus(data.objective, data.progress);
      toast.success(status === "done" ? "Marked done" : status === "skipped" ? "Marked skipped" : "Reset to pending");
    } catch (e) {
      toast.error("Network error", { description: "Try again." });
    } finally {
      setStatusBusy(false);
    }
  };

  const reset = () => {
    setObjective(o.objective);
    setDod(o.definition_of_done);
    setWhy(o.why_today || "");
    setEst(o.est_minutes || 75);
    setUrgency(["High", "Medium", "Low"].includes(o.urgency) ? o.urgency : "Medium");
  };

  const save = async () => {
    if (!objective.trim()) {
      toast.error("Objective can't be empty");
      return;
    }
    setSaving(true);
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/sprint-plans/${planId}/objectives/${o.objective_id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            objective: objective.trim(),
            definition_of_done: dod.trim(),
            why_today: why.trim(),
            est_minutes: Number(est) || 75,
            urgency,
          }),
        },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error("Couldn't save", { description: data.detail || "Try again." });
        return;
      }
      onSaved(data.objective);
      setEditing(false);
      toast.success("Objective updated");
    } catch (e) {
      toast.error("Network error", { description: "Try again." });
    } finally {
      setSaving(false);
    }
  };

  const statusMeta = {
    done: { label: "Done", cls: "bg-[var(--g-green-tile)] text-[var(--status-success)]" },
    skipped: { label: "Skipped", cls: "bg-[var(--g-red-tile)] text-[var(--g-red-dark)]" },
    pending: { label: "Pending", cls: "bg-[var(--section-tint)] text-[var(--text-secondary)]" },
  }[o.status] || { label: o.status, cls: "bg-[var(--section-tint)] text-[var(--text-secondary)]" };

  return (
    <div
      className={`rounded-xl border bg-[var(--surface)] p-4 shadow-sm transition-colors ${
        isToday ? "border-app-action ring-1 ring-app-action/30" : "border-[var(--border-light)]"
      }`}
      data-testid="objective-card"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-light)]">{fmtDate(o.date)}</span>
          {isToday && (
            <span className="rounded-full bg-app-action text-[var(--app-on-action)] text-[10px] font-bold uppercase tracking-wide px-2 py-0.5">Today</span>
          )}
          <span className={`rounded-full text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 ${statusMeta.cls}`}>{statusMeta.label}</span>
           <UrgencyBadge urgency={o.urgency} />
        </div>
        {!editing && (
          <button
            data-testid="objective-edit"
            onClick={() => setEditing(true)}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-app-action hover:bg-[var(--g-blue-tile)] transition-colors"
            title="Edit this objective"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
          </button>
        )}
      </div>

      {!editing ? (
        <div className="mt-2">
          <p className="font-semibold text-[var(--ink)]">{o.objective}</p>
          {o.definition_of_done && (
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--ink)]">Done when: </span>{o.definition_of_done}
            </p>
          )}
          {o.why_today && <p className="mt-1 text-xs text-[var(--text-light)] italic">{o.why_today}</p>}
          <p className="mt-2 text-xs text-[var(--text-light)]">~{o.est_minutes || 75} min focus block</p>

          <div className="mt-3 flex items-center gap-2" data-testid="objective-status-actions">
            {o.status === "pending" ? (
              <>
                <button
                  data-testid="objective-mark-done"
                  onClick={() => setStatus("done")}
                  disabled={statusBusy}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--g-green-tile)] px-3 py-1.5 text-sm font-semibold text-[var(--status-success)] hover:bg-[#ceead6] disabled:opacity-50 transition-colors"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  Mark done
                </button>
                <button
                  data-testid="objective-skip"
                  onClick={() => setStatus("skipped")}
                  disabled={statusBusy}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border-light)] px-3 py-1.5 text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--section-tint)] disabled:opacity-50 transition-colors"
                >
                  Skip
                </button>
              </>
            ) : (
              <button
                data-testid="objective-undo"
                onClick={() => setStatus("pending")}
                disabled={statusBusy}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--border-light)] px-3 py-1.5 text-sm font-semibold text-app-action hover:bg-[var(--g-blue-tile)] disabled:opacity-50 transition-colors"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h10a5 5 0 015 5v1m-15-6l4-4m-4 4l4 4" />
                </svg>
                Undo
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Objective</label>
            <textarea
              data-testid="edit-objective"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              maxLength={400}
              rows={2}
              className="w-full rounded-lg border border-[var(--border-light)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action resize-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Definition of done</label>
            <textarea
              value={dod}
              onChange={(e) => setDod(e.target.value)}
              maxLength={600}
              rows={2}
              className="w-full rounded-lg border border-[var(--border-light)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action resize-none"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Why today (optional)</label>
              <input
                value={why}
                onChange={(e) => setWhy(e.target.value)}
                maxLength={300}
                className="w-full rounded-lg border border-[var(--border-light)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Minutes</label>
              <input
                type="number"
                min={1}
                max={480}
                value={est}
                onChange={(e) => setEst(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-light)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1" htmlFor={`objective-urgency-${o.objective_id}`}>Urgency</label>
              <select id={`objective-urgency-${o.objective_id}`} data-testid="objective-urgency" value={urgency} onChange={(e) => setUrgency(e.target.value)} className="w-full rounded-lg border border-[var(--border-light)] px-3 py-2 text-sm text-[var(--ink)]">
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              data-testid="objective-save"
              onClick={save}
              disabled={saving}
              className="rounded-full bg-app-action px-4 py-2 text-sm text-[var(--app-on-action)] font-semibold hover:bg-app-action-hover disabled:opacity-50 transition-colors"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button
              onClick={() => { reset(); setEditing(false); }}
              disabled={saving}
              className="rounded-full border border-[var(--border-light)] px-4 py-2 text-sm text-[var(--ink)] font-semibold hover:bg-[var(--section-tint)] transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- #
// Progress stat tile
// --------------------------------------------------------------------------- #
function ProgressStat({ label, value, accent }) {
  return (
    <div className="rounded-xl bg-[var(--section-tint)] border border-[var(--border-light)] px-3 py-2.5 text-center">
      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-light)]">{label}</p>
      <p className={`mt-0.5 text-base font-semibold ${accent ? "text-app-action" : "text-[var(--ink)]"}`}>{value}</p>
    </div>
  );
}

// --------------------------------------------------------------------------- #
// Google Calendar sync (opt-in, per plan)
// --------------------------------------------------------------------------- #
function CalendarSync({ plan, onPlan, navigate }) {
  const settings = plan.settings || {};
  const enabled = !!settings.calendar_sync_enabled;
  const [time, setTime] = useState(settings.default_sprint_time || "09:00");
  const [busy, setBusy] = useState(false);
  const [needsConnect, setNeedsConnect] = useState(false);

  const post = async (body, kind) => {
    setBusy(true);
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/sprint-plans/${plan.plan_id}/calendar`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (r.status === 400 && (data.detail || "").includes("isn't connected")) {
          setNeedsConnect(true);
        }
        toast.error("Calendar sync", { description: data.detail || "Couldn't update calendar sync." });
        return;
      }
      setNeedsConnect(false);
      if (data.plan) onPlan(data.plan);
      const cal = data.calendar || {};
      if (kind === "enable") {
        const n = cal.created || 0;
        toast.success("Calendar sync on", {
          description: n ? `Added ${n} upcoming sprint${n === 1 ? "" : "s"} to your Google Calendar.` : "Upcoming sprints will appear on your Google Calendar.",
        });
      } else if (kind === "disable") {
        toast.success("Calendar sync off", { description: "Future Sprint events were removed." });
      } else {
        toast.success("Sprint time updated", { description: "Your upcoming events were rescheduled." });
      }
    } catch (e) {
      toast.error("Network error", { description: "Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 mb-6 shadow-sm" data-testid="plan-calendar-sync">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <svg className="h-4 w-4 text-app-action" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            <p className="text-sm font-semibold text-[var(--ink)]">Google Calendar sync</p>
            {enabled && (
              <span className="rounded-full bg-[var(--g-green-tile)] text-[var(--status-success)] text-[10px] font-bold uppercase tracking-wide px-2 py-0.5">On</span>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Add your upcoming daily objectives to your calendar as focus blocks. Uses your existing Google connection.
          </p>
          {needsConnect && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-app-action/30 bg-app-action/10 px-3 py-2.5">
              <p className="text-xs text-[var(--ink)] flex-1">Connect Google Calendar to enable sync.</p>
              <button
                onClick={() => {
                  const dest = encodeURIComponent(window.location.href);
                  window.location.href = `${API_URL}/api/oauth/start/google?purpose=calendar&include_granted_scopes=true&final_destination=${dest}`;
                }}
                className="shrink-0 rounded-lg bg-app-action px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-app-action-hover"
              >
                Connect Google
              </button>
            </div>
          )}
        </div>
        <button
          data-testid="calendar-toggle"
          role="switch"
          aria-checked={enabled}
          disabled={busy}
          onClick={() => post(enabled ? { enabled: false } : { enabled: true, default_sprint_time: time }, enabled ? "disable" : "enable")}
          className={`shrink-0 relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50 ${enabled ? "bg-app-action" : "bg-[#dadce0]"}`}
        >
          <span className={`inline-block h-5 w-5 transform rounded-full bg-[var(--surface)] shadow transition-transform ${enabled ? "translate-x-5" : "translate-x-0.5"}`} />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">Sprint start time</label>
          <input
            data-testid="calendar-time"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="rounded-lg border border-[var(--border-light)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-app-action/40 focus:border-app-action"
          />
        </div>
        {enabled && (
          <button
            data-testid="calendar-update-time"
            onClick={() => post({ enabled: true, default_sprint_time: time }, "update")}
            disabled={busy || time === (settings.default_sprint_time || "09:00")}
            className="rounded-full border border-[var(--border-light)] px-4 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--section-tint)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Update time
          </button>
        )}
      </div>
    </div>
  );
}
