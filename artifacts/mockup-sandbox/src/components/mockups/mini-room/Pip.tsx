// @ts-nocheck
import React from "react";
import { MiniRoomView } from "./_MiniRoom";

/* OS-level Document Picture-in-Picture window (Chrome/Edge). In the real app the
 * pip view is portaled into the browser's floating PiP window and fills it edge
 * to edge — so the iframe itself stands in for that window. MiniRoomView in pip
 * mode is h-screen/w-screen, so it fills the frame exactly as it fills the real
 * PiP window. There is no pop-out button here (you are already popped out) and
 * the primary button reads "Back to room". */
export function Pip() {
  const focusEndsAt = React.useMemo(
    () => new Date(Date.now() + 37 * 60000 + 12000).toISOString(),
    [],
  );

  return (
    <MiniRoomView
      mode="pip"
      phase="focus"
      roomKind="live"
      roomTitle="Deep Work · Morning"
      focusEndsAt={focusEndsAt}
      onReturn={() => {}}
      onLeave={() => {}}
    />
  );
}

export default Pip;
