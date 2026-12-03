import React from "react";
import { useRoomRealtime } from "./RoomRealtimeProvider";
import { Flame, Hand, Heart, Laugh, Sparkles, ThumbsUp, Zap } from "lucide-react";

const REACTION_ICONS = {
  "\u{1F44D}": ThumbsUp,
  "\u{1F389}": Sparkles,
  "\u{1F525}": Flame,
  "\u{1F44F}": Hand,
  "\u{2764}\u{FE0F}": Heart,
  "\u{1F602}": Laugh,
  "\u{1F4AF}": Zap,
  "\u{1F64C}": ThumbsUp,
};

/* Deterministic horizontal position per reaction id so a given reaction keeps
 * its lane for its whole lifetime (no jitter on re-render). Range ~12%–76%. */
const leftFor = (id) => {
  const s = String(id);
  let sum = 0;
  for (let i = 0; i < s.length; i += 1) sum += s.charCodeAt(i);
  return 12 + (sum % 64);
};

/* Floating reaction icons. Absolutely positioned + pointer-events-none so it
 * never blocks the video area. Mounted inside the (relative) main stage in
 * RoomChrome. Reactions self-expire from the provider after their TTL. */
export const ReactionsOverlay = () => {
  const rt = useRoomRealtime();
  if (!rt || !rt.reactions || rt.reactions.length === 0) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden z-20"
      aria-hidden="true"
      data-testid="sprint-room-reactions-overlay"
    >
      <style>{`@keyframes ultradiaReactionFloat{0%{transform:translateY(0) scale(.5);opacity:0}12%{opacity:1;transform:translateY(-8%) scale(1)}100%{transform:translateY(-78%) scale(1.12);opacity:0}}`}</style>
      {rt.reactions.map((r) => (
        (() => {
          const ReactionIcon = REACTION_ICONS[r.emoji] || Sparkles;
          return (
        <div
          key={r.id}
          className="absolute bottom-8 flex flex-col items-center"
          style={{ left: `${leftFor(r.id)}%`, animation: "ultradiaReactionFloat 4.5s ease-out forwards" }}
        >
          <ReactionIcon className="h-9 w-9 text-[var(--app-action)] drop-shadow-lg" strokeWidth={1.5} />
          <span className="mt-1 rounded-full bg-[color-mix(in_srgb,var(--ink)_80%,transparent)] px-2 py-1 text-xs font-sans text-white whitespace-nowrap">
            {r.senderName}
          </span>
        </div>
          );
        })()
      ))}
    </div>
  );
};

export default ReactionsOverlay;
