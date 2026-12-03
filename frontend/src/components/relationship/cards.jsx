import React, { useState } from 'react';
import { TOUCH_ORDER, TOUCH_LONG } from './constants';

/* Leaf presentational cards extracted from RelationshipManagementPage
 * (Phase 3 decomposition). Pure props-in/JSX-out. */
export const MethodCard = ({ active, onClick, isDarkMode, title, tagline, detail, testid, badge }) => {
  const actionBg = "bg-gradient-to-br from-[var(--app-action)] to-[var(--app-action-hover)]";
  return (
    <button
      onClick={onClick}
      data-testid={testid}
      className={`text-left p-4 rounded-xl border transition ${
        active
          ? `${actionBg} text-[var(--app-on-action)] border-transparent shadow-lg`
          : isDarkMode
          ? "bg-[#202124] border-neutral-800 text-neutral-300 hover:border-[var(--app-action)]"
          : "bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)] hover:border-[var(--app-action)]"
      }`}
    >
      <div className="flex items-baseline justify-between">
        <span className="font-semibold">{title}</span>
        {badge && (
          <span className={`text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full ${active ? "bg-app-on-action/20 text-[var(--app-on-action)]" : "bg-[var(--app-action)] text-[var(--app-on-action)]"}`}>
            {badge}
          </span>
        )}
      </div>
      <div className="text-sm mt-1 opacity-90">{tagline}</div>
      <div className={`text-xs mt-2 ${active ? "opacity-80" : isDarkMode ? "text-neutral-500" : "text-[var(--text-secondary)]"}`}>{detail}</div>
    </button>
  );
};

export const ToggleRow = ({ label, description, value, onChange, isDarkMode, innerBg, text, subtext, testid }) => (
  <div className={`mt-5 p-4 rounded-xl border ${innerBg} flex items-start justify-between gap-4`}>
    <div className="flex-1">
      <div className={`font-medium ${text}`}>{label}</div>
      <p className={`text-xs mt-0.5 ${subtext}`}>{description}</p>
    </div>
    <button
      onClick={() => onChange(!value)}
      role="switch"
      aria-checked={value}
      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition ${
        value
          ? "bg-[var(--app-action)]"
          : (isDarkMode ? "bg-[#3c4043]" : "bg-[var(--border-light)]")
      }`}
      data-testid={testid}
    >
      <span className={`inline-block h-5 w-5 transform rounded-full bg-[var(--surface)] shadow transition ${value ? "translate-x-5" : "translate-x-0"}`} />
    </button>
  </div>
);

export const KPICard = ({ label, value, subValue, highlight, isDarkMode, testid }) => {
  const cardBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const text = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const subtext = isDarkMode ? "text-neutral-500" : "text-[var(--text-secondary)]";
  const action = "text-[var(--app-action)]";
  return (
    <div className={`rounded-xl border p-4 ${cardBg}`} data-testid={testid}>
      <div className={`text-xs uppercase tracking-wide ${subtext}`}>{label}</div>
      <div className={`text-2xl font-bold mt-1 ${highlight ? action : text}`}>{value}</div>
      {subValue && <div className={`text-xs mt-0.5 ${subtext}`}>{subValue}</div>}
    </div>
  );
};

export const BusinessResponseCard = ({ text, isDarkMode }) => {
  const [open, setOpen] = useState(false);
  const innerBg = isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]";
  const t = isDarkMode ? "text-white" : "text-[var(--ink)]";
  const sub = isDarkMode ? "text-neutral-400" : "text-[var(--text-secondary)]";
  const action = "text-[var(--app-action)]";
  const actionBg = "bg-gradient-to-br from-[var(--app-action)] to-[var(--app-action-hover)]";
  return (
    <div className={`mb-6 rounded-2xl border ${innerBg} overflow-hidden`} data-testid="rm-business-response">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between p-4 text-left"
      >
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-lg ${actionBg} flex items-center justify-center text-[var(--app-on-action)] text-xs font-bold shrink-0`}>BIZ</div>
          <div>
            <div className={`text-sm font-semibold ${t}`}>When they ask about your business</div>
            <div className={`text-xs ${sub}`}>Use this verbatim response, referral-by-design, gratitude first.</div>
          </div>
        </div>
        <span className={`text-xs ${action}`}>{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="px-4 pb-4">
          <div className={`text-sm italic leading-relaxed ${t} p-4 rounded-xl border ${isDarkMode ? "bg-[#202124] border-neutral-800" : "bg-[var(--surface)] border-[var(--border-light)]"}`}>
            "{text}"
          </div>
          <button
            onClick={() => navigator.clipboard?.writeText(text)}
            className={`mt-2 text-xs underline ${action}`}
            data-testid="rm-business-response-copy"
          >
            Copy response
          </button>
        </div>
      )}
    </div>
  );
};

export const TouchProgressDots = ({ completed, next, isDarkMode }) => {
  const completedSet = new Set(completed || []);
  const actionBg = "bg-gradient-to-br from-[var(--app-action)] to-[var(--app-action-hover)]";
  return (
    <div className="flex items-center gap-1.5" data-testid="rm-touch-progress">
      {TOUCH_ORDER.map((t, i) => {
        const isDone = completedSet.has(t);
        const isNext = next === t;
        const cls = isDone
          ? `${actionBg} text-[var(--app-on-action)]`
          : isNext
          ? `border-2 border-[var(--app-action)] ${isDarkMode ? "bg-[#202124] text-[var(--app-action)]" : "bg-[var(--surface)] text-[var(--app-action)]"}`
          : isDarkMode
          ? "bg-neutral-800 text-neutral-500 border border-neutral-700"
          : "bg-[var(--section-tint)] text-[var(--text-secondary)] border border-[var(--border-light)]";
        return (
          <div
            key={t}
            title={`${i + 1}. ${TOUCH_LONG[t]}${isDone ? " ✓" : isNext ? " (next)" : ""}`}
            className={`w-6 h-6 rounded-md flex items-center justify-center text-[10px] font-bold ${cls}`}
            data-testid={`rm-progress-${t}`}
          >
            {isDone ? "✓" : i + 1}
          </div>
        );
      })}
    </div>
  );
};

export const TierBadge = ({ tier, isDarkMode }) => {
  const map = {
    1: { label: "Tier 1", cls: "bg-[var(--app-action-dim)] text-[var(--app-action-hover)]" },
    2: { label: "Tier 2", cls: "bg-[var(--section-tint)] text-[var(--ink)]" },
    3: { label: "Tier 3", cls: "bg-purple-500/15 text-purple-700" },
    4: { label: "Tier 4", cls: "bg-[var(--section-tint)] text-[var(--text-secondary)]" },
  };
  const m = map[tier] || map[2];
  const dark = isDarkMode ? "opacity-80" : "";
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${m.cls} ${dark}`} data-testid={`rm-tier-${tier}`}>
      {m.label}
    </span>
  );
};
