import React, { useEffect, useMemo, useState } from "react";
import { useParticipants, useTracks, VideoTrack } from "@livekit/components-react";
import { Track } from "livekit-client";
import { ParticipantTile } from "../ParticipantTile";
import { parseMeta } from "../roomShared";
import { stageLayoutFor } from "./stageLayout";

const cameraTrackFor = (tracks, participant) =>
  tracks.find((track) => track.participant?.identity === participant.identity);

const hasLiveCamera = (track) =>
  Boolean(track?.publication && track.publication.kind === "video" && !track.publication.isMuted);

export const MeetStage = ({ activeSpeakers, viewMode, memberOnlyRoom = false, onShowPeople, soloFocus, soloInviteControl }) => {
  const [isPhone, setIsPhone] = useState(() => typeof window !== "undefined" && window.innerWidth <= 767);
  const participants = useParticipants();
  const cameraTracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );
  const screenTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);
  const screenShare = screenTracks.find(
    (track) => track.publication && track.publication.kind === "video" && !track.publication.isMuted,
  );
  const featured = useMemo(() => {
    const speaking = participants.filter((participant) => activeSpeakers?.has(participant.identity));
    return speaking.find((participant) => !participant.isLocal)
      || speaking[0]
      || participants.find((participant) => !participant.isLocal)
      || participants[0]
      || null;
  }, [participants, activeSpeakers]);

  useEffect(() => {
    const update = () => setIsPhone(window.innerWidth <= 767);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  if (screenShare) {
    const metadata = parseMeta(screenShare.participant?.metadata);
    const presenter = metadata?.name || screenShare.participant?.name || screenShare.participant?.identity || "Someone";
    return (
      <div className="meet-stage meet-stage-sharing" data-testid="meet-stage-screen-share">
        <div className="meet-share-main">
          <VideoTrack trackRef={screenShare} className="meet-share-video" />
          <span className="meet-share-label">{presenter} is sharing</span>
        </div>
        <div className="meet-share-strip" aria-label="Room participants">
          {participants.map((participant) => {
            const track = cameraTrackFor(cameraTracks, participant);
            return (
              <div className="meet-share-person" key={participant.identity}>
                <ParticipantTile
                  participant={participant}
                  trackRef={track}
                  showVideo={hasLiveCamera(track)}
                  isActiveSpeaker={activeSpeakers?.has(participant.identity)}
                  fill
                  detail="compact"
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (viewMode === "speaker" && featured) {
    const others = participants.filter((participant) => participant.identity !== featured.identity);
    const featuredTrack = cameraTrackFor(cameraTracks, featured);
    return (
      <div className="meet-stage meet-stage-speaker" data-testid="meet-stage">
        <div className="meet-speaker-featured">
          <ParticipantTile
            participant={featured}
            trackRef={featuredTrack}
            showVideo={hasLiveCamera(featuredTrack)}
            isActiveSpeaker={activeSpeakers?.has(featured.identity)}
            fill
            detail="full"
          />
        </div>
        {others.length > 0 && (
          <div className="meet-speaker-strip" data-testid="sprint-room-filmstrip">
            {others.map((participant) => {
              const track = cameraTrackFor(cameraTracks, participant);
              return (
                <div className="meet-speaker-person" key={participant.identity}>
                  <ParticipantTile
                    participant={participant}
                    trackRef={track}
                    showVideo={hasLiveCamera(track)}
                    isActiveSpeaker={activeSpeakers?.has(participant.identity)}
                    fill
                    detail="compact"
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const count = participants.length;
  if (count === 1 && soloFocus && !hasLiveCamera(cameraTrackFor(cameraTracks, participants[0]))) {
    return <div className="meet-stage meet-solo-focus-stage" data-testid="meet-stage" data-layout-count="1">{soloFocus}</div>;
  }
  const layout = stageLayoutFor(count, isPhone);
  const gridStyle = {
    "--meet-columns": layout.columns,
    "--meet-rows": layout.rows,
  };
  const visibleParticipants = participants.slice(0, layout.visibleCount);

  return (
    <div
      className={`meet-stage ${viewMode === "speaker" ? "meet-stage-speaker" : ""}`}
      data-testid="meet-stage"
      data-layout-count={count}
    >
      <div className={`meet-participant-grid ${layout.mode === "solo" ? "meet-grid-solo" : ""}`} style={gridStyle}>
        {visibleParticipants.map((participant) => {
          const track = cameraTrackFor(cameraTracks, participant);
          return (
            <ParticipantTile
              key={participant.identity}
              participant={participant}
              trackRef={track}
              showVideo={hasLiveCamera(track)}
              isActiveSpeaker={activeSpeakers?.has(participant.identity)}
              fill
              detail={viewMode === "speaker" ? "full" : "condensed"}
            />
          );
        })}
        {layout.overflowCount > 0 && (
          <button
            type="button"
            className="meet-overflow-tile"
            onClick={onShowPeople}
            data-testid="meet-stage-overflow"
            aria-label={`Show ${layout.overflowCount} more participants`}
          >
            <strong>+{layout.overflowCount}</strong>
            <span>More people</span>
          </button>
        )}
      </div>
      {count === 1 && (
        <div className="meet-solo-status" data-testid={memberOnlyRoom ? "sprint-room-member-only-waiting" : "sprint-room-waiting"}>
          {soloInviteControl || (memberOnlyRoom ? "Waiting for Fulton Grace members" : "You’re the first one here. Invite your team.")}
        </div>
      )}
    </div>
  );
};

export default MeetStage;
