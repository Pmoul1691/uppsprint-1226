import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { ListChecks, ChevronDown, Check } from "lucide-react";

/**
 * OnboardingChecklist, Focusmate-style "Welcome" gamified onboarding card.
 *
 * Polls /api/onboarding/checklist on mount and on window focus. Renders a card
 * with an always-visible slim progress bar.
 *
 * Behavior (intentional):
 *  - Collapses to a SLIM bar by default. It only auto-expands for brand-new
 *    users (nothing completed yet) so it doesn't shout at people who are most
 *    of the way there.
 *  - Remembers the user's last expand/collapse choice in localStorage, so once
 *    they collapse it, it stays collapsed across logins.
 *  - Auto-hides entirely once every step is complete (or the user dismisses it).
 *
 * Lives at the top of the authenticated Dashboard.
 */
const API_URL = process.env.REACT_APP_BACKEND_URL;
const DISMISS_KEY = "ultradia-onboarding-dismissed";
const EXPAND_KEY = "ultradia-onboarding-expanded";

const OnboardingChecklist = () => {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  // null = user has not made an explicit choice yet; we decide the default from
  // their progress once data loads (brand-new => open, otherwise slim bar).
  const [expanded, setExpanded] = useState(() => {
    const v = localStorage.getItem(EXPAND_KEY);
    return v === null ? null : v === "1";
  });
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === "1");

  const load = useCallback(async () => {
    const token = localStorage.getItem("ultradia-token");
    if (!token) return;
    try {
      const r = await fetch(`${API_URL}/api/onboarding/checklist`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) return;
      const j = await r.json();
      setData(j);
    } catch { /* silent */ }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Refresh on focus so completing a step elsewhere updates the widget.
  useEffect(() => {
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  if (!data || dismissed) return null;
  // Disappear entirely once everything is accomplished.
  if (data.complete) return null;
  // Nothing competes with the first Sprint: show the checklist only after the
  // member has finished at least one step.
  if (!data.done) return null;

  const { items, done, total } = data;
  const pct = Math.round((done / total) * 100);
  const remaining = total - done;
  const nextItem = items.find((it) => !it.done);
  // Until the user makes a choice, default open ONLY for brand-new users.
  const isOpen = expanded === null ? done === 0 : expanded;

  const toggle = () => {
    const next = !isOpen;
    localStorage.setItem(EXPAND_KEY, next ? "1" : "0");
    setExpanded(next);
  };

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  };

  return (
    <div
      className="rounded-2xl bg-white border border-[var(--border-light)] shadow-sm overflow-hidden"
      data-testid="onboarding-checklist"
    >
      {/* Header, acts as the slim bar when collapsed */}
      <button
        type="button"
        onClick={toggle}
        className="w-full px-4 sm:px-5 py-3.5 flex items-center gap-3.5 text-left hover:bg-[var(--section-tint)] transition-colors"
        data-testid="onboarding-toggle"
        aria-expanded={isOpen}
      >
        <span
          className="h-9 w-9 shrink-0 rounded-xl bg-[var(--app-action-dim)] flex items-center justify-center text-[var(--app-action)]"
          aria-hidden="true"
        >
          <ListChecks className="h-[18px] w-[18px]" strokeWidth={2.25} />
        </span>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] tracking-[0.16em] font-bold uppercase text-[var(--app-action)]">
              Welcome checklist
            </span>
            <span className="text-[11px] font-semibold text-neutral-400 tabular-nums">
              {done}/{total}
            </span>
          </div>
          {isOpen ? (
            <p className="text-lg font-bold text-[var(--ink)] leading-tight" data-testid="onboarding-progress">
              {done} of {total} complete
            </p>
          ) : (
            <p className="text-sm font-semibold text-[var(--ink)] leading-tight truncate" data-testid="onboarding-progress">
              {nextItem ? `Next: ${nextItem.label}` : `${remaining} ${remaining === 1 ? "step" : "steps"} to go`}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="flex h-7 items-center rounded-full bg-[var(--app-action-dim)] px-2.5 text-xs font-bold text-[var(--app-action)] tabular-nums">
            {pct}%
          </span>
          <ChevronDown
            className={`h-5 w-5 text-[var(--text-secondary)] transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
          />
        </div>
      </button>

      {/* Always-visible slim progress bar */}
      <div className="h-1.5 w-full bg-[var(--section-tint)]">
        <div
          className="h-full bg-[var(--app-action)] transition-all duration-500 rounded-r-full"
          style={{ width: `${pct}%` }}
          data-testid="onboarding-progress-bar"
        />
      </div>

      {/* Steps */}
      {isOpen && (
        <div className="bg-white">
          <p className="px-5 sm:px-6 pt-4 pb-1 text-sm text-neutral-600 leading-[1.5]">
            {done === 0
              ? "Knock these out and you're in business."
              : `${remaining} ${remaining === 1 ? "step" : "steps"} to go.`}
          </p>
          <ul className="divide-y divide-[var(--border-light)]">
            {items.map((it) => (
              <li
                key={it.key}
                className="px-5 sm:px-6 py-4 flex items-center gap-4"
                data-testid={`onboarding-item-${it.key}`}
              >
                <div
                  className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 ${
                    it.done ? "bg-[var(--app-action)] text-[var(--app-on-action)]" : "bg-white border-2 border-[var(--border-light)]"
                  }`}
                >
                  {it.done && <Check className="h-4 w-4" strokeWidth={3} />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-base font-semibold ${it.done ? "text-neutral-400 line-through" : "text-[var(--ink)]"}`}>
                    {it.label}
                  </p>
                  {!it.done && it.blurb && (
                    <p className="text-sm text-neutral-600 mt-0.5 leading-[1.5]">{it.blurb}</p>
                  )}
                </div>
                {!it.done && (
                  <button
                    type="button"
                    onClick={() => navigate(it.cta_route)}
                    className="shrink-0 px-3.5 py-2 rounded-full text-sm font-semibold text-[var(--app-on-action)] bg-[var(--app-action)] hover:bg-[var(--app-action-hover)] transition-colors whitespace-nowrap"
                    data-testid={`onboarding-cta-${it.key}`}
                  >
                    {it.cta_label}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="px-5 sm:px-6 py-3 border-t border-[var(--border-light)] bg-[var(--section-tint)] flex items-center justify-between">
            <button
              type="button"
              onClick={dismiss}
              className="text-xs text-neutral-500 hover:text-neutral-700 underline"
              data-testid="onboarding-dismiss"
            >
              Hide checklist
            </button>
            <button
              type="button"
              onClick={toggle}
              className="text-xs font-medium text-neutral-500 hover:text-neutral-700"
            >
              Collapse
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default OnboardingChecklist;
