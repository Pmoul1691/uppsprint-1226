import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useRoomContext, useSpeakingParticipants, useLocalParticipant } from "@livekit/components-react";
import { RoomEvent, Track, ParticipantEvent } from "livekit-client";
import { BackgroundBlur, supportsBackgroundProcessors } from "@livekit/track-processors";

/* Shared helpers + hooks for the live Sprint/Live Room interior. Extracted from
 * SprintRoomModal so RoomChrome, ParticipantGrid and WorkingOnPanel can each
 * live in their own file without circular imports. */

export const parseMeta = (raw) => {
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
};

/* Toggle one commitment's "done" flag in the local participant's LiveKit
 * metadata. The `completed` array (commitment STRINGS) is what every tile,
 * roster row, the dock and the PiP window read to draw a checkmark, writing it
 * here makes completion show live for the whole room with no rejoin. Idempotent
 * per call: adds the text if absent, removes it if present (so it un-checks too).
 * Returns the new done state (true = now completed, false = now un-checked, null
 * if nothing happened) so callers can mirror a mark-done to the backend. */
export const toggleCommitmentDone = async (participant, text) => {
  const clean = (text || "").trim();
  if (!participant || !clean) return null;
  try {
    const meta = parseMeta(participant.metadata) || {};
    const done = Array.isArray(meta.completed) ? meta.completed : [];
    const nowDone = !done.includes(clean);
    const next = nowDone ? [...done, clean] : done.filter((t) => t !== clean);
    await participant.setMetadata(JSON.stringify({ ...meta, completed: next }));
    return nowDone;
  } catch { return null; }
};

/* Best-effort backend persistence for a mini-view "mark done". The dock / PiP
 * only have the commitment STRING (no id), so resolve the id the same way the
 * full-room ObjectivesSidebar does: fetch the user's pending commitments and
 * match by title text, then PUT it completed. Fail-silent and one-directional
 * (mark-done only), the LiveKit metadata toggle is the guaranteed live visual;
 * this just keeps the persistent commitment record in sync when a match exists
 * (live-room ad-hoc intentions with no backing record simply no-op). */
export const persistCommitmentDone = async (text) => {
  const clean = (text || "").trim();
  const API_URL = process.env.REACT_APP_BACKEND_URL;
  const token = typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null;
  if (!clean || !token) return;
  try {
    const r = await fetch(`${API_URL}/api/commitments`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return;
    const data = await r.json();
    const items = Array.isArray(data) ? data : (data.commitments || []);
    const match = items.find(
      (c) => !c.completed && (c.title || c.task || "").trim() === clean,
    );
    if (!match || !match.id) return;
    await fetch(`${API_URL}/api/commitments/${match.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ completed: true, completed_at: new Date().toISOString() }),
    });
  } catch { /* fail-silent, metadata already reflects completion */ }
};

/* Forces a re-render when a participant mutes/unmutes their mic or changes a
 * participant attribute (break status) or metadata (commitments),
 * useParticipants() alone does not re-render on those events. */
export const useRoomTick = () => {
  const room = useRoomContext();
  const [, force] = useState(0);
  useEffect(() => {
    if (!room) return undefined;
    const bump = () => force((n) => n + 1);
    const events = [
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.ParticipantAttributesChanged,
      RoomEvent.ParticipantMetadataChanged,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.TrackPublished,
      RoomEvent.TrackUnpublished,
    ];
    events.forEach((e) => room.on(e, bump));
    return () => events.forEach((e) => room.off(e, bump));
  }, [room]);
};

export const useCountdown = (isoEnd) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!isoEnd) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isoEnd]);
  if (!isoEnd) return null;
  const ms = new Date(isoEnd).getTime() - now;
  if (ms <= 0) return "0:00";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${s.toString().padStart(2, "0")} left`;
};

/* ---------------------------- Realtime helpers ----------------------------
 * Shared bits for the Phase-2 in-room features (chat + reactions over a LiveKit
 * data channel, active-speaker detection, raise-hand via participant attributes).
 * The data channel carries ONLY ephemeral chat + reactions; raise-hand lives in
 * participant attributes so it persists until lowered and is visible to late
 * joiners and across minimize/restore. */

export const ROOM_DATA_TOPIC = "ultradia.room.v1";
export const ROOM_NS = "ultradia.room";
export const MAX_CHAT_LEN = 500;
export const MAX_EMOJI_LEN = 8;

const _enc = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
const _dec = typeof TextDecoder !== "undefined" ? new TextDecoder() : null;

export const encodeRoomData = (obj) =>
  _enc ? _enc.encode(JSON.stringify(obj)) : new Uint8Array();

/* Decode + validate an inbound data-channel payload. Treated as UNTRUSTED:
 * we hard-check version + namespace + type and reject anything malformed so a
 * hostile/oversized payload can never reach the UI as anything but plain text. */
const MAX_PAYLOAD_BYTES = 4096; // chat caps at 500 chars; anything larger is hostile/buggy
const MAX_ID_LEN = 64;
const MAX_NAME_LEN = 80;
const _cap = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");

export const decodeRoomData = (payload) => {
  try {
    // Reject oversized payloads before JSON.parse so a hostile peer can't force
    // us to parse megabytes of attacker-controlled text.
    if (payload && typeof payload !== "string" && payload.byteLength > MAX_PAYLOAD_BYTES) return null;
    const text = typeof payload === "string"
      ? payload
      : (_dec ? _dec.decode(payload) : "");
    if (text.length > MAX_PAYLOAD_BYTES) return null;
    const obj = JSON.parse(text);
    if (!obj || obj.v !== 1 || obj.ns !== ROOM_NS) return null;
    if (obj.type !== "chat" && obj.type !== "reaction") return null;
    // Cap identity/name/id so an oversized sender label can't bloat state or UI.
    obj.id = _cap(obj.id, MAX_ID_LEN);
    if (obj.sender && typeof obj.sender === "object") {
      obj.sender = {
        identity: _cap(obj.sender.identity, MAX_ID_LEN),
        name: _cap(obj.sender.name, MAX_NAME_LEN),
      };
    }
    return obj;
  } catch {
    return null;
  }
};

/* A participant's display name: metadata.name first, then LiveKit name/identity. */
export const displayName = (p) => {
  const meta = parseMeta(p?.metadata);
  return (meta && meta.name) || p?.name || p?.identity || "Someone";
};

/* Set of identities currently speaking. Backed by useSpeakingParticipants(),
 * which re-renders on ActiveSpeakersChanged. */
export const useActiveSpeakerIdentities = () => {
  const speaking = useSpeakingParticipants();
  return useMemo(
    () => new Set((speaking || []).map((p) => p.identity)),
    [speaking],
  );
};

export const isHandRaised = (p) =>
  !!(p && p.attributes && p.attributes.handRaised === "1");

export const handRaisedAt = (p) => {
  const v = p && p.attributes && p.attributes.handRaisedAt;
  const n = v ? parseInt(v, 10) : 0;
  return Number.isFinite(n) ? n : 0;
};

/* Raise/lower the local hand. setAttributes MERGES (keys omitted are left
 * untouched; "" clears a key), so this never clobbers the break `status`
 * attribute set elsewhere, and vice versa. */
export const setLocalHandRaised = async (lp, raised) => {
  if (!lp) return;
  try {
    await lp.setAttributes({
      handRaised: raised ? "1" : "",
      handRaisedAt: raised ? String(Date.now()) : "",
    });
  } catch {
    /* permission/transport, caller keeps optimistic local state */
  }
};

/* The host who starts a recording sets a `recording="1"` participant attribute
 * (merges, like handRaised). Every client reads it so the recording banner is
 * visible to EVERYONE in the room, not just the host, a consent requirement. */
export const isRecording = (p) =>
  !!(p && p.attributes && p.attributes.recording === "1");

/* True if anyone in the room (local OR remote) is currently recording. Ticks on
 * ParticipantAttributesChanged via useRoomTick so the banner appears/disappears
 * live for every participant. */
export const useIsAnyoneRecording = () => {
  useRoomTick();
  const room = useRoomContext();
  if (!room) return false;
  if (isRecording(room.localParticipant)) return true;
  const remotes = room.remoteParticipants;
  if (remotes && typeof remotes.forEach === "function") {
    let found = false;
    remotes.forEach((rp) => { if (isRecording(rp)) found = true; });
    return found;
  }
  return false;
};

/* Same room-wide signal, with the explicit organization-reporting notice. */
export const useRecordingNotice = () => {
  useRoomTick();
  const room = useRoomContext();
  let recording = false;
  let reporting = false;
  const inspect = (participant) => {
    if (!isRecording(participant)) return;
    recording = true;
    if (participant?.attributes?.recordingReporting === "1") reporting = true;
  };
  if (room) {
    inspect(room.localParticipant);
    room.remoteParticipants?.forEach?.(inspect);
  }
  return { recording, reporting };
};

/* ------------------------------ Background blur ------------------------------
 * Local-only camera background blur via @livekit/track-processors (WebGL +
 * MediaPipe selfie segmentation). It only ever touches the LOCAL camera track,
 * so it never affects what others publish and is purely a privacy nicety.
 *
 * `supported` gates the whole feature behind a real capability check; on
 * unsupported browsers the toggle is hidden. The blur preference is re-applied
 * whenever a new camera track is published (turning the camera off→on, or the
 * minimize→restore cycle) so it sticks. Because the processor lives on the
 * persistent LiveKitRoom track, the on-mount effect re-derives the initial state
 * from the live track, the UI stays truthful across remounts. */
export const useBackgroundBlur = (media) => {
  const { localParticipant } = useLocalParticipant();
  const [supported] = useState(() => {
    try { return !!supportsBackgroundProcessors(); } catch { return false; }
  });
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the user WANTS (independent of whether a camera track exists right now).
  const desiredRef = useRef(false);

  const getCamTrack = useCallback(() => {
    if (!localParticipant) return null;
    const pub = localParticipant.getTrackPublication(Track.Source.Camera);
    return (pub && (pub.track || pub.videoTrack)) || null;
  }, [localParticipant]);

  const hasProcessor = (track) =>
    !!(track && typeof track.getProcessor === "function" && track.getProcessor());

  // Re-derive initial state from the live track (covers minimize→restore: the
  // processor persists on the still-connected track while RoomChrome remounts).
  useEffect(() => {
    if (!supported) return;
    const on = hasProcessor(getCamTrack());
    desiredRef.current = on;
    setEnabled(on);
  }, [supported, media, getCamTrack]);

  const apply = useCallback(async (on) => {
    const track = getCamTrack();
    if (!track) return; // no camera track yet, re-applied on LocalTrackPublished
    if (on) {
      if (hasProcessor(track)) return;
      await track.setProcessor(BackgroundBlur(10));
    } else if (hasProcessor(track)) {
      await track.stopProcessor();
    }
  }, [getCamTrack]);

  const toggle = useCallback(async () => {
    if (!supported || busy) return;
    const next = !desiredRef.current;
    desiredRef.current = next;
    setBusy(true);
    try {
      await apply(next);
      setEnabled(hasProcessor(getCamTrack()) || (next && !getCamTrack()));
    } catch {
      // Model/WebGL failure, revert intent and resync from the real track.
      desiredRef.current = hasProcessor(getCamTrack());
      setEnabled(desiredRef.current);
    } finally {
      setBusy(false);
    }
  }, [supported, busy, apply, getCamTrack]);

  // Re-apply the user's blur preference whenever a fresh camera track appears.
  useEffect(() => {
    if (!supported || !localParticipant) return undefined;
    const onPublished = async () => {
      if (!desiredRef.current) return;
      try { await apply(true); setEnabled(true); } catch { /* leave as-is */ }
    };
    localParticipant.on(ParticipantEvent.LocalTrackPublished, onPublished);
    return () => localParticipant.off(ParticipantEvent.LocalTrackPublished, onPublished);
  }, [supported, localParticipant, media, apply]);

  return { supported, enabled, busy, toggle };
};
