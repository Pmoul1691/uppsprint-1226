import React from "react";
import UltradianDial from "../../UltradianDial";

export const RoomSoloFocus = ({
  remaining,
  phase,
  executeMin,
  recoverMin,
  task,
  currentTaskControls,
  inviteControl,
}) => {
  const title = typeof task === "string" ? task : task?.title;
  const recovery = phase === "recovery" || phase === "break";
  const dialPhase = recovery ? "recovery" : "execution";

  return (
    <section className="flex min-h-0 w-full flex-col items-center justify-center overflow-y-auto px-4 py-5 text-center text-[var(--room-text)] sm:px-8 sm:py-7" data-testid="room-solo-focus">
      <div className="flex w-full flex-col items-center">
        <UltradianDial
          remaining={remaining}
          phase={dialPhase}
          executeMin={executeMin}
          recoverMin={recoverMin}
          dialClassName="h-[280px] w-[280px] max-w-full sm:h-[340px] sm:w-[340px]"
          showLegend={false}
          label={recovery ? "left in recovery" : "left in focus"}
          countdownTestId="room-solo-focus-countdown"
          execColor="var(--room-accent, var(--app-action))"
        />
        <div className="mt-4 w-full max-w-2xl">
          {title && (
            <h1 className="break-words text-xl font-semibold leading-snug text-[var(--room-text)] sm:text-2xl" data-testid="room-solo-focus-task">
              {title}
            </h1>
          )}
          {currentTaskControls && <div className="mt-4">{currentTaskControls}</div>}
        </div>
        <div className="mt-6 w-full max-w-xl">
          <p className="mb-3 text-sm text-[var(--room-secondary)]">
            {recovery ? "Take a breath. Your next focus round is here when you are." : "Settle into one clear task. A teammate can join when you are ready."}
          </p>
          {inviteControl}
        </div>
      </div>
    </section>
  );
};

export default RoomSoloFocus;
