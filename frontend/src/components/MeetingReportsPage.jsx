import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  FileText,
  Loader2,
  LockKeyhole,
  Mail,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import AccessibleDialog from "@/components/a11y/AccessibleDialog";

const API_URL = process.env.REACT_APP_BACKEND_URL || "";

const apiRequest = async (path, options = {}) => {
  const token = localStorage.getItem("ultradia-token");
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || "We could not complete that request.");
  }
  return response.json();
};

const dateLabel = (value, withTime = false) => {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  });
};

const accessLabel = (level) => ({
  individual: "Private to you",
  facilitator: "Facilitator record",
  organization: "Organization record",
}[level] || "Private record");

const accessTone = (level) => ({
  individual: "bg-[var(--app-action-dim)] text-[var(--app-action-hover)]",
  facilitator: "bg-[var(--section-tint)] text-[var(--text-secondary)]",
  organization: "bg-[var(--app-action-dim)] text-[var(--app-action-hover)]",
}[level] || "bg-[var(--section-tint)] text-[var(--text-secondary)]");

function AccessPill({ level }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-[0.02em] ${accessTone(level)}`}>
      <LockKeyhole className="h-3 w-3" />
      {accessLabel(level)}
    </span>
  );
}

function SkeletonCard() {
  return (
    <div className="animate-pulse rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5">
      <div className="h-3 w-24 rounded-full bg-[var(--section-tint)]" />
      <div className="mt-5 h-5 w-3/4 rounded bg-[var(--section-tint)]" />
      <div className="mt-3 h-3 w-full rounded bg-[var(--section-tint)]" />
      <div className="mt-2 h-3 w-1/2 rounded bg-[var(--section-tint)]" />
      <div className="mt-6 h-3 w-32 rounded bg-[var(--section-tint)]" />
    </div>
  );
}

function SectionList({ title, items, icon: Icon, children }) {
  if (!items?.length && !children) return null;
  return (
    <section className="mt-7" data-testid={`report-section-${title.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="mb-3 flex items-center gap-2">
        <Icon className="h-4 w-4 text-[var(--app-action)]" />
        <h3 className="text-sm font-semibold tracking-[0.01em] text-[var(--ink)]">{title}</h3>
      </div>
      {items?.length > 0 && (
        <ul className="space-y-2.5">
          {items.map((item, index) => (
            <li key={`${title}-${index}`} className="rounded-xl bg-[var(--section-tint)] px-4 py-3 text-sm leading-6 text-[var(--text-secondary)]">
              {typeof item === "string" ? item : item?.text || item?.point || item?.decision || item?.highlight}
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  );
}

function ReportContent({ heading, report }) {
  if (!report) return null;
  const actionItems = report.action_items || [];
  return (
    <div className="border-t border-[var(--border-light)] pt-6 first:border-0 first:pt-0">
      {heading && <h3 className="font-display text-xl text-[var(--ink)]">{heading}</h3>}
      {report.overview && <p className="mt-3 text-[15px] leading-7 text-[var(--text-secondary)]">{report.overview}</p>}
      <SectionList title="Key points" items={report.key_points} icon={FileText} />
      <SectionList title="Decisions" items={report.decisions} icon={Check} />
      <SectionList title="Highlights" items={report.highlights} icon={Archive} />
      <SectionList title="Commitments" items={null} icon={Check}>
        {actionItems.length > 0 && (
          <div className="space-y-2.5">
            {actionItems.map((item, index) => (
              <div key={`action-${index}`} className="rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3">
                <p className="text-sm font-semibold leading-6 text-[var(--ink)]">{item.action || item.text}</p>
                {(item.owner || item.timeline) && (
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                    {item.owner && <span>Owner: {item.owner}</span>}
                    {item.timeline && <span>Timeline: {item.timeline}</span>}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionList>
    </div>
  );
}

function DetailPanel({ report, loading, error, onClose, onRetry }) {
  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title="Progress report"
      overlayClassName="fixed inset-0 z-50 bg-theme-ink/25 backdrop-blur-[2px]"
      className="fixed inset-0 z-[51] flex justify-end"
      dismissOnOutside={false}
    >
      <div className="h-full w-full max-w-2xl overflow-y-auto bg-[var(--bg-primary)] shadow-[-12px_0_40px_rgba(36,50,58,0.12)]">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border-light)] bg-theme-bg-primary/95 px-5 py-4 backdrop-blur sm:px-8">
          <button type="button" data-testid="button-close-report-detail" onClick={onClose} className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 text-sm font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--section-tint)] hover:text-[var(--ink)]">
            <ArrowLeft className="h-4 w-4" /> Back to Progress
          </button>
          <button type="button" aria-label="Close report" data-testid="button-dismiss-report-detail" onClick={onClose} className="rounded-full p-2 text-[var(--text-secondary)] transition-colors hover:bg-[var(--section-tint)] hover:text-[var(--ink)]">
            <X className="h-5 w-5" />
          </button>
        </div>
        {loading && <div className="space-y-5 p-5 sm:p-8"><div className="h-8 w-3/4 animate-pulse rounded bg-[var(--section-tint)]" /><div className="h-24 animate-pulse rounded-2xl bg-[var(--section-tint)]" /><div className="h-40 animate-pulse rounded-2xl bg-[var(--section-tint)]" /></div>}
        {error && (
          <div className="m-5 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-8 text-center sm:m-8">
            <p className="font-semibold text-[var(--ink)]">This progress report could not be opened.</p>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">{error}</p>
            <button type="button" data-testid="button-retry-report-detail" onClick={onRetry} className="mt-5 inline-flex items-center gap-2 rounded-full border border-[var(--border-light)] px-4 py-2 text-[var(--ink)] hover:bg-[var(--section-tint)]"><RefreshCw className="h-4 w-4" /> Try again</button>
          </div>
        )}
        {!loading && !error && report && (
          <article className="px-5 pb-12 pt-7 sm:px-8">
            <div className="flex flex-wrap items-center gap-2"><AccessPill level={report.access_level} /><span className="text-xs text-[var(--text-light)]">{dateLabel(report.finished_at, true)}</span></div>
            <h1 id="report-detail-title" className="mt-4 font-display text-3xl leading-tight text-[var(--ink)]">{report.room_label || "Progress report"}</h1>
            <div className="mt-4 flex flex-wrap gap-4 text-sm text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5"><Users className="h-4 w-4 text-[var(--app-action)]" /> {report.attendee_count || 0} attendees</span>
              {report.attendee_names?.length > 0 && <span>{report.attendee_names.join(", ")}</span>}
            </div>
            <div className="mt-7 rounded-2xl border border-[var(--border-light)] bg-[var(--section-tint)] p-5">
              <p className="text-sm font-semibold text-[var(--ink)]">A private record with a clear boundary</p>
              <p className="mt-1.5 text-sm leading-6 text-[var(--text-secondary)]">This summary stays available to you. Transcripts are retained for 90 days; summaries remain available after that.</p>
            </div>
            <div className="mt-8 space-y-7">
              <ReportContent heading="Group progress" report={report.group_report} />
              <ReportContent heading={report.access_level === "individual" ? "Your progress" : "Individual progress"} report={report.individual_report} />
              {report.individual_reports?.length > 0 && (
                <div className="border-t border-[var(--border-light)] pt-6">
                  <h3 className="font-display text-xl text-[var(--ink)]">Individual progress</h3>
                  <div className="mt-5 space-y-6">{report.individual_reports.map((item, index) => <ReportContent key={item.attendee_id || item.user_id || index} heading={item.attendee_name || item.name || "Attendee progress"} report={item.report || item} />)}</div>
                </div>
              )}
              <ReportContent heading="Organization progress" report={report.organization_report} />
              {report.transcript_available && report.transcript && (
                <section className="border-t border-[var(--border-light)] pt-6">
                  <h3 className="font-display text-xl text-[var(--ink)]">Transcript</h3>
                  <p className="mt-1 text-xs text-[var(--text-light)]">Available until {dateLabel(report.transcript_expires_at)}</p>
                  <div className="mt-4 whitespace-pre-wrap rounded-xl bg-[var(--section-tint)] p-4 text-sm leading-7 text-[var(--text-secondary)]">{report.transcript}</div>
                </section>
              )}
            </div>
          </article>
        )}
      </div>
    </AccessibleDialog>
  );
}

function DigestSettingsCard({ settings, capabilities, onSaved }) {
  const [form, setForm] = useState(settings || { enabled: false, cadence: "weekly", send_time: "09:00", weekly_day: 0, monthly_day: 1, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (settings) setForm((current) => ({ ...current, ...settings }));
  }, [settings]);

  const update = (key, value) => {
    setSaved(false);
    setForm((current) => ({ ...current, [key]: value }));
  };
  const save = async (event) => {
    event.preventDefault();
    setSaving(true); setError("");
    try {
      const result = await apiRequest("/api/meeting-reports/settings", { method: "PUT", body: JSON.stringify({ ...form, weekly_day: Number(form.weekly_day), monthly_day: Number(form.monthly_day) }) });
      setForm((current) => ({ ...current, ...(result.settings || {}) }));
      setSaved(true);
      onSaved?.(result.settings);
      window.setTimeout(() => setSaved(false), 2800);
    } catch (requestError) {
      setError(requestError.message);
    } finally { setSaving(false); }
  };

  if (!capabilities?.can_configure_digest) return null;
  return (
    <form onSubmit={save} className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6" data-testid="digest-settings">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-[var(--app-action-dim)] p-2.5 text-[var(--app-action)]"><Mail className="h-5 w-5" /></div>
        <div><h2 className="font-display text-xl text-[var(--ink)]">Progress digest</h2><p className="mt-1 text-sm leading-6 text-[var(--text-secondary)]">Recent progress reports, delivered only to organization leaders and facilitators.</p></div>
      </div>
      <div className="mt-6 flex items-center justify-between rounded-xl bg-[var(--section-tint)] px-4 py-3">
        <div><p className="text-sm font-semibold text-[var(--ink)]">Send me a digest</p><p className="mt-0.5 text-xs text-[var(--text-secondary)]">You can change this at any time.</p></div>
        <button type="button" role="switch" aria-checked={!!form.enabled} data-testid="toggle-digest-enabled" onClick={() => update("enabled", !form.enabled)} className={`relative h-7 w-12 rounded-full transition-colors ${form.enabled ? "bg-[var(--app-action)]" : "bg-[var(--border-light)]"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-[var(--surface)] shadow-sm transition-transform ${form.enabled ? "translate-x-6" : "translate-x-1"}`} /></button>
      </div>
      <fieldset disabled={!form.enabled || saving} className="mt-5 grid gap-4 sm:grid-cols-2 disabled:opacity-50">
        <label className="text-sm font-semibold text-[var(--ink)]">Cadence<select data-testid="select-digest-cadence" className="input mt-1.5" value={form.cadence || "weekly"} onChange={(event) => update("cadence", event.target.value)}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label>
        <label className="text-sm font-semibold text-[var(--ink)]">Send time<input data-testid="input-digest-time" type="time" className="input mt-1.5" value={form.send_time || "09:00"} onChange={(event) => update("send_time", event.target.value)} /></label>
        {form.cadence === "weekly" && <label className="text-sm font-semibold text-[var(--ink)]">Day of week<select data-testid="select-digest-weekday" className="input mt-1.5" value={form.weekly_day ?? 0} onChange={(event) => update("weekly_day", event.target.value)}>{["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>}
        {form.cadence === "monthly" && <label className="text-sm font-semibold text-[var(--ink)]">Day of month<select data-testid="select-digest-monthday" className="input mt-1.5" value={form.monthly_day ?? 1} onChange={(event) => update("monthly_day", event.target.value)}>{Array.from({ length: 28 }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label>}
        <label className="text-sm font-semibold text-[var(--ink)] sm:col-span-2">Timezone<input data-testid="input-digest-timezone" className="input mt-1.5" value={form.timezone || ""} onChange={(event) => update("timezone", event.target.value)} /></label>
      </fieldset>
      {error && <p className="mt-4 text-sm text-[var(--status-error)]">{error}</p>}
      <div className="mt-5 flex items-center justify-end gap-3 border-t border-[var(--border-light)] pt-4">
        {saved && <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--status-success)]"><Check className="h-4 w-4" /> Saved</span>}
        <button type="submit" data-testid="button-save-digest" disabled={saving} className="inline-flex items-center gap-2 rounded-full bg-[var(--app-action)] px-4 py-2 text-[var(--app-on-action)] hover:bg-[var(--app-action-hover)]">{saving ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving</> : "Save preferences"}</button>
      </div>
    </form>
  );
}

export default function MeetingReportsPage({ user }) {
  const [reports, setReports] = useState([]);
  const [capabilities, setCapabilities] = useState({});
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [settingsLoading, setSettingsLoading] = useState(false);

  const loadArchive = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const result = await apiRequest("/api/meeting-reports");
      setReports(result.reports || []);
      setCapabilities(result.capabilities || {});
      setSettings(result.settings || null);
      if (result.capabilities?.can_configure_digest && !result.settings) {
        setSettingsLoading(true);
        const settingResult = await apiRequest("/api/meeting-reports/settings");
        setSettings(settingResult.settings || null);
        setCapabilities((current) => ({ ...current, ...(settingResult.capabilities || {}) }));
      }
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); setSettingsLoading(false); }
  }, []);

  useEffect(() => { loadArchive(); }, [loadArchive]);

  const openReport = async (report) => {
    setSelectedId(report.recording_id); setDetail(null); setDetailError(""); setDetailLoading(true);
    try {
      const result = await apiRequest(`/api/meeting-reports/${encodeURIComponent(report.recording_id)}`);
      setDetail(result.report);
    } catch (requestError) { setDetailError(requestError.message); }
    finally { setDetailLoading(false); }
  };
  const retryDetail = () => {
    const report = reports.find((item) => item.recording_id === selectedId);
    if (report) openReport(report);
  };
  const sortedReports = useMemo(() => [...reports].sort((a, b) => new Date(b.finished_at || 0) - new Date(a.finished_at || 0)), [reports]);
  const firstName = user?.first_name || user?.name?.split(" ")?.[0];

  return (
    <section className="mx-auto min-h-[100dvh] max-w-6xl px-1 pb-16" data-testid="meeting-reports-page">
      <div className="mb-8 rounded-[1.5rem] border border-[var(--border-light)] bg-[var(--section-tint)] px-5 py-7 sm:px-8 sm:py-9">
        <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
          <div><p className="text-section-label text-[var(--app-action)]">Private reports</p><h1 className="mt-2 font-display text-4xl tracking-tight text-[var(--ink)] sm:text-5xl">Progress reports</h1><p className="mt-3 max-w-xl text-[15px] leading-7 text-[var(--text-secondary)]">{firstName ? `${firstName}, your ` : "Your "}progress reports are organized here and private by design.</p></div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]"><ShieldCheck className="h-4 w-4" /> Access is always explicit</div>
        </div>
      </div>
      {loading && <div className="grid gap-4 md:grid-cols-2"><SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard /></div>}
      {error && !loading && <div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-10 text-center"><p className="font-semibold text-[var(--ink)]">Your archive is taking a moment.</p><p className="mt-2 text-sm text-[var(--text-secondary)]">{error}</p><button type="button" data-testid="button-retry-reports" onClick={loadArchive} className="mt-5 inline-flex items-center gap-2 rounded-full border border-[var(--border-light)] px-4 py-2 text-[var(--ink)] hover:bg-[var(--section-tint)]"><RefreshCw className="h-4 w-4" /> Try again</button></div>}
      {!loading && !error && reports.length === 0 && <div className="rounded-2xl border border-dashed border-[var(--border-light)] bg-[var(--surface)] px-6 py-16 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--app-action-dim)] text-[var(--app-action)]"><FileText className="h-6 w-6" /></div><h2 className="mt-5 font-display text-2xl text-[var(--ink)]">No progress reports yet</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[var(--text-secondary)]">When a shared Room closes and a progress report is ready, it will appear here. Reports remain available even after transcripts expire.</p></div>}
      {!loading && !error && reports.length > 0 && <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]"><div><div className="mb-3 flex items-center justify-between"><p className="text-sm font-semibold text-[var(--text-secondary)]">{reports.length} {reports.length === 1 ? "report" : "reports"}</p><span className="text-xs text-[var(--text-light)]">Newest first</span></div><div className="space-y-3">{sortedReports.map((report) => <button type="button" key={report.recording_id} data-testid={`card-report-${report.recording_id}`} onClick={() => openReport(report)} className="group w-full rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 text-left shadow-[var(--shadow-sm)] transition-all hover:-translate-y-0.5 hover:border-[var(--app-action)] hover:shadow-[var(--shadow-md)]"><div className="flex items-start justify-between gap-4"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><AccessPill level={report.access_level} /><span className="text-xs text-[var(--text-light)]">{dateLabel(report.finished_at)}</span></div><h2 className="mt-3 truncate font-display text-xl text-[var(--ink)]">{report.title || report.room_label || "Progress report"}</h2><p className="mt-1 text-sm text-[var(--text-secondary)]">{report.room_label}</p></div><ChevronRight className="mt-2 h-5 w-5 shrink-0 text-[var(--text-light)] transition-transform group-hover:translate-x-1 group-hover:text-[var(--app-action)]" /></div><p className="mt-4 line-clamp-2 text-sm leading-6 text-[var(--text-secondary)]">{report.overview || "Open this progress report to review the summary."}</p><div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--border-light)] pt-3 text-xs text-[var(--text-secondary)]"><span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5" /> {report.attendee_count || 0} attendees</span><span className="inline-flex items-center gap-1.5">{report.transcript_available ? <><FileText className="h-3.5 w-3.5 text-[var(--status-success)]" /> Transcript available</> : <><Clock3 className="h-3.5 w-3.5" /> Summary only</>}</span></div></button>)}</div></div><div className="space-y-4"><div className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5"><div className="flex gap-3"><div className="rounded-xl bg-[var(--section-tint)] p-2.5 text-[var(--status-success)]"><ShieldCheck className="h-5 w-5" /></div><div><h2 className="font-display text-xl text-[var(--ink)]">A private record</h2><p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">Progress reports only show what your access level allows. Individual notes from other attendees are never included for individual viewers.</p></div></div><div className="mt-4 flex items-start gap-2 border-t border-[var(--border-light)] pt-4 text-xs leading-5 text-[var(--text-secondary)]"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-[var(--app-action)]" /> Transcripts are retained for 90 days. Reports remain available.</div></div>{settingsLoading ? <div className="h-64 animate-pulse rounded-2xl bg-[var(--section-tint)]" /> : <DigestSettingsCard settings={settings} capabilities={capabilities} onSaved={setSettings} />}</div></div>}
      {selectedId && <DetailPanel report={detail} loading={detailLoading} error={detailError} onClose={() => { setSelectedId(null); setDetail(null); }} onRetry={retryDetail} />}
    </section>
  );
}