import { useEffect, useMemo, useRef, useState } from 'react';
import './retentionReport.css';

const GROUPS = [
  ['regular', 'Regular', '(3+ days this week)'],
  ['occasional', 'Occasional', '(1–2 days)'],
  ['slipping', 'Slipping', '(none this week)'],
  ['lapsed', 'Lapsed', '(none in 2 weeks)'],
  ['never_started', 'Never started', ''],
];

function count(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString() : '0';
}

function share(value, denominator) {
  const numerator = Number(value);
  const total = Number(denominator);
  if (!Number.isFinite(numerator) || numerator === 0 || !Number.isFinite(total) || total < 20) return '';
  return `${((numerator / total) * 100).toFixed(1)}%`;
}

function amount(value, denominator) {
  const percentage = share(value, denominator);
  return percentage ? `${count(value)} (${percentage})` : count(value);
}

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

function errorMessage(body, status) {
  return body?.detail || body?.message || `The request could not be completed (${status}).`;
}

function Table({ headers, children, emptyMessage, empty = false, testId }) {
  const headerCells = headers.map((header) => <th key={header} className="px-3 py-2 font-medium">{header}</th>);
  const headerRow = <tr children={headerCells} />;
  const emptyRow = <tr><td colSpan={headers.length} className="px-3 py-4 text-sm text-[var(--text-secondary)]">{emptyMessage}</td></tr>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse text-left text-sm" data-testid={testId}>
        <thead className="border-b border-[var(--border-light)] text-xs text-[var(--text-secondary)]" children={headerRow} />
        <tbody className="divide-y divide-[var(--border-light)]" children={empty ? emptyRow : children} />
      </table>
    </div>
  );
}

export default function RetentionReport({ API_URL, token }) {
  const [asOf, setAsOf] = useState('');
  const [dateOpen, setDateOpen] = useState(false);
  const [dateError, setDateError] = useState('');
  const [retry, setRetry] = useState(0);
  const [reportState, setReportState] = useState('loading');
  const [report, setReport] = useState(null);
  const [reportError, setReportError] = useState('');
  const [csvError, setCsvError] = useState('');
  const [csvBusy, setCsvBusy] = useState(false);
  const [exclusionsOpen, setExclusionsOpen] = useState(false);
  const [exclusions, setExclusions] = useState([]);
  const [exclusionsLoading, setExclusionsLoading] = useState(false);
  const [exclusionsError, setExclusionsError] = useState('');
  const [exclusionsRetry, setExclusionsRetry] = useState(0);
  const [emailList, setEmailList] = useState('');
  const [excludeBusy, setExcludeBusy] = useState(false);
  const [exclusionOutcome, setExclusionOutcome] = useState('');
  const [exclusionOutcomeError, setExclusionOutcomeError] = useState(false);
  const baseUrl = useMemo(() => String(API_URL || '').replace(/\/$/, ''), [API_URL]);
  const sessionRef = useRef({ key: '', generation: 0 });
  const csvControllerRef = useRef(null);
  const exclusionMutationControllerRef = useRef(null);

  useEffect(() => {
    const key = `${baseUrl}\u0000${token || ''}`;
    if (sessionRef.current.key && sessionRef.current.key !== key) {
      sessionRef.current.generation += 1;
      csvControllerRef.current?.abort();
      exclusionMutationControllerRef.current?.abort();
      setCsvBusy(false);
      setCsvError('');
      setExcludeBusy(false);
      setExclusions([]);
      setExclusionsLoading(false);
      setExclusionsError('');
      setEmailList('');
      setExclusionOutcome('');
      setExclusionOutcomeError(false);
    }
    sessionRef.current.key = key;
    return () => {
      sessionRef.current.generation += 1;
      csvControllerRef.current?.abort();
      exclusionMutationControllerRef.current?.abort();
    };
  }, [baseUrl, token]);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    async function loadReport() {
      setReportState('loading');
      setReport(null);
      setReportError('');
      const query = asOf ? `?as_of=${encodeURIComponent(asOf)}` : '';
      try {
        const response = await fetch(`${baseUrl}/api/admin/analytics/retention-report${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(errorMessage(body, response.status));
        }
        const result = await response.json();
        if (!current) return;
        const validCount = (value) => Number.isInteger(value) && value >= 0;
        if (!validCount(result.total) ||
            !GROUPS.every(([key]) => validCount(result.groups?.[key])) ||
            GROUPS.reduce((sum, [key]) => sum + result.groups[key], 0) !== result.total ||
            !validCount(result.active_people) || !validCount(result.week4?.eligible) ||
            !validCount(result.week4?.qualifying)) {
          throw new Error('The report returned incomplete data. Try again.');
        }
        setReport(result);
        setReportState('ready');
      } catch (error) {
        if (!current || error.name === 'AbortError') return;
        setReportError(error.message || 'Check your connection and try again.');
        setReportState('error');
      }
    }
    loadReport();
    return () => {
      current = false;
      controller.abort();
    };
  }, [asOf, baseUrl, token, retry]);

  useEffect(() => {
    if (!exclusionsOpen) return undefined;
    const controller = new AbortController();
    let current = true;
    async function loadExclusions() {
      setExclusionsLoading(true);
      setExclusionsError('');
      try {
        const response = await fetch(`${baseUrl}/api/admin/analytics/retention-report/exclusions`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(errorMessage(body, response.status));
        }
        const result = await response.json();
        if (!Array.isArray(result.accounts)) throw new Error('The excluded account list is incomplete. Try again.');
        if (current) setExclusions(result.accounts);
      } catch (error) {
        if (!current || error.name === 'AbortError') return;
        setExclusionsError(error.message || 'The excluded account list could not be loaded.');
      } finally {
        if (current) setExclusionsLoading(false);
      }
    }
    loadExclusions();
    return () => {
      current = false;
      controller.abort();
    };
  }, [baseUrl, token, exclusionsOpen, exclusionsRetry]);

  const regular = Number(report?.groups?.regular) || 0;
  const activePeople = Number(report?.active_people) || 0;
  const startWeeks = report?.details?.start_weeks || [];
  const offsets = [...new Set(startWeeks.flatMap((cohort) => (cohort.weeks || []).map((week) => Number(week.offset))))].sort((a, b) => a - b);

  const downloadCsv = async () => {
    if (csvBusy) return;
    setCsvBusy(true);
    setCsvError('');
    const controller = new AbortController();
    const generation = sessionRef.current.generation;
    csvControllerRef.current = controller;
    const isCurrent = () => generation === sessionRef.current.generation && !controller.signal.aborted;
    let objectUrl = '';
    try {
      const query = asOf ? `?as_of=${encodeURIComponent(asOf)}` : '';
      const response = await fetch(`${baseUrl}/api/admin/analytics/retention-report.csv${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (!isCurrent()) return;
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        if (!isCurrent()) return;
        throw new Error(errorMessage(body, response.status));
      }
      const blob = await response.blob();
      if (!isCurrent()) return;
      objectUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `upsprint-retention-${report?.as_of || asOf || utcToday()}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      if (isCurrent() && error.name !== 'AbortError') {
        setCsvError(error.message || 'The CSV could not be downloaded. Try again.');
      }
    } finally {
      if (objectUrl) window.URL.revokeObjectURL(objectUrl);
      if (csvControllerRef.current === controller) csvControllerRef.current = null;
      if (isCurrent()) setCsvBusy(false);
    }
  };

  const changeExclusions = async (exclude) => {
    const emails = emailList.split(/[\n,;]+/).map((email) => email.trim()).filter(Boolean);
    if (!emails.length || excludeBusy) return;
    setExcludeBusy(true);
    setExclusionOutcome('');
    setExclusionOutcomeError(false);
    const controller = new AbortController();
    const generation = sessionRef.current.generation;
    exclusionMutationControllerRef.current = controller;
    const isCurrent = () => generation === sessionRef.current.generation && !controller.signal.aborted;
    try {
      const response = await fetch(`${baseUrl}/api/admin/analytics/retention-report/exclusions`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails, exclude }),
        signal: controller.signal,
      });
      if (!isCurrent()) return;
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        if (!isCurrent()) return;
        throw new Error(errorMessage(body, response.status));
      }
      const result = await response.json();
      if (!isCurrent()) return;
      const notes = [`${count(result.modified)} ${exclude ? 'excluded' : 'included'}`];
      if (result.not_found?.length) notes.push(`Not found: ${result.not_found.join(', ')}`);
      if (result.admins_unchanged?.length) notes.push(`Admins unchanged: ${result.admins_unchanged.join(', ')}`);
      setExclusionOutcome(notes.join('. ') + '.');
      setEmailList('');
      setExclusionsRetry((value) => value + 1);
      setRetry((value) => value + 1);
    } catch (error) {
      if (isCurrent() && error.name !== 'AbortError') {
        setExclusionOutcome(error.message || 'The exclusion change failed.');
        setExclusionOutcomeError(true);
      }
    } finally {
      if (exclusionMutationControllerRef.current === controller) exclusionMutationControllerRef.current = null;
      if (isCurrent()) setExcludeBusy(false);
    }
  };

  const setDate = (value) => {
    setDateError('');
    if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      setDateError('Use a valid date in YYYY-MM-DD format.');
      return;
    }
    if (value) {
      const parsed = new Date(`${value}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        setDateError('Use a valid date in YYYY-MM-DD format.');
        return;
      }
    }
    setAsOf(value);
  };

  return (
    <section className="rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-5 sm:p-7" data-testid="retention-report">
      <header>
        <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">Retention</h2>
      </header>

      {reportState === 'loading' && (
        <div className="mt-7" role="status" aria-label="Loading retention report" data-testid="retention-loading">
          <div className="h-14 animate-pulse rounded-md bg-[var(--section-tint)]" />
          <div className="mt-5 h-4 w-2/5 animate-pulse rounded bg-[var(--section-tint)]" />
        </div>
      )}

      {reportState === 'error' && (
        <div className="mt-6" role="alert" data-testid="retention-error">
          <p className="text-sm text-[var(--text-primary)]">{reportError || 'The report could not be loaded.'}</p>
          <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-3 text-sm font-medium text-[var(--text-primary)] underline underline-offset-4" data-testid="retention-retry">Retry</button>
        </div>
      )}

      {reportState === 'ready' && report && (
        <>
          <div className="mt-7 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-5" data-testid="retention-summary">
            {GROUPS.map(([key, label, description]) => (
              <div key={key} className="min-w-0" data-testid={`retention-group-${key}`}>
                <p className="text-3xl font-medium leading-none tracking-tight text-[var(--text-primary)]">{amount(report.groups?.[key], report.total)}</p>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">{label}{description ? ` ${description}` : ''}</p>
              </div>
            ))}
          </div>

          {Number(report.total) === 0 && (
            <p className="mt-5 text-sm text-[var(--text-secondary)]" data-testid="retention-empty">No included accounts to report for this date.</p>
          )}

          <p className="mt-6 text-sm text-[var(--text-secondary)]" data-testid="retention-regular-sentence">
            {amount(report.regular_people ?? regular, activePeople)} of {count(activePeople)} active people used UpSprint on 3+ days this week.
          </p>
          <p className="mt-2 text-sm text-[var(--text-secondary)]" data-testid="retention-week4">
            Week 4: {amount(report.week4?.qualifying, report.week4?.eligible)} of {count(report.week4?.eligible)} people still sprinting 3+ days.
          </p>

          <details className="mt-7 border-t border-[var(--border-light)] pt-4" data-testid="retention-details">
            <summary className="w-fit cursor-pointer text-sm text-[var(--text-primary)]">Details</summary>
            <div className="mt-6 space-y-7">
              {report.details?.measurements && (
                <div className="space-y-2 text-sm text-[var(--text-secondary)]" data-testid="retention-measurements">
                  <p>Results written: {amount(report.details.measurements.results_written, report.details.measurements.completed_sprints)} of {count(report.details.measurements.completed_sprints)} completed Sprints this week.</p>
                  <p>Came back after a reminder vs on their own: {count(report.details.measurements.reminder_active_days)} after a reminder; {count(report.details.measurements.own_active_days)} on their own.</p>
                  <p>Week 4 with written results: {amount(report.details.measurements.week4_strict?.qualifying, report.details.measurements.week4_strict?.sustained)} of {count(report.details.measurements.week4_strict?.sustained)} people with sustained execution wrote results on 3+ days.</p>
                </div>
              )}
              <section>
                <h3 className="mb-2 text-sm font-medium text-[var(--text-primary)]">Active days</h3>
                <Table
                  testId="retention-active-days"
                  headers={['Days this week', 'People']}
                  empty={!report.details?.active_days?.length}
                  emptyMessage="No active-day data."
                  children={(report.details?.active_days || []).map((item) => (
                    <tr key={item.days} children={[
                      <td key="days" className="px-3 py-2 text-[var(--text-primary)]">{item.days}</td>,
                      <td key="people" className="px-3 py-2 text-[var(--text-primary)]">{amount(item.count, activePeople)}</td>,
                    ]} />
                  ))}
                />
              </section>

              <section>
                <h3 className="mb-2 text-sm font-medium text-[var(--text-primary)]">Start week</h3>
                <p className="mb-2 text-xs text-[var(--text-secondary)]">Cells show active / regular people. Percentages are of the start-week size. Partial marks the current week.</p>
                <Table
                  testId="retention-start-weeks"
                  headers={['Started', 'Size', ...offsets.map((offset) => `Week ${offset + 1}`)]}
                  empty={!startWeeks.length}
                  emptyMessage="No start-week data."
                  children={startWeeks.map((cohort) => (
                    <tr key={cohort.week} children={[
                      <td key="start" className="px-3 py-2 text-[var(--text-primary)]">{cohort.week}</td>,
                      <td key="size" className="px-3 py-2 text-[var(--text-primary)]">{count(cohort.size)}</td>,
                      ...offsets.map((offset) => {
                        const week = (cohort.weeks || []).find((item) => Number(item.offset) === offset);
                        return (
                          <td key={offset} title={week?.week || undefined} className="px-3 py-2 text-[var(--text-primary)]">
                            {week ? (
                              <>
                                <span>{amount(week.active, cohort.size)} / {amount(week.regular, cohort.size)}</span>
                                {week.partial && <span className="ml-1 text-xs text-[var(--text-secondary)]">Partial</span>}
                              </>
                            ) : '·'}
                          </td>
                        );
                      }),
                    ]} />
                  ))}
                />
              </section>

              <section>
                <h3 className="mb-2 text-sm font-medium text-[var(--text-primary)]">Room vs solo</h3>
                <Table
                  testId="retention-room-solo"
                  headers={['Group', 'People', ...GROUPS.map(([, label]) => label), 'Week 4 eligible', 'Week 4 qualified']}
                  empty={!report.details?.room_vs_solo?.length}
                  emptyMessage="No room or solo data."
                  children={(report.details?.room_vs_solo || []).map((item) => (
                    <tr key={item.label} children={[
                      <td key="label" className="px-3 py-2 text-[var(--text-primary)]">{item.label}</td>,
                      <td key="total" className="px-3 py-2">{count(item.total)}</td>,
                      ...GROUPS.map(([key]) => <td key={key} className="px-3 py-2">{amount(item.groups?.[key], item.total)}</td>),
                      <td key="eligible" className="px-3 py-2">{count(item.week4?.eligible)}</td>,
                      <td key="qualifying" className="px-3 py-2">{amount(item.week4?.qualifying, item.week4?.eligible)}</td>,
                    ]} />
                  ))}
                />
              </section>

              <section>
                <h3 className="mb-2 text-sm font-medium text-[var(--text-primary)]">Teams</h3>
                <Table
                  testId="retention-teams"
                  headers={['Team', 'Included members', 'Regular', 'Occasional']}
                  empty={!report.details?.teams?.length}
                  emptyMessage="No included team members."
                  children={(report.details?.teams || []).map((team) => (
                    <tr key={team.team_id} children={[
                      <td key="name" className="px-3 py-2 text-[var(--text-primary)]">{team.name}</td>,
                      <td key="members" className="px-3 py-2">{count(team.members)}</td>,
                      <td key="regular" className="px-3 py-2">{amount(team.regular, team.members)}</td>,
                      <td key="occasional" className="px-3 py-2">{amount(team.occasional, team.members)}</td>,
                    ]} />
                  ))}
                />
              </section>

              <section>
                <h3 className="mb-2 text-sm font-medium text-[var(--text-primary)]">Team members vs individuals</h3>
                <Table
                  testId="retention-team-individual"
                  headers={['Group', 'People', ...GROUPS.map(([, label]) => label)]}
                  empty={!report.details?.team_vs_individual?.length}
                  emptyMessage="No team or individual data."
                  children={(report.details?.team_vs_individual || []).map((item) => (
                    <tr key={item.label} children={[
                      <td key="label" className="px-3 py-2 text-[var(--text-primary)]">{item.label}</td>,
                      <td key="total" className="px-3 py-2">{count(item.total)}</td>,
                      ...GROUPS.map(([key]) => <td key={key} className="px-3 py-2">{amount(item.groups?.[key], item.total)}</td>),
                    ]} />
                  ))}
                />
              </section>
              {report.caveats?.length > 0 && (
                <ul
                  className="space-y-1 text-xs text-[var(--text-secondary)]"
                  children={report.caveats.map((caveat, index) => <li key={`${index}-${caveat}`}>{caveat}</li>)}
                />
              )}
            </div>
          </details>
        </>
      )}

      <footer className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[var(--border-light)] pt-4 text-xs text-[var(--text-secondary)]">
        <button type="button" onClick={downloadCsv} disabled={csvBusy} className="underline underline-offset-2 disabled:opacity-60" data-testid="retention-download-csv">
          {csvBusy ? 'Preparing CSV' : 'Download CSV'}
        </button>
        <span className="relative">
          <button
            type="button"
            onClick={() => setDateOpen((open) => !open)}
            className="underline underline-offset-2"
            aria-expanded={dateOpen}
            data-testid="retention-date-toggle"
          >
            As of: {asOf || 'today'}
          </button>
          {dateOpen && (
            <span className="absolute bottom-full left-0 z-10 mb-2 flex items-center gap-2 rounded-md border border-[var(--border-light)] bg-[var(--surface)] p-2 shadow-sm">
              <input
                type="date"
                value={asOf}
                max={utcToday()}
                onChange={(event) => setDate(event.target.value)}
                aria-label="Report date"
                className="rounded border border-[var(--border-light)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text-primary)]"
                data-testid="retention-date-input"
              />
              {asOf && <button type="button" className="whitespace-nowrap underline" onClick={() => setDate('')} data-testid="retention-date-today">Today</button>}
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={() => setExclusionsOpen((open) => !open)}
          className="underline underline-offset-2"
          aria-expanded={exclusionsOpen}
          data-testid="retention-exclusions-toggle"
        >
          Excluded accounts{report ? ` (${count(report.excluded_count)})` : ''}
        </button>
      </footer>
      {dateError && <p className="mt-2 text-xs text-[var(--status-error)]" role="alert" data-testid="retention-date-error">{dateError}</p>}
      {csvError && <p className="mt-2 text-xs text-[var(--status-error)]" role="alert" data-testid="retention-csv-error">{csvError}</p>}

      {exclusionsOpen && (
        <section className="mt-5 border-t border-[var(--border-light)] pt-5" data-testid="retention-exclusions">
          <h3 className="text-sm font-medium text-[var(--text-primary)]">Excluded accounts</h3>
          {exclusionsLoading ? (
            <p className="mt-3 text-sm text-[var(--text-secondary)]" role="status">Loading excluded accounts</p>
          ) : exclusionsError ? (
            <div className="mt-3" role="alert">
              <p className="text-sm text-[var(--text-secondary)]">{exclusionsError}</p>
              <button type="button" onClick={() => setExclusionsRetry((value) => value + 1)} className="mt-2 text-sm underline" data-testid="retention-exclusions-retry">Retry</button>
            </div>
          ) : (
            <>
              <ul
                className="mt-3 space-y-1 text-sm text-[var(--text-secondary)]"
                data-testid="retention-excluded-list"
                children={exclusions.length ? exclusions.map((account) => (
                  <li key={account.email}>
                    <span className="text-[var(--text-primary)]">{account.name || account.email}</span>
                    {account.name && <span> · {account.email}</span>}
                    <span> · {account.reason === 'admin' ? 'Admin, automatic' : 'Manual'}</span>
                  </li>
                )) : <li>No excluded accounts.</li>}
              />
              <p className="mt-4 text-xs text-[var(--text-secondary)]">Admins are excluded automatically and cannot be included.</p>
              <label className="mt-4 block text-xs text-[var(--text-secondary)]" htmlFor="retention-exclusion-emails">Email addresses, one per line</label>
              <textarea
                id="retention-exclusion-emails"
                value={emailList}
                onChange={(event) => setEmailList(event.target.value)}
                rows={3}
                className="mt-1 w-full max-w-xl rounded-md border border-[var(--border-light)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text-primary)]"
                data-testid="retention-exclusion-emails"
              />
              <div className="mt-2 flex gap-4 text-sm">
                <button type="button" disabled={!emailList.trim() || excludeBusy} onClick={() => changeExclusions(true)} className="underline underline-offset-2 disabled:opacity-50" data-testid="retention-exclude">Exclude</button>
                <button type="button" disabled={!emailList.trim() || excludeBusy} onClick={() => changeExclusions(false)} className="underline underline-offset-2 disabled:opacity-50" data-testid="retention-include">Include</button>
              </div>
              {exclusionOutcome && <p className={`mt-3 text-sm ${exclusionOutcomeError ? 'text-[var(--status-error)]' : 'text-[var(--text-secondary)]'}`} role={exclusionOutcomeError ? 'alert' : 'status'} data-testid="retention-exclusion-outcome">{exclusionOutcome}</p>}
            </>
          )}
        </section>
      )}
    </section>
  );
}
