import React from "react";
import { useParticipants, useTracks } from "@livekit/components-react";
import { Track } from "livekit-client";
import { useRoomTick } from "./roomShared";
import { ParticipantTile } from "./ParticipantTile";

/* Grid of participant tiles. Tile rendering (camera/avatar, mic glyph, break +
 * raised-hand badges, commitments caption, active-speaker glow) lives in the
 * shared ParticipantTile so the grid and SpeakerView stay in lockstep. Data is
 * read from LiveKit metadata and live-updated via useRoomTick (mute/unmute,
 * break status, commitment edits). */

/* Column count adapts to the headcount so 2 people read as a balanced pair and
 * a full room packs in tighter. STATIC strings only, Tailwind purges any class
 * name built by interpolation. */
const gridColsFor = (n) => {
  if (n <= 1) return "grid-cols-1 max-w-xl mx-auto";
  if (n <= 4) return "grid-cols-1 sm:grid-cols-2 max-w-4xl mx-auto";
  if (n <= 9) return "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 max-w-6xl mx-auto";
  return "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4";
};

export const ParticipantGrid = ({ media, isDarkMode, phase, activeSpeakers }) => {
  const participants = useParticipants();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  useRoomTick(); // re-render on mute/unmute + attribute/metadata changes

  // Show camera tiles when there are any video tracks; fall back to avatars.
  const hasAnyVideo = tracks.some((t) => t.publication && t.publication.kind === "video");

  return (
    <div className={`grid ${gridColsFor(participants.length)} gap-3`}>
      {participants.map((p) => {
        const tile = tracks.find((t) => t.participant?.identity === p.identity);
        // Require an UNMUTED camera publication, turning the camera off mutes
        // (rather than always unpublishing) the track, so without the isMuted
        // guard the tile would show a frozen/black frame instead of the avatar.
        const showVideo = hasAnyVideo && tile && tile.publication && !tile.publication.isMuted;
        return (
          <ParticipantTile
            key={p.identity}
            participant={p}
            trackRef={tile}
            showVideo={showVideo}
            isActiveSpeaker={!!(activeSpeakers && activeSpeakers.has(p.identity))}
            detail="condensed"
          />
        );
      })}
    </div>
  );
};

export default ParticipantGrid;
