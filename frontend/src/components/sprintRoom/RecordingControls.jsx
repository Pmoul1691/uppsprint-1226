import React, { useEffect, useState } from "react";
import PopupCloseButton from '../PopupCloseButton';
import AccessibleDialog from "../a11y/AccessibleDialog";
import { createPortal } from "react-dom";
import { roomThemeProps } from "./roomTheme";
import { Circle, Square, Loader2, Mail, X } from "lucide-react";
import { useRoomRealtime } from "./RoomRealtimeProvider";
import { useIsAnyoneRecording } from "./roomShared";
import { BrandText } from "../Logo";

/* ---------------------------- RecordingControls ----------------------------
 * Participant-facing Record/Stop button for the live-room control bar, plus the
 * consent modal shown before the first byte is captured and a small result toast once
 * the recap has been emailed. Anyone in the room (for whom the feature is enabled) can
 * record, but only one recording runs per room at a time, while someone else is
 * recording, Start is disabled. The actual capture/upload/poll machinery lives in
 * useMeetingRecorder (mounted in RoomRealtimeProvider so it survives minimize);
 * this component is purely the UI for it.
 *
 * Rendered only when the feature is enabled for this user AND transcription is
 * configured server-side, otherwise it returns null and the room looks exactly
 * as it did before recording existed. */

const fmtElapsed = (startedAt) => {
  if (!startedAt) return "0:00";
  const s = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toString().padStart(2, "0")}`;
};

export const RecordingControls = ({ buttonClass }) => {
  const realtime = useRoomRealtime();
  const recorder = realtime && realtime.recorder;

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [reportGroupId, setReportGroupId] = useState(null);
  const [, tick] = useState(0);

  // Someone in the room (possibly me) currently has the recording attribute set. Used to
  // disable Start when another participant is already recording, only one per room.
  const anyoneRecording = useIsAnyoneRecording();

  // Drive the elapsed-time readout once a second while recording (kept local so
  // the whole realtime provider doesn't re-render every second).
  const isRecording = recorder && recorder.isRecording;
  useEffect(() => {
    if (!isRecording) return undefined;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [isRecording]);

  if (!recorder || !recorder.enabled || !recorder.configured) return null;

  const {
    status,
    error,
    summary,
    startedAt,
    reporting,
    reportable,
    start,
    stop,
    dismiss,
  } = recorder;

  const onConfirmStart = async (withReports = false) => {
    setConfirmOpen(false);
    await start({ reportingRequested: withReports, reportGroupId });
  };

  // ---- Control-bar button (varies by status) ----
  let control = null;
  if (status === "recording") {
    control = (
      <button
        type="button"
        onClick={stop}
        data-testid="sprint-room-recording-stop-btn"
        title="Stop recording and email the recap"
        className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-1.5 font-sans text-sm font-semibold tracking-wide bg-[var(--error)] text-[var(--app-on-action)] hover:opacity-90 transition-colors"
      >
        <Square size={13} className="fill-current" />
        <span className="tabular-nums">{fmtElapsed(startedAt)}</span>
        <span>Stop</span>
      </button>
    );
  } else if (status === "starting" || status === "stopping") {
    control = (
      <button
        type="button"
        disabled
        data-testid="sprint-room-recording-pending-btn"
        className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-1.5 font-sans text-sm font-semibold tracking-wide bg-[var(--paper)] text-[var(--ink-2)] border border-[var(--line-strong)] cursor-wait"
      >
        <Loader2 size={13} className="animate-spin" />
        {status === "starting" ? "Starting…" : "Stopping…"}
      </button>
    );
  } else if (status === "processing") {
    control = (
      <button
        type="button"
        disabled
        data-testid="sprint-room-recording-processing-btn"
        title="Transcribing and writing your recap"
        className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-1.5 font-sans text-sm font-semibold tracking-wide bg-[var(--paper)] text-[var(--app-action)] border border-[var(--line)] cursor-wait"
      >
        <Loader2 size={13} className="animate-spin" />
        Summarizing…
      </button>
    );
  } else if (anyoneRecording) {
    // Another participant is already recording, only one recording runs per room.
    control = (
      <button
        type="button"
        disabled
        data-testid="sprint-room-recording-elsewhere-btn"
        title="Someone in the room is already recording"
        className="inline-flex min-h-11 items-center gap-2 rounded-full px-3 py-1.5 font-sans text-sm font-medium bg-[var(--paper)] text-[var(--ink-2)] border border-[var(--line)] cursor-not-allowed"
      >
        <Circle size={12} className="fill-[var(--error)] text-[var(--error)]" strokeWidth={1.5} />
        Recording
      </button>
    );
  } else {
    control = (
      <button
        type="button"
        onClick={() => {
          setReportGroupId(reporting?.group_id || null);
          setConfirmOpen(true);
        }}
        data-testid="sprint-room-recording-start-btn"
        title="Record this Sprint for an emailed recap"
        className={buttonClass}
      >
        <Circle size={15} className="text-[var(--error)] fill-[var(--error)]" />
      </button>
    );
  }

  return (
    <>
      {control}

      {createPortal(
        <>
      {/* Consent modal, recording cannot begin until the host acknowledges it.
          Portaled to <body> so a backdrop-filter ancestor (the control bar's
          backdrop-blur) can't turn fixed positioning into a containing block,
          otherwise the modal anchors to the control bar and its buttons fall
          off-screen. Scrollable + safe-area aware so the actions stay reachable
          on short mobile viewports. */}
      {confirmOpen && (
        <AccessibleDialog
          open
          onOpenChange={(next) => { if (!next) setConfirmOpen(false); }}
          title="Record this Sprint"
          description="Only start if everyone present consents. This captures mixed room audio to create a written recap."
          overlayClassName="sprint-room-theme fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4 overflow-y-auto overscroll-contain"
          overlayStyle={{ ...roomThemeProps().style, paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
          className="relative my-4 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] p-6 shadow-2xl sm:p-7"
          overlayTestId="recording-consent-modal"
        >
            <PopupCloseButton onClose={() => setConfirmOpen(false)} label="Close recording permission" className="text-[var(--ink-2)] hover:bg-[var(--paper)]" />
            <div className="flex items-center gap-2.5 mb-3 pr-10">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--error-wash)]">
                <Circle size={15} className="text-[var(--error)] fill-[var(--error)]" />
              </span>
              <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--error)]">
                Record this Sprint
              </p>
            </div>
            <p className="font-sans text-sm text-[var(--ink-2)] leading-relaxed mb-4">
              <BrandText>This captures the mixed audio of everyone in the room to create a written
              recap, which is emailed to everyone in the room with an UpSprint.io account when
              the Sprint ends. Everyone will see a</BrandText>
              <span className="text-[var(--ink)] font-medium"> “Recording” banner</span> while
              it’s on. Only start if everyone present consents.
            </p>
            {reporting?.eligible && (
              <div
                className="mb-5 flex gap-3 rounded-xl border border-[var(--app-action)] bg-[var(--accent-wash)] p-4"
                data-testid="recording-reporting-notice"
              >
                <span>
                  <span className="block font-sans text-sm font-semibold text-[var(--ink)]">
                    Start &amp; create reports
                  </span>
                  <span className="mt-1 block font-sans text-xs leading-relaxed text-[var(--ink-2)]">
                    For {(reporting.groups || []).find((g) => g.group_id === reportGroupId)?.name || reporting.group_name || reporting.organization_name}: signed-in
                    attendees get individual reports, the group gets a shared report, and
                    organization leaders get the complete package. Authorized recipients
                    can read the transcript for 90 days.
                  </span>
                </span>
              </div>
            )}
            {reporting?.eligible && (reporting?.groups || []).length > 1 && (
              <label className="mb-5 block">
                <span className="mb-1.5 block font-sans text-xs font-semibold text-[var(--ink-2)]">
                  Reporting group
                </span>
                <select
                  value={reportGroupId || ""}
                  onChange={(event) => setReportGroupId(event.target.value)}
                  data-testid="recording-reporting-group-select"
                  className="min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--paper)] px-3 py-2 font-sans text-base text-[var(--ink)]"
                >
                  {reporting.groups.map((group) => (
                    <option key={group.group_id} value={group.group_id}>
                      {group.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <ul className="space-y-1.5 mb-6 font-sans text-sm text-[var(--ink-2)]">
              <li className="flex gap-2"><span className="text-[var(--app-action)]">•</span> Audio is processed in memory and never stored.</li>
              <li className="flex gap-2"><span className="text-[var(--app-action)]">•</span> {reporting?.eligible ? "The Progress report option keeps transcript text private to authorized recipients for 90 days." : "Transcript text is deleted as soon as the recap is ready."}</li>
              <li className="flex gap-2"><span className="text-[var(--app-action)]">•</span> {reporting?.eligible ? "Choose “Record recap only” to skip the Progress report and delete transcript text after the recap." : "Everyone in the Room with an account gets the recap by email."}</li>
              <li className="flex gap-2"><span className="text-[var(--app-action)]">•</span> Stop anytime; the recap covers what was captured.</li>
            </ul>
            <div className="flex flex-wrap items-center gap-3">
              {reporting?.eligible ? (
                <>
                  <button
                    onClick={() => onConfirmStart(true)}
                    data-testid="recording-consent-start-btn"
                    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--error)] text-[var(--app-on-action)] px-6 py-2.5 font-sans text-base font-semibold tracking-wide hover:opacity-90 transition-colors"
                  >
                    <Circle size={13} className="fill-current" />
                    Start &amp; create reports
                  </button>
                  <button
                    onClick={() => onConfirmStart(false)}
                    data-testid="recording-consent-recap-only-btn"
                    className="min-h-11 font-sans text-base text-[var(--ink-2)] hover:text-[var(--ink)] px-3 py-2 transition-colors"
                  >
                    Record recap only
                  </button>
                </>
              ) : (
                <button
                  onClick={() => onConfirmStart(false)}
                  data-testid="recording-consent-start-btn"
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--error)] text-[var(--app-on-action)] px-6 py-2.5 font-sans text-base font-semibold tracking-wide hover:opacity-90 transition-colors"
                >
                  <Circle size={13} className="fill-current" />
                  Start recording
                </button>
              )}
              <button
                onClick={() => setConfirmOpen(false)}
                data-testid="recording-consent-cancel-btn"
                className="min-h-11 font-sans text-base text-[var(--ink-3)] hover:text-[var(--ink)] px-3 py-2 transition-colors"
              >
                Cancel
              </button>
            </div>
        </AccessibleDialog>
      )}

      {/* Result toast, recap ready / failed. */}
      {(status === "ready" || status === "failed") && (
        <div
          className="fixed bottom-6 right-6 z-[125] w-full max-w-sm rounded-2xl bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] p-5 shadow-2xl"
          data-testid="recording-result-toast"
        >
          <button
            onClick={dismiss}
            data-testid="recording-result-dismiss-btn"
            title="Dismiss"
            className="absolute top-3 right-3 inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--paper)] transition-colors"
          >
            <X size={16} />
          </button>
          {status === "ready" ? (
            <>
              <div className="flex items-center gap-2 mb-1.5">
                <Mail size={16} className="text-[var(--app-action)]" />
                <p className="font-sans text-sm font-semibold text-[var(--ink)]">
                  {reportable ? "Private Progress reports are ready" : "Recap emailed to the Room"}
                </p>
              </div>
              <p className="font-sans text-sm text-[var(--ink-2)] leading-relaxed mb-3">
                {reportable
                  ? "Authorized recipients can open their Progress report from the Progress page. Each report was delivered separately."
                  : summary && summary.title
                  ? `“${summary.title}” is on its way to everyone in the Room.`
                  : "Your Sprint recap is on its way to everyone in the Room."}
              </p>
              {summary && (
                <button
                  onClick={() => setViewOpen(true)}
                  data-testid="recording-view-summary-btn"
                  className="min-h-11 font-sans text-sm font-semibold text-[var(--app-action)] hover:underline"
                >
                  {reportable ? "View Progress overview" : "View recap"}
                </button>
              )}
            </>
          ) : (
            <>
              <p className="font-sans text-sm font-semibold text-[var(--error)] mb-1.5">Recording didn’t finish</p>
              <p className="font-sans text-sm text-[var(--ink-2)] leading-relaxed">
                {error || "We couldn’t produce a recap for this Sprint."}
              </p>
            </>
          )}
        </div>
      )}

      {/* Full recap viewer. */}
      {viewOpen && summary && (
        <AccessibleDialog
          open
          onOpenChange={(next) => { if (!next) setViewOpen(false); }}
          title={summary.title || "Sprint recap"}
          description={summary.overview || "Read the recap and key points from this Sprint."}
          overlayClassName="fixed inset-0 z-[131] bg-black/70 flex items-center justify-center p-4"
          className="w-full max-w-lg max-h-[80vh] overflow-auto rounded-2xl bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] p-7 shadow-2xl"
          overlayTestId="recording-summary-modal"
        >
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--app-action)] mb-1">Sprint recap</p>
                <h3 className="font-sans text-lg font-semibold text-[var(--ink)]">{summary.title || "Sprint"}</h3>
              </div>
              <button onClick={() => setViewOpen(false)} aria-label="Close Sprint recap" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--paper)] transition-colors" title="Close">
                <X size={18} />
              </button>
            </div>

            {summary.overview && (
              <p className="font-sans text-sm text-[var(--ink-2)] leading-relaxed mb-5">{summary.overview}</p>
            )}

            {Array.isArray(summary.key_points) && summary.key_points.length > 0 && (
              <Section title="Key points">
                <ul className="space-y-1.5">
                  {summary.key_points.map((k, i) => (
                    <li key={i} className="flex gap-2 font-sans text-sm text-[var(--ink-2)]"><span className="text-[var(--app-action)]">•</span>{k}</li>
                  ))}
                </ul>
              </Section>
            )}

            {Array.isArray(summary.decisions) && summary.decisions.length > 0 && (
              <Section title="Decisions">
                <ul className="space-y-1.5">
                  {summary.decisions.map((k, i) => (
                    <li key={i} className="flex gap-2 font-sans text-sm text-[var(--ink-2)]"><span className="text-[var(--app-action)]">•</span>{k}</li>
                  ))}
                </ul>
              </Section>
            )}

            {Array.isArray(summary.action_items) && summary.action_items.length > 0 && (
              <Section title="Commitments">
                <ul className="space-y-2">
                  {summary.action_items.map((a, i) => (
                    <li key={i} className="font-sans text-sm text-[var(--ink-2)]">
                      <span className="text-[var(--ink)]">{a.action}</span>
                      {(a.owner || a.timeline) && (
                        <span className="text-[var(--ink-3)]">
                          {", "}{[a.owner, a.timeline].filter(Boolean).join(", ")}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            <p className="font-sans text-xs text-[var(--ink-3)] mt-6">
              {reportable
                ? "Authorized recipients can open their private Progress report from the Progress page."
                : "A copy was emailed to everyone in the room."}
            </p>
        </AccessibleDialog>
      )}
        </>,
        document.body
      )}
    </>
  );
};

const Section = ({ title, children }) => (
  <div className="mb-5">
    <p className="font-sans text-xs font-bold tracking-[0.1em] uppercase text-[var(--ink-3)] mb-2">{title}</p>
    {children}
  </div>
);

export default RecordingControls;
