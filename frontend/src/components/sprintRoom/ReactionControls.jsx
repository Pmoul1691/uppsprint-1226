import React, { useRef, useState } from "react";
import { RoomControlPopover } from "./RoomControlPopover";
import { Smile, ThumbsUp, Sparkles, Flame, Heart, Laugh, Hand, Zap } from "lucide-react";
import { useRoomRealtime } from "./RoomRealtimeProvider";

const REACTIONS = [
  { value: "\u{1F44D}", label: "Like", Icon: ThumbsUp },
  { value: "\u{1F389}", label: "Celebrate", Icon: Sparkles },
  { value: "\u{1F525}", label: "Strong", Icon: Flame },
  { value: "\u{1F44F}", label: "Well done", Icon: Hand },
  { value: "\u{2764}\u{FE0F}", label: "Care", Icon: Heart },
  { value: "\u{1F602}", label: "Laugh", Icon: Laugh },
  { value: "\u{1F4AF}", label: "Excellent", Icon: Zap },
  { value: "\u{1F64C}", label: "Support", Icon: ThumbsUp },
];

/* Control-bar button that opens an icon picker and broadcasts a reaction over
 * the data channel. Self-contained; only renders when the realtime layer is
 * available. `buttonClass` is supplied by RoomChrome for visual consistency. */
export const ReactionControls = ({ buttonClass }) => {
  const rt = useRoomRealtime();
  const [open, setOpen] = useState(false);
  const anchorRef = useRef(null);
  if (!rt) return null;
  return (
    <div className="relative">
      <button
        ref={anchorRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        data-testid="sprint-room-reactions-btn"
        aria-haspopup="true"
        aria-expanded={open}
        title="Send a reaction"
        className={buttonClass}
      >
        <Smile size={16} />
      </button>
      {open && (
          <RoomControlPopover
            anchorRef={anchorRef}
            onClose={() => setOpen(false)}
            width={320}
            label="Send a reaction"
             className="flex flex-wrap justify-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)] p-1.5 text-[var(--ink)] shadow-xl"
            testId="sprint-room-reactions-popover"
          >
             {REACTIONS.map(({ value, label, Icon }) => (
              <button
                 key={value}
                type="button"
                 onClick={() => { rt.sendReaction(value); setOpen(false); }}
                 className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--paper)] hover:text-[var(--ink)]"
                 data-testid={`sprint-room-reaction-${value}`}
                 aria-label={label}
                 title={label}
              >
                 <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            ))}
          </RoomControlPopover>
      )}
    </div>
  );
};

export default ReactionControls;
