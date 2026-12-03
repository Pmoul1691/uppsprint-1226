import React from "react";
import { useTracks, VideoTrack } from "@livekit/components-react";
import { Track } from "livekit-client";
import { parseMeta } from "./roomShared";

/* Renders the active screen-share track (local or remote) as a large presenter
 * tile above the participant grid. Only one screen is shown at a time. Screen
 * sharing is a break/open-only affordance, enforced in RoomChrome. */
export const ScreenSharePresenter = () => {
  const screenTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);
  const active = screenTracks.find((t) => t.publication && t.publication.kind === "video");
  if (!active) return null;
  const meta = parseMeta(active.participant?.metadata);
  const who = meta?.name || active.participant?.name || active.participant?.identity || "Someone";
  return (
    <div
      className="mb-6 rounded-2xl overflow-hidden border-2 border-[var(--app-action)] bg-black aspect-video relative"
      data-testid="sprint-room-screenshare"
    >
      <VideoTrack trackRef={active} className="absolute inset-0 w-full h-full object-contain bg-black" />
      <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--app-action)] text-[var(--app-on-action)] text-[10px] font-bold tracking-wider uppercase">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--app-on-action)]" />
        {who} is sharing
      </div>
    </div>
  );
};

export default ScreenSharePresenter;
