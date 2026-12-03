import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from "react";
import PopupCloseButton from '../components/PopupCloseButton';
import AccessibleDialog from '../components/a11y/AccessibleDialog';
import { useSprintRoomChimes } from "../lib/useSprintRoomChimes";
import { unlockSprintAudio } from "../lib/sprintChimes";
import {
  LiveKitRoom,
  RoomAudioRenderer,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { toast } from '@/lib/toast';
import { useRoomTaskSelection } from '@/context/RoomTaskSelectionContext';
import { liveRoomInvitePath } from '@/lib/roomInvite';
import RoomTaskMetadataSync from '@/components/sprintRoom/meet/RoomTaskMetadataSync';

import { RoomChrome, ChooseStep, ErrorStep } from "../components/SprintRoomModal";
import { RoomRealtimeProvider } from "../components/sprintRoom/RoomRealtimeProvider";
import { RoomPipController } from "../components/sprintRoom/RoomPipController";
import { MiniRoomView } from "../components/sprintRoom/MiniRoomView";
import { RoomControlsProvider } from "../components/sprintRoom/RoomControlsProvider";
import { FocusRoomLayer, TodayRoomDock } from "../components/sprintRoom/FocusRoomLayer";
import { computeRollingPhase } from "../lib/rollingCycle";
import { dockBottomOffsetStyle } from "../lib/dockStack";
import { phaseVisuals, usePhaseProgress } from "../components/sprintRoom/roomStyles";
import { Maximize2, LogOut, GripVertical } from "lucide-react";
import { roomThemeProps, roomThemeStyle, roomToastOptions } from "../components/sprintRoom/roomTheme";

/**
 * SprintRoomContext, global owner of an active Sprint Room session.
 *
 * Why this exists:
 *  - The user wants the room to KEEP RUNNING when they hit "Back to Focus".
 *  - Previously the LiveKitRoom was mounted inside SprintRoomModal which
 *    itself lived inside FocusPage. Switching tabs unmounted the LiveKit
 *    connection. Lifting the mount to App.js root via this provider lets
 *    the room survive every route change.
 *
 * State machine:
 *   inactive, no room mounted
 *   choose, picking video/audio, no LiveKit connection yet
 *   live + visible, fullscreen Sprint Room
 *   live + minimized, dock pill in bottom-right, LiveKit still connected
 *   error, error step in modal
 */

const SprintRoomContext = createContext(null);

export const useSprintRoom = () => {
  const ctx = useContext(SprintRoomContext);
  if (!ctx) throw new Error("useSprintRoom must be used inside <SprintRoomProvider>");
  return ctx;
};

const API_URL = process.env.REACT_APP_BACKEND_URL;

export const SprintRoomProvider = ({ children, isDarkMode, userId = '' }) => {
  const navigate = useNavigate();
  const roomPreview = useRoomTaskSelection();

  const [step, setStep] = useState("inactive"); // 'inactive' | 'choose' | 'live' | 'error'
  const [minimized, setMinimized] = useState(false);
  // Tri-state presentation while live: embedded FocusRoomLayer (default) ⇄
  // expanded fullscreen RoomChrome "stage" (stageOpen) ⇄ minimized dock. The
  // stage is an EXPANSION of the embedded layer, so collapsing it returns to
  // embedded, never to the dock.
  const [stageOpen, setStageOpen] = useState(false);
  const [stageAction, setStageAction] = useState(null);
  const [sprintSlot, setSprintSlot] = useState(null);
  const [media, setMedia] = useState("video");
  const [token, setToken] = useState(null);
  const [serverUrl, setServerUrl] = useState(null);
  const [roomName, setRoomName] = useState(null);
  const [phase, setPhase] = useState("pre");
  const [focusEndsAt, setFocusEndsAt] = useState(null);
  const [breakEndsAt, setBreakEndsAt] = useState(null);
  const [error, setError] = useState(null);
  // When a scheduled sprint room is closed (409), offer a one-tap instant room.
  const [canStartInstant, setCanStartInstant] = useState(false);
  const [instantBusy, setInstantBusy] = useState(false);

  // Room kind: 'sprint' (scheduled, slot-based) | 'live' (always-on lounge).
  const [roomKind, setRoomKind] = useState("sprint");
  // The scheduled-room id (the identifier the `POST /api/rooms/{id}/end` and
  // `/leave` endpoints key on). SprintRoomContext's rooms are live-catalogue /
  // sprint-slot rooms which do NOT carry a scheduled room id, so this stays null
  // for them, the dock hides "End room for everyone" unless a real id is set.
  // Kept here (default null) so future wiring (e.g. RoomJoinPage) can populate it
  // without another refactor. We never fake an end call when it's null.
  const [scheduledRoomId, setScheduledRoomId] = useState(null);

  // ── External scheduled-room session (the /join/:roomId deep-link path) ──────
  // RoomJoinPage mounts its OWN LiveKit tree (it stays fullscreen by design, see
  // .agents/memory/cowork-roomchrome-render-paths.md), so we do NOT lift that
  // connection up here. Instead RoomJoinPage REGISTERS the session's metadata so
  // this provider can render the persistent dock when the member navigates away
  // from /join (or hits Minimize). The dock is info-only in this mode, room
  // name + phase timer + Expand (navigates back to the /join URL, where LiveKit
  // reconnects) + X (End/Leave confirm hitting the real endpoints). No fake video
  // tiles: there is no LiveKit connection to draw from once /join unmounts.
  //   externalSession: null | { roomId, roomName, url, phase, focusEndsAt,
  //                             breakEndsAt, isOwner, minimized }
  const [externalSession, setExternalSession] = useState(null);
  useSprintRoomChimes(!!externalSession,
    externalSession?.focusEndsAt || focusEndsAt, externalSession?.breakEndsAt || breakEndsAt);
  // Ref mirror so route-change/unmount handlers read the latest without stale
  // closures and without re-subscribing effects.
  const externalRef = useRef(null);
  useEffect(() => { externalRef.current = externalSession; }, [externalSession]);

  const [liveKey, setLiveKey] = useState(null);
  const [liveMode, setLiveMode] = useState(null); // 'freeform' | 'rhythm'
  const [roomTitle, setRoomTitle] = useState(null);
  const [commitments, setCommitments] = useState(["", "", ""]);

  // One-screen Today: a Room joined from Today stays docked on Today (a strip
  // on desktop, a bar above the bottom nav on phones). Today renders a slot
  // element and the live room portals its dock into it. Leaving is one click
  // with a short Undo. Every other entry point keeps todayDock false.
  const [todayDock, setTodayDock] = useState(false);
  const [dockSlot, setDockSlot] = useState(null);
  const [leftNotice, setLeftNotice] = useState(null); // { cfg }
  const liveCfgRef = useRef(null);
  const leftTimerRef = useRef(null);
  useEffect(() => () => { if (leftTimerRef.current) clearTimeout(leftTimerRef.current); }, []);

  // Sprint Plans bridge: today's plan objective, if any, occupies the top
  // commitment slot. Kept in refs (not state) so close()/handleEnter read live
  // values without re-creating their callbacks. `room_session_id` is stamped on
  // entry so the write-back can attribute completion to this room session.
  const planObjectiveRef = useRef(null);   // { plan_id, objective_id, text, room_session_id? }
  const objectiveStartedRef = useRef(false); // true once we've entered a room with it committed
  // Mirror `step` into a ref so the async instant-fallback can detect if the
  // user dismissed the modal mid-request and skip the (now unwanted) redirect.
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; }, [step]);

  const writeBackObjective = useCallback(async (status) => {
    const po = planObjectiveRef.current;
    if (!po) return;
    try {
      const auth = localStorage.getItem("ultradia-token");
      const res = await fetch(`${API_URL}/api/sprint-plans/${po.plan_id}/objectives/${po.objective_id}/status`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status, room_session_id: po.room_session_id || null }),
      });
      if (res.ok) {
        toast.success(status === "done" ? "Commitment marked complete" : "Commitment skipped", {
             description: status === "done"
            ? "Nice work, Progress saved to your Commitments."
            : "Saved, it'll show as skipped in your Commitments.",
        });
      } else {
        toast.error("Couldn't save to your Commitments", {
          description: "Open Commitments to set today's Commitment manually.",
        });
      }
    } catch {
      toast.error("Couldn't save to your Commitments", {
        description: "Open Commitments to set today's Commitment manually.",
      });
    }
    planObjectiveRef.current = null;
    objectiveStartedRef.current = false;
  }, []);

  // Pre-fill the commitments popup. Today's Sprint Plan objective (if pending)
  // takes the top slot; the remaining slots fall back to the user's existing
  // Focus commitments (tagged to the slot when relevant), so first-timers
  // aren't staring at a blank form. Fully editable.
  const prefillCommitments = useCallback(async (slot) => {
    setCommitments(["", "", ""]);
    planObjectiveRef.current = null;
    objectiveStartedRef.current = false;
    const titles = [];
    try {
      try {
        const rawIntent = localStorage.getItem("upsprint-room-commitment-intent");
        if (rawIntent) {
          const intent = JSON.parse(rawIntent);
          if (intent?.title && Date.now() - Number(intent.ts || 0) < 10 * 60 * 1000) {
            titles.push(String(intent.title).trim().slice(0, 140));
          }
          localStorage.removeItem("upsprint-room-commitment-intent");
        }
      } catch {
        try { localStorage.removeItem("upsprint-room-commitment-intent"); } catch { /* noop */ }
      }
      const auth = localStorage.getItem("ultradia-token");
      if (!auth) return;

      // Sprint Plans is feature-gated (404 when off), treat as optional.
      try {
        const tr = await fetch(`${API_URL}/api/sprint-plans/today`, { headers: { Authorization: `Bearer ${auth}` } });
        if (tr.ok) {
          const td = await tr.json();
          const obj = td && td.objective;
          if (obj && obj.status === "pending" && obj.objective) {
            planObjectiveRef.current = { plan_id: td.plan_id, objective_id: obj.objective_id, text: obj.objective };
            titles.push(obj.objective);
          }
        }
      } catch { /* sprint plans off or unreachable */ }

      const r = await fetch(`${API_URL}/api/commitments`, { headers: { Authorization: `Bearer ${auth}` } });
      if (r.ok) {
        const data = await r.json();
        const items = Array.isArray(data) ? data : (data.commitments || []);
        let pool = items.filter((c) => !c.completed);
        if (slot) {
          const tagged = pool.filter((c) => (c.sprintSlot || c.sprint_slot) === slot);
          if (tagged.length) pool = tagged;
        }
        for (const c of pool) {
          const t = c.title || c.task || "";
          if (t && !titles.includes(t)) titles.push(t);
          if (titles.length >= 3) break;
        }
      }
    } catch { /* leave blank */ }
    const filled = [titles[0] || "", titles[1] || "", titles[2] || ""];
    setCommitments(filled);
    return filled;
  }, []);

  const openRoom = useCallback((slot) => {
    unlockSprintAudio();
    setRoomKind("sprint");
    setScheduledRoomId(null);
    setSprintSlot(slot);
    setLiveKey(null);
    setLiveMode(null);
    setRoomTitle(null);
    setMedia("video");
    setToken(null);
    setServerUrl(null);
    setRoomName(null);
    setError(null);
    setCanStartInstant(false);
    setMinimized(false);
    setStageOpen(false);
    prefillCommitments(slot);
    setStep("choose");
  }, [prefillCommitments]);

  // Set by handleEnter below; lets openLiveRoom enter straight away.
  const enterRef = useRef(null);

  const openLiveRoom = useCallback((roomCfg, options = {}) => {
    unlockSprintAudio();
    liveCfgRef.current = { key: roomCfg.key, name: roomCfg.name, mode: roomCfg.mode };
    setTodayDock(options.dock === "today");
    if (options.dock === "today") {
      if (leftTimerRef.current) clearTimeout(leftTimerRef.current);
      setLeftNotice(null);
    }
    setRoomKind("live");
    setScheduledRoomId(null);
    setLiveKey(roomCfg.key);
    setLiveMode(roomCfg.mode);
    setRoomTitle(roomCfg.name);
    setSprintSlot(null);
    // Live Rooms always open with the camera OFF (and the mic muted, see
    // RoomControlsProvider). Members can pick "On camera" here or turn the
    // camera on from the toolbar once inside.
    setMedia("audio");
    setToken(null);
    setServerUrl(null);
    setRoomName(null);
    setError(null);
    setCanStartInstant(false);
    setMinimized(false);
    setStageOpen(false);
    // 2-click rule: the Rooms-tab Join button enters directly with the
    // defaults (camera off, mic muted, open Commitments prefilled). Error
    // still shows the modal with Retry. Auto-opened entries keep the intro.
    if (options.enterNow) {
      setStep("entering");
      stepRef.current = "entering";
      Promise.resolve(prefillCommitments(null)).then((filled) => {
        if (stepRef.current !== "entering") return;
        enterRef.current?.({ roomKind: "live", liveKey: roomCfg.key, media: "audio", commitments: filled || ["", "", ""] });
      });
      return;
    }
    prefillCommitments(null);
    setStep("choose");
  }, [prefillCommitments]);

  const close = useCallback(() => {
    const po = planObjectiveRef.current;
    const started = objectiveStartedRef.current;
    setTodayDock(false);
    setStep("inactive");
    setMinimized(false);
    setStageOpen(false);
    setToken(null);
    setServerUrl(null);
    setRoomName(null);
    setSprintSlot(null);
    setScheduledRoomId(null);
    // Only prompt the write-back when we actually entered a room with today's
    // plan objective committed (not on cancel/error/plain live-room exits).
    if (started && po) {
      objectiveStartedRef.current = false; // guard against a double prompt
      toast("How did your Commitment go?", {
        ...roomToastOptions(),
        description: po.text,
        duration: 15000,
        action: { label: "Done ✓", onClick: () => writeBackObjective("done") },
        cancel: { label: "Skipped", onClick: () => writeBackObjective("skipped") },
      });
    }
  }, [writeBackObjective]);

  // Leave the room best-effort, then tear down locally. The /leave call is fire-
  // and-forget: whether or not the backend acknowledges, the user is walking out,
  // so we always close() afterward. Only fires a real request when we have the
  // scheduled room id (the endpoint's key); otherwise it's a pure local close.
  const leaveRoom = useCallback(async () => {
    const rid = scheduledRoomId;
    if (rid) {
      try {
        const auth = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
        await fetch(`${API_URL}/api/rooms/${rid}/leave`, {
          method: "POST",
          headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
        });
      } catch { /* best-effort, leaving regardless */ }
    }
    close();
  }, [scheduledRoomId, close]);

  // One-click leave from the Today dock, with five seconds to undo.
  const leaveTodayDock = useCallback(() => {
    const cfg = liveCfgRef.current;
    close();
    if (!cfg) return;
    setLeftNotice({ cfg });
    if (leftTimerRef.current) clearTimeout(leftTimerRef.current);
    leftTimerRef.current = setTimeout(() => setLeftNotice(null), 5000);
  }, [close]);
  const enterNowRef = useRef(null);
  const undoLeave = useCallback(() => {
    const cfg = leftNotice?.cfg;
    if (leftTimerRef.current) clearTimeout(leftTimerRef.current);
    setLeftNotice(null);
    if (cfg) enterNowRef.current?.(cfg, { enterNow: true, dock: "today" });
  }, [leftNotice]);

  // End the room for everyone. Only meaningful for scheduled rooms where we hold
  // a real room id, we NEVER fabricate an end call. On any failure (403 non-
  // owner, network, etc.) we surface a toast and fall back to just leaving, so
  // the user is never trapped in a room they tried to close.
  const endRoom = useCallback(async () => {
    const rid = scheduledRoomId;
    if (!rid) {
      // No scheduled id known: honest fallback is a plain local close.
      close();
      return;
    }
    try {
      const auth = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
      const res = await fetch(`${API_URL}/api/rooms/${rid}/end`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
      });
      if (!res.ok) {
         toast.error("Couldn't end the shared room", {
          description: "You may not be the host. Leaving instead, it stays open for the others.",
        });
        await leaveRoom();
        return;
      }
      close();
    } catch {
       toast.error("Couldn't end the shared room", {
        description: "Network hiccup. Leaving instead, it stays open for the others.",
      });
      await leaveRoom();
    }
  }, [scheduledRoomId, close, leaveRoom]);

  // ── External /join session lifecycle ───────────────────────────────────────
  // Register (or refresh) a scheduled-room session that lives in RoomJoinPage's
  // own LiveKit tree. We mirror the room id into scheduledRoomId so any existing
  // consumer (and the dock's End/Leave wiring) keys on the same value.
  const registerExternalRoom = useCallback((cfg) => {
    if (!cfg || !cfg.roomId) return;
    setExternalSession((prev) => ({
      minimized: false,
      ...(prev && prev.roomId === cfg.roomId ? prev : {}),
      ...cfg,
    }));
    setScheduledRoomId(cfg.roomId);
  }, []);

  // Patch the live session (phase/timer refresh, or flip minimized). No-op if no
  // session or the id no longer matches (a stale patch after leave/end).
  const updateExternalRoom = useCallback((patch) => {
    setExternalSession((prev) => {
      if (!prev) return prev;
      if (patch && patch.roomId && patch.roomId !== prev.roomId) return prev;
      return { ...prev, ...patch };
    });
  }, []);

  // Show the dock for the current external session (member navigated away / hit
  // Minimize). Pure local flag flip, the LiveKit tree in /join is untouched.
  const minimizeExternalRoom = useCallback(() => {
    setExternalSession((prev) => (prev ? { ...prev, minimized: true } : prev));
  }, []);

  // Fully tear down the external session locally (used after leave/end, and as
  // the cleanup when RoomJoinPage confirms an actual exit, NOT on minimize).
  const clearExternalRoom = useCallback(() => {
    setExternalSession(null);
    setScheduledRoomId(null);
  }, []);

  // Dock "Leave, keep it open" for an external session: best-effort /leave, then
  // drop the dock. Others stay in; the member can rejoin via the /join link.
  const leaveExternalRoom = useCallback(async () => {
    const s = externalRef.current;
    if (s && s.roomId) {
      try {
        const auth = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
        await fetch(`${API_URL}/api/rooms/${s.roomId}/leave`, {
          method: "POST",
          headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
        });
      } catch { /* best-effort, leaving regardless */ }
    }
    clearExternalRoom();
  }, [clearExternalRoom]);

  // Dock "End room for everyone" for an external session: owner-only endpoint.
  // On failure (403 non-owner, network) toast + fall back to a plain leave so the
  // member is never trapped. The sprint survives solo per the backend contract.
  const endExternalRoom = useCallback(async () => {
    const s = externalRef.current;
    if (!s || !s.roomId) { clearExternalRoom(); return; }
    try {
      const auth = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
      const res = await fetch(`${API_URL}/api/rooms/${s.roomId}/end`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
      });
      if (!res.ok) {
         toast.error("Couldn't end the shared room", {
          description: "You may not be the host. Leaving instead, it stays open for the others.",
        });
        await leaveExternalRoom();
        return;
      }
      clearExternalRoom();
    } catch {
       toast.error("Couldn't end the shared room", {
        description: "Network hiccup. Leaving instead, it stays open for the others.",
      });
      await leaveExternalRoom();
    }
  }, [clearExternalRoom, leaveExternalRoom]);

  // Dock Expand for an external session: navigate back to the /join URL, where
  // RoomJoinPage re-mounts and LiveKit reconnects. Clearing `minimized` hides the
  // dock as we arrive.
  const expandExternalRoom = useCallback(() => {
    const s = externalRef.current;
    if (!s) return;
    setExternalSession((prev) => (prev ? { ...prev, minimized: false } : prev));
    if (s.url) navigate(s.url);
  }, [navigate]);

  const minimize = useCallback(() => {
    // Only meaningful while connected; otherwise just close.
    if (step === "live") {
      setMinimized(true);
      navigate("/focus");
    } else {
      close();
    }
  }, [step, close, navigate]);

  const restore = useCallback(() => {
    // Return from the dock to the EMBEDDED layer (not the fullscreen stage).
    setStageOpen(false);
    setMinimized(false);
  }, []);
  const requestMinimize = useCallback(() => setMinimized(true), []);

  // Expand the embedded room into the fullscreen dark "stage" and collapse it
  // back. Collapsing always returns to the embedded Focus layer.
  const openStage = useCallback((action) => {
    setStageAction(['chat', 'people', 'commitments', 'layout'].includes(action) ? action : null);
    setStageOpen(true);
  }, []);
  const closeStage = useCallback(() => {
    setStageAction(null);
    setStageOpen(false);
  }, []);

  // Google-Meet-style auto-minimize: when the tab is hidden (switched away,
  // window minimized) while in a live, non-minimized room, drop to the dock.
  // We deliberately do NOT call the Document PiP requestWindow() here, it
  // requires transient activation and throws on visibilitychange. Chrome/Edge
  // pop the OS-level PiP automatically via the Media Session handler registered
  // in RoomPipController; this is the universal fallback for every browser.
  useEffect(() => {
    if (step !== "live" || todayDock) return undefined;
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.hidden) {
        setMinimized((m) => (m ? m : true));
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [step, todayDock]);

  // From the full room, Escape returns a Today-docked Room to its dock.
  useEffect(() => {
    if (!todayDock || !stageOpen) return undefined;
    const onKey = (event) => { if (event.key === "Escape") closeStage(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [todayDock, stageOpen, closeStage]);

  const roomKindState = roomKind; const liveKeyState = liveKey; const mediaState = media; const commitmentsState = commitments;
  const handleEnter = useCallback(async (overrides = null) => {
    const roomKind = overrides?.roomKind ?? roomKindState;
    const liveKey = overrides?.liveKey ?? liveKeyState;
    const media = overrides?.media ?? mediaState;
    const commitments = overrides?.commitments ?? commitmentsState;
    setError(null);
    setCanStartInstant(false);
    try {
      const auth = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
      const cleanCommitments = commitments.map((c) => (c || "").trim()).filter(Boolean).slice(0, 3);
      const url = roomKind === "live"
        ? `${API_URL}/api/live-rooms/${liveKey}/join`
        : `${API_URL}/api/sprint-rooms/join`;
      const body = roomKind === "live"
        ? { media, commitments: cleanCommitments }
        : { sprint_slot: sprintSlot, commitments: cleanCommitments };
      const res = await fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        // Entitlement errors carry {code, message}; never render an object.
        const detail = typeof j.detail === "string" ? j.detail : j.detail?.message;
        setError(detail || "Could not start the Sprint.");
        // Scheduled sprint rooms are time-gated. When the slot is closed (409),
        // don't dead-end, offer a one-tap always-on instant room instead.
        if (roomKind === "sprint" && res.status === 409) setCanStartInstant(true);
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
      setStageOpen(false);
      setStep("live");

      // Sprint Plans: if today's objective is still among the committed tasks,
      // link this room session to it and emit the activation-funnel event.
      const po = planObjectiveRef.current;
      if (po && cleanCommitments.includes(po.text)) {
        planObjectiveRef.current = { ...po, room_session_id: j.room_name };
        objectiveStartedRef.current = true;
        fetch(`${API_URL}/api/sprint-plans/${po.plan_id}/objectives/${po.objective_id}/start-session`, {
          method: "POST",
          headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
          body: JSON.stringify({ room_session_id: j.room_name }),
        }).catch(() => { /* best-effort instrumentation */ });
      } else {
        objectiveStartedRef.current = false;
      }
    } catch {
      setError("Network error opening the room.");
      setStep("error");
    }
  }, [roomKindState, liveKeyState, sprintSlot, mediaState, commitmentsState]);
  enterRef.current = handleEnter;
  enterNowRef.current = openLiveRoom;

  // Fallback when a scheduled sprint room is closed: spin up an always-on
  // instant room (same endpoint as "Create a room now") and drop the host in.
  const startInstantFallback = useCallback(async () => {
    setInstantBusy(true);
    try {
      const auth = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
      const res = await fetch(`${API_URL}/api/scheduled-rooms/instant`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify({ duration_minutes: 90 }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        // Any failure (402 paywall, 5xx, network) drops the instant CTA so the
        // panel isn't a dead loop and the real error message is surfaced.
        setCanStartInstant(false);
        setError(j.detail || "Could not start a Live Room.");
        setStep("error");
        return;
      }
      const data = await res.json();
      // If the user dismissed the modal while this was in flight, don't yank
      // them into a room they already walked away from.
      if (stepRef.current !== "error") return;
      close();
      navigate(`/join/${data.room_id}?t=${data.share_token}`);
    } catch {
      setCanStartInstant(false);
      setError("Network error starting the room.");
      setStep("error");
    } finally {
      setInstantBusy(false);
    }
  }, [close, navigate]);

  // Phase transition ticker. Live rhythm rooms recompute from the GLOBAL rolling
  // clock and loop forever (never "closed"); live freeform rooms stay "open";
  // scheduled sprint rooms run focus → break → closed.
  useEffect(() => {
    if (step !== "live") return undefined;
    const id = setInterval(() => {
      if (roomKind === "live" && liveMode === "rhythm") {
        const rp = computeRollingPhase(Date.now());
        setPhase(rp.phase);
        setFocusEndsAt(rp.focusEndsAt);
        setBreakEndsAt(rp.breakEndsAt);
        return;
      }
      if (roomKind === "live" && liveMode === "freeform") return; // stays 'open'
      const now = new Date();
      if (focusEndsAt && phase === "focus" && now >= new Date(focusEndsAt)) setPhase("break");
      if (breakEndsAt && phase === "break" && now >= new Date(breakEndsAt)) setPhase("closed");
    }, 2000);
    return () => clearInterval(id);
  }, [step, phase, focusEndsAt, breakEndsAt, roomKind, liveMode]);

  const value = useMemo(() => ({
    active: step !== "inactive",
    step,
    minimized,
    stageOpen,
    sprintSlot,
    phase,
    roomKind,
    scheduledRoomId,
    setScheduledRoomId,
    openRoom,
    openLiveRoom,
    close,
    minimize,
    restore,
    openStage,
    closeStage,
    // External /join scheduled-room session API (consumed by RoomJoinPage).
    externalSession,
    registerExternalRoom,
    updateExternalRoom,
    minimizeExternalRoom,
    clearExternalRoom,
    leaveExternalRoom,
    endExternalRoom,
    // One-screen Today dock.
    todayDock,
    liveKey,
    setDockSlot,
    leftNotice,
    leaveTodayDock,
    undoLeave,
  }), [
    todayDock, liveKey, leftNotice, leaveTodayDock, undoLeave,
    step, minimized, stageOpen, sprintSlot, phase, roomKind, scheduledRoomId,
    openRoom, openLiveRoom, close, minimize, restore, openStage, closeStage,
    externalSession, registerExternalRoom, updateExternalRoom,
    minimizeExternalRoom, clearExternalRoom, leaveExternalRoom, endExternalRoom,
  ]);

  // Shared invite URL for both the embedded layer and the fullscreen stage.
  const memberOnlyLiveRoom = roomKind === "live" && liveKey === "fulton-grace";
  const legacyInviteUrl = typeof window === "undefined" || memberOnlyLiveRoom
    ? ""
    : roomKind === "live" && liveKey
      ? `${window.location.origin}/coworking?room=${encodeURIComponent(liveKey)}`
      : sprintSlot != null
        ? `${window.location.origin}/coworking?sprint=${encodeURIComponent(sprintSlot)}`
        : "";
  const previewInviteUrl = typeof window === "undefined" ? "" : roomKind === "live" && liveKey
    ? `${window.location.origin}${liveRoomInvitePath(liveKey)}`
    : scheduledRoomId ? `${window.location.origin}/join/${encodeURIComponent(scheduledRoomId)}`
    : legacyInviteUrl;
  const inviteUrl = roomPreview?.enabled ? previewInviteUrl : legacyInviteUrl;

  return (
    <SprintRoomContext.Provider value={value}>
      {children}

      {/* Choose / Error modals, overlay style */}
      {todayDock && dockSlot && (step === "entering" || step === "error") && createPortal(
        <div role={step === "error" ? "alert" : "status"} data-testid={step === "error" ? "today-room-error" : "today-room-joining"}
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]">
          <span>{step === "error" ? (error || "Could not join the room.") : `Joining ${roomTitle || "the room"}…`}</span>
          {step === "error" && (
            <span className="flex gap-2">
              <button type="button" onClick={() => liveCfgRef.current && openLiveRoom(liveCfgRef.current, { enterNow: true, dock: "today" })}
                className="min-h-9 rounded-full border border-[var(--border-light)] px-3 font-semibold">Try again</button>
              <button type="button" onClick={close} className="min-h-9 rounded-full px-3 text-[var(--text-secondary)]">Dismiss</button>
            </span>
          )}
        </div>,
        dockSlot,
      )}

      {(step === "choose" || step === "error" || step === "entering") && !minimized && !(todayDock && dockSlot) && (
        <AccessibleDialog
          open
          onOpenChange={(next) => { if (!next) close(); }}
          onEscapeKeyDown={(event) => { if (step === "entering") event.preventDefault(); }}
          title={roomKind === "live" ? `Join ${roomTitle || "the room"}` : "Join a Sprint room"}
          description="Choose your room setup before joining."
          overlayClassName="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm"
          className="relative mx-4 max-h-[calc(100dvh-2rem)] w-full max-w-5xl overflow-y-auto rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] shadow-lg"
          overlayTestId="sprint-room-modal"
          dismissOnOutside={false}
        >
            {step === "entering" && (
              <p className="p-8 text-center text-sm font-semibold text-[var(--ink)]" role="status" data-testid="sprint-room-entering">
                Joining {roomTitle || "the room"}…
              </p>
            )}
            {step === "choose" && (
              <ChooseStep
                logoUrl={liveKey === "fulton-grace" ? "/brands/fulton-grace-focus-logo.png" : liveKey === "sober-founders" ? "/brands/sober-founders.png" : undefined}
                isDarkMode={isDarkMode}
                sprintSlot={roomKind === "sprint" ? sprintSlot : undefined}
                eyebrow={roomKind === "live" ? "Joining a live room" : undefined}
                title={roomKind === "live" ? `Drop into ${roomTitle}` : undefined}
                subtitle={roomKind === "live"
                  ? "Always on. Your camera starts off and your mic starts muted. Turn either on any time. Tell the room what you'll execute on."
                  : undefined}
                media={media}
                setMedia={setMedia}
                commitments={commitments}
                setCommitments={setCommitments}
                onEnter={() => handleEnter()}
                onCancel={close}
              />
            )}
            {step === "error" && (
              <ErrorStep
                isDarkMode={isDarkMode}
                message={error}
                onClose={close}
                onRetry={() => setStep("choose")}
                onStartInstant={canStartInstant ? startInstantFallback : null}
                instantBusy={instantBusy}
              />
            )}
        </AccessibleDialog>
      )}

      {/* Live room, kept mounted while minimized */}
      {step === "live" && token && serverUrl && (
        <LiveKitRoom
          token={token}
          serverUrl={serverUrl}
          connect={true}
          audio={phase === "break"}
          video={media === "video"}
          data-lk-theme={isDarkMode ? "default" : "default"}
          onDisconnected={close}
        >
          <RoomAudioRenderer />
          {roomPreview?.enabled && <RoomTaskMetadataSync />}
          {/* Realtime (chat + reactions) and controls (mic/cam/break/share/hand)
              live OUTSIDE the presentation branch so messages keep arriving and
              the local control state survives the embedded ⇄ stage ⇄ dock swaps. */}
          <RoomControlsProvider phase={phase} media={media} roomId={scheduledRoomId || liveKey || roomName}>
            <RoomRealtimeProvider
              roomName={roomName}
              roomLabel={roomKind === "live" ? (roomTitle || "Live Room") : (sprintSlot ? `Sprint ${sprintSlot}` : "Sprint Room")}
            >
              <RoomPipController
                roomProps={{
                  phase,
                  sprintSlot,
                  roomKind,
                  roomTitle,
                  focusEndsAt,
                  breakEndsAt,
                  fallbackCommitments: commitments,
                }}
                onMinimize={requestMinimize}
                onReturn={restore}
                onLeave={close}
              >
                {todayDock && !stageOpen && dockSlot && !minimized ? createPortal(
                  <TodayRoomDock
                    phase={phase}
                    roomKind={roomKind}
                    roomTitle={roomTitle}
                    sprintSlot={sprintSlot}
                    focusEndsAt={focusEndsAt}
                    breakEndsAt={breakEndsAt}
                    userId={userId}
                    inviteUrl={inviteUrl}
                    memberOnlyRoom={memberOnlyLiveRoom}
                    onExpand={() => openStage()}
                    onLeave={leaveTodayDock}
                  />,
                  dockSlot,
                ) : (minimized || (todayDock && !stageOpen)) ? (
                  <MinimizedDock
                    phase={phase}
                    sprintSlot={sprintSlot}
                    roomKind={roomKind}
                    roomTitle={roomTitle}
                    focusEndsAt={focusEndsAt}
                    breakEndsAt={breakEndsAt}
                    commitments={commitments}
                    scheduledRoomId={scheduledRoomId}
                    onRestore={restore}
                    onEnd={endRoom}
                    onLeave={todayDock ? leaveTodayDock : leaveRoom}
                    oneClickLeave={todayDock}
                  />
                ) : stageOpen ? (
                  <div
                    className="fixed inset-0 z-[100] bg-[var(--canvas)]"
                    data-testid="sprint-room-fullscreen"
                  >
                    <RoomChrome
                      initialAction={stageAction}
                      onActionHandled={() => setStageAction(null)}
                      isDarkMode={isDarkMode}
                      phase={phase}
                      media={media}
                      sprintSlot={sprintSlot}
                      focusEndsAt={focusEndsAt}
                      breakEndsAt={breakEndsAt}
                      onLeave={close}
                      onMinimize={closeStage}
                      sidebarMode={roomKind === "live" ? "roster" : "objectives"}
                      roomTitle={roomTitle}
                      roomId={scheduledRoomId || liveKey || roomName}
                      userId={userId}
                      inviteUrl={inviteUrl}
                      previewInviteUrl={previewInviteUrl}
                      memberOnlyRoom={memberOnlyLiveRoom}
                    />
                  </div>
                ) : (
                  <FocusRoomLayer
                    phase={phase}
                    media={media}
                    roomKind={roomKind}
                    roomTitle={roomTitle}
                    roomId={scheduledRoomId || liveKey || roomName}
                    sprintSlot={sprintSlot}
                    focusEndsAt={focusEndsAt}
                    breakEndsAt={breakEndsAt}
                    inviteUrl={inviteUrl}
                    onOpenStage={openStage}
                    onLeave={close}
                    userId={userId}
                  />
                )}
              </RoomPipController>
            </RoomRealtimeProvider>
          </RoomControlsProvider>
        </LiveKitRoom>
      )}

      {leftNotice && step === "inactive" && (dockSlot ? createPortal(
        <LeftRoomNotice onUndo={undoLeave} />, dockSlot,
      ) : (
        <div className="fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[65] lg:inset-x-auto lg:bottom-6 lg:right-6">
          <LeftRoomNotice onUndo={undoLeave} />
        </div>
      ))}

      {/* Persistent dock for a /join scheduled-room session the member minimized
          or navigated away from. Info-only (no LiveKit here), Expand navigates
          back to the /join URL to reconnect. Suppressed while an in-app room is
          live so we never show two docks at once. */}
      {step !== "live" && externalSession && externalSession.minimized && (
        <ExternalRoomDock
          session={externalSession}
          onExpand={expandExternalRoom}
          onEnd={endExternalRoom}
          onLeave={leaveExternalRoom}
        />
      )}
    </SprintRoomContext.Provider>
  );
};

/**
 * MinimizedDock, small floating pill in the bottom-right corner shown while
 * the user is in a Sprint Room but has clicked "Back to Focus". LiveKit stays
 * connected; clicking the dock restores the fullscreen view.
 */
const DOCK_POS_KEY = "ultradia.dock.pos";

/* Pointer-driven dragging for the dock card. Stores a top-left {x,y} in px,
 * clamps to the viewport (also on resize), and persists across sessions. While
 * no position is stored it returns pos=null so the card uses its default
 * bottom-right CSS anchor. setPointerCapture routes move/up to the handle. */
const useDraggable = (storageKey) => {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  const posRef = useRef(null);
  const dragRef = useRef(null);
  // True while a real drag (with movement) is in flight / just ended, so the
  // card's click-to-expand can ignore the synthetic click a drag-release fires.
  const didDragRef = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && typeof s.x === "number" && typeof s.y === "number") {
          posRef.current = s;
          setPos(s);
        }
      }
    } catch {
      /* ignore corrupt value */
    }
  }, [storageKey]);

  const clamp = useCallback((x, y) => {
    const el = ref.current;
    const w = el ? el.offsetWidth : 300;
    const h = el ? el.offsetHeight : 240;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
  }, []);

  useEffect(() => {
    const onResize = () => {
      if (!posRef.current) return;
      const c = clamp(posRef.current.x, posRef.current.y);
      posRef.current = c;
      setPos(c);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [clamp]);

  const onPointerDown = useCallback((e) => {
    if (typeof e.button === "number" && e.button !== 0) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    e.preventDefault();
  }, []);

  const onPointerMove = useCallback((e) => {
    if (!dragRef.current) return;
    didDragRef.current = true;
    const c = clamp(e.clientX - dragRef.current.dx, e.clientY - dragRef.current.dy);
    posRef.current = c;
    setPos(c);
  }, [clamp]);

  const endDrag = useCallback((e) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    try {
      if (posRef.current) localStorage.setItem(storageKey, JSON.stringify(posRef.current));
    } catch {
      /* ignore quota */
    }
    // Clear the drag flag on the next tick so the trailing click is swallowed.
    if (didDragRef.current) {
      setTimeout(() => { didDragRef.current = false; }, 0);
    }
  }, [storageKey]);

  const dragHandleProps = {
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    style: { touchAction: "none" },
  };

  return { ref, pos, dragHandleProps, didDragRef };
};

const MinimizedDock = ({
  phase,
  sprintSlot,
  roomKind,
  roomTitle,
  focusEndsAt,
  breakEndsAt,
  commitments,
  scheduledRoomId,
  onRestore,
  onEnd,
  onLeave,
  oneClickLeave = false,
}) => {
  const { ref, pos, dragHandleProps, didDragRef } = useDraggable(DOCK_POS_KEY);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const heading = roomKind === "live"
    ? (roomTitle || "Live Room")
    : (sprintSlot != null ? `Sprint ${sprintSlot}` : "Sprint Room");

  // "End room for everyone" is only offered when we truly hold a scheduled room
  // id AND it's not an always-on live room (those are ended by their host, not a
  // participant leaving). Otherwise the confirm shows Leave only.
  const canEnd = roomKind !== "live" && !!scheduledRoomId;

  // Clicking the card body (but not a control, and not right after a drag)
  // expands the room back to the embedded/stage view.
  const onCardClick = (e) => {
    if (didDragRef.current) return;
    if (confirmOpen) return;
    if (e.target.closest("button, a, input, [role='button']")) return;
    onRestore();
  };

  const runLeave = async () => {
    setBusy(true);
    try { await onLeave(); } finally { setBusy(false); }
  };
  const runEnd = async () => {
    setBusy(true);
    try { await onEnd(); } finally { setBusy(false); }
  };

  return (
    <div
      ref={ref}
      style={{ ...roomThemeStyle(), ...(pos ? { left: pos.x, top: pos.y } : dockBottomOffsetStyle()) }}
      className="sprint-room-theme fixed z-[90] w-[320px] rounded-2xl border border-[var(--line)] overflow-hidden shadow-md cursor-pointer"
      data-testid="sprint-room-dock"
      role="region"
      aria-label={`${heading}, active room, minimized`}
      onClick={onCardClick}
    >
      <MiniRoomView
        mode="dock"
        phase={phase}
        sprintSlot={sprintSlot}
        roomKind={roomKind}
        roomTitle={roomTitle}
        focusEndsAt={focusEndsAt}
        breakEndsAt={breakEndsAt}
        fallbackCommitments={commitments}
        onReturn={onRestore}
        onLeave={() => (oneClickLeave ? onLeave() : setConfirmOpen(true))}
        dragHandleProps={dragHandleProps}
      />

      {/* Close confirm, lives ON the card so the X never bails instantly. */}
      {confirmOpen && (
        <AccessibleDialog
          open
          onOpenChange={(next) => { if (!next) setConfirmOpen(false); }}
          title="Leave or end this room"
          description={`Choose whether to leave ${heading}, end it for everyone, or stay.`}
          overlayClassName="absolute inset-0 z-10"
          className="absolute inset-0 flex flex-col justify-center gap-2.5 bg-[var(--surface)] px-4 py-4 text-[var(--ink)]"
          testId="sprint-room-dock-confirm"
          dismissOnOutside={false}
        >
          <PopupCloseButton onClose={() => setConfirmOpen(false)} label="Stay in the Room" className="text-[var(--ink)] hover:bg-[var(--paper)]" />
          <p className="pr-12 text-sm font-semibold leading-snug text-[var(--ink)]">
            Leaving {heading}?
          </p>
          {canEnd && (
            <button
              type="button"
              onClick={runEnd}
              disabled={busy}
              aria-label="End room for everyone"
              data-testid="sprint-room-dock-end"
              className="min-h-11 w-full rounded-full px-3 py-2 text-left text-sm font-medium text-[var(--error)] hover:bg-[var(--paper)] transition-colors disabled:opacity-50"
            >
              End room for everyone?
              <span className="block text-xs font-normal text-[var(--ink-2)]">
                Closes it for every participant.
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={runLeave}
            disabled={busy}
            aria-label="Leave the room but keep it open"
            data-testid="sprint-room-dock-leave"
            className="min-h-11 w-full rounded-full px-3 py-2 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)] transition-colors disabled:opacity-50"
          >
            Leave, keep it open?
            <span className="block text-xs font-normal text-[var(--ink-2)]">
              Others stay in. You can rejoin.
            </span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmOpen(false)}
            disabled={busy}
            aria-label="Cancel and stay in the room"
            data-testid="sprint-room-dock-cancel"
            className="mt-0.5 min-h-11 w-full rounded-full px-3 py-2 text-sm font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper)] transition-colors disabled:opacity-50"
          >
            Never mind
          </button>
        </AccessibleDialog>
      )}
    </div>
  );
};

// Inline confirmation after a one-click leave from Today, with Undo.
const LeftRoomNotice = ({ onUndo }) => (
  <div {...roomThemeProps()} role="status" aria-live="polite" data-testid="today-room-left"
    className="sprint-room-theme flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-light)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)] shadow-sm">
    <span>Left the room</span>
    <button type="button" onClick={onUndo} data-testid="today-room-undo"
      className="min-h-9 rounded-full px-3 font-semibold text-app-action underline underline-offset-2">Undo</button>
  </div>
);

/**
 * ExternalRoomDock, the persistent 320px dock for a /join scheduled-room session
 * that the member minimized or navigated away from. There is NO LiveKit
 * connection up here (RoomJoinPage owns that tree and it unmounts when the member
 * leaves /join), so this is deliberately info-only: room name + phase timer +
 * Expand (navigate back to /join, reconnect) + X (End/Leave confirm on the real
 * endpoints). No fake video tiles. Shares the drag/stack behavior of the in-app
 * dock (same localStorage key, same bottom-right stacking above FloatingTimer).
 */
const ExternalRoomDock = ({ session, onExpand, onEnd, onLeave }) => {
  const { ref, pos, dragHandleProps, didDragRef } = useDraggable(DOCK_POS_KEY);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const heading = session.roomName || "Sprint Room";
  const vis = phaseVisuals(session.phase);
  const target = session.phase === "focus"
    ? session.focusEndsAt
    : session.phase === "break"
      ? session.breakEndsAt
      : null;
  const { label: countdown } = usePhaseProgress(target);
  const canEnd = !!session.isOwner;

  const onCardClick = (e) => {
    if (didDragRef.current || confirmOpen) return;
    if (e.target.closest("button, a, input, [role='button']")) return;
    onExpand();
  };
  const runLeave = async () => { setBusy(true); try { await onLeave(); } finally { setBusy(false); } };
  const runEnd = async () => { setBusy(true); try { await onEnd(); } finally { setBusy(false); } };

  return (
    <div
      ref={ref}
      style={{ ...roomThemeStyle(), ...(pos ? { left: pos.x, top: pos.y } : dockBottomOffsetStyle()) }}
      className="sprint-room-theme fixed z-[90] w-[320px] rounded-2xl border border-[var(--line)] overflow-hidden shadow-md cursor-pointer bg-[var(--surface)] text-[var(--ink)] font-sans"
      data-testid="external-room-dock"
      role="region"
      aria-label={`${heading}, active room, minimized`}
      onClick={onCardClick}
    >
      {/* Header (drag handle) */}
      <div
        {...(dragHandleProps || {})}
        className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--line)] cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`h-1.5 w-1.5 rounded-full ${vis.dot}`} />
          <p className="text-xs font-medium text-[var(--ink)] truncate">
            {heading}
          </p>
        </div>
        <GripVertical size={14} strokeWidth={1.5} className="text-[var(--ink-3)] shrink-0" />
      </div>

      {/* Phase + countdown */}
      <div className="flex items-end justify-between gap-3 px-3.5 pt-3">
        <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] ${vis.chip}`}>
          {vis.label}
        </span>
        {countdown ? (
          <div className="text-right leading-none">
            <div className="font-heading text-3xl font-medium tabular-nums tracking-tight text-[var(--ink)]" data-testid="external-room-countdown">
              {countdown}
            </div>
            <div className="mt-1 text-[9px] font-semibold uppercase tracking-[0.18em] text-white/45">
              {vis.sub || "remaining"}
            </div>
          </div>
        ) : (
          vis.sub && <span className="text-[11px] font-medium text-white/55">{vis.sub}</span>
        )}
      </div>

      {/* Status line, honest: we can't show a live roster without the LiveKit
          tree, so we state where the room is and how to get back in. */}
      <div className="px-3.5 pt-3">
        <p className="text-[12px] text-white/70 leading-snug">
          You're still in this room. Expand to rejoin the live view.
        </p>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-2 px-3.5 py-3 mt-1">
        <button
          type="button"
          onClick={onExpand}
          aria-label="Expand the room"
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-app-action text-[var(--app-on-action)] min-h-11 text-sm font-medium hover:bg-app-action-hover transition-colors"
          data-testid="external-room-expand"
        >
          <Maximize2 size={14} />
          Expand
        </button>
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          aria-label="Leave or end the room"
          className="inline-flex items-center justify-center h-11 w-11 rounded-full text-[var(--ink-2)] hover:text-[var(--error)] hover:bg-[var(--paper)] transition-colors"
          data-testid="external-room-close"
        >
          <LogOut size={15} />
        </button>
      </div>

      {/* Leave / End confirm, on the card, never bails instantly. */}
      {confirmOpen && (
        <AccessibleDialog
          open
          onOpenChange={(next) => { if (!next) setConfirmOpen(false); }}
          title="Leave or end this room"
          description={`Choose whether to leave ${heading}, end it for everyone, or stay.`}
          overlayClassName="absolute inset-0 z-10"
          className="absolute inset-0 flex flex-col justify-center gap-2.5 bg-[var(--surface)] px-4 py-4 text-[var(--ink)]"
          testId="external-room-confirm"
          dismissOnOutside={false}
        >
          <PopupCloseButton onClose={() => setConfirmOpen(false)} label="Stay in the Room" className="text-[var(--ink)] hover:bg-[var(--paper)]" />
          <p className="pr-12 text-sm font-semibold leading-snug text-[var(--ink)]">Leaving {heading}?</p>
          {canEnd && (
            <button
              type="button"
              onClick={runEnd}
              disabled={busy}
              aria-label="End room for everyone"
              data-testid="external-room-end"
              className="min-h-11 w-full rounded-full px-3 py-2 text-left text-sm font-medium text-[var(--error)] hover:bg-[var(--paper)] transition-colors disabled:opacity-50"
            >
              End room for everyone?
              <span className="block text-xs font-normal text-[var(--ink-2)]">Closes it for every participant.</span>
            </button>
          )}
          <button
            type="button"
            onClick={runLeave}
            disabled={busy}
            aria-label="Leave the room but keep it open"
            data-testid="external-room-leave"
            className="min-h-11 w-full rounded-full px-3 py-2 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)] transition-colors disabled:opacity-50"
          >
            Leave, keep it open?
            <span className="block text-xs font-normal text-[var(--ink-2)]">Others stay in. You can rejoin.</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmOpen(false)}
            disabled={busy}
            aria-label="Cancel and stay in the room"
            data-testid="external-room-cancel"
            className="mt-0.5 min-h-11 w-full rounded-full px-3 py-2 text-sm font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--paper)] transition-colors disabled:opacity-50"
          >
            Never mind
          </button>
        </AccessibleDialog>
      )}
    </div>
  );
};

export default SprintRoomProvider;
