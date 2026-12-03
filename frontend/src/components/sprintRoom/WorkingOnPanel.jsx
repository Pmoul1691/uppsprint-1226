import React from "react";
import { useParticipants } from "@livekit/components-react";
import { parseMeta, useRoomTick } from "./roomShared";

/* Shared right-rail roster for Live Rooms: shows every participant and the
 * commitments they stated (read from their LiveKit metadata, live-updated).
 * Theme-aware styling matched to the room interior. */
export const WorkingOnPanel = ({ roomTitle, onSelectOwnCommitment }) => {
  const participants = useParticipants();
  useRoomTick();
  return (
    <aside
      className="hidden lg:flex flex-col border-r border-[var(--line)] bg-[var(--canvas)] text-[var(--ink)] p-8 overflow-auto"
      data-testid="live-room-roster"
      aria-label="Who's working on what"
    >
      <p className="font-sans text-[10px] font-bold tracking-[0.22em] uppercase text-[var(--app-action)] mb-1">
        Who&rsquo;s working on what
      </p>
      {roomTitle && (
        <p className="font-sans text-sm text-[var(--ink-2)] mb-6">{roomTitle}</p>
      )}
      <div className="space-y-6">
        {participants.map((p) => {
          const meta = parseMeta(p.metadata);
          const commits = (meta && Array.isArray(meta.commitments)) ? meta.commitments : [];
          return (
            <div key={p.identity} data-testid={`live-room-roster-${p.identity}`}>
              <p className="font-sans text-sm font-semibold text-[var(--ink)] mb-1.5">
                {meta?.name || p.identity}
              </p>
              {commits.length ? (
                <ul className="space-y-1">
                  {commits.slice(0, 3).map((c, i) => {
                    const done = Array.isArray(meta?.completed) && meta.completed.includes(c);
                    return (
                      <li key={i} className={`flex items-start gap-2 font-sans text-xs leading-snug ${done ? "text-[var(--ink-3)] line-through" : "text-[var(--ink-2)]"}`}>
                        {done ? (
                          <svg className="mt-0.5 h-3 w-3 shrink-0 text-[var(--recovery-text)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                        ) : (
                          <span className="mt-1 h-1 w-1 rounded-full bg-[var(--app-action)] shrink-0" />
                        )}
                        {p.isLocal && onSelectOwnCommitment && !done
                          ? <button type="button" onClick={() => onSelectOwnCommitment(c)}
                              className="min-h-11 text-left underline decoration-dotted underline-offset-4"
                              aria-label={`Load ${c} in the timer`}>{c}</button>
                          : <span>{c}</span>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="font-sans text-xs italic text-[var(--ink-3)]">Heads down.</p>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-auto pt-12 font-sans text-[11px] italic text-[var(--ink-3)] leading-snug">
        Any recap recording is announced. Muted by default. Unmute yourself any time.
      </p>
    </aside>
  );
};

export default WorkingOnPanel;
