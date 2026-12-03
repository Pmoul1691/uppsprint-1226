import React, { useCallback, useEffect, useState } from "react";
import { businessRequest } from "./businessApi";
import "./WeeklyProgressReport.css";

const metricDefinitions = [
  ["sponsored_members", "Sponsored members", "people"],
  ["participating_members", "Participating members", "people"],
  ["participation_percent", "Participation", "percent"],
  ["sprints_completed", "Sprints completed", "count"],
  ["active_focus_minutes", "Active focus", "minutes"],
  ["commitments_completed", "Commitments completed", "count"],
  ["repeat_participants", "Repeat participants", "people"],
];

const formatMetric = (value, kind) => {
  if (value === null || value === undefined) return "Not available";
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return "Not available";
  const formatted = numeric.toLocaleString();
  if (kind === "percent") return `${formatted}%`;
  if (kind === "minutes") return `${formatted} min`;
  return formatted;
};

const formatChange = (value) => {
  if (value === null || value === undefined) return "Not available";
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return "Not available";
  return `${numeric > 0 ? "+" : ""}${numeric.toLocaleString()}`;
};

export default function WeeklyProgressReport() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [hidden, setHidden] = useState(false);

  const load = useCallback(async (activeCheck) => {
    setLoading(true);
    setError(null);
    setHidden(false);
    try {
      const result = await businessRequest("/api/business/weekly-report");
      if (!activeCheck.current) return;
      setReport(result);
    } catch (requestError) {
      if (!activeCheck.current) return;
      if (requestError.status === 403) {
        setHidden(true);
        setReport(null);
      } else {
        setError(requestError.status === 409
          ? "Weekly reporting is not ready yet. Complete the business setup to prepare this report."
          : "The weekly report could not be loaded. Try again in a moment.");
      }
    } finally {
      if (activeCheck.current) setLoading(false);
    }
  }, []);

  const [activeCheck] = useState(() => ({ current: true }));
  useEffect(() => {
    activeCheck.current = true;
    load(activeCheck);
    return () => { activeCheck.current = false; };
  }, [activeCheck, load]);

  if (hidden) return null;

  return (
    <section className="weekly-report" aria-labelledby="weekly-report-title" data-testid="weekly-progress-report">
      <div className="weekly-report__top">
        <div>
          <p className="weekly-report__eyebrow">A shared view of progress</p>
          <h2 id="weekly-report-title">Weekly progress report</h2>
          <p className="weekly-report__intro">
            {report?.account_name ? `${report.account_name} · ` : ""}
            {report?.scope_label || "Sponsored members"} activity, without showing individual details.
          </p>
        </div>
        {!loading && !error && report?.email && (
          <div className={`weekly-report__email ${report.email.enabled ? "is-enabled" : ""}`} data-testid="weekly-report-email-status">
            <span className="weekly-report__email-dot" aria-hidden="true" />
            <span>{report.email.enabled ? "Weekly email on" : "Weekly email off"}</span>
          </div>
        )}
      </div>

      {loading && (
        <div className="weekly-report__loading" aria-busy="true" data-testid="weekly-report-loading">
          <span /><span /><span />
          <span className="weekly-report__loading-label">Preparing the latest shared report</span>
        </div>
      )}

      {!loading && error && (
        <div className="weekly-report__message" role="alert" data-testid="weekly-report-error">
          <div>
            <strong>{error}</strong>
            {error.startsWith("Weekly reporting") && (
              <p>Finish the account setup before the first weekly summary can be prepared.</p>
            )}
          </div>
          <button type="button" onClick={() => load(activeCheck)} data-testid="button-retry-weekly-report">
            Try again
          </button>
        </div>
      )}

      {!loading && !error && report && (
        <>
          <div className="weekly-report__period" data-testid="weekly-report-period">
            <span className="weekly-report__period-mark" aria-hidden="true">W</span>
            <div>
              <strong>{report.period?.label || "Weekly reporting period"}</strong>
              <span>
                {report.period?.timezone || "Timezone is not available"}
              </span>
            </div>
            <span className="weekly-report__period-fixed">Fixed weekly period</span>
          </div>

          {report.privacy?.suppressed ? (
            <div className="weekly-report__privacy" data-testid="weekly-report-suppressed">
              <span className="weekly-report__privacy-mark" aria-hidden="true">•••</span>
              <div>
                <strong>This report is held for privacy.</strong>
                <p>{report.privacy.message || "Shared activity is shown only when enough people contribute."}</p>
                <p>At least {report.privacy.minimum_contributors ?? 5} contributors are needed to show group totals.</p>
              </div>
            </div>
          ) : (
            <>
              <div className="weekly-report__metrics" data-testid="weekly-report-metrics">
                {metricDefinitions.map(([key, label, kind]) => (
                  <div className="weekly-report__metric" key={key} data-testid={`weekly-metric-${key}`}>
                    <span>{label}</span>
                    <strong>{formatMetric(report.metrics?.[key], kind)}</strong>
                  </div>
                ))}
              </div>
              {report.comparison && (
                <div className="weekly-report__comparison" data-testid="weekly-report-comparison">
                  <span>Compared with the previous period</span>
                  <div>
                    <span>Participating members <strong>{formatChange(report.comparison.participating_members_change)}</strong></span>
                    <span>Sprints completed <strong>{formatChange(report.comparison.sprints_completed_change)}</strong></span>
                    <span>Commitments completed <strong>{formatChange(report.comparison.commitments_completed_change)}</strong></span>
                  </div>
                </div>
              )}
            </>
          )}

          <div className="weekly-report__footer">
            <div>
              <strong>The same report, in your inbox.</strong>
              <span>
                {report.email?.enabled
                  ? `Sent weekly${report.email.schedule ? ` · ${report.email.schedule}` : ""}.`
                  : "Weekly email delivery is turned off."}
                {" "}Email and in-app views use the same shared summary.
              </span>
            </div>
            {report.email?.settings_url && (
              <a href={report.email.settings_url} data-testid="link-weekly-email-settings">
                {report.email.enabled ? "Manage email" : "Turn on email"}
              </a>
            )}
          </div>
          {Array.isArray(report.definitions) && report.definitions.length > 0 && (
            <details className="weekly-report__definitions" data-testid="weekly-report-definitions">
              <summary>What these measures mean</summary>
              <ul>{report.definitions.map((definition, index) => <li key={`${index}-${definition}`}>{definition}</li>)}</ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
