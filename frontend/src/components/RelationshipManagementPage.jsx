import React, { useEffect, useMemo, useRef, useState } from "react";
import BirthdayCard from "./BirthdayCard";
import PageSkeleton from "./skeletons/PageSkeleton";
import { BrandText } from "./Logo";

/**
 * Relationship Management, Daily Outreach Sprint
 *
 * Two methods supported:
 *  - "simple"     : alphabetical slice of FUB-tagged roster, one touch per cycle (30/60 days)
 *  - "six-touch"  : verbatim Six-Touch nurturing system (Text → FB DM → IG DM → LinkedIn → Call → Note)
 *                   with per-contact progress, channel-specific scripts, and tier-aware cadence.
 */
import { TOUCH_ORDER, TOUCH_LABEL, TOUCH_LONG } from './relationship/constants';
import { MethodCard, ToggleRow, KPICard, BusinessResponseCard, TouchProgressDots, TierBadge } from './relationship/cards';

const RelationshipManagementPage = ({ isDarkMode }) => {
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = () => localStorage.getItem("ultradia-token");

  const [fubConnected, setFubConnected] = useState(null);
  const [config, setConfig] = useState(null);
  const [today, setToday] = useState(null);
  const [stats, setStats] = useState(null);
  const [templates, setTemplates] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  // "Load more", extra batches beyond today's prescribed slice. Resets every
  // new calendar day automatically (we compare today.today_date on refresh).
  const [extraBatches, setExtraBatches] = useState(0);
  const [loadMoreBusy, setLoadMoreBusy] = useState(false);

  const [showSetup, setShowSetup] = useState(false);
  const [setupTag, setSetupTag] = useState("");
  const [setupMethod, setSetupMethod] = useState("simple");
  const [setupCycle, setSetupCycle] = useState(30);
  const [setupCycleMonths, setSetupCycleMonths] = useState(6);
  const [setupSmartResort, setSetupSmartResort] = useState(false);
  const [setupUseTiers, setSetupUseTiers] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState("");

  const headers = () => {
    const t = token();
    const h = { "Content-Type": "application/json" };
    if (t) h.Authorization = `Bearer ${t}`;
    return h;
  };

  // For ALL fetches: send cookies too so Google-OAuth (session-cookie) users authenticate.
  const fetchOpts = (extra = {}) => ({
    credentials: "include",
    ...extra,
    headers: { ...headers(), ...(extra.headers || {}) },
  });

  // Defensive read helper, Sentry's fetch tracking can consume the response body.
  const safeJson = async (res) => {
    try {
      const c = res.clone();
      return await c.json();
    } catch {
      try {
        const txt = await res.text();
        if (!txt) return null;
        return JSON.parse(txt);
      } catch {
        return null;
      }
    }
  };

  const refresh = async (overrides = {}) => {
    const batchesToLoad = overrides.batches !== undefined ? overrides.batches : extraBatches;
    try {
      const s = await fetch(`${API_URL}/api/integrations/fub/status`, fetchOpts());
      const sd = (await safeJson(s)) || {};
      setFubConnected(!!sd.connected);
      const outreach = sd.fub?.outreach;
      setConfig(outreach || null);
      if (outreach?.tag) {
        const [todayRes, statsRes, tplRes] = await Promise.all([
          fetch(`${API_URL}/api/integrations/fub/outreach/today?batches=${batchesToLoad}`, fetchOpts()),
          fetch(`${API_URL}/api/integrations/fub/outreach/stats?days=30`, fetchOpts()),
          fetch(`${API_URL}/api/integrations/fub/outreach/templates`, fetchOpts()),
        ]);
        const t = todayRes.ok ? await safeJson(todayRes) : null;
        const st = statsRes.ok ? await safeJson(statsRes) : null;
        const tp = tplRes.ok ? await safeJson(tplRes) : null;
        // Reset extraBatches when the date rolls over so each new day starts
        // fresh at one prescribed batch.
        if (t?.today_date && today?.today_date && t.today_date !== today.today_date) {
          setExtraBatches(0);
        }
        setToday(t);
        setStats(st);
        setTemplates(tp);
      } else {
        setToday(null);
        setStats(null);
      }
    } catch (e) {
      console.error("Relationship refresh error", e);
    } finally {
      setLoading(false);
    }
  };

  const loadMoreContacts = async () => {
    if (loadMoreBusy) return;
    setLoadMoreBusy(true);
    try {
      const next = extraBatches + 1;
      setExtraBatches(next);
      await refresh({ batches: next });
    } finally {
      setLoadMoreBusy(false);
    }
  };

  useEffect(() => { refresh(); }, []);

  // Pre-fill setup form when user opens "Edit roster"
  useEffect(() => {
    if (showSetup && config?.tag) {
      setSetupTag(config.tag);
      setSetupMethod(config.method || "simple");
      setSetupCycle(config.cycle_days || 30);
      setSetupCycleMonths(config.cycle_months || 6);
      setSetupSmartResort(!!config.smart_resort);
      setSetupUseTiers(!!config.use_tiers);
    }
  }, [showSetup, config]);

  const handleSaveConfig = async () => {
    setSetupBusy(true);
    setSetupError("");
    try {
      const body = {
        tag: setupTag.trim(),
        method: setupMethod,
        cycle_days: setupCycle,
        cycle_months: setupCycleMonths,
        smart_resort: setupSmartResort,
        use_tiers: setupUseTiers,
      };
      const r = await fetch(`${API_URL}/api/integrations/fub/outreach/config`, fetchOpts({
        method: "POST",
        body: JSON.stringify(body),
      }));
      if (r.ok) {
        setShowSetup(false);
        await refresh();
        return;
      }
      const data = (await safeJson(r)) || {};
      setSetupError(data?.detail || `Could not save outreach config (HTTP ${r.status})`);
    } catch {
      setSetupError("Network error saving outreach config");
    } finally {
      setSetupBusy(false);
    }
  };

  const handleClearConfig = async () => {
    if (!(await deferWithUndo('Daily outreach roster cleared. Your touch history is kept.'))) return;
    try {
      await fetch(`${API_URL}/api/integrations/fub/outreach/config`, fetchOpts({
        method: "DELETE",
      }));
    } catch { /* ignore */ }
    await refresh();
  };

  const logTouch = async (personId, action, touchType = null) => {
    setBusyId(`${personId}-${action}`);
    try {
      const body = { person_id: personId, action };
      if (touchType) body.touch_type = touchType;
      await fetch(`${API_URL}/api/integrations/fub/outreach/log`, fetchOpts({
        method: "POST",
        body: JSON.stringify(body),
      }));
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  // Lazy-loads FUB text + call history for a contact (Six-Touch row uses this).
  const loadConversation = async (personId) => {
    try {
      const r = await fetch(
        `${API_URL}/api/integrations/fub/contacts/${personId}/messages?limit=15`,
        fetchOpts(),
      );
      if (!r.ok) return null;
      return await safeJson(r);
    } catch {
      return null;
    }
  };

  // Theme tokens, Digital Vellum
  const bg = "bg-[var(--bg-primary)]";
  const cardBg = "bg-[var(--surface)] border-[var(--border-light)]";
  const innerBg = "bg-[var(--section-tint)] border-[var(--border-light)]";
  const text = "text-[var(--ink)]";
  const subtext = "text-[var(--text-secondary)]";
  const action = "text-[var(--app-action)]";
  const actionBg = "bg-[var(--app-action)] hover:bg-[var(--app-action-hover)]";

  if (loading) {
    return <PageSkeleton variant="relationships" />;
  }

  if (!fubConnected) {
    return (
      <div className={`max-w-3xl mx-auto px-6 py-10 ${bg}`} data-testid="rm-not-connected">
        <div className={`rounded-2xl border p-8 ${cardBg}`}>
          <h1 className={`text-2xl font-medium mb-2 ${text}`}>Relationship Management</h1>
          <p className={`${subtext} mb-6`}>
            This is your most valuable hour of the day. Connect Follow Up Boss in Settings → Integrations to start your daily outreach sprint.
          </p>
          <div className={`p-5 rounded-xl border ${innerBg}`}>
            <p className={`text-sm ${text}`}>
              Tag your top contacts in FUB (e.g., <code>Top 200</code>), then come back here. <BrandText>UpSprint.io will show you a slice of that list every business day.</BrandText>
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!config?.tag || showSetup) {
    return (
      <div className={`max-w-3xl mx-auto px-6 py-10 ${bg}`} data-testid="rm-setup">
        <div className={`rounded-2xl border p-8 ${cardBg}`}>
          <h1 className={`text-2xl font-medium mb-2 ${text}`}>Set up your Relationship Management roster</h1>
          <p className={`${subtext} mb-6`}>
            <BrandText>Pick the FUB tag that holds your top contacts and choose how UpSprint.io should help you stay in touch.</BrandText>
          </p>

          <label className={`block text-sm font-medium mb-2 ${text}`}>FUB tag name</label>
          <input
            type="text"
            value={setupTag}
            onChange={(e) => setSetupTag(e.target.value)}
            placeholder='e.g. "Top 200"'
            className={`w-full px-4 py-2.5 rounded-xl border text-sm font-mono ${
              isDarkMode ? "bg-[#202124] border-[#3c4043] text-white" : "bg-[var(--surface)] border-[var(--border-light)] text-[var(--ink)]"
            }`}
            data-testid="rm-setup-tag-input"
          />
          <p className={`text-xs mt-1 ${subtext}`}>
            Case-sensitive. Tag your top contacts in FUB → People → select → Add tag.
          </p>

          {/* Method picker */}
          <label className={`block text-sm font-medium mt-6 mb-2 ${text}`}>Outreach method</label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-testid="rm-setup-method">
            <MethodCard
              active={setupMethod === "simple"}
              onClick={() => setSetupMethod("simple")}
              isDarkMode={isDarkMode}
              title="Simple cycle"
              tagline="One touch per contact each cycle, any channel."
              detail="Best for high-volume outreach. Alphabetical daily slice."
              testid="rm-setup-method-simple"
            />
            <MethodCard
              active={setupMethod === "six-touch"}
              onClick={() => setSetupMethod("six-touch")}
              isDarkMode={isDarkMode}
              title="Six-Touch nurturing"
              tagline="Six channels per contact: Text → FB → IG → LinkedIn → Call → Note."
              detail="Build deeper relationships with channel rotation + verbatim scripts."
              testid="rm-setup-method-six-touch"
              badge="NEW"
            />
          </div>

          {/* Cycle length, depends on method */}
          {setupMethod === "simple" ? (
            <>
              <label className={`block text-sm font-medium mt-5 mb-2 ${text}`}>Cycle length</label>
              <div className="flex gap-3" data-testid="rm-setup-cycle-pills">
                {[30, 60].map((days) => (
                  <button
                    key={days}
                    onClick={() => setSetupCycle(days)}
                    className={`px-5 py-2.5 rounded-xl text-sm font-semibold transition ${
                      setupCycle === days
                        ? `${actionBg} text-[var(--app-on-action)] shadow-lg`
                        : isDarkMode
                        ? "bg-[#202124] text-neutral-400 border border-neutral-800"
                        : "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border-light)]"
                    }`}
                    data-testid={`rm-setup-cycle-${days}`}
                  >
                    {days} days
                  </button>
                ))}
              </div>
              <p className={`text-xs mt-1 ${subtext}`}>
                Mon-Fri only. {setupCycle === 30 ? "~21 business days" : "~42 business days"} to touch your full list.
              </p>

              <ToggleRow
                label="Smart resort"
                description="Within today's alphabetical bucket, prioritize contacts you haven't talked to in the longest. You still get through your whole list."
                value={setupSmartResort}
                onChange={(v) => setSetupSmartResort(v)}
                isDarkMode={isDarkMode}
                innerBg={innerBg}
                text={text}
                subtext={subtext}
                testid="rm-setup-smart-resort-toggle"
              />
            </>
          ) : (
            <>
              <label className={`block text-sm font-medium mt-5 mb-2 ${text}`}>Cycle length</label>
              <div className="flex gap-3" data-testid="rm-setup-cycle-months-pills">
                {[6, 12].map((months) => (
                  <button
                    key={months}
                    onClick={() => setSetupCycleMonths(months)}
                    className={`px-5 py-2.5 rounded-xl text-sm font-semibold transition ${
                      setupCycleMonths === months
                        ? `${actionBg} text-[var(--app-on-action)] shadow-lg`
                        : isDarkMode
                        ? "bg-[#202124] text-neutral-400 border border-neutral-800"
                        : "bg-[var(--surface)] text-[var(--ink)] border border-[var(--border-light)]"
                    }`}
                    data-testid={`rm-setup-cycle-months-${months}`}
                  >
                    {months} months
                  </button>
                ))}
              </div>
              <p className={`text-xs mt-1 ${subtext}`}>
                Each contact receives all 6 touches across the cycle, one channel per ~{Math.round((setupCycleMonths * 30) / 6)} days.
              </p>

              <ToggleRow
                label="Use tier-based cadence"
                description='Read tiers from FUB tags ("Tier 1" / "Tier 2" / "Tier 3" / "Tier 4"). Tier 1 = closest, cycles 2× faster. Tier 4 = quarterly. No tag = Tier 2 (default).'
                value={setupUseTiers}
                onChange={(v) => setSetupUseTiers(v)}
                isDarkMode={isDarkMode}
                innerBg={innerBg}
                text={text}
                subtext={subtext}
                testid="rm-setup-use-tiers-toggle"
              />
            </>
          )}

          {setupError && (
            <div className={`mt-4 p-3 rounded-xl text-sm ${isDarkMode ? "bg-red-900/30 text-red-400" : "bg-red-50 text-red-700"}`} data-testid="rm-setup-error">
              {setupError}
            </div>
          )}

          <div className="mt-6 flex justify-end gap-3">
            {showSetup && (
              <button
                onClick={() => { setShowSetup(false); setSetupError(""); }}
                className={`px-5 py-2.5 rounded-xl text-sm font-semibold ${isDarkMode ? "text-neutral-300 hover:bg-neutral-800" : "text-[var(--text-secondary)] hover:bg-[var(--section-tint)]"}`}
              >
                Cancel
              </button>
            )}
            <button
              onClick={handleSaveConfig}
              disabled={setupBusy || setupTag.trim().length < 1}
              className={`px-6 py-2.5 rounded-xl text-sm font-semibold text-[var(--app-on-action)] shadow-lg ${actionBg} disabled:opacity-50 disabled:cursor-not-allowed`}
              data-testid="rm-setup-save-btn"
            >
              {setupBusy ? "Saving…" : "Start daily outreach"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Configured state, branch by method
  const method = config.method || "simple";
  // Outreach now runs 7 days a week, weekend gating disabled.
  const isWeekend = false;

  return (
    <div className={`max-w-5xl mx-auto px-6 py-8 ${bg}`} data-testid="rm-page">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold tracking-wide uppercase mb-2 ${
            isDarkMode ? "bg-[#202124] text-[var(--app-action)] border border-[#292a2d]" : "bg-[var(--surface)] text-[var(--app-action)] border border-[var(--border-light)]"
          }`}>
            {method === "six-touch" ? "Sprint 1 · Six-Touch Nurturing" : "Sprint 1 · Relationship Management"}
          </div>
          <h1 className={`text-3xl font-medium ${text}`} style={{ fontFamily: "Roboto, sans-serif" }}>
            Today's outreach list
          </h1>
          <p className={`mt-1 ${subtext}`}>
            Building social and professional capital. The most valuable hour of your day.
          </p>
        </div>
        <button
          onClick={() => setShowSetup(true)}
          className={`text-sm underline ${action}`}
          data-testid="rm-edit-config-btn"
        >
          Edit roster
        </button>
      </div>

      {method === "six-touch" ? (
        <SixTouchView
          today={today}
          stats={stats}
          templates={templates}
          config={config}
          isWeekend={isWeekend}
          busyId={busyId}
          logTouch={logTouch}
          loadConversation={loadConversation}
          handleClearConfig={handleClearConfig}
          loadMoreContacts={loadMoreContacts}
          loadMoreBusy={loadMoreBusy}
          isDarkMode={isDarkMode}
        />
      ) : (
        <SimpleView
          today={today}
          stats={stats}
          config={config}
          isWeekend={isWeekend}
          busyId={busyId}
          logTouch={logTouch}
          handleClearConfig={handleClearConfig}
          loadMoreContacts={loadMoreContacts}
          loadMoreBusy={loadMoreBusy}
          isDarkMode={isDarkMode}
        />
      )}
    </div>
  );
};

// ---------- Sub-views ----------

import { SimpleView, SixTouchView } from './relationship/views';
import { deferWithUndo } from '@/lib/undoableAction';
export default RelationshipManagementPage;
