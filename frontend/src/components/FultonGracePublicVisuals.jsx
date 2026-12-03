import SharedRoomPreview from "./shared/SharedRoomPreview";

// Legacy exports resolve to the shared illustrative Room view. They remain
// available for older partner-page imports without introducing site-specific art.
export function FultonGraceHeroRoom() {
  return <SharedRoomPreview />;
}

export function LeadershipTeaser() {
  return null;
}

export const STEP_VISUALS = [];
