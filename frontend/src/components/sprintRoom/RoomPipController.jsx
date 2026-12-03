import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRoomContext } from "@livekit/components-react";
import { MiniRoomView } from "./MiniRoomView";
import { RoomPipContext } from "./roomPipContext";
import { toggleCommitmentDone, persistCommitmentDone } from "./roomShared";

/* ----------------------------- RoomPipController -----------------------------
 * Owns the OS-level Document Picture-in-Picture window for the coworking room.
 * Mounted INSIDE <LiveKitRoom><RoomRealtimeProvider> so MiniRoomView (portaled
 * into the PiP window) keeps LiveKit context, live <VideoTrack>, useParticipants
 * and commitment metadata all flow through createPortal.
 *
 * Two trigger paths (the Google-Meet mechanism):
 *  - Manual "Pop out" button -> open() (runs inside a real click = activation).
 *  - Auto: navigator.mediaSession.setActionHandler('enterpictureinpicture', ...)
 *    which Chrome/Edge fire WITH activation when the user switches tabs while
 *    media is playing. (requestWindow() cannot be called from 'visibilitychange'
 *    directly, that throws, so we never do that; the provider's visibilitychange
 *    handler only minimizes to the in-app dock as the universal fallback.)
 *
 * Graceful fallback: on browsers without the Document PiP API (Safari/Firefox)
 * open() is a no-op and the in-app draggable dock is used instead. */

const SUPPORTED = typeof window !== "undefined" && "documentPictureInPicture" in window;

// Copy the host page's CSS into the PiP document so Tailwind classes render.
const copyStyles = (pipWindow) => {
  try {
    Array.from(document.styleSheets).forEach((sheet) => {
      try {
        const css = Array.from(sheet.cssRules).map((r) => r.cssText).join("");
        const style = pipWindow.document.createElement("style");
        style.textContent = css;
        pipWindow.document.head.appendChild(style);
      } catch {
        // Cross-origin stylesheet, cssRules throws; clone the <link> instead.
        if (sheet.href) {
          const link = pipWindow.document.createElement("link");
          link.rel = "stylesheet";
          link.type = "text/css";
          link.href = sheet.href;
          if (sheet.media && sheet.media.mediaText) link.media = sheet.media.mediaText;
          pipWindow.document.head.appendChild(link);
        }
      }
    });
  } catch {
    /* best effort */
  }
};

// CRA / style-loader inject <style> nodes at runtime; mirror late additions too.
const observeStyles = (pipWindow) => {
  try {
    const obs = new MutationObserver((mutations) => {
      mutations.forEach((m) => {
        m.addedNodes.forEach((node) => {
          if (node.nodeName === "STYLE") {
            const style = pipWindow.document.createElement("style");
            style.textContent = node.textContent;
            pipWindow.document.head.appendChild(style);
          } else if (
            node.nodeName === "LINK" &&
            node.getAttribute &&
            node.getAttribute("rel") === "stylesheet"
          ) {
            const link = pipWindow.document.createElement("link");
            link.rel = "stylesheet";
            link.href = node.href;
            pipWindow.document.head.appendChild(link);
          }
        });
      });
    });
    obs.observe(document.head, { childList: true });
    return obs;
  } catch {
    return null;
  }
};

export const RoomPipController = ({
  roomProps,
  onMinimize, // setMinimized(true), hide fullscreen while the PiP is open
  onReturn,   // restore(), back to the fullscreen room
  onLeave,    // close(), end the session
  children,
}) => {
  const room = useRoomContext();
  const [pipWindow, setPipWindow] = useState(null);
  const [opening, setOpening] = useState(false);
  const openingRef = useRef(false);
  const obsRef = useRef(null);

  const isOpen = !!pipWindow;

  const close = useCallback(() => {
    const w =
      pipWindow ||
      (typeof window !== "undefined" &&
        window.documentPictureInPicture &&
        window.documentPictureInPicture.window);
    if (w) {
      try { w.close(); } catch { /* already gone */ }
    }
  }, [pipWindow]);

  const open = useCallback(async () => {
    if (!SUPPORTED || openingRef.current) return false;
    const existing = window.documentPictureInPicture && window.documentPictureInPicture.window;
    if (existing) { setPipWindow(existing); return true; }
    openingRef.current = true;
    setOpening(true);
    // Hide the fullscreen room immediately. If the request fails the dock shows.
    if (onMinimize) onMinimize();
    try {
      const w = await window.documentPictureInPicture.requestWindow({ width: 340, height: 470 });
      try {
        w.document.body.style.margin = "0";
      } catch { /* noop */ }
      copyStyles(w);
      obsRef.current = observeStyles(w);
      const onPageHide = () => {
        try { obsRef.current && obsRef.current.disconnect(); } catch { /* noop */ }
        obsRef.current = null;
        setPipWindow(null);
        // Closed via the window chrome -> keep the room MINIMIZED (dock). Only an
        // explicit "Back to room" (handleReturn) restores the fullscreen view.
      };
      w.addEventListener("pagehide", onPageHide);
      setPipWindow(w);
      return true;
    } catch {
      return false; // denied / unsupported -> fall back to the dock
    } finally {
      openingRef.current = false;
      setOpening(false);
    }
  }, [onMinimize]);

  const handleReturn = useCallback(() => {
    close();
    if (onReturn) onReturn();
  }, [close, onReturn]);

  const toggleMic = useCallback(() => {
    const lp = room && room.localParticipant;
    if (!lp) return;
    lp.setMicrophoneEnabled(!lp.isMicrophoneEnabled).catch(() => {});
  }, [room]);

  const toggleCommitment = useCallback(async (text) => {
    const lp = room && room.localParticipant;
    if (!lp) return;
    const nowDone = await toggleCommitmentDone(lp, text);
    if (nowDone) persistCommitmentDone(text);
  }, [room]);

  // React synthetic events don't cross into the PiP document, so wire the PiP's
  // controls via a single delegated native click listener keyed on data-pip-action.
  const handlersRef = useRef({});
  handlersRef.current = { handleReturn, onLeave, toggleMic, toggleCommitment };
  useEffect(() => {
    if (!pipWindow) return undefined;
    const onClick = (e) => {
      const el = e.target && e.target.closest && e.target.closest("[data-pip-action]");
      if (!el) return;
      const action = el.getAttribute("data-pip-action");
      const h = handlersRef.current;
      if (action === "return") h.handleReturn();
      else if (action === "leave") { if (h.onLeave) h.onLeave(); }
      else if (action === "mic") h.toggleMic();
      else if (action === "toggle-commitment") h.toggleCommitment(el.getAttribute("data-pip-commitment"));
    };
    pipWindow.document.body.addEventListener("click", onClick);
    return () => {
      try { pipWindow.document.body.removeEventListener("click", onClick); } catch { /* noop */ }
    };
  }, [pipWindow]);

  // Media Session auto-PiP (Chrome/Edge). The handler is registered for the whole
  // live session; the browser only fires it on tab-switch when the user's mic or
  // camera is actively capturing (the video-conferencing carve-out). To make that
  // fire RELIABLY we give Chrome a well-formed, active media session: a labeled
  // MediaMetadata + a "playing" state alongside the enter-PiP handler. Chrome
  // skips the enter-PiP action for "empty" sessions, so this hardening matters
  // whenever the user does have mic/camera on. (We deliberately do NOT register
  // no-op play/pause handlers, that would advertise dead transport controls and
  // hijack the OS media keys.) requestWindow() still cannot be called from
  // 'visibilitychange' directly (no transient activation), only via this handler
  // or the manual Pop out button.
  useEffect(() => {
    if (!SUPPORTED || typeof navigator === "undefined" || !navigator.mediaSession) return undefined;
    const ms = navigator.mediaSession;
    let registered = false;
    try {
      ms.setActionHandler("enterpictureinpicture", () => { open(); });
      registered = true;
    } catch { /* action type unsupported on this browser */ }
    try {
      if (typeof window !== "undefined" && window.MediaMetadata) {
        ms.metadata = new window.MediaMetadata({
          title: "UpSprint.io coworking room",
          artist: "Sprint in progress",
        });
      }
    } catch { /* noop */ }
    try { ms.playbackState = "playing"; } catch { /* noop */ }
    return () => {
      if (registered) {
        try { ms.setActionHandler("enterpictureinpicture", null); } catch { /* noop */ }
      }
      try { ms.metadata = null; } catch { /* noop */ }
      try { ms.playbackState = "none"; } catch { /* noop */ }
    };
  }, [open]);

  // Tear down the PiP window if the room unmounts (leave / disconnect).
  useEffect(() => () => {
    const w =
      typeof window !== "undefined" &&
      window.documentPictureInPicture &&
      window.documentPictureInPicture.window;
    if (w) { try { w.close(); } catch { /* noop */ } }
  }, []);

  const ctx = useMemo(
    () => ({ supported: SUPPORTED, isOpen, open, close }),
    [isOpen, open, close],
  );

  return (
    <RoomPipContext.Provider value={ctx}>
      {(isOpen || opening) ? null : children}
      {isOpen &&
        createPortal(
          <MiniRoomView
            {...roomProps}
            mode="pip"
            onReturn={handleReturn}
            onLeave={onLeave}
          />,
          pipWindow.document.body,
        )}
    </RoomPipContext.Provider>
  );
};

export default RoomPipController;
