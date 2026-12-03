import React, { createContext, useContext, useCallback, useEffect, useRef, useState } from "react";
import { useDataChannel, useLocalParticipant } from "@livekit/components-react";
import {
  ROOM_DATA_TOPIC,
  ROOM_NS,
  MAX_CHAT_LEN,
  MAX_EMOJI_LEN,
  encodeRoomData,
  decodeRoomData,
  displayName,
} from "./roomShared";
import { useMeetingRecorder } from "./useMeetingRecorder";

/* ------------------------- RoomRealtimeProvider ---------------------------
 * Owns the in-room realtime layer (chat + reactions) over a single LiveKit
 * data-channel topic. Mounted INSIDE <LiveKitRoom> but OUTSIDE the minimized
 * conditional in SprintRoomContext, so it keeps receiving messages while the
 * room is docked/minimized (RoomChrome unmounts on minimize). Chat + reactions
 * are ephemeral (never persisted); raise-hand is handled via participant
 * attributes (see roomShared) so it survives minimize/restore on its own. */

const RoomRealtimeContext = createContext(null);
export const useRoomRealtime = () => useContext(RoomRealtimeContext);

let _seq = 0;
const uid = () => `${Date.now().toString(36)}-${(_seq += 1).toString(36)}`;

const REACTION_TTL_MS = 4500;
const MAX_MESSAGES = 200;
const MAX_LIVE_REACTIONS = 40;

export const RoomRealtimeProvider = ({ children, roomName, roomLabel }) => {
  const { localParticipant } = useLocalParticipant();
  const [messages, setMessages] = useState([]);
  const [reactions, setReactions] = useState([]);
  const [unread, setUnread] = useState(0);
  const timersRef = useRef([]);

  // Host-only meeting recorder lives here (not in RoomChrome) so an in-progress
  // recording survives the minimize/restore cycle, like chat above.
  const recorder = useMeetingRecorder({ roomName, roomLabel });

  const addReaction = useCallback((r) => {
    setReactions((prev) => [...prev, r].slice(-MAX_LIVE_REACTIONS));
    const t = setTimeout(() => {
      setReactions((prev) => prev.filter((x) => x.id !== r.id));
    }, REACTION_TTL_MS);
    timersRef.current.push(t);
  }, []);

  // Inbound payloads are untrusted: decodeRoomData validates version/ns/type,
  // and we cap lengths + render text-only downstream.
  const onMessage = useCallback((msg) => {
    const obj = decodeRoomData(msg?.payload);
    if (!obj) return;
    const senderId = obj.sender?.identity || msg?.from?.identity || "";
    const senderName = obj.sender?.name || msg?.from?.name || "Someone";
    if (obj.type === "chat") {
      const text = String(obj.body?.text || "").slice(0, MAX_CHAT_LEN).trim();
      if (!text) return;
      setMessages((prev) => [
        ...prev,
        { id: obj.id || uid(), text, senderId, senderName, ts: Number(obj.ts) || Date.now(), mine: false },
      ].slice(-MAX_MESSAGES));
      setUnread((n) => n + 1);
    } else if (obj.type === "reaction") {
      const emoji = String(obj.body?.emoji || "").slice(0, MAX_EMOJI_LEN);
      if (!emoji) return;
      addReaction({ id: obj.id || uid(), emoji, senderId, senderName });
    }
  }, [addReaction]);

  const { send } = useDataChannel(ROOM_DATA_TOPIC, onMessage);

  const sendChat = useCallback((raw) => {
    const text = String(raw || "").trim().slice(0, MAX_CHAT_LEN);
    if (!text || !localParticipant) return;
    const obj = {
      v: 1, ns: ROOM_NS, type: "chat", id: uid(), ts: Date.now(),
      sender: { identity: localParticipant.identity, name: displayName(localParticipant) },
      body: { text },
    };
    // Chat = reliable; the local copy is appended directly (data messages are
    // not echoed back to the sender). send() is async, swallow both sync throws
    // and async rejections so a transport hiccup never breaks the UI.
    try { Promise.resolve(send(encodeRoomData(obj), { reliable: true })).catch(() => {}); } catch { /* transport */ }
    setMessages((prev) => [
      ...prev,
      { id: obj.id, text, senderId: localParticipant.identity, senderName: obj.sender.name, ts: obj.ts, mine: true },
    ].slice(-MAX_MESSAGES));
  }, [send, localParticipant]);

  const sendReaction = useCallback((emoji) => {
    const e = String(emoji || "").slice(0, MAX_EMOJI_LEN);
    if (!e || !localParticipant) return;
    const obj = {
      v: 1, ns: ROOM_NS, type: "reaction", id: uid(), ts: Date.now(),
      sender: { identity: localParticipant.identity, name: displayName(localParticipant) },
      body: { emoji: e },
    };
    // Reactions are lossy-tolerant. send() is async, swallow sync + async errors.
    try { Promise.resolve(send(encodeRoomData(obj), { reliable: false })).catch(() => {}); } catch { /* transport */ }
    addReaction({ id: obj.id, emoji: e, senderId: localParticipant.identity, senderName: obj.sender.name });
  }, [send, localParticipant, addReaction]);

  const markChatRead = useCallback(() => setUnread(0), []);

  useEffect(() => () => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  const value = { messages, reactions, unread, sendChat, sendReaction, markChatRead, recorder };
  return <RoomRealtimeContext.Provider value={value}>{children}</RoomRealtimeContext.Provider>;
};

export default RoomRealtimeProvider;
