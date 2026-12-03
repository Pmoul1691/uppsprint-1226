import { useCallback, useEffect, useRef, useState } from "react";
import { useRoomContext, useLocalParticipant } from "@livekit/components-react";
import { RoomEvent } from "livekit-client";
import { displayName } from "./roomShared";

/* ------------------------------ useMeetingRecorder ------------------------------
 * Host-initiated, CLIENT-SIDE recording of a live room. There is no object
 * storage in this deployment and OpenAI rejects audio >25MB, so the browser:
 *   1. mixes every audible participant's audio with WebAudio into ONE stream,
 *   2. records it with MediaRecorder, rotating the recorder every few minutes so
 *      each segment is an independently-decodable webm/opus file,
 *   3. POSTs each segment to /api/recordings/{id}/chunk (transcribed server-side),
 *   4. on stop, tells the server how many chunks to expect; the server finalizes
 *      (concatenate → ONE Claude summary → email the host) and deletes transcripts.
 *
 * This hook is mounted in RoomRealtimeProvider (OUTSIDE the minimize conditional)
 * so an in-progress recording survives the minimize/restore cycle, exactly like
 * the chat layer. It sets a `recording` participant attribute so EVERY client can
 * show a recording banner (see roomShared.useIsAnyoneRecording).
 *
 * status: idle | starting | recording | stopping | processing | ready | failed
 */

const API_URL = process.env.REACT_APP_BACKEND_URL;

const token = () =>
  (typeof window !== "undefined" ? localStorage.getItem("ultradia-token") : null) || "";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pickMimeType = () => {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c)) return c;
    } catch {
      /* isTypeSupported can throw on some browsers */
    }
  }
  return "";
};

export const useMeetingRecorder = ({ roomName, roomLabel } = {}) => {
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();

  const [enabled, setEnabled] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState(null);
  const [summary, setSummary] = useState(null);
  const [recordingId, setRecordingId] = useState(null);
  const [reportable, setReportable] = useState(false);
  const [startedAt, setStartedAt] = useState(null);
  const [reporting, setReporting] = useState({
    eligible: false,
    group_id: null,
    group_name: null,
    organization_name: null,
    transcript_retention_days: 90,
    access_notice: null,
    groups: [],
  });

  // Imperative machinery kept in refs so the segment/rotation callbacks always
  // read live values without re-subscribing.
  const roomRef = useRef(room);
  const lpRef = useRef(localParticipant);
  const recIdRef = useRef(null);
  const recordingRef = useRef(false);
  const audioCtxRef = useRef(null);
  const destRef = useRef(null);
  const sourcesRef = useRef(new Map()); // trackSid -> MediaStreamAudioSourceNode
  const recorderRef = useRef(null);
  const rotateTimerRef = useRef(null);
  const pollTimerRef = useRef(null);
  const chunkIndexRef = useRef(0);
  const uploadedCountRef = useRef(0);
  const pendingUploadsRef = useRef([]);
  const rosterRef = useRef([]);
  const rosterIdsRef = useRef([]);
  const mimeRef = useRef("");
  const segmentMsRef = useRef(5 * 60 * 1000);
  const maxBytesRef = useRef(24 * 1024 * 1024);
  const minSecondsRef = useRef(180); // min conversation length to bother summarizing
  const startedAtRef = useRef(null); // imperative copy of start time for the stop check
  const tooShortRef = useRef(false); // set at stop when the session was under the min

  useEffect(() => { roomRef.current = room; }, [room]);
  useEffect(() => { lpRef.current = localParticipant; }, [localParticipant]);

  // One-shot config check: is the feature on for me + is transcription wired up.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`${API_URL}/api/recordings/config`, {
          headers: { Authorization: `Bearer ${token()}` },
        });
        if (!res.ok || !alive) return;
        const j = await res.json();
        if (!alive) return;
        setEnabled(!!j.enabled);
        setConfigured(!!j.transcription_configured);
        setReporting((current) => ({ ...current, ...(j.reporting || {}) }));
        if (j.segment_target_ms) segmentMsRef.current = j.segment_target_ms;
        if (j.max_chunk_bytes) maxBytesRef.current = j.max_chunk_bytes;
        if (j.min_conversation_seconds) minSecondsRef.current = j.min_conversation_seconds;
      } catch {
        /* feature stays hidden */
      }
    })();
    return () => { alive = false; };
  }, []);

  // ---- WebAudio mixing graph ------------------------------------------------
  const collectAudioTracks = useCallback(() => {
    const r = roomRef.current;
    const out = [];
    if (!r) return out;
    const pushPub = (pub, sidPrefix) => {
      const t = pub && pub.track;
      const mst = t && t.mediaStreamTrack;
      if (mst && (t.kind === "audio" || mst.kind === "audio")) {
        out.push({ sid: `${sidPrefix}:${pub.trackSid || pub.source || mst.id}`, mst });
      }
    };
    try {
      r.localParticipant?.audioTrackPublications?.forEach((pub) => pushPub(pub, "local"));
    } catch { /* no local audio yet */ }
    try {
      r.remoteParticipants?.forEach((rp) => {
        rp.audioTrackPublications?.forEach((pub) => {
          if (pub.isSubscribed) pushPub(pub, rp.identity || "remote");
        });
      });
    } catch { /* no remotes */ }
    return out;
  }, []);

  const ensureGraph = useCallback(() => {
    const ctx = audioCtxRef.current;
    const dest = destRef.current;
    if (!ctx || !dest) return;
    const current = collectAudioTracks();
    const liveSids = new Set(current.map((c) => c.sid));
    // Remove sources whose track is gone.
    for (const [sid, node] of sourcesRef.current) {
      if (!liveSids.has(sid)) {
        try { node.disconnect(); } catch { /* already gone */ }
        sourcesRef.current.delete(sid);
      }
    }
    // Add newly-present tracks.
    for (const { sid, mst } of current) {
      if (sourcesRef.current.has(sid)) continue;
      try {
        const ms = new MediaStream([mst]);
        const srcNode = ctx.createMediaStreamSource(ms);
        srcNode.connect(dest);
        sourcesRef.current.set(sid, srcNode);
      } catch { /* track ended between collect + connect */ }
    }
  }, [collectAudioTracks]);

  const teardownGraph = useCallback(() => {
    if (rotateTimerRef.current) { clearInterval(rotateTimerRef.current); rotateTimerRef.current = null; }
    for (const [, node] of sourcesRef.current) {
      try { node.disconnect(); } catch { /* ignore */ }
    }
    sourcesRef.current.clear();
    try { destRef.current?.disconnect?.(); } catch { /* ignore */ }
    destRef.current = null;
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx && ctx.state !== "closed") { ctx.close().catch(() => {}); }
  }, []);

  // ---- Chunk upload ---------------------------------------------------------
  const uploadChunk = useCallback(async (blob, idx) => {
    if (!blob || blob.size === 0) return false;
    if (blob.size > maxBytesRef.current) {
      // Too big for the transcriber, skip rather than fail the whole recording.
      return false;
    }
    const id = recIdRef.current;
    if (!id) return false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const fd = new FormData();
        fd.append("index", String(idx));
        fd.append("file", blob, `chunk-${idx}.webm`);
        const res = await fetch(`${API_URL}/api/recordings/${id}/chunk`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token()}` },
          body: fd,
        });
        if (res.ok) { uploadedCountRef.current += 1; return true; }
        // Terminal server states, retrying won't help.
        if ([400, 404, 409, 413].includes(res.status)) return false;
      } catch { /* network, retry */ }
      await sleep(800 * (attempt + 1));
    }
    return false;
  }, []);

  // ---- Segment lifecycle ----------------------------------------------------
  const finishStop = useCallback(async () => {
    teardownGraph();
    setStatus("stopping");
    // Clear the recording attribute so peers' banners drop immediately.
    try { await lpRef.current?.setAttributes({ recording: "", recordingId: "", recordingReporting: "" }); } catch { /* ignore */ }
    // Wait for every queued chunk upload to settle so expected_chunks is honest.
    try { await Promise.allSettled(pendingUploadsRef.current); } catch { /* ignore */ }
    pendingUploadsRef.current = [];
    const expected = uploadedCountRef.current;
    const id = recIdRef.current;
    if (id) {
      try {
        await fetch(`${API_URL}/api/recordings/${id}/stop`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            expected_chunks: expected,
            participant_names: rosterRef.current,
            participant_user_ids: rosterIdsRef.current,
          }),
        });
      } catch { /* the server still finalizes via stale recovery on next poll */ }
    }
    setStatus("processing");
    startPolling();
  }, [teardownGraph]); // eslint-disable-line react-hooks/exhaustive-deps

  // A session under the minimum-conversation length is thrown away here: tear down the
  // mixing graph, drop everyone's "Recording" banner, and DELETE the server-side
  // recording so nothing is ever transcribed, summarized, or emailed. The server
  // enforces the same minimum as the authoritative backstop.
  const finishTooShort = useCallback(async () => {
    teardownGraph();
    try { await lpRef.current?.setAttributes({ recording: "", recordingId: "", recordingReporting: "" }); } catch { /* ignore */ }
    const id = recIdRef.current;
    if (id) {
      try {
        await fetch(`${API_URL}/api/recordings/${id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token()}` },
        });
      } catch { /* best-effort cleanup, nothing was uploaded to transcribe anyway */ }
    }
    pendingUploadsRef.current = [];
    const mins = Math.max(1, Math.round((minSecondsRef.current || 180) / 60));
    setError(
      `This Sprint was too short to summarize, recordings need at least ${mins} ` +
      "minutes of conversation."
    );
    setStatus("failed");
  }, [teardownGraph]); // eslint-disable-line react-hooks/exhaustive-deps

  const startSegment = useCallback(() => {
    const dest = destRef.current;
    if (!dest) return;
    let rec;
    try {
      rec = mimeRef.current
        ? new MediaRecorder(dest.stream, { mimeType: mimeRef.current })
        : new MediaRecorder(dest.stream);
    } catch {
      return;
    }
    const parts = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) parts.push(e.data); };
    rec.onstop = () => {
      const blob = new Blob(parts, { type: mimeRef.current || "audio/webm" });
      const idx = chunkIndexRef.current;
      chunkIndexRef.current += 1;
      // A too-short final stop is discarded without uploading the blob, so the
      // sub-minimum session is never transcribed at all (there are no rotated chunks
      // below the 5-min segment length, so this is the only audio that exists).
      if (!recordingRef.current && tooShortRef.current) {
        finishTooShort();
        return;
      }
      pendingUploadsRef.current.push(uploadChunk(blob, idx));
      if (recordingRef.current) {
        startSegment(); // rotation: immediately begin the next segment
      } else {
        finishStop();   // final stop: flush + tell the server
      }
    };
    try { rec.start(); } catch { return; }
    recorderRef.current = rec;
  }, [uploadChunk, finishStop, finishTooShort]);

  // ---- Status polling -------------------------------------------------------
  const startPolling = useCallback(() => {
    const id = recIdRef.current;
    if (!id || pollTimerRef.current) return;
    let tries = 0;
    pollTimerRef.current = setInterval(async () => {
      tries += 1;
      if (tries > 360) { // ~30 min ceiling, including bounded report-generation retries
        clearInterval(pollTimerRef.current); pollTimerRef.current = null;
        return;
      }
      try {
        const res = await fetch(`${API_URL}/api/recordings/${id}`, {
          headers: { Authorization: `Bearer ${token()}` },
        });
        if (!res.ok) return;
        const j = await res.json();
        const rec = j.recording || {};
        if (rec.status === "ready") {
          clearInterval(pollTimerRef.current); pollTimerRef.current = null;
          setSummary(rec.summary || null);
          setStatus("ready");
        } else if (rec.status === "failed") {
          clearInterval(pollTimerRef.current); pollTimerRef.current = null;
          setError(rec.error || "Could not produce a summary.");
          setStatus("failed");
        }
      } catch { /* keep polling */ }
    }, 5000);
  }, []);

  // ---- Public actions -------------------------------------------------------
  const start = useCallback(async ({
    reportingRequested = false,
    reportGroupId = null,
  } = {}) => {
    if (recordingRef.current || status === "starting") return;
    setError(null);
    setSummary(null);
    setReportable(false);
    setStatus("starting");
    mimeRef.current = pickMimeType();
    try {
      const res = await fetch(`${API_URL}/api/recordings/start`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          room_name: roomName || (roomRef.current && roomRef.current.name) || "room",
          room_label: roomLabel || null,
          consent_ack: true,
          reporting_requested: !!reportingRequested,
          report_group_id: reportingRequested
            ? (reportGroupId || reporting.group_id)
            : null,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        // 409 = someone else is already recording this room (one recording per room).
        // Not a failure, just bail back to idle; the control bar shows their banner.
        if (res.status === 409) { setStatus("idle"); return; }
        setError(j.detail || "Couldn't start recording.");
        setStatus("failed");
        return;
      }
      const j = await res.json();
      recIdRef.current = j.recording_id;
      setRecordingId(j.recording_id);
      reportingRequested = !!j.reportable;
      setReportable(!!j.reportable);
    } catch {
      setError("Network error starting the recording.");
      setStatus("failed");
      return;
    }

    // Build the mixing graph.
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtxRef.current = new Ctx();
      if (audioCtxRef.current.state === "suspended") {
        await audioCtxRef.current.resume().catch(() => {});
      }
      destRef.current = audioCtxRef.current.createMediaStreamDestination();
    } catch {
      setError("Your browser can't capture room audio for recording.");
      setStatus("failed");
      return;
    }

    chunkIndexRef.current = 0;
    uploadedCountRef.current = 0;
    pendingUploadsRef.current = [];
    ensureGraph();

    // Keep the graph in sync as people join/leave/mute.
    const r = roomRef.current;
    if (r) {
      const sync = () => ensureGraph();
      r.on(RoomEvent.TrackSubscribed, sync);
      r.on(RoomEvent.TrackUnsubscribed, sync);
      r.on(RoomEvent.LocalTrackPublished, sync);
      r.on(RoomEvent.LocalTrackUnpublished, sync);
      r.on(RoomEvent.ParticipantDisconnected, sync);
      // Stash the unbinder on the ref so stop() can detach.
      roomRef.current.__recSync = () => {
        r.off(RoomEvent.TrackSubscribed, sync);
        r.off(RoomEvent.TrackUnsubscribed, sync);
        r.off(RoomEvent.LocalTrackPublished, sync);
        r.off(RoomEvent.LocalTrackUnpublished, sync);
        r.off(RoomEvent.ParticipantDisconnected, sync);
      };
    }

    // Flag everyone's UI (merges, never clobbers handRaised/break status).
    try {
      await lpRef.current?.setAttributes({
        recording: "1",
        recordingReporting: reportingRequested ? "1" : "",
      });
    } catch { /* ignore */ }

    recordingRef.current = true;
    tooShortRef.current = false;
    startedAtRef.current = Date.now();
    setStartedAt(Date.now());
    setStatus("recording");
    startSegment();
    rotateTimerRef.current = setInterval(() => {
      const rec = recorderRef.current;
      if (recordingRef.current && rec && rec.state === "recording") {
        try { rec.stop(); } catch { /* will retry next tick */ }
      }
    }, segmentMsRef.current);
  }, [roomName, roomLabel, status, ensureGraph, startSegment, reporting]);

  // Capture both display names (for the Claude prompt) and LiveKit identities (so the
  // server can resolve every signed-in attendee to an account/email and email them the
  // recap). Identities are sent as untrusted hints; guests (guest_*) are dropped here and
  // again server-side. NAMES never leave for email use, only identities are resolved.
  const captureRoster = useCallback(() => {
    const r = roomRef.current;
    const names = [];
    const ids = [];
    if (!r) return { names, ids };
    const add = (p) => {
      const n = displayName(p);
      if (n && !names.includes(n)) names.push(n);
      const id = (p && p.identity ? String(p.identity) : "").trim();
      if (id && !id.startsWith("guest_") && !ids.includes(id)) ids.push(id);
    };
    try { add(r.localParticipant); } catch { /* ignore */ }
    try { r.remoteParticipants?.forEach(add); } catch { /* ignore */ }
    return { names: names.slice(0, 50), ids: ids.slice(0, 50) };
  }, []);

  const stop = useCallback(async () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    // Minimum-conversation rule, client side: if the host stopped before reaching the
    // minimum, route the final stop to finishTooShort so nothing is uploaded or
    // transcribed. The server enforces the same rule as the authoritative backstop
    // (e.g. for the leave-the-room path, which bypasses this check).
    const elapsedSec = startedAtRef.current ? (Date.now() - startedAtRef.current) / 1000 : 0;
    tooShortRef.current = elapsedSec < (minSecondsRef.current || 180);
    setStatus("stopping");
    { const roster = captureRoster(); rosterRef.current = roster.names; rosterIdsRef.current = roster.ids; }
    if (rotateTimerRef.current) { clearInterval(rotateTimerRef.current); rotateTimerRef.current = null; }
    try { roomRef.current && roomRef.current.__recSync && roomRef.current.__recSync(); } catch { /* ignore */ }
    const finishFinal = () => (tooShortRef.current ? finishTooShort() : finishStop());
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch { finishFinal(); } // onstop routes by tooShortRef
    } else {
      finishFinal();
    }
  }, [captureRoster, finishStop, finishTooShort]);

  const dismiss = useCallback(() => {
    if (pollTimerRef.current) { clearInterval(pollTimerRef.current); pollTimerRef.current = null; }
    setStatus("idle");
    setSummary(null);
    setError(null);
    setRecordingId(null);
    setReportable(false);
    setStartedAt(null);
    recIdRef.current = null;
  }, []);

  // On teardown (leaving the room entirely), stop a live recording so the server still
  // finalizes + emails, UNLESS it was under the minimum, in which case it's discarded
  // like a manual too-short stop (no upload, no transcription). Runs only on unmount.
  useEffect(() => {
    return () => {
      if (recordingRef.current) {
        recordingRef.current = false;
        const elapsedSec = startedAtRef.current ? (Date.now() - startedAtRef.current) / 1000 : 0;
        tooShortRef.current = elapsedSec < (minSecondsRef.current || 180);
        if (rotateTimerRef.current) { clearInterval(rotateTimerRef.current); rotateTimerRef.current = null; }
        // Freeze the roster here too, this leave-the-room path skips stop(), so without
        // this the recap would have no attendee identities to email.
        try { const roster = captureRoster(); rosterRef.current = roster.names; rosterIdsRef.current = roster.ids; } catch { /* ignore */ }
        try { roomRef.current && roomRef.current.__recSync && roomRef.current.__recSync(); } catch { /* ignore */ }
        const finishFinal = () => (tooShortRef.current ? finishTooShort() : finishStop());
        const rec = recorderRef.current;
        if (rec && rec.state !== "inactive") {
          try { rec.stop(); } catch { finishFinal(); } // onstop routes by tooShortRef
        } else {
          finishFinal();
        }
      }
      if (pollTimerRef.current) { clearInterval(pollTimerRef.current); pollTimerRef.current = null; }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    enabled,
    configured,
    status,
    error,
    summary,
    recordingId,
    reportable,
    startedAt,
    reporting,
    isRecording: status === "recording" || status === "stopping",
    start,
    stop,
    dismiss,
  };
};

export default useMeetingRecorder;
