// @ts-nocheck
import React from "react";
import { MiniRoomView } from "./_MiniRoom";

/* In-app draggable floating dock (works in every browser). MiniRoomView is the
 * real view; here it is wrapped exactly like the app's MinimizedDock — a rounded,
 * shadowed card floating over the workspace. dragHandleProps is a truthy object
 * so the header shows the grab cursor + grip handle, as it does when docked. */
export function Dock() {
  const focusEndsAt = React.useMemo(
    () => new Date(Date.now() + 37 * 60000 + 12000).toISOString(),
    [],
  );

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center p-10"
      style={{
        background:
          "radial-gradient(120% 120% at 80% 0%, #e8eaed 0%, #f1f3f4 45%, #dfe1e5 100%)",
      }}
    >
      <div className="relative">
        <div className="w-[312px] rounded-2xl overflow-hidden border border-[#3c4043] shadow-[0_24px_70px_-16px_rgba(0,0,0,0.55)]">
          <MiniRoomView
            mode="dock"
            phase="focus"
            roomKind="live"
            roomTitle="Deep Work · Morning"
            focusEndsAt={focusEndsAt}
            dragHandleProps={{}}
            onReturn={() => {}}
            onLeave={() => {}}
          />
        </div>
      </div>
    </div>
  );
}

export default Dock;
