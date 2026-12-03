import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Camera, CameraOff, ClipboardList, Coffee, Hand, LayoutGrid,
  MessageSquare, Mic, MicOff, MoreHorizontal, PictureInPicture2, ScreenShare,
  Square, Users, X,
} from "lucide-react";
import { useParticipants } from "@livekit/components-react";
import { useActiveSpeakerIdentities } from "../roomShared";
import { useRoomRealtime } from "../RoomRealtimeProvider";
import { useRoomPip } from "../roomPipContext";
import { usePhaseProgress, phaseVisuals } from "../roomStyles";
import { roomThemeProps } from "../roomTheme";
import { RoomToolbarSurface } from "../RoomToolbarSurface";
import { RoomChatRosterRail } from "../RoomChatRosterRail";
import { WorkingOnPanel } from "../WorkingOnPanel";
import { ObjectivesSidebar } from "../ObjectivesSidebar";
import { RecordingControls } from "../RecordingControls";
import { ReactionControls } from "../ReactionControls";
import { DeviceSettingsPopover } from "../DeviceSettingsPopover";
import { RoomInviteButton } from "../RoomInviteButton";
import PersonalRoomTimer from "../PersonalRoomTimer";
import { Stage1RoomRitual } from "../../focus/Stage1Today";
import { MeetStage } from "./MeetStage";
import { RoomCurrentCommitment } from "./RoomCurrentCommitment";
import RoomSoloClockStage from "./RoomSoloClockStage";
import "./meet-room.css";

const meetMenuControl = "meet-menu-action meet-menu-control";

export const MeetRoomChrome = ({
  phase,
  media,
  sprintSlot,
  focusEndsAt,
  breakEndsAt,
  onLeave,
  onMinimize,
  sidebarMode,
  roomTitle,
  inviteUrl,
  previewInviteUrl,
  commitmentController: work,
  memberOnlyRoom,
  roomId,
  ritualToken,
  userId,
  railOpen,
  setRailOpen,
  railTab,
  setRailTab,
  viewMode,
  setViewMode,
  openCommitmentsEditor,
  toggleMic,
  toggleCamera,
  toggleBreak,
  toggleScreenShare,
  toggleHand,
  mediaReady,
  micOn,
  camOn,
  onBreak,
  sharing,
  handRaised,
  canShare,
  blur,
  anyoneRecording,
  recordingNotice,
  micHintVisible,
  dismissMicHint,
  confirmLeave,
  onConfirmLeave,
}) => {
  const participants = useParticipants();
  const activeSpeakers = useActiveSpeakerIdentities();
  const realtime = useRoomRealtime();
  const pip = useRoomPip();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef(null);
  const moreTriggerRef = useRef(null);
  const panelTriggers = useRef({});
  const wasPanelOpen = useRef(false);
  const lastPanelTab = useRef(railTab);
  const progressVisual = phaseVisuals(phase);
  const progress = usePhaseProgress(
    progressVisual.hasTimer ? (phase === "focus" ? focusEndsAt : phase === "break" ? breakEndsAt : null) : null,
  );

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
        moreTriggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moreOpen]);

  useEffect(() => {
    if (!railOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setRailOpen(false);
        if (railTab === "work") moreTriggerRef.current?.focus?.();
        else panelTriggers.current[railTab]?.focus?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [railOpen, railTab, setRailOpen]);

  useEffect(() => {
    if (railOpen) {
      wasPanelOpen.current = true;
      lastPanelTab.current = railTab;
      return;
    }
    if (wasPanelOpen.current) {
      wasPanelOpen.current = false;
      if (lastPanelTab.current === "work") moreTriggerRef.current?.focus?.();
      else (panelTriggers.current[lastPanelTab.current] || moreTriggerRef.current)?.focus?.();
    }
  }, [railOpen, railTab]);

  const togglePanel = (tab) => {
    setMoreOpen(false);
    if (tab === "work") panelTriggers.current.work = moreTriggerRef.current;
    setRailTab(tab);
    setRailOpen((wasOpen) => !(wasOpen && railTab === tab));
  };
  const showPeople = () => {
    setMoreOpen(false);
    setRailTab("people");
    setRailOpen(true);
  };

  const controlClasses = "min-h-11 min-w-11 inline-flex items-center justify-center gap-2 rounded-full px-3 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--room-accent)]";
  const activeClasses = `${controlClasses} bg-[var(--room-accent)] text-[var(--room-accent-ink)]`;
  const quietClasses = `${controlClasses} text-[var(--room-text)] hover:bg-[var(--room-panel-raised)]`;

  const joinLink = previewInviteUrl || inviteUrl || (roomId
    ? `${window.location.origin}/join/${encodeURIComponent(roomId)}` : `${window.location.origin}/home`);
  const invite = (variant) => <RoomInviteButton preview inviteUrl={joinLink} roomTitle={roomTitle}
    requiresSignIn={memberOnlyRoom} variant={variant} />;
  const workControls = <RoomCurrentCommitment task={work?.task}
    busy={work?.busy || work?.loading} empty={!work?.loading && !work?.task}
    error={work?.error} onDone={work?.done} onNext={work?.next} onCreate={work?.create}
    draftValue={work?.draft} onDraftChange={work?.setDraft}
    label={work?.recovery ? "Up next" : "Working on"}
    onTitleClick={() => togglePanel("work")} />;
  const soloOff = participants.length === 1 && !camOn && !sharing;

  return (
    <div {...roomThemeProps()} className="sprint-room-theme meet-room-shell" data-testid="meet-room-chrome">
      {progress.label && (
        <div className="meet-phase-progress-track" aria-hidden="true">
          <div className={`meet-phase-progress ${progressVisual.bar}`} style={{ width: `${progress.pct}%` }} />
        </div>
      )}
      <header className="meet-room-header">
        <div className="meet-room-header-start">
          <button
            type="button"
            onClick={onMinimize || onLeave}
            className="meet-back-button"
            data-testid="sprint-room-back-btn"
            aria-label="Back to Today"
            title={onMinimize ? "Keep the room running and return to Today" : "Leave the room"}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            <span className="meet-back-full">Back to Today</span>
            <span className="meet-back-short">Back</span>
          </button>
          {roomTitle && <span className="meet-room-title" title={roomTitle}>{roomTitle}</span>}
        </div>
        <div className="meet-room-phase">
          <span className={`meet-phase-chip ${progressVisual.chip}`} data-testid="sprint-room-phase">
            <span className={`meet-phase-dot ${progressVisual.dot}`} />
            {progressVisual.label}
          </span>
          {progress.label && <span className="meet-room-countdown" data-testid="sprint-room-countdown">{progress.label}</span>}
          <PersonalRoomTimer variant="compact" />
          {participants.length > 1 && work?.task?.title && <span className="meet-header-current-task">{work.task.title}</span>}
        </div>
        <div className="meet-header-actions">
        {invite("compact")}
        <button type="button" onClick={showPeople} className="meet-room-count" data-testid="sprint-room-count"
          aria-label={`People, ${participants.length} in the room`} title={`${participants.length} in the room`}>
          <Users size={15} aria-hidden="true" /> {participants.length}
        </button>
        </div>
      </header>
      {!soloOff && <div className="meet-current-work">{workControls}</div>}
      {work?.notice && <p className="meet-work-notice" role="status">{work.notice}</p>}

      <div className="meet-room-notices">
        {anyoneRecording && (
          <div className="meet-notice meet-notice-recording" role="status" data-testid="sprint-room-recording-banner">
            <span className="meet-notice-dot" />
            {recordingNotice.reporting
              ? "Recording for private reports. Authorized organization recipients can read the transcript for 90 days."
              : "Recording, this session is being captured for an emailed recap."}
          </div>
        )}
        {micHintVisible && (
          <div className="meet-notice" role="status" data-testid="sprint-room-mic-hint">
            Mics mute automatically during focus and open up on breaks, unmute anytime.
            <button type="button" className="meet-notice-close" onClick={dismissMicHint} aria-label="Dismiss microphone notice"><X size={16} /></button>
          </div>
        )}
        {phase === "break" && <div className="meet-notice meet-notice-break" role="status"><Coffee size={15} /> Recovery break. Stretch, rest your eyes, and come back sharper.</div>}
      </div>

      <main className={`meet-room-main ${railOpen ? "meet-room-panel-open" : ""}`}>
        <MeetStage activeSpeakers={activeSpeakers} viewMode={viewMode} memberOnlyRoom={memberOnlyRoom}
          onShowPeople={showPeople}
          soloFocus={soloOff ? <RoomSoloClockStage controls={workControls} invite={invite("hero")} /> : null}
          soloInviteControl={invite("hero")} />
        <RoomChatRosterRail
          open={railOpen}
          tab={railTab}
          setTab={setRailTab}
          onClose={() => setRailOpen(false)}
          meetLayout
          showWorkTab
          workLabel={sidebarMode === "roster" ? "Working on" : "Objectives"}
          workContent={
            <>
              <Stage1RoomRitual roomId={roomId} ritualToken={ritualToken} userId={userId} inline />
              <div className="meet-own-commitments" aria-label="Your open Commitments">
                {work?.candidates?.map((task) => <button type="button" key={task.id}
                  disabled={work.busy} onClick={() => work.select(task)}
                  aria-pressed={work.task?.id === task.id}
                  className="meet-menu-action" data-testid={`room-load-commitment-${task.id}`}>{task.title}</button>)}
              </div>
              {sidebarMode === "roster"
                ? <WorkingOnPanel roomTitle={roomTitle} onSelectOwnCommitment={work?.select} />
                : <ObjectivesSidebar sprintSlot={sprintSlot} />}
            </>
          }
        />
      </main>

      <footer className="meet-room-footer">
        <RoomToolbarSurface tone="dark" testId="sprint-room-control-bar">
          <button
            type="button"
            onClick={toggleMic}
            disabled={mediaReady === false}
            aria-pressed={micOn}
            aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
            data-testid="sprint-room-mic-btn"
            className={micOn ? activeClasses : quietClasses}
          >
            {micOn ? <Mic size={17} aria-hidden="true" /> : <MicOff size={17} aria-hidden="true" />}
            <span className="meet-desktop-control-label">{micOn ? "Mute" : "Unmute"}</span>
          </button>
          <button
            type="button"
            onClick={toggleCamera}
            disabled={mediaReady === false}
            aria-pressed={camOn}
            aria-label={camOn ? "Turn camera off" : "Turn camera on"}
            data-testid="sprint-room-camera-btn"
            className={camOn ? activeClasses : quietClasses}
          >
            {camOn ? <Camera size={17} aria-hidden="true" /> : <CameraOff size={17} aria-hidden="true" />}
            <span className="meet-desktop-control-label">Camera</span>
          </button>
          {canShare && (
            <button type="button" onClick={toggleScreenShare} aria-pressed={sharing} aria-label={sharing ? "Stop screen sharing" : "Share screen"} data-testid="sprint-room-screenshare-btn" className={sharing ? activeClasses : quietClasses}>
              <ScreenShare size={17} aria-hidden="true" /><span className="meet-desktop-control-label">{sharing ? "Stop share" : "Share screen"}</span>
            </button>
          )}
          {!canShare && (
            <button type="button" disabled aria-label="Screen sharing unavailable during focus" title="Screen sharing is unavailable during focus and warm-up." data-testid="sprint-room-screenshare-btn" className={`${quietClasses} meet-disabled`}>
              <ScreenShare size={17} aria-hidden="true" /><span className="meet-desktop-control-label">Share screen</span>
            </button>
          )}
          <div className="meet-more-wrap" ref={moreRef}>
            <button
              type="button"
              ref={moreTriggerRef}
              onClick={() => setMoreOpen((open) => !open)}
              aria-haspopup="true"
              aria-expanded={moreOpen}
              aria-label="More room controls"
              data-testid="sprint-room-more-btn"
              className={quietClasses}
            >
              <MoreHorizontal size={18} aria-hidden="true" /><span className="meet-desktop-control-label">More</span>
              {realtime?.unread > 0 && !(railOpen && railTab === "chat") && <span className="meet-unread" aria-label={`${realtime.unread} unread messages`}>{realtime.unread > 9 ? "9+" : realtime.unread}</span>}
            </button>
            {moreOpen && (
              <div className="meet-more-menu" data-testid="sprint-room-more-menu" aria-label="More room controls">
                <button type="button" ref={(node) => { panelTriggers.current.chat = node; }}
                  onClick={() => togglePanel("chat")} className="meet-menu-action" data-testid="sprint-room-chat-btn"
                  aria-pressed={railOpen && railTab === "chat"}><MessageSquare size={17} aria-hidden="true" />Chat</button>
                <button type="button" ref={(node) => { panelTriggers.current.people = node; }}
                  onClick={() => togglePanel("people")} className="meet-menu-action" data-testid="sprint-room-people-btn"
                  aria-pressed={railOpen && railTab === "people"}><Users size={17} aria-hidden="true" />People</button>
                <button type="button" className="meet-menu-action" onClick={() => setViewMode((mode) => mode === "grid" ? "speaker" : "grid")} aria-pressed={viewMode === "speaker"} data-testid="sprint-room-view-toggle">
                  {viewMode === "grid" ? <Square size={17} /> : <LayoutGrid size={17} />}
                  {viewMode === "grid" ? "Speaker view" : "Grid view"}
                </button>
                <button type="button" className="meet-menu-action" onClick={openCommitmentsEditor} data-testid="sprint-room-edit-commitments-btn"><ClipboardList size={17} /> Edit commitments</button>
                <button type="button" className="meet-menu-action" onClick={() => togglePanel("work")} data-testid="sprint-room-work-btn">
                  <ClipboardList size={17} /> {sidebarMode === "roster" ? "Working on" : "Objectives"}
                </button>
                <button type="button" className="meet-menu-action" onClick={toggleBreak} aria-pressed={onBreak} data-testid="sprint-room-more-break-btn"><Coffee size={17} />{onBreak ? "Clear break status" : "Mark a break"}</button>
                <button type="button" className="meet-menu-action" onClick={toggleHand} aria-pressed={handRaised} data-testid="sprint-room-hand-btn"><Hand size={17} />{handRaised ? "Lower hand" : "Raise hand"}</button>
                <ReactionControls buttonClass={meetMenuControl} />
                <RecordingControls buttonClass={meetMenuControl} />
                <DeviceSettingsPopover media={media} blur={blur} buttonClass={meetMenuControl} />
                {pip?.supported && (
                  <button type="button" className="meet-menu-action" onClick={() => pip.open()} data-testid="sprint-room-popout-btn">
                    <PictureInPicture2 size={17} /> Pop out
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onConfirmLeave}
            className={`meet-leave-button ${confirmLeave ? "meet-leave-confirm" : ""}`}
            data-testid="sprint-room-leave-btn"
            aria-label={confirmLeave ? "Confirm leave room" : "Leave room"}
          >
            {confirmLeave ? "End session?" : "Leave"}
          </button>
        </RoomToolbarSurface>
      </footer>
    </div>
  );
};

export default MeetRoomChrome;
