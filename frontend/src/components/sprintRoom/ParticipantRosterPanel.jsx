import React, { useMemo } from "react";
import { useParticipants } from "@livekit/components-react";
import { Mic, MicOff, Video, VideoOff, Hand } from "lucide-react";
import { parseMeta, useRoomTick, isHandRaised, handRaisedAt } from "./roomShared";
import { avatarColor } from "./ParticipantTile";

/* People panel: live roster with mic / camera / raised-hand / break state.
 * Raised hands sort to the top (oldest raise first), matching the queue
 * semantics people expect when they raise to speak. useRoomTick re-renders on
 * attribute/track-mute changes so the glyphs stay current. */
export const ParticipantRosterPanel = () => {
  const participants = useParticipants();
  const tick = useRoomTick();

  // LiveKit mutates participant attributes in-place, so the `participants`
  // array identity can be stable even when a hand is raised/lowered. Depend on
  // the room tick (bumped on ParticipantAttributesChanged) AND a snapshot of the
  // hand state so the queue order actually recomputes.
  const handSig = participants
    .map((p) => `${p.identity}:${isHandRaised(p) ? handRaisedAt(p) : 0}`)
    .join("|");
  const ordered = useMemo(() => {
    const arr = [...participants];
    arr.sort((a, b) => {
      const ha = isHandRaised(a);
      const hb = isHandRaised(b);
      if (ha && !hb) return -1;
      if (hb && !ha) return 1;
      if (ha && hb) return handRaisedAt(a) - handRaisedAt(b);
      return 0;
    });
    return arr;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participants, handSig, tick]);

  return (
    <div className="flex flex-col h-full min-h-0" data-testid="sprint-room-roster">
      <div className="px-4 pt-3 pb-1 shrink-0">
        <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--ink-3)]">
          In the room · {participants.length}
        </p>
      </div>
      <div className="flex-1 min-h-0 overflow-auto px-3 pb-3 space-y-1">
        {ordered.map((p) => {
          const meta = parseMeta(p.metadata);
          const name = meta?.name || p.identity;
          const micOff = !p.isMicrophoneEnabled;
          const camOff = !p.isCameraEnabled;
          const handUp = isHandRaised(p);
          const onBreak = (p.attributes && p.attributes.status) === "break";
          return (
            <div
              key={p.identity}
              className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-[var(--paper)]"
              data-testid={`sprint-room-roster-${p.identity}`}
            >
              <span
                className="h-8 w-8 shrink-0 rounded-full flex items-center justify-center bg-[var(--room-avatar)] text-white text-sm font-medium"
                style={{ backgroundColor: avatarColor(p.identity) }}
              >
                {(name || "?").charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-sans text-sm text-[var(--ink)] truncate">
                  {name}
                  {p.isLocal && <span className="text-[var(--ink-3)]"> (you)</span>}
                </p>
                {meta?.occupation && (
                  <p className="font-sans text-[11px] text-[var(--app-action)] truncate">{meta.occupation}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onBreak && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent-wash)] text-[var(--app-action)] text-[9px] font-semibold tracking-wider">
                    BREAK
                  </span>
                )}
                {handUp && (
                  <Hand size={14} className="text-[var(--app-action)]" data-testid={`sprint-room-roster-hand-${p.identity}`} />
                )}
                {micOff ? <MicOff size={14} className="text-[var(--error)]" /> : <Mic size={14} className="text-[var(--ink-2)]" />}
                {camOff ? <VideoOff size={14} className="text-[var(--ink-3)]" /> : <Video size={14} className="text-[var(--ink-2)]" />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ParticipantRosterPanel;
