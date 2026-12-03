import React, { useEffect, useRef, useState } from "react";
import { useLocalParticipant } from "@livekit/components-react";
import { useRoomRealtime } from "./RoomRealtimeProvider";
import { MAX_CHAT_LEN } from "./roomShared";

const fmtTime = (ts) => {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
};

/* In-room chat. Reads messages from the realtime provider (which survives
 * minimize), renders text-only bubbles (React escapes content; payloads were
 * length-capped + validated upstream), auto-scrolls to the newest line, and
 * clears the unread badge whenever it's visible and the message count changes. */
export const RoomChatPanel = () => {
  const rt = useRoomRealtime();
  const { localParticipant } = useLocalParticipant();
  const [draft, setDraft] = useState("");
  const endRef = useRef(null);
  const count = rt ? rt.messages.length : 0;

  // Panel is only mounted while the rail is open on the chat tab, so marking
  // read on count change (incl. mount) is correct. markChatRead is stable.
  useEffect(() => { if (rt) rt.markChatRead(); }, [count]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (endRef.current) endRef.current.scrollIntoView({ block: "end" }); }, [count]);

  if (!rt) return null;
  const myId = localParticipant?.identity;
  const submit = (e) => {
    e.preventDefault();
    const t = draft.trim();
    if (!t) return;
    rt.sendChat(t);
    setDraft("");
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 overflow-auto px-4 py-3 space-y-3" data-testid="sprint-room-chat-messages">
        {rt.messages.length === 0 ? (
          <p className="font-sans text-xs text-[var(--ink-3)] italic mt-2">
            No messages yet. Say hello, chat clears when the room ends.
          </p>
        ) : (
          rt.messages.map((m) => {
            const mine = m.mine || (myId && m.senderId === myId);
            return (
              <div key={m.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                <div className="flex items-baseline gap-2 mb-0.5">
                  <span className="font-sans text-[11px] font-semibold text-[var(--ink)]">{mine ? "You" : m.senderName}</span>
                  <span className="font-sans text-[10px] text-[var(--ink-3)] tabular-nums">{fmtTime(m.ts)}</span>
                </div>
                <div
                  className={`max-w-[85%] px-3 py-2 rounded-2xl font-sans text-sm leading-snug break-words whitespace-pre-wrap ${
                    mine ? "bg-[var(--app-action)] text-[var(--app-on-action)]" : "bg-[var(--paper)] text-[var(--ink)]"
                  }`}
                >
                  {m.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="shrink-0 p-3 border-t border-[var(--line)] flex items-center gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_CHAT_LEN}
          placeholder="Message the room…"
          data-testid="sprint-room-chat-input"
          className="min-h-11 flex-1 px-3 py-2 rounded-full bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] text-base font-sans placeholder:text-[var(--ink-3)] focus:border-[var(--app-action)] outline-none"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          data-testid="sprint-room-chat-send"
          className="shrink-0 inline-flex items-center justify-center h-11 w-11 rounded-full bg-[var(--app-action)] text-[var(--app-on-action)] disabled:opacity-40 transition-opacity"
          title="Send"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>
    </div>
  );
};

export default RoomChatPanel;
