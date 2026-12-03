import React, { useLayoutEffect, useRef } from "react";

/**
 * Shared responsive shell for the room controls in both presentations.
 * It deliberately doesn't clip overflow: device/reaction popovers are anchored
 * to their controls and need to remain visible above the toolbar.
 */
export const RoomToolbarSurface = ({ children, tone = "dark", testId }) => {
  const dark = tone === "dark";
  const toolbarRef = useRef(null);
  useLayoutEffect(() => {
    if (dark) return undefined;
    const measure = () => {
      const rect = toolbarRef.current?.getBoundingClientRect();
      if (!rect) return;
      document.documentElement.style.setProperty(
        '--upsprint-room-toolbar-clearance',
        `${Math.max(0, window.innerHeight - rect.top) + 16}px`,
      );
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (toolbarRef.current) observer?.observe(toolbarRef.current);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      document.documentElement.style.removeProperty('--upsprint-room-toolbar-clearance');
    };
  }, [dark]);
  return (
    <div
      ref={toolbarRef}
      className={`relative inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl px-2 py-2 sm:gap-2 sm:px-3 ${
        dark
          ? "bg-[var(--surface)] ring-1 ring-[var(--line)]"
          : "bg-[var(--surface)] ring-1 ring-[var(--line)] backdrop-blur"
      }`}
      data-testid={testId}
      role="group"
      aria-label="Meeting controls"
    >
      {children}
    </div>
  );
};

export default RoomToolbarSurface;
