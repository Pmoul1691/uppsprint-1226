import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  Loader2,
  Palette,
  RefreshCw,
  Settings2,
  X,
} from "lucide-react";
import ReportBrandingModal from "./ReportBrandingModal";
import { BrandText } from "../Logo";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const CADENCES = [
  { value: "daily", label: "Daily", hint: "A quiet daily rollup" },
  { value: "weekly", label: "Weekly", hint: "A look back at your week" },
  { value: "monthly", label: "Monthly", hint: "A wider pattern check" },
];
const BRAND_PALETTES = {
  warm: { accent: "var(--app-action)", tint: "var(--app-action-dim)" },
  forest: { accent: "#3F6B59", tint: "#EFF5F2" },
  slate: { accent: "#52667A", tint: "#F0F4F7" },
};

const redact = (value) => String(value || "").replace(EMAIL_PATTERN, "[private]");

const formatDate = (value, options = { month: "short", day: "numeric", year: "numeric" }) => {
  if (!value || Number.isNaN(new Date(value).getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-US", options).format(new Date(value));
};

const actionText = (item) => {
  if (typeof item === "string") return item;
  if (!item || typeof item !== "object") return "";
  return item.action || item.title || item.task || item.text || "";
};

const safeBrand = (profile) => ({
  display_name: profile?.display_name || "UpSprint.io",
  logo_url: profile?.logo_url || "",
  visual_treatment: BRAND_PALETTES[profile?.visual_treatment] ? profile.visual_treatment : "warm",
  is_standard: profile?.is_standard !== false,
});

const brandStyle = (profile) => {
  const brand = safeBrand(profile);
  const palette = BRAND_PALETTES[brand.visual_treatment];
  return {
    "--report-brand-accent": palette.accent,
    "--report-brand-tint": palette.tint,
  };
};

const ReportBrand = ({ profile }) => {
  const brand = safeBrand(profile);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [brand.logo_url]);
  return (
    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--report-brand-accent)]">
      {brand.logo_url && !imageFailed && <img src={brand.logo_url} alt={`${brand.display_name} logo`} referrerPolicy="no-referrer" onError={() => setImageFailed(true)} className="h-5 max-w-20 object-contain" />}
      <span>{brand.display_name}</span>
      <span className="font-medium normal-case tracking-normal text-[var(--report-muted)]"><BrandText>· via UpSprint.io</BrandText></span>
    </div>
  );
};

/**
 * Private archive for meeting recaps. The API remains the authority for report
 * visibility and digest eligibility; this component never renders attendee data.
 */
const MeetingReportsPanel = ({ isDarkMode = false }) => {
  const [reports, setReports] = useState([]);
  const [archiveState, setArchiveState] = useState("loading");
  const [archiveError, setArchiveError] = useState("");
  const [selectedReport, setSelectedReport] = useState(null);
  const [detailState, setDetailState] = useState("idle");
  const [detailError, setDetailError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cadence, setCadence] = useState("weekly");
  const [settingsState, setSettingsState] = useState("idle");
  const [settingsError, setSettingsError] = useState("");
  const [canManageDigest, setCanManageDigest] = useState(false);
  const [brandTargets, setBrandTargets] = useState([]);
  const [brandingOpen, setBrandingOpen] = useState(false);

  const headers = useMemo(() => {
    const token = localStorage.getItem("ultradia-token");
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API_URL}${path}`, {
      credentials: "include",
      ...options,
      headers: { ...headers, ...(options.headers || {}) },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail || body.message || "Something went wrong. Please try again.");
    }
    return response.json();
  }, [headers]);

  const loadReports = useCallback(async () => {
    setArchiveState("loading");
    setArchiveError("");
    try {
      const data = await request("/api/meeting-reports");
      setReports(Array.isArray(data?.reports) ? data.reports : []);
      setBrandTargets(Array.isArray(data?.brand_targets) ? data.brand_targets : []);
      if (typeof data?.can_manage_digest === "boolean") {
        setCanManageDigest(data.can_manage_digest);
      }
      setArchiveState("ready");
    } catch (error) {
      setArchiveState("error");
      setArchiveError(error.message);
    }
  }, [request]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useEffect(() => {
    let active = true;
    request("/api/meeting-reports/digest-settings")
      .then((data) => {
        if (!active) return;
        const settings = data?.settings || data || {};
        setCanManageDigest(data?.can_manage !== false);
        if (CADENCES.some((item) => item.value === settings.cadence)) {
          setCadence(settings.cadence);
        }
      })
      .catch(() => {
        if (active) setCanManageDigest(false);
      });
    return () => { active = false; };
  }, [request]);

  useEffect(() => {
    if (!settingsOpen || !canManageDigest) return;
    let active = true;
    setSettingsState("loading");
    setSettingsError("");
    request("/api/meeting-reports/digest-settings")
      .then((data) => {
        if (!active) return;
        const settings = data?.settings || data || {};
        if (CADENCES.some((item) => item.value === settings.cadence)) setCadence(settings.cadence);
        setSettingsState("ready");
      })
      .catch((error) => {
        if (!active) return;
        setSettingsState("error");
        setSettingsError(error.message);
      });
    return () => { active = false; };
  }, [canManageDigest, request, settingsOpen]);

  const openReport = async (reportId) => {
    setSelectedReport({ report_id: reportId });
    setDetailState("loading");
    setDetailError("");
    try {
      const data = await request(`/api/meeting-reports/${encodeURIComponent(reportId)}`);
      setSelectedReport(data?.report || null);
      setDetailState("ready");
    } catch (error) {
      setDetailState("error");
      setDetailError(error.message);
    }
  };

  const saveCadence = async () => {
    setSettingsState("saving");
    setSettingsError("");
    try {
      const data = await request("/api/meeting-reports/digest-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cadence }),
      });
      const settings = data?.settings || data || {};
      if (CADENCES.some((item) => item.value === settings.cadence)) setCadence(settings.cadence);
      setSettingsState("saved");
    } catch (error) {
      setSettingsState("error");
      setSettingsError(error.message);
    }
  };

  const reportTheme = {
    "--report-bg": isDarkMode ? "#202124" : "var(--bg-primary)",
    "--report-surface": isDarkMode ? "#292a2d" : "var(--surface)",
    "--report-surface-hover": isDarkMode ? "#303135" : "var(--section-tint)",
    "--report-ink": isDarkMode ? "#FFFFFF" : "var(--ink)",
    "--report-muted": isDarkMode ? "#AEB2B7" : "var(--text-secondary)",
    "--report-faint": isDarkMode ? "#8B9096" : "var(--text-muted)",
    "--report-border": isDarkMode ? "#3c4043" : "var(--border-light)",
    "--report-border-strong": isDarkMode ? "#5f6368" : "var(--border-light)",
    "--report-action": "var(--app-action)",
    "--report-action-hover": "var(--app-action-hover)",
    "--report-action-dim": "var(--app-action-dim)",
    "--report-on-action": "var(--app-on-action)",
    "--report-error": isDarkMode ? "#f28b82" : "var(--status-error)",
  };

  return (
    <section style={reportTheme} className="min-h-[100dvh] bg-[var(--report-bg)] px-4 py-7 font-sans text-[var(--report-ink)] sm:px-7 lg:px-10" data-testid="meeting-reports-panel">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8 flex flex-col justify-between gap-5 border-b border-[var(--report-border)] pb-6 sm:flex-row sm:items-end">
          <div className="max-w-xl">
            <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.24em] text-[var(--report-action)]">
              <Archive size={14} /> Private archive
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-[var(--report-ink)] sm:text-4xl">Progress reports</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--report-muted)]">
              A private record of the outcomes, decisions, and next steps from your Sprints.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={loadReports} className="inline-flex items-center gap-2 rounded-full border border-[var(--report-border-strong)] px-4 py-2 text-xs font-semibold text-[var(--report-muted)] transition-colors hover:border-[var(--report-action)] hover:text-[var(--report-ink)]" data-testid="meeting-reports-refresh">
              <RefreshCw size={14} /> Refresh
            </button>
            {canManageDigest && (
              <button type="button" onClick={() => setSettingsOpen(true)} className="inline-flex items-center gap-2 rounded-full bg-[var(--report-action)] px-4 py-2 text-xs font-bold text-[var(--report-on-action)] transition-colors hover:bg-[var(--report-action-hover)]" data-testid="meeting-reports-settings">
                <Settings2 size={14} /> Digest cadence
              </button>
            )}
            {brandTargets.length > 0 && (
              <button type="button" onClick={() => setBrandingOpen(true)} className="inline-flex items-center gap-2 rounded-full border border-[var(--report-action)] px-4 py-2 text-xs font-bold text-[var(--report-action)] transition-colors hover:bg-[var(--report-action-dim)]" data-testid="meeting-reports-branding">
                <Palette size={14} /> Report branding
              </button>
            )}
          </div>
        </header>

        {archiveState === "loading" && <ArchiveSkeleton />}
        {archiveState === "error" && (
          <StateCard title="Reports are temporarily unavailable" detail={archiveError} action={<button type="button" onClick={loadReports} className="rounded-full bg-[var(--report-action)] px-4 py-2 text-xs font-bold text-[var(--report-on-action)]">Try again</button>} />
        )}
        {archiveState === "ready" && reports.length === 0 && (
          <StateCard title="Your Progress archive is waiting" detail="Progress reports will appear here after a shared Room closes and its recap is ready." />
        )}
        {archiveState === "ready" && reports.length > 0 && (
          <div className="grid gap-3">
            {reports.map((report) => (
              <button key={report.report_id} type="button" onClick={() => openReport(report.report_id)} style={brandStyle(report.brand_profile)} className="group grid w-full gap-4 rounded-2xl border border-l-4 border-[var(--report-border)] border-l-[var(--report-brand-accent)] bg-[var(--report-surface)] p-5 text-left transition-[transform,border-color,background-color] motion-safe:hover:-translate-y-0.5 hover:border-[var(--report-brand-accent)] hover:bg-[var(--report-brand-tint)] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid={`meeting-report-${report.report_id}`}>
                <div className="min-w-0">
                  <ReportBrand profile={report.brand_profile} />
                  <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--report-muted)]">
                    <span>{redact(report.scope || "Private Room")}</span><span className="h-1 w-1 rounded-full bg-[var(--report-action)]" /><span>{formatDate(report.created_at)}</span>
                  </div>
                  <h2 className="truncate text-base font-semibold text-[var(--report-ink)]">{redact(report.title || "Untitled Sprint")}</h2>
                  <p className="mt-1 truncate text-sm text-[var(--report-muted)]">{redact(report.room_label || "Sprint Room")}</p>
                  {report.overview && <p className="mt-3 line-clamp-2 max-w-3xl text-sm leading-relaxed text-[var(--report-muted)]">{redact(report.overview)}</p>}
                </div>
                <ChevronRight size={19} className="justify-self-end text-[var(--report-muted)] transition-transform group-hover:translate-x-1 group-hover:text-[var(--report-action)]" />
              </button>
            ))}
          </div>
        )}
      </div>

      {selectedReport && (
        <ReportModal report={selectedReport} state={detailState} error={detailError} onClose={() => setSelectedReport(null)} />
      )}
      {settingsOpen && (
        <DigestSettingsModal cadence={cadence} setCadence={setCadence} state={settingsState} error={settingsError} onClose={() => setSettingsOpen(false)} onSave={saveCadence} />
      )}
      {brandingOpen && brandTargets.length > 0 && (
        <ReportBrandingModal targets={brandTargets} request={request} onClose={() => setBrandingOpen(false)} />
      )}
    </section>
  );
};

const ArchiveSkeleton = () => <div className="space-y-3">{[1, 2, 3].map((item) => <div key={item} className="animate-pulse rounded-2xl border border-[var(--report-border)] bg-[var(--report-surface)] p-5"><div className="h-3 w-28 rounded bg-[var(--report-border)]" /><div className="mt-4 h-5 w-2/5 rounded bg-[var(--report-border)]" /><div className="mt-3 h-3 w-4/5 rounded bg-[var(--report-border)]" /></div>)}</div>;

const StateCard = ({ title, detail, action }) => <div className="rounded-2xl border border-dashed border-[var(--report-border-strong)] bg-[var(--report-surface)] px-6 py-14 text-center"><FileText className="mx-auto mb-4 text-[var(--report-action)]" size={26} /><h2 className="text-base font-semibold text-[var(--report-ink)]">{title}</h2><p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--report-muted)]">{detail}</p>{action && <div className="mt-5">{action}</div>}</div>;

const ReportModal = ({ report, state, error, onClose }) => {
  const content = report.summary || report.content || report;
  const actions = Array.isArray(content.action_items)
    ? content.action_items.map(actionText).filter(Boolean)
    : [];
  const transcript = report.transcript_text || (
    typeof report.transcript === "string"
      ? report.transcript
      : report.transcript?.text
  );
  const sections = [
    ["Key points", content.key_points || content.contributions],
    ["Themes", content.themes],
    ["Decisions", content.decisions],
    ["Risks and blockers", content.risks],
  ].filter(([, items]) => Array.isArray(items) && items.length > 0);
  const individualSummaries = Array.isArray(content.individual_summaries)
    ? content.individual_summaries
    : [];

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Progress report"
      overlayClassName="fixed inset-0 z-[120] overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
      className="mx-auto flex min-h-full max-w-2xl items-center py-4"
    >
        <article style={brandStyle(report.brand_profile)} className="w-full rounded-2xl border border-[var(--report-border-strong)] border-t-4 border-t-[var(--report-brand-accent)] bg-[var(--report-bg)] p-6 shadow-2xl sm:p-8">
          <div className="mb-6 flex items-start justify-between gap-5">
            <div>
              <ReportBrand profile={report.brand_profile} />
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--report-action)]">{redact(report.scope || "Private")} Progress report</p>
              <h2 className="text-xl font-semibold text-[var(--report-ink)]">{redact(report.title || content.title || "Loading report")}</h2>
              <p className="mt-1 text-xs text-[var(--report-muted)]">{redact(report.room_label)} {report.created_at && ` · ${formatDate(report.created_at, { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}`}</p>
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-2 text-[var(--report-muted)] hover:bg-[var(--report-surface)] hover:text-[var(--report-ink)]" title="Close report"><X size={18} /></button>
          </div>
          {state === "loading" && <div className="flex items-center gap-3 py-14 text-sm text-[var(--report-muted)]"><Loader2 className="animate-spin text-[var(--report-action)]" size={18} /> Opening the report</div>}
          {state === "error" && <StateCard title="This report could not be opened" detail={error} />}
          {state === "ready" && (
            <div className="space-y-7">
              <div>
                <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--report-muted)]">Overview</h3>
                <p className="text-sm leading-7 text-[var(--report-ink)]">{redact(content.overview || "No overview was captured for this Sprint.")}</p>
              </div>
              {sections.map(([title, items]) => (
                <div key={title}>
                  <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--report-muted)]">{title}</h3>
                  <ul className="space-y-2">{items.map((item, index) => <li key={`${title}-${index}`} className="flex gap-3 text-sm leading-6 text-[var(--report-ink)]"><span className="text-[var(--report-action)]">•</span>{redact(item)}</li>)}</ul>
                </div>
              ))}
              {actions.length > 0 && (
                <div>
                  <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--report-muted)]">Commitments</h3>
                  <ul className="space-y-3">{actions.map((item, index) => <li key={`${item}-${index}`} className="flex gap-3 text-sm leading-6 text-[var(--report-ink)]"><CheckCircle2 size={17} className="mt-0.5 shrink-0 text-[var(--report-action)]" />{redact(item)}</li>)}</ul>
                </div>
              )}
              {individualSummaries.length > 0 && (
                <div>
                  <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--report-muted)]">Individual summaries</h3>
                  <div className="space-y-3">{individualSummaries.map((item, index) => <div key={index} className="rounded-xl border border-[var(--report-border)] bg-[var(--report-surface)] p-4"><p className="text-sm font-semibold text-[var(--report-ink)]">{redact(item.participant_name || item.name)}</p><p className="mt-1 text-sm leading-6 text-[var(--report-muted)]">{redact(item.summary)}</p></div>)}</div>
                </div>
              )}
              <div className="border-t border-[var(--report-border)] pt-4 text-xs text-[var(--report-muted)]">
                {report.transcript_available ? <span className="inline-flex items-center gap-2"><Clock3 size={14} /> Transcript available until {formatDate(report.transcript_expires_at)}</span> : "The 90-day transcript is no longer available."}
              </div>
              {transcript && (
                <details className="rounded-xl border border-[var(--report-border)] bg-[var(--report-surface)] p-4">
                  <summary className="cursor-pointer text-sm font-semibold text-[var(--report-ink)]">Read private transcript</summary>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--report-muted)]">Visible only to recipients authorized for this report. It is automatically removed after 90 days.</p>
                  <pre className="mt-4 whitespace-pre-wrap break-words font-sans text-sm leading-7 text-[var(--report-ink)]">{redact(transcript)}</pre>
                </details>
              )}
              <div className="border-t border-[var(--report-border)] pt-4 text-xs leading-5 text-[var(--report-muted)]">
                 Private report viewed through UpSprint.io. Access remains controlled by your UpSprint.io account and UpSprint.io privacy protections.
              </div>
            </div>
          )}
        </article>
    </AccessibleDialog>
  );
};

const DigestSettingsModal = ({ cadence, setCadence, state, error, onClose, onSave }) => (
  <AccessibleDialog
    open
    onOpenChange={(next) => { if (!next) onClose(); }}
    title="Digest cadence"
    overlayClassName="fixed inset-0 z-[121] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
    className="w-full max-w-md rounded-2xl border border-[var(--report-border-strong)] bg-[var(--report-bg)] p-6 shadow-2xl"
  >
    <div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--report-action)]">Progress delivery</p><h2 className="mt-1 text-lg font-semibold text-[var(--report-ink)]">Choose your digest rhythm</h2></div><button type="button" onClick={onClose} aria-label="Close digest settings" className="text-[var(--report-muted)] hover:text-[var(--report-ink)]" title="Close settings"><X size={18} /></button></div><p className="mt-3 text-sm leading-relaxed text-[var(--report-muted)]">Set how often your private Progress digest arrives.</p><div className="mt-5 space-y-2">{state === "loading" ? <div className="h-28 animate-pulse rounded-xl bg-[var(--report-surface)]" /> : CADENCES.map((option) => <label key={option.value} className={`flex cursor-pointer items-center justify-between rounded-xl border p-4 transition-colors ${cadence === option.value ? "border-[var(--report-action)] bg-[var(--report-action-dim)]" : "border-[var(--report-border)] bg-[var(--report-surface)]"}`}><span><span className="block text-sm font-semibold text-[var(--report-ink)]">{option.label}</span><span className="text-xs text-[var(--report-muted)]">{option.hint}</span></span><input className="accent-[var(--report-action)]" type="radio" name="cadence" value={option.value} checked={cadence === option.value} onChange={(event) => setCadence(event.target.value)} /></label>)}</div>{error && <p className="mt-3 text-xs text-[var(--report-error)]">{error}</p>}<div className="mt-6 flex items-center justify-end gap-3"><button type="button" onClick={onClose} className="px-3 py-2 text-xs font-semibold text-[var(--report-muted)] hover:text-[var(--report-ink)]">Cancel</button><button type="button" disabled={state === "loading" || state === "saving"} onClick={onSave} className="inline-flex items-center gap-2 rounded-full bg-[var(--report-action)] px-4 py-2 text-xs font-bold text-[var(--report-on-action)] disabled:cursor-wait disabled:opacity-60">{state === "saving" && <Loader2 size={14} className="animate-spin" />}{state === "saved" ? "Saved" : "Save cadence"}</button></div>
  </AccessibleDialog>
);

export default MeetingReportsPanel;