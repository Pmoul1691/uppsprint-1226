import React, { useMemo } from "react";
import { useParticipants, useTracks } from "@livekit/components-react";
import { Track } from "livekit-client";
import { useRoomTick } from "./roomShared";
import { ParticipantTile } from "./ParticipantTile";

/* Speaker view: one large featured tile + a horizontal filmstrip of everyone
 * else. The featured slot prefers a remote active speaker, then any active
 * speaker, then the first remote participant, then yourself, so a solo user
 * still sees their own tile big. Mirrors ParticipantGrid's track-resolution so
 * camera/avatar behavior is identical across views. */
export const SpeakerView = ({ media, activeSpeakers }) => {
  const participants = useParticipants();
  const tracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );
  useRoomTick();

  const hasAnyVideo = tracks.some((t) => t.publication && t.publication.kind === "video");
  const trackFor = (p) => tracks.find((t) => t.participant?.identity === p.identity);
  const showVideoFor = (p) => {
    const t = trackFor(p);
    return !!(hasAnyVideo && t && t.publication && !t.publication.isMuted);
  };

  const featured = useMemo(() => {
    const speaking = participants.filter((p) => activeSpeakers && activeSpeakers.has(p.identity));
    const remoteSpeaking = speaking.find((p) => !p.isLocal);
    if (remoteSpeaking) return remoteSpeaking;
    if (speaking[0]) return speaking[0];
    const remote = participants.find((p) => !p.isLocal);
    return remote || participants[0] || null;
  }, [participants, activeSpeakers]);

  if (!featured) return null;
  const others = participants.filter((p) => p.identity !== featured.identity);

  return (
    <div className="flex flex-col gap-3" data-testid="sprint-room-speaker-view">
      <div className="w-full aspect-video">
        <ParticipantTile
          participant={featured}
          trackRef={trackFor(featured)}
          showVideo={showVideoFor(featured)}
          isActiveSpeaker={!!(activeSpeakers && activeSpeakers.has(featured.identity))}
          fill
          detail="full"
        />
      </div>
      {others.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1" data-testid="sprint-room-filmstrip">
          {others.map((p) => (
            <div key={p.identity} className="w-40 shrink-0">
              <ParticipantTile
                participant={p}
                trackRef={trackFor(p)}
                showVideo={showVideoFor(p)}
                isActiveSpeaker={!!(activeSpeakers && activeSpeakers.has(p.identity))}
                detail="compact"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SpeakerView;
