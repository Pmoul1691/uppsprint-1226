import React, { useEffect, useState } from "react";
import { LiveKitRoom, RoomAudioRenderer } from "@livekit/components-react";
import "@livekit/components-styles";
import { Rocket, Loader2 } from "lucide-react";
import { RoomChrome } from "./sprintRoom/RoomChrome";
import { RoomControlsProvider } from "./sprintRoom/RoomControlsProvider";
import { RoomRealtimeProvider } from "./sprintRoom/RoomRealtimeProvider";
import { RoomPipController } from "./sprintRoom/RoomPipController";
import { roomThemeProps } from "./sprintRoom/roomTheme";
import AccessibleDialog from "./a11y/AccessibleDialog";
import analytics from "@/utils/analytics";

/**
 * SprintRoomModal, virtual coworking surface for a single sprint.
 *
 * Behavior:
 *  - User picks "On camera" or "Audio + avatar" at join time.
 *  - During the FOCUS phase the mic starts MUTED by default, but every member
 *    keeps full autonomy: tap the mic button to self-unmute at any time. We no
 *    longer hard-lock the microphone source.
 *  - At the bell the room enters the recovery BREAK phase and mics auto-unmute.
 *  - Anyone can flag themselves "On a break" so their tile shows a break status.
 *  - At the end of the break, the room auto-closes for the user.
 *  - Host-initiated recap recordings are announced in the room.
 *
 * NOTE: The room interior (RoomChrome) and its sub-components (ParticipantGrid,
 * WorkingOnPanel, ObjectivesSidebar, ScreenSharePresenter, shared hooks) now
 * live under ./sprintRoom/. This file keeps the modal shell + the pre-entry
 * ChooseStep + ErrorStep, which are also consumed by SprintRoomContext.
 */
const SprintRoomModal = ({ isOpen, onClose, sprintSlot, isDarkMode }) => {
  const [step, setStep] = useState("choose"); // 'choose' | 'live' | 'error'
  const [media, setMedia] = useState("video"); // 'video' | 'audio'
  const [token, setToken] = useState(null);
  const [serverUrl, setServerUrl] = useState(null);
  const [roomName, setRoomName] = useState(null);
  const [phase, setPhase] = useState("pre");
  const [focusEndsAt, setFocusEndsAt] = useState(null);
  const [breakEndsAt, setBreakEndsAt] = useState(null);
  const [error, setError] = useState(null);

  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const auth = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;

  useEffect(() => {
    // Reset state every time the modal opens.
    if (isOpen) {
      setStep("choose");
      setMedia("video");
      setToken(null);
      setServerUrl(null);
      setRoomName(null);
      setError(null);
    }
  }, [isOpen]);

  const handleEnter = async () => {
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/sprint-rooms/join`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify({ sprint_slot: sprintSlot }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.detail || "Could not open the room.");
        setStep("error");
        return;
      }
      const j = await res.json();
      setToken(j.token);
      setServerUrl(j.server_url);
      setRoomName(j.room_name);
      setPhase(j.phase);
      setFocusEndsAt(j.focus_ends_at);
      setBreakEndsAt(j.break_ends_at);
      analytics.roomJoined({ room_name: j.room_name, room_type: 'sprint' });
      analytics.activated({ method: 'room_joined' });
      setStep("live");
    } catch (e) {
      setError("Network error opening the room.");
      setStep("error");
    }
  };

  // Tick clock so we can transition focus → break locally if the user is
  // already inside the room when the bell hits.
  useEffect(() => {
    if (step !== "live") return undefined;
    const id = setInterval(() => {
      const now = new Date();
      if (focusEndsAt && phase === "focus" && now >= new Date(focusEndsAt)) setPhase("break");
      if (breakEndsAt && phase === "break" && now >= new Date(breakEndsAt)) setPhase("closed");
    }, 5000);
    return () => clearInterval(id);
  }, [step, phase, focusEndsAt, breakEndsAt]);

  if (!isOpen) return null;

  if (step === "live") {
    return (
      <div {...roomThemeProps()} className="sprint-room-theme fixed inset-0 z-[100] bg-[var(--canvas)]" data-testid="sprint-room-modal">
        <div className="relative w-full h-full bg-[var(--canvas)] overflow-hidden">
          {token && serverUrl && (
            <LiveKitRoom
              token={token}
              serverUrl={serverUrl}
              connect={true}
              audio={phase === "break"}
              video={media === "video"}
              data-lk-theme={isDarkMode ? "default" : "default"}
              onDisconnected={onClose}
            >
              <RoomAudioRenderer />
              {/* RoomChrome consumes useRoomControls(), so this legacy path needs
                  the provider too, otherwise it hard-crashes if ever opened. */}
              <RoomControlsProvider phase={phase} media={media} roomId={roomName}>
                <RoomRealtimeProvider roomName={roomName} roomLabel={`Sprint ${sprintSlot || 1}`}>
                  <RoomPipController
                    roomProps={{ phase, sprintSlot, roomKind: "sprint", focusEndsAt, breakEndsAt }}
                    onLeave={onClose}
                  >
                    <RoomChrome
                      isDarkMode={isDarkMode}
                      phase={phase}
                      media={media}
                      roomName={roomName}
                      roomId={roomName}
                      sprintSlot={sprintSlot}
                      focusEndsAt={focusEndsAt}
                      breakEndsAt={breakEndsAt}
                      onLeave={onClose}
                    />
                  </RoomPipController>
                </RoomRealtimeProvider>
              </RoomControlsProvider>
            </LiveKitRoom>
          )}
        </div>
      </div>
    );
  }

  return (
    <AccessibleDialog
      open
      onOpenChange={(next) => { if (!next) onClose(); }}
      title={step === "choose" ? "Set up your Sprint room" : "Room connection issue"}
      description={step === "choose" ? "Choose how you want to appear before entering the room." : error}
      overlayClassName="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm"
      className="relative mx-4 w-full max-w-5xl overflow-hidden rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] shadow-lg"
      overlayTestId="sprint-room-modal"
      dismissOnOutside={false}
    >
      {step === "choose" && (
        <ChooseStep
          isDarkMode={isDarkMode}
          sprintSlot={sprintSlot}
          media={media}
          setMedia={setMedia}
          onEnter={handleEnter}
          onCancel={onClose}
        />
      )}
      {step === "error" && (
        <ErrorStep isDarkMode={isDarkMode} message={error} onClose={onClose} onRetry={() => setStep("choose")} />
      )}
    </AccessibleDialog>
  );
};

/* ---------------------------- Choose step ---------------------------- */
/* Shown before entering ANY room. Captures media choice + up to 3 commitments
 * the person will execute on (surfaced to the whole room). Generic so it serves
 * both scheduled Sprint Rooms and the always-on Live Rooms. */
const ChooseStep = ({
  isDarkMode, sprintSlot, eyebrow, title, subtitle, media, setMedia, logoUrl,
  commitments, setCommitments, onEnter, onCancel,
}) => {
  const options = [
    { key: "video", title: "On camera", sub: "See faces. Most people work better here." },
    { key: "audio", title: "Audio + avatar", sub: "Your photo on screen. Lighter on bandwidth." },
  ];
  const eyebrowText = eyebrow || (sprintSlot ? `Joining Sprint ${sprintSlot}` : "Joining the room");
  const headline = title || "How will you show up?";
  const sub = subtitle || "Mics start muted when you join. Unmute yourself any time. Pick how you want to appear.";
  const commits = commitments || ["", "", ""];
  const setCommit = (i, v) => {
    if (!setCommitments) return;
    const next = [...commits];
    next[i] = v;
    setCommitments(next);
  };
  return (
    <div className="max-h-[90vh] overflow-auto bg-[var(--surface)] p-8 sm:p-16">
      {logoUrl && (logoUrl.includes("fulton-grace")
        ? <img src={logoUrl} alt="Fulton Grace Focus" width="318" height="376" className="mb-6 h-20 w-auto" />
        : <img src={logoUrl} alt="Sober Founders logo" width="768" height="256" className="mb-6 h-auto w-full max-w-sm rounded-lg" />)}
      <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--app-action)] mb-6">
        {eyebrowText}
      </p>
      <h2
        className="mb-4 font-heading text-[clamp(1.875rem,4vw,2.75rem)] leading-tight text-[var(--ink)]"
      >
        {headline}
      </h2>
      <p className="mb-10 max-w-xl font-sans text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
        {sub}
      </p>

      {setCommitments && (
        <div className="mb-10 max-w-2xl" data-testid="room-commitments">
          <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--app-action)] mb-1">
            What will you execute on?
          </p>
          <p className="mb-4 font-sans text-sm text-[var(--text-secondary)]">
            Add up to three. Everyone in the room will see them, so you hold each other to the work.
          </p>
          <div className="space-y-2.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--app-action-dim)] text-[var(--app-action)] text-[11px] font-bold tabular-nums">
                  {i + 1}
                </span>
                <input
                  value={commits[i] || ""}
                  onChange={(e) => setCommit(i, e.target.value)}
                  placeholder={i === 0 ? "e.g. Finish the Q3 report" : "Add another (optional)"}
                  maxLength={140}
                  data-testid={`room-commitment-${i + 1}`}
                  className="flex-1 rounded-xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-2.5 font-sans text-sm text-[var(--ink)] outline-none focus:border-[var(--app-action)] focus:ring-2 focus:ring-app-action/15"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--app-action)] mb-3">
        How do you want to appear?
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-10 max-w-2xl">
        {options.map((opt) => {
          const active = media === opt.key;
          return (
            <button
              key={opt.key}
              onClick={() => setMedia(opt.key)}
              data-testid={`sprint-room-media-${opt.key}`}
              className={`text-left p-6 rounded-2xl border transition-colors ${
                active ? "border-[var(--app-action)] bg-[var(--section-tint)]" : "border-[var(--border-light)] bg-[var(--surface)] hover:bg-[var(--section-tint)]"
              }`}
            >
              <h3
                className="mb-2 font-heading text-xl text-[var(--ink)]"
              >
                {opt.title}
              </h3>
              <p className="font-sans text-sm leading-relaxed text-[var(--text-secondary)]">{opt.sub}</p>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={onEnter}
          className="inline-flex items-center rounded-full bg-app-action px-7 py-3.5 font-sans text-sm font-semibold tracking-wide text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover"
          data-testid="sprint-room-enter-btn"
        >
          {sprintSlot ? "Join the Sprint" : "Join the Room"}
        </button>
        <button
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-sans text-sm font-medium text-[var(--app-action)] transition-colors hover:bg-[var(--section-tint)] hover:text-[var(--ink)]"
          data-testid="sprint-room-cancel-btn"
        >
          Cancel
        </button>
      </div>

      <p className="mt-10 font-sans text-xs italic text-[var(--text-light)]">
        Any recap recording is announced in the room.
      </p>
    </div>
  );
};

/* ---------------------------- Error step ---------------------------- */
const ErrorStep = ({ isDarkMode, message, onClose, onRetry, onStartInstant, instantBusy }) => {
  const closed = Boolean(onStartInstant);
  return (
    <div className="bg-[var(--surface)] p-8 sm:p-16" data-testid="sprint-room-error">
      <p className="mb-4 font-sans text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--status-error)]">
        {closed ? "This room is closed right now" : "Could not open the room"}
      </p>
      <h3
        className="mb-3 font-heading text-[clamp(1.5rem,3vw,2rem)] leading-tight text-[var(--ink)]"
      >
         {closed ? "Scheduled Sprints run on a schedule." : "Something went wrong."}
      </h3>
      <p className="mb-8 max-w-xl font-sans text-base leading-relaxed text-[var(--text-secondary)]">
        {closed
           ? "Scheduled Sprints open from 8:00 AM to 4:00 PM in your timezone. You can start an always-on Live Room right now instead. It works any time, and anyone with the link can join."
          : message}
      </p>
      <div className="flex items-center gap-3">
        {closed ? (
          <button
            onClick={onStartInstant}
            disabled={instantBusy}
            data-testid="sprint-room-start-instant"
            className="inline-flex items-center gap-2 rounded-full bg-[var(--app-action)] text-[var(--app-on-action)] px-6 py-3 font-sans text-sm font-semibold tracking-wide hover:bg-[var(--app-action-hover)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            {instantBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
             {instantBusy ? "Starting\u2026" : "Start a Live Room now"}
          </button>
        ) : (
          <button
            onClick={onRetry}
            className="inline-flex items-center rounded-full bg-app-action px-6 py-3 font-sans text-sm font-semibold tracking-wide text-[var(--app-on-action)] transition-colors hover:bg-app-action-hover"
          >
            Try again
          </button>
        )}
        <button
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-sans text-sm font-medium text-[var(--app-action)] transition-colors hover:bg-[var(--section-tint)] hover:text-[var(--ink)]"
        >
          Close
        </button>
      </div>
    </div>
  );
};

export default SprintRoomModal;
export { RoomChrome, ChooseStep, ErrorStep };
