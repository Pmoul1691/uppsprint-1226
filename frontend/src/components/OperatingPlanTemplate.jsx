/**
 * OperatingPlanTemplate, the active-plan view for ALL deterministic "faithful"
 * My Plan kinds (real_estate, financial_advisor, small_business, …).
 *
 * It is fully DATA-DRIVEN from the generic contract every faithful engine emits
 * (services/operating_plan_common.py shapes it identically across kinds):
 *
 *   targets.headline_stat        -> header subtitle
 *   targets.daily_action         -> the one daily core action (+ extra_metrics)
 *   targets.reality_check        -> supports/verdict + 2 metrics
 *   targets.summary_groups       -> the reverse-engineered target cards
 *   targets.input_groups         -> editable "blue cell" inputs
 *   targets.commitments          -> daily/weekly/monthly/quarterly cadence
 *   targets.autopilot_label      -> the noun used in the autopilot copy
 *
 * Every edit reuses the parent's live deterministic recompute (POST /recompute,
 * no AI call): the annual income goal is authoritative on the request body
 * (onPatchGoal); every other input lives in the stored model dict (onPatchModel).
 *
 * The generic AI-funnel plan view lives in OperatingPlansPage and is untouched.
 */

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

// Render a contract value honoring its declared format ("money" | "count").
const fmtValue = (v, format, currency = "USD") =>
  format === "money" ? fmtMoney(v, currency) : fmtCount(v);

export default function OperatingPlanTemplate({
  plan,
  model,
  incomeGoal,
  onPatchGoal,
  onPatchModel,
  onRegenerate,
  onDelete,
  onToggleSetting,
  saving,
  t,
  inputCls,
  labelCls,
}) {
  const targets = plan?.targets || {};
  const currency = targets.currency || "USD";
  const da = targets.daily_action || {};
  const rc = targets.reality_check || {};
  const commitments = targets.commitments || {};
  const groups = targets.input_groups || [];
  const summaryGroups = targets.summary_groups || [];
  const settings = plan?.settings || {};
  const m = model || {};

  const weekdayActions = (da.units_per_day || 0) * 5;
  const cat = CATEGORY_META[da.category] || CATEGORY_META.relationship;
  const autopilotLabel = targets.autopilot_label || da.label || "daily action";

  // Edit handlers: income goal is authoritative on the body; everything else is a
  // model field. Percentages are stored as fractions (0..1).
  const onFieldChange = (key, type, raw) => {
    if (key === "income_goal") {
      onPatchGoal(toNum(raw));
      return;
    }
    const value = type === "percent" ? toNum(raw) / 100 : toNum(raw);
    onPatchModel({ ...m, [key]: value });
  };

  const fieldDefault = (key, type) => {
    const v = key === "income_goal" ? incomeGoal : m[key];
    if (type === "percent") return Math.round((Number(v) || 0) * 1000) / 10;
    if (type === "money") return Math.round(Number(v) || 0);
    return Number(v) || 0;
  };

  const supports = rc.supports !== false;
  const rcCls = supports
    ? "border-[var(--border-light)] bg-[var(--g-green-tile)] text-[var(--status-success)]"
    : "border-[var(--border-light)] bg-[var(--section-tint)] text-[var(--text-secondary)]";

  const subtitle = [
    [plan?.source?.role, plan?.source?.industry].filter(Boolean).join(" · "),
    targets.headline_stat,
  ].filter(Boolean).join(" · ");

  return (
    <div className={`min-h-screen ${t.pageBg}`}>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        {/* header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-[0.18em] uppercase text-app-action">My Plan</p>
            <h1 className={`mt-1 text-2xl font-semibold ${t.text}`}>
              {fmtMoney(targets.income_goal, currency)} a year, worked backwards
            </h1>
            {subtitle ? <p className={`mt-1 text-sm ${t.muted}`}>{subtitle}</p> : null}
          </div>
          <div className="flex items-center gap-2">
            {saving && <span className={`text-xs ${t.muted}`}>Updating…</span>}
            <button
              onClick={onRegenerate}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${t.card} ${t.text} hover:border-app-action`}
              data-testid="op-regenerate-btn"
            >
              Reset to template
            </button>
            <button
              onClick={onDelete}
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
            <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${cat.cls}`}>{cat.label}</span>
          </div>
          <h2 className="mt-2 text-2xl font-semibold text-[var(--ink)]">
            {da.units_per_day > 0 ? `${fmtCount(da.units_per_day)} × ` : ""}{da.label || "Daily core action"}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            This fits into Sprint 1 · Revenue Generation (75 min).
          </p>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Metric label="Per day" value={fmtMinutes(da.minutes_per_day)} sub={`${fmtCount(da.units_per_day)} × ${fmtCount(da.minutes_per_unit)} min`} />
            <Metric label="Per week" value={fmtCount(weekdayActions)} sub="actions" />
            {(da.extra_metrics || []).map((em, i) => (
              <Metric key={i} label={em.label} value={fmtValue(em.value, em.format, currency)} />
            ))}
          </div>
        </div>

        {/* reality check */}
        <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${rcCls}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold tracking-[0.16em] uppercase opacity-80">Reality check</p>
              <p className="mt-1 text-lg font-semibold">{rc.verdict || "·"}</p>
            </div>
            <div className="flex items-center gap-6">
              {(rc.metrics || []).map((mm, i) => (
                <div key={i}>
                  <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">{mm.label}</p>
                  <p className="text-xl font-semibold">{fmtValue(mm.value, mm.format, currency)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* editable inputs (live) */}
        <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${t.card}`}>
          <h3 className={`text-sm font-semibold ${t.text}`}>Your numbers</h3>
          <p className={`text-xs mt-0.5 ${t.muted}`}>Edit any value, every target below recalculates instantly.</p>
          {groups.map((g) => (
            <div key={g.title} className={`mt-5 border-t ${t.rowBorder} pt-4 first:mt-4 first:border-t-0 first:pt-0`}>
              <p className={`text-xs font-semibold uppercase tracking-wide ${t.muted}`}>{g.title}</p>
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {(g.fields || []).map((f) => (
                  <div key={f.key}>
                    <label className={labelCls}>{f.label}</label>
                    <div className="relative">
                      {f.type === "money" && (
                        <span className={`absolute left-3 top-1/2 -translate-y-1/2 text-sm ${t.muted}`}>$</span>
                      )}
                      <input
                        type="text"
                        inputMode="decimal"
                        defaultValue={fieldDefault(f.key, f.type)}
                        key={`tpl-${plan.plan_id}-${f.key}`}
                        onChange={(e) => onFieldChange(f.key, f.type, e.target.value)}
                        className={`${inputCls} ${f.type === "money" ? "pl-7" : ""} ${f.type === "percent" ? "pr-7 text-right" : ""}`}
                        data-testid={`re-input-${f.key}`}
                      />
                      {f.type === "percent" && (
                        <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-sm ${t.muted}`}>%</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* targets summary */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
          {summaryGroups.map((g) => (
            <SummaryCard key={g.title} title={g.title} t={t}>
              {(g.rows || []).map((row, i) => (
                <Row
                  key={i}
                  t={t}
                  label={row.label}
                  value={fmtValue(row.value, row.format, currency)}
                  strong={!!row.strong}
                />
              ))}
            </SummaryCard>
          ))}
        </div>

        {/* commitment cadence */}
        <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${t.card}`}>
          <h3 className={`text-sm font-semibold ${t.text}`}>Your commitments</h3>
          <p className={`text-xs mt-0.5 ${t.muted}`}>The repeatable rhythm that delivers the targets above.</p>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {["daily", "weekly", "monthly", "quarterly"].map((cad) => (
              <div key={cad}>
                <p className="text-[11px] font-bold uppercase tracking-wide text-app-action">{cad}</p>
                <ul className="mt-2 space-y-2">
                  {(commitments[cad] || []).map((it, i) => (
                    <li key={i} className={`flex items-start justify-between gap-2 text-sm ${t.text}`}>
                      <span className="min-w-0">{it.label}</span>
                      <span className={`font-semibold whitespace-nowrap ${t.muted}`}>
                        {it.kind === "text"
                          ? it.value
                          : it.kind === "money"
                            ? fmtMoney(it.value, currency)
                            : fmtCount(it.value)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        {/* automation settings */}
        <div className={`mt-6 rounded-2xl border p-5 shadow-sm ${t.card}`}>
          <h3 className={`text-sm font-semibold ${t.text}`}>Put it on autopilot</h3>
          <p className={`text-xs mt-0.5 ${t.muted}`}>
            Each weekday we can pre-seed your {autopilotLabel} as that day's commitment and add it to your calendar.
          </p>
          <div className="mt-4 space-y-3">
            <ToggleRow
              label="Seed my daily commitment"
              desc="Add the core action to Focus each weekday morning."
              checked={settings.seed_commitments !== false}
              onChange={(v) => onToggleSetting("seed_commitments", v)}
              t={t}
              testid="op-toggle-seed"
            />
            <ToggleRow
              label="Add to Google Calendar"
              desc="Block the time on weekday mornings (requires Calendar connected)."
              checked={!!settings.calendar_sync}
              onChange={(v) => onToggleSetting("calendar_sync", v)}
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

function SummaryCard({ title, t, children }) {
  return (
    <div className={`rounded-2xl border p-5 shadow-sm ${t.card}`}>
      <h3 className={`text-sm font-semibold ${t.text}`}>{title}</h3>
      <div className="mt-3 space-y-1.5">{children}</div>
    </div>
  );
}

function Row({ t, label, value, strong }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className={t.muted}>{label}</span>
      <span className={`${strong ? "font-semibold" : "font-medium"} ${t.text}`}>{value}</span>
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
        onClick={() => onChange(!checked)}
        data-testid={testid}
        className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${checked ? "bg-app-action" : "bg-[var(--border-light)]"}`}
      >
        <span className={`inline-block h-5 w-5 transform rounded-full bg-[var(--surface)] transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
      </button>
    </div>
  );
}
