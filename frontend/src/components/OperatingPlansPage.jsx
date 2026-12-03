import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from '@/lib/toast';
import { authenticatedFetch } from "@/utils/session-handler";
import OperatingPlanTemplate from "./OperatingPlanTemplate";
import { FunnelChart, Funnel, LabelList, Cell, Tooltip, ResponsiveContainer } from "recharts";
import { deferWithUndo } from '@/lib/undoableAction';

// Task #27: My Plan must never spin forever. A hard timeout of 30 s on initial
// load and 60 s on generation transitions the user to the intake/error state
// rather than leaving them on an infinite spinner.
const LOAD_TIMEOUT_MS = 30_000;
const GENERATE_TIMEOUT_MS = 60_000;

// Task #26 / Task #27: Last-known-good plan cache, mirroring Sprint Plans.
// Security: scoped per user_id so a shared browser never leaks plan A to user B.
const OP_CACHE_KEY = "ultradia-op-plan-cache-v1";
const readOpCache = (userId) => {
  try {
    const raw = localStorage.getItem(OP_CACHE_KEY);
    const cached = raw ? JSON.parse(raw) : null;
    if (!cached || cached.user_id !== userId || !userId) return null;
    return cached.plan || null;
  } catch (e) { return null; }
};
const writeOpCache = (userId, p) => {
  try {
    if (!userId || !p) return;
    localStorage.setItem(OP_CACHE_KEY, JSON.stringify({ user_id: userId, plan: p }));
  } catch (e) { /* quota; cache is best-effort */ }
};

// Industry funnel templates for the GENERIC (AI-designed) plan form only.
// These pre-fill the intake conversion rates so a member gets a sensible starting
// funnel without an AI call to shape it. Faithful kinds (RE/FA/SB) have their own
// backend engines and are unaffected. Rates are stage->next conversion fractions.
const FUNNEL_TEMPLATES = {
  none: { label: "No template", industry: "", role: "", stages: [] },
  real_estate: {
    label: "Real estate",
    industry: "Real estate",
    role: "Agent",
    // Contacts -> Showings -> Offers -> Closings
    stages: [
      { stage: "Contacts", rate: 0.15 },
      { stage: "Showings", rate: 0.30 },
      { stage: "Offers", rate: 0.50 },
      { stage: "Closings" },
    ],
  },
  coaching: {
    label: "Coaching",
    industry: "Coaching",
    role: "Coach",
    // Outreach -> Discovery calls -> Proposals -> Clients
    stages: [
      { stage: "Outreach conversations", rate: 0.25 },
      { stage: "Discovery calls", rate: 0.40 },
      { stage: "Proposals", rate: 0.50 },
      { stage: "Signed clients" },
    ],
  },
  freelance: {
    label: "Freelance",
    industry: "Freelance",
    role: "Freelancer",
    // Leads -> Pitches -> Proposals -> Projects
    stages: [
      { stage: "Leads", rate: 0.30 },
      { stage: "Pitches", rate: 0.50 },
      { stage: "Proposals", rate: 0.45 },
      { stage: "Signed projects" },
    ],
  },
  saas_solo: {
    label: "SaaS solo",
    industry: "SaaS",
    role: "Founder",
    // Signups -> Activated -> Trials -> Paid
    stages: [
      { stage: "Signups", rate: 0.40 },
      { stage: "Activated users", rate: 0.30 },
      { stage: "Trials", rate: 0.20 },
      { stage: "Paying customers" },
    ],
  },
};

// Faithful deterministic plan kinds share OperatingPlanTemplate (vs the generic
// AI-funnel view). Keep this set + the detect keywords in lockstep with the
// backend registry (routes/operating_plans.py: FAITHFUL_ENGINES / _KIND_KEYWORDS).
const FAITHFUL_KINDS = new Set([
  "real_estate", "financial_advisor", "small_business",
  "wealth_manager", "insurance_broker", "mortgage_broker", "commercial_real_estate",
]);

// Auto-detect a faithful kind from industry/role. Small business is intentionally
// NOT auto-detected (too generic, so it would hijack the AI path); explicit only.
// ORDER MATTERS: more-specific compound kinds first, so a generic term that is a
// substring of a compound one (e.g. "real estate" in "commercial real estate")
// does not win first. Keep in lockstep with backend _KIND_KEYWORDS.
const KIND_KEYWORDS = {
  commercial_real_estate: [
    "commercial real estate", "commercial real-estate", "commercial broker",
    "commercial realtor", "cre broker",
  ],
  real_estate: ["real estate", "real-estate", "realtor", "realty"],
  wealth_manager: ["wealth manager", "private wealth", "private banker"],
  financial_advisor: [
    "financial advisor", "financial adviser", "financial planner",
    "wealth management", "wealth advisor", "financial advisory",
  ],
  insurance_broker: [
    "insurance broker", "insurance agent", "insurance agency",
    "insurance producer",
  ],
  mortgage_broker: [
    "mortgage broker", "mortgage loan officer", "loan officer",
    "mortgage lender", "mortgage",
  ],
};
const detectKind = (...vals) => {
  const blob = vals.filter(Boolean).join(" ").toLowerCase();
  for (const [kind, keywords] of Object.entries(KIND_KEYWORDS)) {
    if (keywords.some((k) => blob.includes(k))) return kind;
  }
  return null;
};

/**
 * OperatingPlansPage is the in-app "My Plan" reverse-engineering calculator.
 *
 * A user states an ANNUAL INCOME GOAL plus their industry/role and working
 * cadence. ONE Claude call scaffolds an industry-appropriate KPI model (a
 * conversion funnel from a daily ~hour-a-day activity down to a closed revenue
 * outcome) with editable default ratios. ALL arithmetic is deterministic on the
 * backend, so editing any input or ratio recomputes instantly (POST /recompute,
 * no new model call).
 *
 * Gated server-side (404 when out of cohort); the nav entry is only shown when
 * GET /api/operating-plans/config returns enabled.
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const CATEGORY_META = {
  revenue: { label: "Revenue", cls: "bg-[var(--g-green-tile)] text-[var(--status-success)] border-[var(--border-light)]" },
  relationship: { label: "Relationship", cls: "bg-[var(--g-blue-tile)] text-app-action border-[var(--border-light)]" },
  creative: { label: "Creative", cls: "bg-[var(--section-tint)] text-[var(--text-secondary)] border-[var(--border-light)]" },
  admin: { label: "Admin", cls: "bg-[var(--section-tint)] text-[var(--text-secondary)] border-[var(--border-light)]" },
  personal: { label: "Personal", cls: "bg-[var(--g-red-tile)] text-[var(--g-red-dark)] border-[var(--g-red-tile)]" },
};

const toNum = (v) => {
  const n = Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

const fmtMoney = (n, currency = "USD") => {
  const v = Number(n) || 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: Math.abs(v) >= 100 ? 0 : 2,
    }).format(v);
  } catch (e) {
    return `$${Math.round(v).toLocaleString()}`;
  }
};

const fmtCount = (n) => {
  const v = Number(n) || 0;
  if (v >= 100) return Math.round(v).toLocaleString();
  if (v >= 10) return (Math.round(v * 10) / 10).toLocaleString();
  if (v >= 1) return (Math.round(v * 10) / 10).toString();
  if (v === 0) return "0";
  return (Math.round(v * 100) / 100).toString();
};

const fmtMinutes = (n) => {
  const m = Math.round(Number(n) || 0);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}m` : `${h}h`;
};

// --------------------------------------------------------------------------- #
export default function OperatingPlansPage({ isDarkMode, user, setActiveTab }) {
  const navigate = useNavigate();
  const [phase, setPhase] = useState("loading"); // loading | intake | generating | plan
  const [plans, setPlans] = useState([]); // all ACTIVE plans (multi-plan)
  const [plan, setPlan] = useState(null); // the SELECTED plan (all editors target it)
  const [saving, setSaving] = useState(false);

  // Task #27: track how long we have been in loading/generating so we can escape
  // an infinite spinner. The ref holds the timeout handle; the state tracks elapsed
  // seconds for progressive messages.
  const loadTimeoutRef = useRef(null);
  const generateTimeoutRef = useRef(null);
  const staleGeneratingTimeoutRef = useRef(null);
  const [genElapsed, setGenElapsed] = useState(0);
  const genTickRef = useRef(null);

  // Fix #6: mirror the current plan in a ref so async callbacks (runGenerate
  // secondary stale guard, timeout callbacks) always read the latest value even
  // when called from a stale closure.
  const planRef = useRef(null);
  // Fix #7: monotonic request sequence counter. loadCurrent increments it;
  // every async completion checks it before applying state so a late response
  // (after a timeout or a newer load) is silently discarded.
  const loadSeqRef = useRef(0);
  // Parallel counter for generate requests.
  const genSeqRef = useRef(0);

  const userId = user?.user_id || null;

  // Inline rename state for the plan switcher chip
  const [renamingPlanId, setRenamingPlanId] = useState(null); // plan_id being renamed, or null
  const [renameDraft, setRenameDraft] = useState("");           // current draft text
  const renameInputRef = useRef(null);

  // intake / regenerate form
  const [form, setForm] = useState({
    income_goal: "",
    industry: "",
    role: "",
    template: "real_estate", // faithful kind (real_estate/financial_advisor/small_business) or "generic" => AI-designed
    working_days_per_week: 5,
    weeks_per_year: 50,
    hours_per_day: 8,
  });

  // working copies for live editing of an active plan
  const [inputs, setInputs] = useState({ income_goal: 0, working_days_per_week: 5, weeks_per_year: 50, hours_per_day: 8 });
  const [model, setModel] = useState(null);

  // Industry starter template for the GENERIC funnel form (pre-fills rates).
  const [funnelTemplate, setFunnelTemplate] = useState("none");

  const recomputeTimer = useRef(null);

  const t = {
    pageBg: isDarkMode ? "bg-[#202124]" : "bg-[var(--section-tint)]",
    card: isDarkMode ? "bg-[#292a2d] border-[#3c4043]" : "bg-[var(--surface)] border-[var(--border-light)]",
    text: isDarkMode ? "text-white" : "text-[var(--ink)]",
    muted: isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]",
    input: isDarkMode
      ? "bg-[#202124] border-[#3c4043] text-white placeholder-[var(--text-light)]"
      : "bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)] placeholder-[var(--text-light)]",
    rowBorder: isDarkMode ? "border-[#3c4043]" : "border-[var(--border-light)]",
  };

  const adoptPlan = useCallback((p) => {
    setPlan(p);
    planRef.current = p; // Fix #6: keep ref in sync so async callbacks read the latest
    writeOpCache(userId, p); // Task #26/#27: keep last-known-good for stale-guard
    const src = p.source || {};
    setInputs({
      income_goal: src.income_goal || 0,
      working_days_per_week: src.working_days_per_week || 5,
      weeks_per_year: src.weeks_per_year || 50,
      hours_per_day: src.hours_per_day || 8,
    });
    setModel(p.model || null);
    setForm((f) => ({
      ...f,
      income_goal: String(Math.round(src.income_goal || 0) || ""),
      industry: src.industry || f.industry,
      role: src.role || f.role,
      template: FAITHFUL_KINDS.has(p.plan_kind) ? p.plan_kind : "generic",
      working_days_per_week: src.working_days_per_week || 5,
      weeks_per_year: src.weeks_per_year || 50,
      hours_per_day: src.hours_per_day || 8,
    }));
    setPhase("plan");
  }, [userId]);

  const loadConfig = useCallback(async () => {
    try {
      const r = await authenticatedFetch(`${API_URL}/api/operating-plans/config`, {}, navigate);
      if (r.status === 404) { navigate("/"); return null; }
      if (!r.ok) return null;
      const data = await r.json();
      const d = data.defaults || {};
      setForm((f) => {
        const industry = f.industry || d.industry || "";
        const role = f.role || d.role || "";
        return {
          ...f,
          industry,
          role,
          template: detectKind(industry, role) || "generic",
          working_days_per_week: d.working_days_per_week || 5,
          weeks_per_year: d.weeks_per_year || 50,
          hours_per_day: d.hours_per_day || 8,
        };
      });
      return d;
    } catch (e) {
      return null;
    }
  }, [navigate]);

  // Best-effort: make sure today's weekday core action is seeded as a commitment
  // (+ optional calendar block) so it shows on Focus even if the morning loop is
  // delayed. Idempotent server-side (per-day log), so safe to call on every load.
  const ensureToday = useCallback(async () => {
    try {
      await authenticatedFetch(
        `${API_URL}/api/operating-plans/ensure-today`,
        { method: "POST" },
        navigate
      );
    } catch (e) {
      /* non-blocking */
    }
  }, [navigate]);

  const loadCurrent = useCallback(async (preferId) => {
    // Increment sequence so any in-flight load (or its timeout) that completes
    // after us will detect it is stale and silently discard (Fix #7).
    const mySeq = ++loadSeqRef.current;

    // Task #27: hard timeout so "loading" never becomes an infinite spinner.
    clearTimeout(loadTimeoutRef.current);
    loadTimeoutRef.current = setTimeout(() => {
      // Only act if this is still the active load and phase is still "loading".
      if (loadSeqRef.current !== mySeq) return;
      setPhase((prev) => {
        if (prev !== "loading") return prev; // already resolved
        // Fall back to last-known-good or intake.
        const cached = readOpCache(userId);
        if (cached) {
          toast.error("Showing your last saved plan", {
            description: "Server took too long. Will retry on next load.",
          });
          adoptPlan(cached);
        } else {
          setPhase("intake");
        }
        return prev; // adoptPlan or setPhase already set the real phase
      });
    }, LOAD_TIMEOUT_MS);

    try {
      const r = await authenticatedFetch(`${API_URL}/api/operating-plans/list`, {}, navigate);
      clearTimeout(loadTimeoutRef.current);
      // Discard if a newer load has started (e.g. timeout already fired + retried).
      if (loadSeqRef.current !== mySeq) return;
      if (r.status === 404) { navigate("/"); return; }
      if (!r.ok) throw new Error("load failed");
      const data = await r.json();
      const list = data.plans || [];
      setPlans(list);
      if (list.length) {
        const selected =
          list.find((p) => p.plan_id === preferId) || list[list.length - 1];
        if (selected.status === "generating") {
          setPlan(selected);
          planRef.current = selected;
          setPhase("generating");
        } else {
          adoptPlan(selected);
          ensureToday();
        }
      } else {
        await loadConfig();
        setPhase("intake");
      }
    } catch (e) {
      clearTimeout(loadTimeoutRef.current);
      if (loadSeqRef.current !== mySeq) return; // stale, discard
      // Task #27: fall back to last-known-good on load failure.
      const cached = readOpCache(userId);
      if (cached) {
        adoptPlan(cached);
        toast.error("Showing your last saved plan", {
          description: "Couldn't refresh from the server just now.",
        });
      } else {
        setPhase("intake");
      }
    }
  }, [adoptPlan, loadConfig, navigate, userId]);

  useEffect(() => {
    loadCurrent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== "generating" || plan?.status !== "generating") return undefined;
    const pollTimer = setInterval(() => loadCurrent(plan.plan_id), 5000);
    staleGeneratingTimeoutRef.current = setTimeout(() => {
      loadSeqRef.current += 1;
      clearTimeout(loadTimeoutRef.current);
      const cached = readOpCache(userId);
      if (cached) {
        adoptPlan(cached);
        toast.error("Showing your last saved plan", {
          description: "The new plan is taking too long. You can try again.",
        });
      } else {
        setPlan(null);
        planRef.current = null;
        setPhase("intake");
        toast.error("Plan generation is taking too long", {
          description: "Please try again.",
        });
      }
    }, GENERATE_TIMEOUT_MS);
    return () => {
      clearInterval(pollTimer);
      clearTimeout(staleGeneratingTimeoutRef.current);
    };
  }, [phase, plan?.status, plan?.plan_id, loadCurrent, userId, adoptPlan]);

  // ---- live deterministic recompute (no Claude) --------------------------- #
  const doRecompute = async (nextInputs, nextModel) => {
    if (!nextModel || !(nextInputs.income_goal > 0)) return;
    setSaving(true);
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/operating-plans/recompute`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            income_goal: nextInputs.income_goal,
            working_days_per_week: nextInputs.working_days_per_week,
            weeks_per_year: nextInputs.weeks_per_year,
            hours_per_day: nextInputs.hours_per_day,
            model: nextModel,
            plan_id: plan?.plan_id || undefined,
          }),
        },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        // 400 = a transient invalid edit (e.g. a rate cleared mid-typing); stay quiet.
        if (r.status !== 400) {
          toast.error("Couldn't update", { description: data.detail || "Please try again." });
        }
        return;
      }
      adoptPlan(data.plan);
    } catch (e) {
      // Network blip: keep the last good render.
    } finally {
      setSaving(false);
    }
  };

  const scheduleRecompute = (nextInputs, nextModel) => {
    if (recomputeTimer.current) clearTimeout(recomputeTimer.current);
    recomputeTimer.current = setTimeout(() => doRecompute(nextInputs, nextModel), 450);
  };

  const patchInputs = (patch) => {
    const next = { ...inputs, ...patch };
    setInputs(next);
    // Keep the intake/regenerate form's goal in lockstep so a later
    // "regenerate / reset to template" uses the edited goal, not the stale one.
    if (patch.income_goal !== undefined) {
      setForm((f) => ({ ...f, income_goal: String(Math.round(patch.income_goal) || "") }));
    }
    scheduleRecompute(next, model);
  };

  // Days/weeks fields: keep the raw string while typing (so clearing the field
  // never snaps to a number mid-edit), recompute only when the typed value is a
  // valid in-range number, and normalize on blur. Previously these used
  // `Number(v) || 1`, which turned an emptied field into a saved "1" and
  // produced absurd targets (e.g. 190h of work per day).
  const BOUNDED_INPUTS = {
    working_days_per_week: { min: 1, max: 7, fallback: 5 },
    weeks_per_year: { min: 1, max: 52, fallback: 50 },
    hours_per_day: { min: 1, max: 16, fallback: 8 },
  };

  const patchBoundedInput = (field, raw) => {
    setInputs((prev) => ({ ...prev, [field]: raw }));
    const { min, max } = BOUNDED_INPUTS[field];
    const n = Number(raw);
    if (String(raw).trim() !== "" && Number.isFinite(n) && n >= min && n <= max) {
      scheduleRecompute({ ...inputs, [field]: Math.round(n) }, model);
    }
  };

  const normalizeBoundedInput = (field) => {
    const { min, max, fallback } = BOUNDED_INPUTS[field];
    const raw = inputs[field];
    const n = Number(raw);
    let clean;
    if (String(raw).trim() === "" || !Number.isFinite(n)) {
      // Field left empty: restore the plan's saved value instead of guessing.
      const saved = Number(plan?.source?.[field]);
      clean = Number.isFinite(saved) && saved >= min && saved <= max ? Math.round(saved) : fallback;
    } else {
      clean = Math.min(max, Math.max(min, Math.round(n)));
    }
    if (clean !== raw) {
      const next = { ...inputs, [field]: clean };
      setInputs(next);
      scheduleRecompute(next, model);
    }
  };

  const patchModel = (nextModel) => {
    setModel(nextModel);
    scheduleRecompute(inputs, nextModel);
  };

  // Apply an industry starter template to the GENERIC funnel: pre-fill the intake
  // industry/role and, when a live model exists, push the template's conversion
  // rates onto the funnel stages positionally so the numbers recompute instantly.
  const applyFunnelTemplate = (key) => {
    setFunnelTemplate(key);
    const tpl = FUNNEL_TEMPLATES[key];
    if (!tpl || key === "none") return;
    setForm((f) => ({
      ...f,
      industry: tpl.industry || f.industry,
      role: tpl.role || f.role,
    }));
    if (model && Array.isArray(model.funnel) && model.funnel.length) {
      const funnel = model.funnel.map((s, idx) => {
        const rate = tpl.stages[idx]?.rate;
        return rate != null ? { ...s, converts_to_next_rate: rate } : s;
      });
      patchModel({ ...model, funnel });
    }
  };

  const setOutcomeValue = (v) => {
    if (!model) return;
    patchModel({ ...model, outcome: { ...model.outcome, value: toNum(v) } });
  };

  const setStageRatePct = (i, pct) => {
    if (!model) return;
    const rate = toNum(pct) / 100;
    const funnel = model.funnel.map((s, idx) => (idx === i ? { ...s, converts_to_next_rate: rate } : s));
    patchModel({ ...model, funnel });
  };

  const setMinutesPerUnit = (v) => {
    if (!model) return;
    patchModel({ ...model, daily_activity: { ...model.daily_activity, minutes_per_unit: toNum(v) } });
  };

  // Task #27: manage the generate-phase elapsed counter.
  const startGenTick = useCallback(() => {
    setGenElapsed(0);
    clearInterval(genTickRef.current);
    genTickRef.current = setInterval(() => setGenElapsed((s) => s + 1), 1000);
  }, []);
  const stopGenTick = useCallback(() => {
    clearInterval(genTickRef.current);
    setGenElapsed(0);
  }, []);

  // Clean up timers on unmount.
  useEffect(() => {
    return () => {
      clearTimeout(loadTimeoutRef.current);
      clearTimeout(generateTimeoutRef.current);
      clearTimeout(staleGeneratingTimeoutRef.current);
      clearInterval(genTickRef.current);
    };
  }, []);

  // ---- generate / regenerate (ONE Claude call) ---------------------------- #
  const runGenerate = async (replacePlanId = null) => {
    const goal = toNum(form.income_goal);
    if (!(goal > 0)) {
      toast.error("Enter your annual income goal");
      return;
    }

    // Fix #7: sequence number for this generate call. If the timeout fires and
    // triggers a loadCurrent before our fetch completes, we increment genSeqRef
    // so the late completion can detect it is no longer the active call.
    const myGenSeq = ++genSeqRef.current;

    setPhase("generating");
    startGenTick();

    // Task #27: hard timeout. If generation takes more than GENERATE_TIMEOUT_MS,
    // fall back to last-known-good (if any) or intake, so the member is never
    // stuck on an infinite spinner.
    clearTimeout(generateTimeoutRef.current);
    generateTimeoutRef.current = setTimeout(() => {
      if (genSeqRef.current !== myGenSeq) return; // already resolved by a newer call
      // Invalidate this generate request so its eventual completion is discarded.
      genSeqRef.current = myGenSeq + 0.5; // fractional = "timed out, no longer active"
      stopGenTick();
      toast.error("Plan generation is taking too long", {
        description: "Check back in a moment. Your previous plan is still here.",
      });
      // Reload from server in case generation finished on the backend.
      setPhase("loading");
      loadCurrent(replacePlanId || undefined);
    }, GENERATE_TIMEOUT_MS);

    // Fix #6: snapshot edit_token via the ref (not the closure-captured `plan`
    // state) so async callbacks always observe the latest adopted plan's token,
    // even when the closure is stale.
    const preToken = planRef.current?.edit_token ?? null;
    const prePlanId = planRef.current?.plan_id ?? null;

    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/operating-plans/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            income_goal: goal,
            industry: form.industry || undefined,
            role: form.role || undefined,
            template: form.template || undefined,
            working_days_per_week: Number(form.working_days_per_week) || 5,
            weeks_per_year: Number(form.weeks_per_year) || 50,
            hours_per_day: Number(form.hours_per_day) || 8,
            replace_plan_id: replacePlanId || undefined,
          }),
        },
        navigate
      );

      // Fix #7: if the timeout already fired and handed off to loadCurrent,
      // Discard this late response entirely. loadCurrent is already in progress.
      if (genSeqRef.current !== myGenSeq) return;

      clearTimeout(generateTimeoutRef.current);
      stopGenTick();
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error("Couldn't build your plan", { description: data.detail || "Please try again." });
        setPhase(planRef.current ? "plan" : "intake");
        return;
      }

      // Task #26 frontend stale-guard: if the backend flagged the result as stale
      // OR the plan we are looking at has a newer edit_token than what was current
      // when we launched the call, reload fresh state rather than adopting a stale plan.
      if (data.stale) {
        toast.error("A newer edit was saved while the plan was building", {
          description: "Showing your latest changes.",
        });
        await loadCurrent(replacePlanId || data.plan?.plan_id || undefined);
        return;
      }

      // Fix #6 secondary frontend guard: use planRef (not the stale closure
      // `plan`) to read the current edit_token after the async AI call returns.
      // If it advanced, a recompute landed while AI was running. Discard it.
      const currentToken = planRef.current?.edit_token ?? null;
      if (
        replacePlanId &&
        preToken !== null &&
        planRef.current?.plan_id === replacePlanId &&
        currentToken !== preToken
      ) {
        // Newer edit detected locally. Reload instead of adopting the AI result.
        toast.error("Your edits were saved while the plan was building", {
          description: "Showing your latest changes.",
        });
        await loadCurrent(replacePlanId);
        return;
      }

      await loadCurrent(data.plan?.plan_id);
      ensureToday();
      toast.success("Your plan is ready");
    } catch (e) {
      if (genSeqRef.current !== myGenSeq) return; // timeout already handled this
      clearTimeout(generateTimeoutRef.current);
      stopGenTick();
      toast.error("Network error", { description: "Couldn't reach the planner. Try again." });
      setPhase(planRef.current ? "plan" : "intake");
    }
  };

  const handleRegenerate = async () => {
    const msg = FAITHFUL_KINDS.has(plan?.plan_kind)
      ? "Reset to the template defaults for this goal? Your current edits will be replaced."
      : "Rebuild the model for this goal? Your current ratios will be replaced with a fresh suggestion.";
    if (!(await deferWithUndo(msg))) return;
    runGenerate(plan?.plan_id || null);
  };

  const startNewPlan = async () => {
    // Blank intake for an ADDITIONAL plan (existing plans stay active).
    await loadConfig();
    setForm((f) => ({ ...f, income_goal: "", industry: "", role: "" }));
    setPhase("intake");
  };

  // ---- plan rename -------------------------------------------------------- #
  const startRename = (p) => {
    setRenamingPlanId(p.plan_id);
    setRenameDraft(p.name || "");
    // Focus the input on the next tick once it is rendered.
    setTimeout(() => renameInputRef.current?.focus(), 0);
  };

  const cancelRename = () => {
    setRenamingPlanId(null);
    setRenameDraft("");
  };

  const commitRename = async (p) => {
    const name = renameDraft.trim().slice(0, 80) || null; // null = clear
    setRenamingPlanId(null);
    setRenameDraft("");

    // Optimistic update of both list and selected plan.
    const updatePlan = (prev) => prev ? { ...prev, name } : prev;
    const updateList = (list) => list.map((q) => q.plan_id === p.plan_id ? { ...q, name } : q);
    setPlan(updatePlan);
    setPlans(updateList);

    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/operating-plans/${p.plan_id}/name`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name }),
        },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error("Couldn't rename plan", { description: data.detail || "Please try again." });
        // Roll back: reload full list from server.
        await loadCurrent(p.plan_id);
        return;
      }
      // Apply the authoritative response.
      if (data.plan) {
        if (planRef.current?.plan_id === p.plan_id) adoptPlan(data.plan);
        setPlans((list) => list.map((q) => q.plan_id === p.plan_id ? data.plan : q));
      }
    } catch (e) {
      toast.error("Network error");
      await loadCurrent(p.plan_id);
    }
  };

  const handleArchive = async () => {
    if (!plan) return;
    const planLabel = plan.name || [plan.source?.role, plan.source?.industry].filter(Boolean).join(" · ") || "this plan";
    if (!(await deferWithUndo(`"${planLabel}" archived. Daily seeding stops; the record is kept.`))) return;
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/operating-plans/${plan.plan_id}/archive`,
        { method: "POST" },
        navigate
      );
      if (!r.ok && r.status !== 404) {
        toast.error("Couldn't archive the plan");
        return;
      }
      setPlan(null);
      setModel(null);
      toast.success("Plan archived");
      await loadCurrent();
    } catch (e) {
      toast.error("Network error");
    }
  };

  const handleDelete = async () => {
    if (!plan) return;
    if (!(await deferWithUndo('Plan deleted.'))) return;
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/operating-plans/${plan.plan_id}`,
        { method: "DELETE" },
        navigate
      );
      if (!r.ok && r.status !== 404) {
        toast.error("Couldn't delete the plan");
        return;
      }
      setPlan(null);
      setModel(null);
      toast.success("Plan deleted");
      await loadCurrent(); // falls back to another plan, or intake if none left
    } catch (e) {
      toast.error("Network error");
    }
  };

  const toggleSetting = async (key, value) => {
    if (!plan) return;
    // optimistic
    setPlan((p) => (p ? { ...p, settings: { ...(p.settings || {}), [key]: value } } : p));
    try {
      const r = await authenticatedFetch(
        `${API_URL}/api/operating-plans/settings`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [key]: value, plan_id: plan.plan_id }),
        },
        navigate
      );
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error("Couldn't save setting");
        await loadCurrent();
        return;
      }
      if (data.plan) setPlan(data.plan);
    } catch (e) {
      await loadCurrent();
    }
  };

  // ---- render ------------------------------------------------------------- #
  const Spinner = () => (
    <div className="w-7 h-7 border-2 border-app-action border-t-transparent rounded-full animate-spin" />
  );

  if (phase === "loading") {
    // Task #27: show a skeleton rather than a bare spinner, and the timeout above
    // ensures this phase is always bounded.
    return (
      <div className={`min-h-[60vh] flex flex-col items-center justify-center gap-3 ${t.pageBg}`}>
        <Spinner />
        <p className={`text-sm ${t.muted}`}>Loading your plan…</p>
      </div>
    );
  }

  const inputCls = `w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-app-action focus:ring-1 focus:ring-app-action ${t.input}`;
  const labelCls = `block text-xs font-semibold uppercase tracking-wide mb-1.5 ${t.muted}`;

  // ===== GENERATING-ONLY SCREEN ===== //
  // Task #27: when phase is "generating" and we are NOT on the intake screen,
  // show a full-page loading state with progressive messages and a retry escape.
  if (phase === "generating" && plan) {
    const MSGS = [
      "Designing your plan…",
      "Mapping your income goal into a daily action…",
      "Working out the conversion math…",
      "Almost there…",
    ];
    const msgIdx = Math.min(Math.floor(genElapsed / 5), MSGS.length - 1);
    const slow = genElapsed >= 15;
    return (
      <div className={`min-h-screen ${t.pageBg}`}>
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16 flex flex-col items-center text-center">
          <div className="w-10 h-10 border-[3px] border-app-action border-t-transparent rounded-full animate-spin" />
          <p className={`mt-4 text-sm font-medium ${t.text}`}>{MSGS[msgIdx]}</p>
          {slow && (
            <div className="mt-3">
              <p className={`text-xs ${t.muted}`}>This is taking longer than usual.</p>
              <button
                onClick={() => loadCurrent(plan?.plan_id)}
                className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-app-action px-4 py-1.5 text-xs font-semibold text-app-action hover:bg-[var(--section-tint)] transition-colors"
                data-testid="op-generate-retry"
              >
                Check status
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ===== INTAKE / GENERATING (from intake) ===== //
  if (phase === "intake" || phase === "generating") {
    const busy = phase === "generating";
    return (
      <div className={`min-h-screen ${t.pageBg}`}>
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
          <p className="plans-eyebrow text-xs font-bold tracking-[0.18em] uppercase text-app-action">My Plan</p>
          <h1 className={`mt-1 text-2xl font-semibold ${t.text}`}>Reverse-engineer your income goal</h1>
          <p className={`mt-2 text-sm ${t.muted}`}>
            Name an annual income goal and your role. We'll work backwards into the one
            ~hour-a-day action that gets you there. Then keep the math live so you can tune it.
          </p>

          <div className={`mt-6 rounded-2xl border p-6 shadow-sm ${t.card}`}>
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className={labelCls}>Plan model</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { id: "real_estate", title: "Real estate agent", desc: "The full faithful template" },
                    { id: "commercial_real_estate", title: "Commercial real estate broker", desc: "The full faithful template" },
                    { id: "financial_advisor", title: "Financial advisor", desc: "The full faithful template" },
                    { id: "wealth_manager", title: "Wealth manager", desc: "The full faithful template" },
                    { id: "insurance_broker", title: "Insurance broker", desc: "The full faithful template" },
                    { id: "mortgage_broker", title: "Mortgage broker", desc: "The full faithful template" },
                    { id: "small_business", title: "Small business owner", desc: "The full faithful template" },
                    { id: "generic", title: "Other", desc: "AI-designed for your role" },
                  ].map((opt) => {
                    const active = form.template === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setForm({ ...form, template: opt.id })}
                        disabled={busy}
                        data-testid={`op-template-${opt.id}`}
                        className={`text-left rounded-lg border px-3 py-2.5 transition-colors ${
                          active
                            ? "border-app-action bg-[var(--g-blue-tile)]"
                            : `${t.input} hover:border-app-action`
                        }`}
                      >
                        <p className={`text-sm font-semibold ${active ? "text-app-action" : t.text}`}>{opt.title}</p>
                        <p className={`text-xs ${active ? "text-app-action" : t.muted}`}>{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
              {form.template === "generic" && (
                <div data-testid="op-funnel-template">
                  <label className={labelCls}>Starter funnel (optional)</label>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(FUNNEL_TEMPLATES).map(([key, tpl]) => {
                      const active = funnelTemplate === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => applyFunnelTemplate(key)}
                          disabled={busy}
                          data-testid={`op-funnel-template-${key}`}
                          className={`min-h-11 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? "border-app-action bg-app-action/10 text-app-action"
                              : `${t.input} hover:border-app-action`
                          }`}
                        >
                          {tpl.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className={`mt-1.5 text-xs ${t.muted}`}>
                    Pre-fills your industry and role with sensible default conversion rates. You can tune every number after.
                  </p>
                </div>
              )}
              <div>
                <label className={labelCls}>Annual income goal</label>
                <div className="relative">
                  <span className={`absolute left-3 top-1/2 -translate-y-1/2 text-sm ${t.muted}`}>$</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={form.income_goal}
                    onChange={(e) => setForm({ ...form, income_goal: e.target.value })}
                    placeholder="120,000"
                    disabled={busy}
                    className={`${inputCls} pl-7`}
                    data-testid="op-income-goal"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Industry</label>
                  <input
                    type="text"
                    value={form.industry}
                    onChange={(e) => setForm({ ...form, industry: e.target.value })}
                    placeholder="Real estate"
                    disabled={busy}
                    className={inputCls}
                    data-testid="op-industry"
                  />
                </div>
                <div>
                  <label className={labelCls}>Your role</label>
                  <input
                    type="text"
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value })}
                    placeholder="Agent"
                    disabled={busy}
                    className={inputCls}
                    data-testid="op-role"
                  />
                </div>
              </div>
              {!FAITHFUL_KINDS.has(form.template) && (
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className={labelCls}>Hours / workday</label>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={form.hours_per_day}
                      onChange={(e) => setForm({ ...form, hours_per_day: e.target.value })}
                      disabled={busy}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Days / week</label>
                    <input
                      type="number"
                      min={1}
                      max={7}
                      value={form.working_days_per_week}
                      onChange={(e) => setForm({ ...form, working_days_per_week: e.target.value })}
                      disabled={busy}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Weeks / year</label>
                    <input
                      type="number"
                      min={1}
                      max={52}
                      value={form.weeks_per_year}
                      onChange={(e) => setForm({ ...form, weeks_per_year: e.target.value })}
                      disabled={busy}
                      className={inputCls}
                    />
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={runGenerate}
              disabled={busy}
              data-testid="op-generate-btn"
              className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-app-action px-4 py-2.5 text-sm font-semibold text-[var(--app-on-action)] hover:bg-app-action-hover disabled:opacity-60 transition-colors"
            >
              {busy ? (<><Spinner /> Designing your plan…</>) : "Build my plan"}
            </button>
            <p className={`mt-3 text-xs ${t.muted}`}>
              {FAITHFUL_KINDS.has(form.template)
                ? "Built from a proven, faithful template. Every number is editable and recalculates instantly. No AI calls."
                : "We suggest a starting model with a single AI call. Every number after that is editable and recalculates instantly. No further AI calls."}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // ===== ACTIVE PLAN ===== //
  // Multi-plan switcher: one chip per active plan + "New plan". Rendered above
  // both the faithful template view and the generic funnel view.
  const planSwitcher = (plans.length > 1 || plans.length === 1) && (
    <div className={`${t.pageBg} pt-6`}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-wrap items-center gap-2" data-testid="op-plan-switcher">
        {plans.map((p) => {
          const active = p.plan_id === plan?.plan_id;
          const isRenaming = renamingPlanId === p.plan_id;

          // Chip label: named plans use their name directly; unnamed plans fall
          // back to "Role · $Goal" with a #N suffix when duplicates exist.
          const autoBase = [p.source?.role || p.source?.industry || "Plan",
            p.source?.income_goal ? fmtMoney(p.source.income_goal, p.source?.currency || "USD") : null]
            .filter(Boolean).join(" · ");
          let label;
          if (p.name) {
            label = p.name;
          } else {
            // Only unnamed plans can be duplicate-labeled; #N suffix for those.
            const unnamedDupes = plans.filter((q) => !q.name && (() => {
              const qb = [q.source?.role || q.source?.industry || "Plan",
                q.source?.income_goal ? fmtMoney(q.source.income_goal, q.source?.currency || "USD") : null]
                .filter(Boolean).join(" · ");
              return qb === autoBase;
            })());
            label = unnamedDupes.length > 1 ? `${autoBase} · #${unnamedDupes.indexOf(p) + 1}` : autoBase;
          }

          // When renaming, the active chip shows an inline input instead.
          if (isRenaming) {
            return (
              <span key={p.plan_id} className="flex items-center gap-1 rounded-full border border-app-action bg-[var(--g-blue-tile)] px-2 py-1">
                <input
                  ref={renameInputRef}
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value.slice(0, 80))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); commitRename(p); }
                    if (e.key === "Escape") { e.preventDefault(); cancelRename(); }
                  }}
                  onBlur={() => commitRename(p)}
                  placeholder={autoBase}
                  maxLength={80}
                  className="bg-transparent text-xs font-semibold text-app-action outline-none placeholder-app-action/50 w-40 min-w-0"
                  data-testid="op-rename-input"
                />
              </span>
            );
          }

          return (
            <span key={p.plan_id} className="flex items-center gap-1">
              <button
                onClick={() => { if (!active) adoptPlan(p); }}
                data-testid={`op-plan-chip-${p.plan_id}`}
                className={`min-h-11 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "border-app-action bg-app-action text-[var(--app-on-action)]"
                    : `${t.card} ${t.text} hover:border-app-action`
                }`}
              >
                {label}
              </button>
              {/* Pencil icon, shown only on the active chip */}
              {active && (
                <button
                  onClick={() => startRename(p)}
                  title="Rename plan"
                  data-testid="op-rename-btn"
                  className={`min-h-11 min-w-11 rounded-full p-1 transition-colors hover:bg-app-action/10 ${t.muted} hover:text-app-action`}
                  aria-label="Rename plan"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="w-3 h-3">
                    <path d="M11.013 2.513a1.75 1.75 0 0 1 2.475 2.474L6.226 12.25a2.751 2.751 0 0 1-.892.596l-2.047.848a.75.75 0 0 1-.98-.98l.848-2.047a2.75 2.75 0 0 1 .596-.892l7.262-7.262Z" />
                  </svg>
                </button>
              )}
            </span>
          );
        })}
        {plans.length > 1 && (
          <button
            onClick={handleArchive}
            data-testid="op-archive-btn"
            className={`min-h-11 rounded-full border px-3 py-1.5 text-xs font-semibold ${t.card} ${t.muted} hover:border-app-action hover:text-app-action`}
          >
            Archive current
          </button>
        )}
        {plans.length < 5 && (
          <button
            onClick={startNewPlan}
            data-testid="op-new-plan-btn"
            className={`min-h-11 rounded-full border border-dashed px-3 py-1.5 text-xs font-semibold ${t.card} ${t.muted} hover:border-app-action hover:text-app-action`}
          >
            + New plan
          </button>
        )}
      </div>
    </div>
  );

  // Faithful deterministic plans (real estate / financial advisor / small
  // business) share the data-driven template view; every other plan kind falls
  // through to the generic AI-funnel view below.
  if (FAITHFUL_KINDS.has(plan?.plan_kind)) {
    return (
      <div className={t.pageBg}>
        {planSwitcher}
        <OperatingPlanTemplate
        plan={plan}
        model={model}
        incomeGoal={inputs.income_goal}
        onPatchGoal={(goal) => patchInputs({ income_goal: goal })}
        onPatchModel={patchModel}
        onRegenerate={handleRegenerate}
        onDelete={handleDelete}
        onToggleSetting={toggleSetting}
        saving={saving}
        t={t}
        inputCls={inputCls}
        labelCls={labelCls}
        />
      </div>
    );
  }

  const targets = plan?.targets || {};
  const da = targets.daily_action || {};
  const stages = targets.stages || [];
  const outcome = targets.outcome || {};
  const currency = targets.currency || "USD";
  const cadence = (model?.cadence || targets.cadence || []);
  const settings = plan?.settings || {};
  const catMeta = CATEGORY_META[da.category] || CATEGORY_META.revenue;
  const n = (model?.funnel || []).length;

  return (
    <div className={`min-h-screen ${t.pageBg}`}>
      {planSwitcher}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        {/* header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-[0.18em] uppercase text-app-action">My Plan</p>
            <h1 className={`mt-1 text-2xl font-semibold ${t.text}`}>
              {fmtMoney(targets.income_goal, currency)} a year, worked backwards
            </h1>
            <p className={`mt-1 text-sm ${t.muted}`}>
              {[plan?.source?.role, plan?.source?.industry].filter(Boolean).join(" · ") || "Your plan"}
              {" · "}{fmtCount(outcome.annual)} {outcome.label}{outcome.annual === 1 ? "" : "s"}/yr
            </p>
          </div>
          <div className="flex items-center gap-2">
            {saving && <span className={`text-xs ${t.muted}`}>Updating…</span>}
            <button
              onClick={handleRegenerate}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${t.card} ${t.text} hover:border-app-action`}
              data-testid="op-regenerate-btn"
            >
              Recalculate
            </button>
            <button
              onClick={handleDelete}
              className="rounded-lg border border-[var(--g-red-tile)] bg-[var(--g-red-tile)] px-3 py-1.5 text-sm font-medium text-[var(--g-red-dark)] hover:bg-[var(--g-red-tile)]"
              data-testid="op-delete-btn"
            >
              Delete
            </button>
          </div>
        </div>

        {/* THE one thing */}
        <div className="mt-6 rounded-2xl border border-app-action/30 bg-gradient-to-br from-[var(--g-blue-tile)] to-[var(--surface)] p-6 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold tracking-[0.16em] uppercase text-app-action">Your daily core action</span>
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${catMeta.cls}`}>{catMeta.label}</span>
          </div>
          <h2 className="mt-2 text-2xl font-semibold text-[var(--ink)]">
            {da.units_per_day > 0 ? `${fmtCount(da.units_per_day)} × ` : ""}{da.label}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            This fits into Sprint 1 · Revenue Generation (75 min).
          </p>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Metric label="Per day" value={fmtMinutes(da.minutes_per_day)} sub={`${fmtCount(da.units_per_day)} × ${fmtCount(da.minutes_per_unit)} min`} />
            <Metric label="Per week" value={`${fmtCount((da.units_per_day || 0) * (inputs.working_days_per_week || 5))}`} sub="actions" />
            <Metric label="Revenue / action" value={fmtMoney(da.revenue_per_unit, currency)} sub="toward your goal" />
            <Metric label="Outcome value" value={fmtMoney(outcome.value, currency)} sub={`per ${outcome.label}`} />
          </div>
          {(da.minutes_per_day || 0) > (Number(inputs.hours_per_day) > 0 ? Number(inputs.hours_per_day) : 8) * 60 && (
            <div
              className="mt-4 rounded-xl border border-status-warning/30 bg-status-warning/10 px-4 py-3 text-sm text-status-warning"
              data-testid="op-workload-warning"
            >
              <span className="font-semibold">This plan doesn't fit your workday.</span>{" "}
              {(da.minutes_per_day || 0) > 1440
                ? `Hitting your goal would take ${fmtMinutes(da.minutes_per_day)} of "${da.label}" per working day. That's more hours than a day has.`
                : `Hitting your goal would take ${fmtMinutes(da.minutes_per_day)} of "${da.label}" per working day, but your workday is ${Number(inputs.hours_per_day) > 0 ? Number(inputs.hours_per_day) : 8}h.`}{" "}
              Add working hours, days, or weeks below, or lower the goal until the daily load fits.
            </div>
          )}
        </div>

        {/* visual funnel */}
        <FunnelDiagram stages={stages} outcome={outcome} t={t} isDarkMode={isDarkMode} />

        {/* inputs (live) */}
        <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${t.card}`}>
          <h3 className={`text-sm font-semibold ${t.text}`}>Your inputs</h3>
          <p className={`text-xs mt-0.5 ${t.muted}`}>Edit any value. Every target below recalculates instantly.</p>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className={labelCls}>Annual income goal</label>
              <div className="relative">
                <span className={`absolute left-3 top-1/2 -translate-y-1/2 text-sm ${t.muted}`}>$</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={inputs.income_goal}
                  onChange={(e) => patchInputs({ income_goal: toNum(e.target.value) })}
                  className={`${inputCls} pl-7`}
                  data-testid="op-edit-goal"
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Hours / workday</label>
              <input
                type="number"
                min={1}
                max={16}
                value={inputs.hours_per_day}
                onChange={(e) => patchBoundedInput("hours_per_day", e.target.value)}
                onBlur={() => normalizeBoundedInput("hours_per_day")}
                className={inputCls}
                data-testid="op-edit-hours"
              />
            </div>
            <div>
              <label className={labelCls}>Working days / week</label>
              <input
                type="number"
                min={1}
                max={7}
                value={inputs.working_days_per_week}
                onChange={(e) => patchBoundedInput("working_days_per_week", e.target.value)}
                onBlur={() => normalizeBoundedInput("working_days_per_week")}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Working weeks / year</label>
              <input
                type="number"
                min={1}
                max={52}
                value={inputs.weeks_per_year}
                onChange={(e) => patchBoundedInput("weeks_per_year", e.target.value)}
                onBlur={() => normalizeBoundedInput("weeks_per_year")}
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* targets table */}
        <div className={`mt-6 rounded-2xl border shadow-sm overflow-hidden ${t.card}`}>
          <div className="px-5 py-4">
            <h3 className={`text-sm font-semibold ${t.text}`}>What that means at every cadence</h3>
            <p className={`text-xs mt-0.5 ${t.muted}`}>Daily · Weekly · Monthly · Quarterly · Annual targets per stage.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={`border-t ${t.rowBorder} ${t.muted} ${t.card}`}>
                  <th className={`sticky top-0 z-10 text-left font-medium px-5 py-2.5 ${t.card}`}>Stage</th>
                  <th className={`sticky top-0 z-10 text-right font-medium px-3 py-2.5 ${t.card}`}>Daily</th>
                  <th className={`sticky top-0 z-10 text-right font-medium px-3 py-2.5 ${t.card}`}>Weekly</th>
                  <th className={`sticky top-0 z-10 text-right font-medium px-3 py-2.5 ${t.card}`}>Monthly</th>
                  <th className={`sticky top-0 z-10 text-right font-medium px-3 py-2.5 ${t.card}`}>Quarterly</th>
                  <th className={`sticky top-0 z-10 text-right font-medium px-5 py-2.5 ${t.card}`}>Annual</th>
                </tr>
              </thead>
              <tbody>
                {stages.map((s, i) => (
                  <tr key={s.stage + i} className={`border-t ${t.rowBorder}`}>
                    <td className={`text-left px-5 py-2.5 font-medium ${t.text}`}>
                      {s.stage}
                      {model?.daily_activity?.stage === s.stage && (
                        <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--g-blue-tile)] text-app-action">core</span>
                      )}
                    </td>
                    <td className={`text-right px-3 py-2.5 ${t.text}`}>{fmtCount(s.daily)}</td>
                    <td className={`text-right px-3 py-2.5 ${t.muted}`}>{fmtCount(s.weekly)}</td>
                    <td className={`text-right px-3 py-2.5 ${t.muted}`}>{fmtCount(s.monthly)}</td>
                    <td className={`text-right px-3 py-2.5 ${t.muted}`}>{fmtCount(s.quarterly)}</td>
                    <td className={`text-right px-5 py-2.5 font-semibold ${t.text}`}>{fmtCount(s.annual)}</td>
                  </tr>
                ))}
                {(() => {
                  // Dedupe: some models emit an outcome ("signed engagement") that is
                  // It is the last funnel stage, so showing it twice is noise. Skip
                  // the goal row when its label matches the final stage's.
                  const lastStage = stages[stages.length - 1];
                  const norm = (v) => String(v || "").trim().toLowerCase();
                  if (lastStage && norm(lastStage.stage) === norm(outcome.label)) return null;
                  return (
                    <tr className={`border-t ${t.rowBorder} bg-app-action/5`}>
                      <td className={`text-left px-5 py-2.5 font-semibold ${t.text}`}>{outcome.label} (goal)</td>
                      <td className={`text-right px-3 py-2.5 ${t.text}`}>{fmtCount(outcome.daily)}</td>
                      <td className={`text-right px-3 py-2.5 ${t.muted}`}>{fmtCount(outcome.weekly)}</td>
                      <td className={`text-right px-3 py-2.5 ${t.muted}`}>{fmtCount(outcome.monthly)}</td>
                      <td className={`text-right px-3 py-2.5 ${t.muted}`}>{fmtCount(outcome.quarterly)}</td>
                      <td className={`text-right px-5 py-2.5 font-semibold ${t.text}`}>{fmtCount(outcome.annual)}</td>
                    </tr>
                  );
                })()}
              </tbody>
            </table>
          </div>
          {(Number(targets.weeks_per_year) || 50) < 12 && (
            <p className={`px-5 pb-4 text-xs ${t.muted}`}>
              Your working year is shorter than 12 weeks, so a single working week can hold more
              than a calendar month's average. Monthly and quarterly targets are shown as the work
              done in any month or quarter that contains your working weeks.
            </p>
          )}
        </div>

        {/* editable model: ratios + outcome value + minutes */}
        <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${t.card}`}>
          <h3 className={`text-sm font-semibold ${t.text}`}>Your assumptions</h3>
          <p className={`text-xs mt-0.5 ${t.muted}`}>
            Tune the conversion rates between stages and the value of each {outcome.label}. The targets above update live.
          </p>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Value per {outcome.label}</label>
              <div className="relative">
                <span className={`absolute left-3 top-1/2 -translate-y-1/2 text-sm ${t.muted}`}>$</span>
                <input
                  type="text"
                  inputMode="numeric"
                  defaultValue={Math.round(outcome.value || 0)}
                  key={`ov-${plan.plan_id}`}
                  onChange={(e) => setOutcomeValue(e.target.value)}
                  className={`${inputCls} pl-7`}
                  data-testid="op-outcome-value"
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Minutes per core action</label>
              <input
                type="number"
                min={1}
                max={480}
                defaultValue={Math.round((model?.daily_activity?.minutes_per_unit) || 0)}
                key={`mpu-${plan.plan_id}`}
                onChange={(e) => setMinutesPerUnit(e.target.value)}
                className={inputCls}
                data-testid="op-minutes-per-unit"
              />
            </div>
          </div>

          <div className={`mt-5 border-t ${t.rowBorder} pt-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={`text-xs font-semibold uppercase tracking-wide ${t.muted}`}>Conversion between stages</p>
              <div className="flex flex-wrap gap-1.5" data-testid="op-funnel-template-active">
                {Object.entries(FUNNEL_TEMPLATES)
                  .filter(([key]) => key !== "none")
                  .map(([key, tpl]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyFunnelTemplate(key)}
                      title={`Pre-fill ${tpl.label} default rates`}
                      className={`min-h-11 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        funnelTemplate === key
                          ? "border-app-action bg-app-action/10 text-app-action"
                          : `${t.input} hover:border-app-action`
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
              </div>
            </div>
            <div className="mt-3 space-y-2">
              {(model?.funnel || []).map((s, i) => {
                if (i >= n - 1) return null; // terminal stage has no onward rate
                const pct = Math.round((s.converts_to_next_rate || 0) * 1000) / 10;
                return (
                  <div key={s.stage + i} className="flex items-center gap-3 flex-wrap">
                    <span className={`text-sm ${t.text} min-w-0 flex-1`}>
                      {s.stage} <span className={t.muted}>→ {model.funnel[i + 1].stage}</span>
                    </span>
                    <div className="relative w-28">
                      <input
                        type="number"
                        min={0.1}
                        max={100}
                        step={0.5}
                        defaultValue={pct}
                        key={`rate-${plan.plan_id}-${i}`}
                        onChange={(e) => setStageRatePct(i, e.target.value)}
                        className={`${inputCls} pr-7 text-right`}
                        data-testid={`op-rate-${i}`}
                      />
                      <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-sm ${t.muted}`}>%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {model?.assumptions_note ? (
            <p className={`mt-4 text-xs italic ${t.muted}`}>{model.assumptions_note}</p>
          ) : null}
        </div>

        {/* cadence */}
        {cadence.length > 0 && (
          <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${t.card}`}>
            <h3 className={`text-sm font-semibold ${t.text}`}>Supporting rhythm</h3>
            <ul className="mt-3 space-y-2">
              {cadence.map((c, i) => (
                <li key={i} className={`flex items-start gap-3 text-sm ${t.text}`}>
                  <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[var(--section-tint)] text-[var(--text-secondary)] border border-[var(--border-light)]">
                    {c.cadence}
                  </span>
                  <span>
                    {c.activity}
                    {c.note ? <span className={`block text-xs ${t.muted}`}>{c.note}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* automation settings */}
        <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${t.card}`}>
          <h3 className={`text-sm font-semibold ${t.text}`}>Put it on autopilot</h3>
          <p className={`text-xs mt-0.5 ${t.muted}`}>
            Each weekday we can pre-seed your core action as that day's commitment and add it to your calendar.
          </p>
          <div className="mt-4 space-y-3">
            <ToggleRow
              label="Seed my daily commitment"
              desc="Add the core action to Focus each weekday morning."
              checked={settings.seed_commitments !== false}
              onChange={(v) => toggleSetting("seed_commitments", v)}
              t={t}
              testid="op-toggle-seed"
            />
            <ToggleRow
              label="Add to Google Calendar"
              desc="Block the time on weekday mornings (requires Calendar connected)."
              checked={!!settings.calendar_sync}
              onChange={(v) => toggleSetting("calendar_sync", v)}
              t={t}
              testid="op-toggle-calendar"
            />
          </div>
        </div>

        <div className="h-10" />
      </div>
    </div>
  );
}

function Metric({ label, value, sub }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{label}</p>
      <p className="mt-0.5 text-xl font-semibold text-[var(--ink)]">{value}</p>
      {sub ? <p className="text-xs text-[var(--text-secondary)]">{sub}</p> : null}
    </div>
  );
}

// Semantic action-toned funnel: annual volume at each stage down to the closed outcome.
// Uses Recharts (installed) with app-action tints so it stays on-brand.
function FunnelDiagram({ stages, outcome, t, isDarkMode }) {
  const rows = [];
  (stages || []).forEach((s) => {
    const v = Number(s.annual) || 0;
    if (v > 0) rows.push({ name: s.stage, value: v });
  });
  // Include the outcome/goal unless it duplicates the last stage (same dedupe rule).
  const norm = (x) => String(x || "").trim().toLowerCase();
  const lastStage = (stages || [])[(stages || []).length - 1];
  if (outcome && Number(outcome.annual) > 0 && norm(lastStage?.stage) !== norm(outcome.label)) {
    rows.push({ name: `${outcome.label} (goal)`, value: Number(outcome.annual) });
  }
  if (rows.length < 2) return null;

  // Action ramp from light -> full accent as the funnel narrows to the goal.
  const shades = ["#fbe3ba", "#f6c877", "#f0ad3f", "#e69412", "#c9790a"];
  const colorFor = (i) => shades[Math.min(i, shades.length - 1) + Math.max(0, shades.length - rows.length)] || shades[shades.length - 1];

  return (
    <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${t.card}`} data-testid="op-funnel-diagram">
      <h3 className={`text-sm font-semibold ${t.text}`}>Your funnel</h3>
      <p className={`text-xs mt-0.5 ${t.muted}`}>Annual volume at each stage, narrowing to your goal.</p>
      <div className="mt-4" style={{ width: "100%", height: 40 * rows.length + 40 }}>
        <ResponsiveContainer width="100%" height="100%">
          <FunnelChart>
            <Tooltip
              formatter={(value, _name, item) => [fmtCount(value), item?.payload?.name]}
              contentStyle={{
                background: isDarkMode ? "#292a2d" : "var(--surface)",
                border: `1px solid ${isDarkMode ? "#3c4043" : "var(--border-light)"}`,
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            <Funnel dataKey="value" data={rows} isAnimationActive={false} lastShapeType="rectangle">
              {rows.map((_, i) => (
                <Cell key={i} fill={colorFor(i)} stroke={isDarkMode ? "#3c4043" : "var(--surface)"} />
              ))}
              <LabelList
                position="right"
                dataKey="name"
                stroke="none"
                fill={isDarkMode ? "#e8eaed" : "var(--ink)"}
                fontSize={12}
              />
              <LabelList
                position="left"
                dataKey="value"
                stroke="none"
                fill={isDarkMode ? "#9aa0a6" : "var(--text-secondary)"}
                fontSize={11}
                formatter={(v) => fmtCount(v)}
              />
            </Funnel>
          </FunnelChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function ToggleRow({ label, desc, checked, onChange, t, testid }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className={`text-sm font-medium ${t.text}`}>{label}</p>
        <p className={`text-xs ${t.muted}`}>{desc}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        data-testid={testid}
        className="inline-flex min-h-11 min-w-11 flex-shrink-0 items-center justify-center rounded-full bg-transparent"
      >
        <span aria-hidden="true" className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${checked ? "bg-app-action" : "bg-[var(--text-light)]"}`}>
          <span className={`inline-block h-5 w-5 transform rounded-full bg-[var(--surface)] transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
        </span>
      </button>
    </div>
  );
}
