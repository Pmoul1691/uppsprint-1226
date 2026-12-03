import React, { useEffect, useState, useRef } from "react";
import PopupCloseButton from '../PopupCloseButton';
import { useParticipants, useLocalParticipant } from "@livekit/components-react";
import { ArrowLeft, MessageSquare, Users, Hand, LayoutGrid, Square, Info, X, Coffee, PictureInPicture2, Copy, Check } from "lucide-react";
import { parseMeta, useActiveSpeakerIdentities, useRecordingNotice, useBackgroundBlur } from "./roomShared";
import { useRoomControls } from "./RoomControlsProvider";
import { ScreenSharePresenter } from "./ScreenSharePresenter";
import { ParticipantGrid } from "./ParticipantGrid";
import { SpeakerView } from "./SpeakerView";
import { WorkingOnPanel } from "./WorkingOnPanel";
import { ObjectivesSidebar } from "./ObjectivesSidebar";
import { ReactionControls } from "./ReactionControls";
import { ReactionsOverlay } from "./ReactionsOverlay";
import { DeviceSettingsPopover } from "./DeviceSettingsPopover";
import { RoomChatRosterRail } from "./RoomChatRosterRail";
import { RecordingControls } from "./RecordingControls";
import { RoomInviteButton } from "./RoomInviteButton";
import { RoomToolbarSurface } from "./RoomToolbarSurface";
import { Stage1RoomRitual } from "../focus/Stage1Today";
import PersonalRoomTimer from "./PersonalRoomTimer";
import { toast } from '@/lib/toast';
import { useRoomRealtime } from "./RoomRealtimeProvider";
import { useRoomPip } from "./roomPipContext";
import { roomThemeProps, roomToastOptions } from "./roomTheme";
import AccessibleDialog from "../a11y/AccessibleDialog";
import { MEET_ROOM_LAYOUT, usePreviewFeatureFlag } from "../../lib/featureFlags";
import MeetRoomSession from "./meet/MeetRoomSession";
import {
  CONTROL_BTN,
  CONTROL_BTN_ACTIVE,
  CONTROL_PILL_BASE,
  CONTROL_PILL_ON,
  CONTROL_PILL_OFF,
  phaseVisuals,
  usePhaseProgress,
} from "./roomStyles";

/* ---------------------------- Live room chrome ----------------------------
 * The full-screen interior of a live Sprint/Live room: a draining top progress
 * bar, a header with the phase chip + big countdown as the hero (controls live
 * in a floating bottom control bar), the participant grid + screen-share
 * presenter on an ambient-lit stage, and the right rail (objectives for sprint
 * rooms, "who's working on what" roster for live rooms).
 *
 * Shared room chrome inherits semantic light/dark tokens from the app theme.
 */
export const RoomChrome = ({
  isDarkMode,
  phase,
  media,
  sprintSlot,
  focusEndsAt,
  breakEndsAt,
  onLeave,
  onMinimize,
  sidebarMode = "objectives",
  roomTitle,
  inviteUrl,
  previewInviteUrl = "",
  memberOnlyRoom = false,
  roomId,
  userId,
  ritualToken,
  initialAction,
  onActionHandled,
}) => {
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const {
    mediaReady,
    micOn,
    camOn,
    onBreak,
    sharing,
    handRaised,
    canShare,
    toggleMic,
    toggleCamera,
    toggleBreak,
    toggleScreenShare,
    toggleHand,
  } = useRoomControls();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [editingCommitments, setEditingCommitments] = useState(false);
  const [commitDraft, setCommitDraft] = useState(["", "", ""]);
  const [railOpen, setRailOpen] = useState(false);
  const [railTab, setRailTab] = useState("chat");
  const [viewMode, setViewMode] = useState("grid");
  const [inviteCopied, setInviteCopied] = useState(false);
  const leaveTimerRef = useRef(null);

  // True when the local user is the only one in the room. Drives the solo stage.
  const alone = participants.length <= 1;

  // Copy the invite URL from the inline solo card. Flashes a brief Copied state.
  const copyInviteInline = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setInviteCopied(true);
      toast.success("Invite link copied. Share it with your team.", roomToastOptions());
      setTimeout(() => setInviteCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it manually.", roomToastOptions());
    }
  };

  // Clear the pending leave-confirm timer if the room is torn down mid-confirm.
  useEffect(() => () => {
    if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
  }, []);

  const activeSpeakers = useActiveSpeakerIdentities();
  const realtime = useRoomRealtime();
  const unread = realtime ? realtime.unread : 0;
  const pip = useRoomPip();
  const recordingNotice = useRecordingNotice();
  const anyoneRecording = recordingNotice.recording;
  const blur = useBackgroundBlur(media);
  const meetRoomEnabled = usePreviewFeatureFlag(MEET_ROOM_LAYOUT, userId);

  // One-time nudge teaching users to pop the room into a floating window that
  // stays on top when they switch tabs. The OS PiP window cannot auto-launch
  // itself on tab-hide during a mic/camera-off focus session (browser security),
  // so the reliable path is a single click, and a toast action button counts as
  // that user gesture, so tapping "Pop out" opens the window directly.
  const pipHintShownRef = useRef(false);
  const pipHintToastRef = useRef(null);
  useEffect(() => {
    if (pipHintShownRef.current) return undefined;
    if (!pip || !pip.supported) return undefined;
    try {
      if (localStorage.getItem("ultradia_pip_hint_seen")) {
        pipHintShownRef.current = true;
        return undefined;
      }
    } catch { /* storage blocked, just show it this session */ }
    let cancelled = false;
    const id = setTimeout(() => {
      if (cancelled) return;
      pipHintShownRef.current = true;
      try { localStorage.setItem("ultradia_pip_hint_seen", "1"); } catch { /* noop */ }
      pipHintToastRef.current = toast("Keep the room with you", {
        ...roomToastOptions(),
        description: "Pop it out into a floating window that stays on top when you switch tabs or apps.",
        duration: 12000,
        action: { label: "Pop out", onClick: () => pip.open() },
      });
    }, 5000);
    // On leave/minimize (RoomChrome unmounts) dismiss the toast so a late click
    // can't fire a stale pip.open() against a torn-down room.
    return () => {
      cancelled = true;
      clearTimeout(id);
      if (pipHintToastRef.current != null) {
        try { toast.dismiss(pipHintToastRef.current); } catch { /* noop */ }
        pipHintToastRef.current = null;
      }
    };
  }, [pip]);

  // Open the rail to a tab; clicking the active tab's button again closes it.
  const toggleRail = (tab) => {
    setRailOpen((prev) => !(prev && railTab === tab));
    setRailTab(tab);
  };

  const iconBtn = CONTROL_BTN;
  const iconBtnActive = CONTROL_BTN_ACTIVE;

  // Edit your commitments mid-room. Updates your own LiveKit metadata so the
  // change propagates live to every tile + the roster (no rejoin needed).
  const openCommitmentsEditor = () => {
    const meta = parseMeta(localParticipant?.metadata) || {};
    const c = Array.isArray(meta.commitments) ? meta.commitments : [];
    setCommitDraft([c[0] || "", c[1] || "", c[2] || ""]);
    setEditingCommitments(true);
  };

  const saveCommitments = async () => {
    if (!localParticipant) { setEditingCommitments(false); return; }
    const meta = parseMeta(localParticipant.metadata) || {};
    const cleaned = commitDraft.map((x) => (x || "").trim()).filter(Boolean).slice(0, 3);
    try {
      await localParticipant.setMetadata(JSON.stringify({ ...meta, commitments: cleaned }));
    } catch { /* grant/transport, close anyway */ }
    setEditingCommitments(false);
  };

  // A minimized Focus room can request a specific action when its stage opens.
  // Guard against parent rerenders while it acknowledges and clears the action.
  const handledActionRef = useRef(null);
  useEffect(() => {
    if (!initialAction) {
      handledActionRef.current = null;
      return;
    }
    if (handledActionRef.current === initialAction) return;
    if (!["chat", "people", "commitments", "layout"].includes(initialAction)) return;

    handledActionRef.current = initialAction;
    if (initialAction === "chat" || initialAction === "people") {
      setRailTab(initialAction);
      setRailOpen(true);
    } else if (initialAction === "commitments") {
      openCommitmentsEditor();
    } else if (initialAction === "layout") {
      setViewMode("speaker");
    }
    onActionHandled?.();
  }, [initialAction, onActionHandled]);

  const pv = phaseVisuals(phase);
  const progress = usePhaseProgress(
    pv.hasTimer ? (phase === "focus" ? focusEndsAt : phase === "break" ? breakEndsAt : null) : null,
  );

  // One-time hint explaining the focus/break mic model. Assume dismissed until
  // storage is read so it never flashes for returning users.
  const [micHintDismissed, setMicHintDismissed] = useState(true);
  useEffect(() => {
    try {
      setMicHintDismissed(localStorage.getItem("ultradia.room.micHint") === "1");
    } catch {
      setMicHintDismissed(false);
    }
  }, []);
  const dismissMicHint = () => {
    setMicHintDismissed(true);
    try {
      localStorage.setItem("ultradia.room.micHint", "1");
    } catch {
      /* storage unavailable, the hint just won't persist */
    }
  };

  if (meetRoomEnabled) {
    return (
      <div {...roomThemeProps()} className="sprint-room-theme h-full">
        <MeetRoomSession
          phase={phase}
          media={media}
          sprintSlot={sprintSlot}
          focusEndsAt={focusEndsAt}
          breakEndsAt={breakEndsAt}
          onLeave={onLeave}
          onMinimize={onMinimize}
          sidebarMode={sidebarMode}
          roomTitle={roomTitle}
          inviteUrl={inviteUrl}
          previewInviteUrl={previewInviteUrl}
          memberOnlyRoom={memberOnlyRoom}
          roomId={roomId}
          ritualToken={ritualToken}
          userId={userId}
          railOpen={railOpen}
          setRailOpen={setRailOpen}
          railTab={railTab}
          setRailTab={setRailTab}
          viewMode={viewMode}
          setViewMode={setViewMode}
          openCommitmentsEditor={openCommitmentsEditor}
          toggleMic={toggleMic}
          toggleCamera={toggleCamera}
          toggleBreak={toggleBreak}
          toggleScreenShare={toggleScreenShare}
          toggleHand={toggleHand}
          mediaReady={mediaReady}
          micOn={micOn}
          camOn={camOn}
          onBreak={onBreak}
          sharing={sharing}
          handRaised={handRaised}
          canShare={canShare}
          blur={blur}
          anyoneRecording={anyoneRecording}
          recordingNotice={recordingNotice}
          micHintVisible={!micHintDismissed && (phase === "focus" || phase === "pre")}
          dismissMicHint={dismissMicHint}
          confirmLeave={confirmLeave}
          onConfirmLeave={() => {
            if (confirmLeave) { onLeave(); return; }
            setConfirmLeave(true);
            if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
            leaveTimerRef.current = setTimeout(() => setConfirmLeave(false), 3000);
          }}
        />
        {editingCommitments && (
          <AccessibleDialog
            open
            onOpenChange={(next) => { if (!next) setEditingCommitments(false); }}
            title="Edit room Commitments"
            description="Update your commitments. The room sees the change right away."
            overlayClassName="sprint-room-theme fixed inset-0 z-[120] flex items-center justify-center bg-[color-mix(in_srgb,var(--ink)_40%,transparent)] p-4"
            overlayStyle={roomThemeProps().style}
            className="relative w-full max-w-md rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-7 shadow-[var(--shadow-sheet)]"
            overlayTestId="commitments-editor"
          >
              <PopupCloseButton onClose={() => setEditingCommitments(false)} label="Close Room Commitment editor" className="text-[var(--ink-2)] hover:bg-[var(--section-tint)]" />
              <p className="pr-12 font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--error)] mb-1">What are you working on?</p>
              <p className="mb-5 text-sm text-[var(--ink-2)]">Update your commitments. The room sees the change right away.</p>
              <div className="space-y-2.5">
                {[0, 1, 2].map((index) => (
                  <div key={index} className="flex items-center gap-3">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-wash)] text-[var(--app-action)] text-[11px] font-medium tabular-nums">{index + 1}</span>
                    <input
                      value={commitDraft[index] || ""}
                      onChange={(event) => {
                        const next = [...commitDraft];
                        next[index] = event.target.value;
                        setCommitDraft(next);
                      }}
                      onKeyDown={(event) => { if (event.key === "Enter") saveCommitments(); }}
                      placeholder={index === 0 ? "e.g. Finish the Q3 report" : "Add another (optional)"}
                      maxLength={140}
                      data-testid={`edit-commitment-${index + 1}`}
                      className="min-h-11 flex-1 rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2.5 text-base text-[var(--ink)] outline-none placeholder:text-[var(--ink-3)] focus:border-[var(--app-action)]"
                    />
                  </div>
                ))}
              </div>
              <div className="mt-6 flex items-center gap-3">
                <button onClick={saveCommitments} data-testid="save-commitments-btn" className="inline-flex min-h-11 items-center rounded-full bg-app-action px-6 py-2.5 text-sm font-medium text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover">Save</button>
                <button onClick={() => setEditingCommitments(false)} data-testid="cancel-commitments-btn" className="inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-medium text-[var(--app-action)] transition-colors hover:bg-[var(--section-tint)]">Cancel</button>
              </div>
          </AccessibleDialog>
        )}
      </div>
    );
  }

  return (
    <div {...roomThemeProps()} className="sprint-room-theme relative flex h-full flex-col bg-[var(--canvas)] text-[var(--ink)]">
      {/* Draining phase progress bar across the very top of the room */}
      {progress.label && (
        <div className="absolute inset-x-0 top-0 z-20 h-1 bg-[var(--section-tint)]" data-testid="sprint-room-progress-track">
          <div
            className={`h-full ${pv.bar}`}
            style={{ width: `${progress.pct}%` }}
            data-testid="sprint-room-progress"
          />
        </div>
      )}

      {/* Header, Back + title (left), phase hero + timer (center), count (right) */}
      <div className="relative z-10 grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 border-b border-[var(--border-light)] px-6 py-4 md:px-8">
        <div className="flex items-center gap-3 min-w-0 justify-self-start">
          <button
            onClick={onMinimize || onLeave}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-sm font-medium text-[var(--app-action)] transition-colors hover:bg-[var(--section-tint)]"
            data-testid="sprint-room-back-btn"
            title={onMinimize ? "Keep the room running and return to Focus" : "Leave the room"}
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            Back to Today
          </button>
          {roomTitle && (
            <span className="hidden max-w-[220px] truncate text-sm text-[var(--ink-2)] md:block" title={roomTitle}>
              {roomTitle}
            </span>
          )}
        </div>

        <div className="flex flex-col items-center justify-self-center text-center">
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-[11px] font-semibold tracking-[0.18em] uppercase font-sans ${pv.chip}`}
            data-testid="sprint-room-phase"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${pv.dot}`}
            />
            {pv.label}
            {pv.sub && <span className="text-[var(--ink-2)] font-medium tracking-normal normal-case">· {pv.sub}</span>}
          </span>
          {progress.label && (
            <span
              className="mt-1.5 font-display text-[28px] font-medium leading-none tracking-tight text-[var(--ink)] tabular-nums"
              data-testid="sprint-room-countdown"
            >
              {progress.label}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 justify-self-end">
          <span
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--section-tint)] px-3 py-1.5 text-xs text-[var(--ink-2)]"
            title={`${participants.length} in the room`}
            data-testid="sprint-room-count"
          >
            <Users size={13} />
            <span className="tabular-nums">{participants.length}</span>
          </span>
        </div>
      </div>

      <PersonalRoomTimer />
      <Stage1RoomRitual roomId={roomId} ritualToken={ritualToken} userId={userId} inline />

      {/* Recording banner, visible to EVERYONE in the room (consent), driven by
          the host's `recording` participant attribute. */}
      {anyoneRecording && (
        <div
          className="flex shrink-0 items-center justify-center gap-2 border-b border-[color-mix(in_srgb,var(--error)_25%,transparent)] bg-[var(--error-wash)] px-6 py-2"
          data-testid="sprint-room-recording-banner"
          role="status"
        >
          <span className="inline-flex h-2 w-2 rounded-full bg-[var(--error)]" />
          <span className="text-xs font-medium text-[var(--error)]">
            {recordingNotice.reporting
              ? "Recording for private reports. Authorized organization recipients can read the transcript for 90 days."
              : "Recording, this session is being captured for an emailed recap."}
          </span>
        </div>
      )}

      {/* One-time hint explaining how the focus/break mic model works */}
      {!micHintDismissed && (phase === "focus" || phase === "pre") && (
        <div
          className="relative z-10 flex shrink-0 items-center justify-center gap-2 border-b border-[color-mix(in_srgb,var(--app-action)_20%,transparent)] bg-[var(--accent-wash)] px-6 py-2"
          data-testid="sprint-room-mic-hint"
          role="status"
        >
          <Info size={14} className="shrink-0 text-[var(--app-action)]" strokeWidth={1.5} />
          <span className="text-xs text-[var(--ink-2)]">
            Mics mute automatically during focus and open up on breaks, unmute anytime.
          </span>
          <button
            onClick={dismissMicHint}
            className="ml-1 min-h-11 min-w-11 rounded-full text-[var(--ink-3)] transition-colors hover:bg-[var(--section-tint)] hover:text-[var(--ink)]"
            title="Got it"
            data-testid="sprint-room-mic-hint-dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Break warmth, a gentle rest cue while the room opens up and socializes.
          Phase-scoped (clears itself when focus resumes); mirrors the banner
          pattern above. The break is meant to be restful AND social, so this is
          an invitation, never an overlay that interrupts. */}
      {phase === "break" && (
        <div
          className="relative z-10 flex shrink-0 items-center justify-center gap-2 border-b border-[color-mix(in_srgb,var(--recovery)_20%,transparent)] bg-[var(--recovery-wash)] px-6 py-2"
          data-testid="sprint-room-break-banner"
          role="status"
        >
          <Coffee size={14} className="shrink-0 text-[var(--recovery-text)]" strokeWidth={1.5} />
          <span className="text-xs text-[var(--recovery-text)]">
            Recovery break, step away from the screen. Stretch, rest your eyes, grab some water, and come back sharper.
          </span>
        </div>
      )}

      {/* Body, sidebar on the LEFT (your commitments for sprint rooms, the
          room roster for live rooms) + the participant grid on the right. */}
      <div className={`flex-1 min-h-0 grid grid-cols-1 ${railOpen ? "lg:grid-cols-[320px_minmax(0,1fr)_360px]" : "lg:grid-cols-[320px_minmax(0,1fr)]"}`}>
        {sidebarMode === "roster" ? (
          <WorkingOnPanel roomTitle={roomTitle} />
        ) : (
          <ObjectivesSidebar sprintSlot={sprintSlot} />
        )}

        <div className="relative flex min-h-0 items-start justify-center overflow-auto bg-[var(--paper)] px-6 py-8 md:px-8">
          <ReactionsOverlay />
          {alone ? (
            /* ---------------------------- Solo stage ----------------------------
               When you're the only one in, we DON'T hand your own video the whole
               stage. A small self-preview sits above the central
               invite card, because the job right now is to get someone else in. */
            <div className="relative mx-auto w-full max-w-[640px]" data-testid="sprint-room-solo">
              {/* Keep the preview in normal flow so it cannot overlap the invite card. */}
              <div className="relative mx-auto mb-6 w-[200px]" data-testid="sprint-room-self-preview">
                {viewMode === "speaker" ? (
                  <SpeakerView media={media} activeSpeakers={activeSpeakers} />
                ) : (
                  <ParticipantGrid media={media} isDarkMode={isDarkMode} phase={phase} activeSpeakers={activeSpeakers} />
                )}
              </div>

              {/* Large centered invite card */}
              <div
                className="mx-auto mt-24 w-full max-w-lg rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-8 text-center md:p-10"
                data-testid="sprint-room-waiting"
              >
                <div className="mb-4 flex items-center justify-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-app-action" />
                  <p className="text-sm font-medium text-[var(--app-action)]">Your Sprint is live</p>
                </div>
                <h2 className="font-display text-2xl font-semibold leading-tight text-[var(--ink)]">
                  {memberOnlyRoom ? "Waiting for Fulton Grace members" : "Waiting for others · Share the invite link"}
                </h2>
                <p className="mx-auto mt-3 max-w-sm text-sm text-[var(--ink-2)]" data-testid={memberOnlyRoom ? "sprint-room-member-only-waiting" : undefined}>
                  {memberOnlyRoom
                    ? "This room is for Fulton Grace members. Teammates appear here when they join."
                    : "Start working now. Teammates show up here the moment they join."}
                </p>

                {inviteUrl && (
                  <div className="mt-7 flex items-center gap-2">
                    <input
                      readOnly
                      value={inviteUrl}
                      onFocus={(e) => e.target.select()}
                      data-testid="sprint-room-solo-invite-link"
                      className="h-11 min-w-0 flex-1 truncate rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-3.5 text-sm text-[var(--ink)] outline-none focus:border-[var(--app-action)]"
                    />
                    <button
                      onClick={copyInviteInline}
                      data-testid="sprint-room-solo-copy-btn"
                      className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-[var(--border-light)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--line-strong)]"
                    >
                      {inviteCopied ? <Check size={16} /> : <Copy size={16} />}
                      {inviteCopied ? "Copied" : "Copy"}
                    </button>
                  </div>
                )}

                <div className="mt-6 flex justify-center">
                  <RoomInviteButton inviteUrl={inviteUrl} roomTitle={roomTitle} variant="hero" />
                </div>
              </div>
            </div>
          ) : (
            <div className="relative w-full max-w-6xl mx-auto">
              <ScreenSharePresenter />
              {viewMode === "speaker" ? (
                <SpeakerView media={media} activeSpeakers={activeSpeakers} />
              ) : (
                <ParticipantGrid media={media} isDarkMode={isDarkMode} phase={phase} activeSpeakers={activeSpeakers} />
              )}
            </div>
          )}
        </div>

        <RoomChatRosterRail
          open={railOpen}
          tab={railTab}
          setTab={setRailTab}
          onClose={() => setRailOpen(false)}
        />
      </div>

      {/* Control bar, floating, centered, lifted clear of the bottom edge
          (safe-area aware so it never tucks under an OS dock / home indicator) */}
      <div
        className="relative z-10 flex shrink-0 justify-center border-t border-[var(--border-light)] px-3 pt-3"
        style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
      >
        <RoomToolbarSurface tone="dark" testId="sprint-room-control-bar">
          <button
            onClick={toggleMic}
            data-testid="sprint-room-mic-btn"
            disabled={mediaReady === false}
            aria-pressed={micOn}
            aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
            title={micOn ? "Mute your microphone" : "Unmute your microphone"}
            className={`${CONTROL_PILL_BASE} ${micOn ? CONTROL_PILL_ON : CONTROL_PILL_OFF}`}
          >
            {micOn ? (
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0m7 7v3m-3 0h6m-3-6a3 3 0 01-3-3V5a3 3 0 016 0v4a3 3 0 01-3 3z" />
              </svg>
            ) : (
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M9 9v0a3 3 0 003 3m0 0a3 3 0 002.12-.88M15 9.34V5a3 3 0 00-5.94-.6M19 11a7 7 0 01-1.18 3.88M12 18v3m-3 0h6" />
              </svg>
            )}
            {micOn ? "Mic on" : "Muted"}
          </button>

            <button
              onClick={toggleCamera}
              data-testid="sprint-room-camera-btn"
              disabled={mediaReady === false}
              aria-pressed={camOn}
              aria-label={camOn ? "Turn camera off" : "Turn camera on"}
              title={camOn ? "Turn off your camera" : "Turn on your camera"}
              className={`${CONTROL_PILL_BASE} ${camOn ? CONTROL_PILL_ON : CONTROL_PILL_OFF}`}
            >
              {camOn ? (
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              ) : (
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              )}
              {camOn ? "Camera on" : "Camera off"}
            </button>

          <span className="hidden sm:block h-6 w-px bg-[var(--line)] mx-0.5" />

          <button
            onClick={toggleBreak}
            data-testid="sprint-room-break-btn"
            aria-pressed={onBreak}
            aria-label={onBreak ? "Clear break status" : "Mark yourself on a break"}
            title={onBreak ? "Clear your break status" : "Let the room know you're stepping away"}
            className={`${CONTROL_PILL_BASE} ${onBreak ? CONTROL_PILL_ON : CONTROL_PILL_OFF}`}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M18 8h1a4 4 0 010 8h-1M2 8h16v9a4 4 0 01-4 4H6a4 4 0 01-4-4V8zM6 1v3M10 1v3M14 1v3" />
            </svg>
            {onBreak ? "On a break" : "Break"}
          </button>

          <button
            onClick={openCommitmentsEditor}
            data-testid="sprint-room-edit-commitments-btn"
            aria-label="Edit commitments"
            title="Edit what you're working on"
            className={`${CONTROL_PILL_BASE} ${CONTROL_PILL_OFF}`}
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
            </svg>
            Commitments
          </button>

          {canShare && (
            <button
              onClick={toggleScreenShare}
              data-testid="sprint-room-screenshare-btn"
              aria-label={sharing ? "Stop screen sharing" : "Share screen"}
              title={sharing ? "Stop sharing your screen" : "Share your screen with the room"}
              className={`${CONTROL_PILL_BASE} ${sharing ? "bg-[var(--error)] text-[var(--surface)]" : CONTROL_PILL_OFF}`}
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
              {sharing ? "Stop sharing" : "Share screen"}
            </button>
          )}
          {!canShare && (
            <button
              type="button"
              disabled
              data-testid="sprint-room-screenshare-btn"
              aria-label="Screen sharing unavailable during focus"
              title="Screen sharing is unavailable during focus and warm-up."
              className={`${CONTROL_PILL_BASE} ${CONTROL_PILL_OFF} opacity-45 cursor-not-allowed`}
            >
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
              Share screen
            </button>
          )}

          <span className="hidden sm:block h-6 w-px bg-[var(--line)] mx-0.5" />

          {/* Record (host-only; renders null unless the feature is enabled) */}
          <RecordingControls buttonClass={iconBtn} />

          {/* Reactions */}
          <ReactionControls buttonClass={iconBtn} />

          {/* Raise hand */}
          <button
            type="button"
            onClick={toggleHand}
            data-testid="sprint-room-hand-btn"
            aria-pressed={handRaised}
            aria-label={handRaised ? "Lower your hand" : "Raise your hand"}
            title={handRaised ? "Lower your hand" : "Raise your hand"}
            className={handRaised ? iconBtnActive : iconBtn}
          >
            <Hand size={16} />
          </button>

          {/* Grid / Speaker view toggle */}
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === "grid" ? "speaker" : "grid"))}
            data-testid="sprint-room-view-toggle"
            aria-pressed={viewMode === "speaker"}
            aria-label={viewMode === "grid" ? "Switch to speaker view" : "Switch to grid view"}
            title={viewMode === "grid" ? "Switch to speaker view" : "Switch to grid view"}
            className={iconBtn}
          >
            {viewMode === "grid" ? <Square size={16} /> : <LayoutGrid size={16} />}
          </button>

          {/* People */}
          <button
            type="button"
            onClick={() => toggleRail("people")}
            data-testid="sprint-room-people-btn"
            aria-pressed={railOpen && railTab === "people"}
            aria-label="Participants"
            title="Participants"
            className={railOpen && railTab === "people" ? iconBtnActive : iconBtn}
          >
            <Users size={16} />
          </button>

          {/* Chat */}
          <button
            type="button"
            onClick={() => toggleRail("chat")}
            data-testid="sprint-room-chat-btn"
            aria-pressed={railOpen && railTab === "chat"}
            aria-label="Chat"
            title="Chat"
            className={`relative ${railOpen && railTab === "chat" ? iconBtnActive : iconBtn}`}
          >
            <MessageSquare size={16} />
            {unread > 0 && !(railOpen && railTab === "chat") && (
              <span
                className="absolute -right-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--error)] px-1 text-[10px] font-bold text-[var(--surface)]"
                data-testid="sprint-room-chat-unread"
              >
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>

          {/* Device settings */}
          <DeviceSettingsPopover media={media} blur={blur} buttonClass={iconBtn} />
          <RoomInviteButton inviteUrl={inviteUrl} roomTitle={roomTitle} variant="compact" />

          {/* Pop out to an always-on-top floating window (Chrome/Edge). Labeled
              pill so it's discoverable as THE way to keep the room with you when
              you switch tabs. Hidden where the Document PiP API is unavailable
              (Safari/Firefox), those users get the in-app draggable dock. */}
          {pip && pip.supported && (
            <button
              type="button"
              onClick={() => pip.open()}
              data-testid="sprint-room-popout-btn"
              title="Keep the room floating when you switch tabs"
              aria-label="Pop out, keep the room floating when you switch tabs"
              className={`${CONTROL_PILL_BASE} ${CONTROL_PILL_OFF}`}
            >
              <PictureInPicture2 size={16} />
              <span className="hidden sm:inline">Pop out</span>
            </button>
          )}
          <span className="hidden sm:block h-6 w-px bg-[var(--line)] mx-0.5" />

          <button
            onClick={() => {
              // Two-tap confirm (no popup) so the room is never lost by accident.
              // "Back to Focus" keeps it running; "Leave" ends the session.
              if (confirmLeave) { onLeave(); return; }
              setConfirmLeave(true);
              if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
              leaveTimerRef.current = setTimeout(() => setConfirmLeave(false), 3000);
            }}
            className={`inline-flex items-center font-sans text-sm transition-colors px-4 h-11 rounded-full ${
              confirmLeave
                ? "bg-[var(--error)] text-[var(--surface)] font-semibold"
                : "text-[var(--ink-2)] hover:bg-[var(--section-tint)] hover:text-[var(--error)]"
            }`}
            data-testid="sprint-room-leave-btn"
            title="End your session and disconnect from the room (use Back to Today to keep it running)"
          >
            {confirmLeave ? "End session?" : "Leave"}
          </button>
        </RoomToolbarSurface>
      </div>

      {/* Edit-commitments overlay */}
      {editingCommitments && (
        <AccessibleDialog
          open
          onOpenChange={(next) => { if (!next) setEditingCommitments(false); }}
          title="Edit room Commitments"
          description="Update your commitments. The room sees the change right away."
          overlayClassName="sprint-room-theme fixed inset-0 z-[120] flex items-center justify-center bg-[color-mix(in_srgb,var(--ink)_40%,transparent)] p-4"
          overlayStyle={roomThemeProps().style}
          className="relative w-full max-w-md rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] p-7 shadow-[var(--shadow-sheet)]"
          overlayTestId="commitments-editor"
        >
            <PopupCloseButton onClose={() => setEditingCommitments(false)} label="Close Room Commitment editor" className="text-[var(--ink-2)] hover:bg-[var(--section-tint)]" />
            <p className="pr-12 font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--error)] mb-1">
              What are you working on?
            </p>
            <p className="mb-5 text-sm text-[var(--ink-2)]">
              Update your commitments. The room sees the change right away.
            </p>
            <div className="space-y-2.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-wash)] text-[var(--app-action)] text-[11px] font-medium tabular-nums">
                    {i + 1}
                  </span>
                  <input
                    value={commitDraft[i] || ""}
                    onChange={(e) => {
                      const next = [...commitDraft];
                      next[i] = e.target.value;
                      setCommitDraft(next);
                    }}
                    onKeyDown={(e) => { if (e.key === "Enter") saveCommitments(); }}
                    placeholder={i === 0 ? "e.g. Finish the Q3 report" : "Add another (optional)"}
                    maxLength={140}
                    data-testid={`edit-commitment-${i + 1}`}
                    className="min-h-11 flex-1 rounded-[10px] border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2.5 text-base text-[var(--ink)] outline-none placeholder:text-[var(--ink-3)] focus:border-[var(--app-action)]"
                  />
                </div>
              ))}
            </div>
            <div className="mt-6 flex items-center gap-3">
              <button
                onClick={saveCommitments}
                data-testid="save-commitments-btn"
                className="inline-flex min-h-11 items-center rounded-full bg-app-action px-6 py-2.5 text-sm font-medium text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover"
              >
                Save
              </button>
              <button
                onClick={() => setEditingCommitments(false)}
                data-testid="cancel-commitments-btn"
                className="inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-medium text-[var(--app-action)] transition-colors hover:bg-[var(--section-tint)]"
              >
                Cancel
              </button>
            </div>
        </AccessibleDialog>
      )}
    </div>
  );
};

export default RoomChrome;
