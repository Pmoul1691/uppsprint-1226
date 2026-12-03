/* dockStack, tiny shared coordinator so the persistent Sprint Room dock and the
 * FloatingTimer sprint pill can stack bottom-right without overlapping.
 *
 * How it works (deliberately minimal, no context/prop drilling across the two
 * independently-mounted trees):
 *   - FloatingTimer, while it is rendered, publishes its live height PLUS a gap to
 *     a global CSS custom property `--ultradia-dock-lift` on <html>, and clears it
 *     on unmount.
 *   - The Sprint Room dock, ONLY when sitting at its default (never-dragged)
 *     bottom-right anchor, adds that lift to its base bottom inset so it floats
 *     above the pill. Once dragged, the dock uses its persisted absolute position
 *     and ignores the pill entirely.
 *
 * A CSS var is the cleanest shared channel here: it needs no React wiring between
 * the two independently-mounted subtrees, survives route changes, and degrades
 * gracefully to 0 when the pill isn't mounted (calc() reads the fallback). */

const DOCK_LIFT_VAR = "--ultradia-dock-lift";
export const DOCK_STACK_GAP = 16; // px breathing room between the two cards
const DOCK_BASE_BOTTOM = 24; // px, ≈ Tailwind bottom-6

/** Publish how far the dock must lift to clear the pill (pill height + gap). */
export const setPillHeight = (px) => {
  if (typeof document === "undefined") return;
  const n = Number(px);
  if (Number.isFinite(n) && n > 0) {
    document.documentElement.style.setProperty(
      DOCK_LIFT_VAR,
      `${Math.round(n) + DOCK_STACK_GAP}px`,
    );
  } else {
    document.documentElement.style.removeProperty(DOCK_LIFT_VAR);
  }
};

/** Clear the published lift (call on FloatingTimer unmount). */
export const clearPillHeight = () => {
  if (typeof document === "undefined") return;
  document.documentElement.style.removeProperty(DOCK_LIFT_VAR);
};

/* The dock's default bottom offset = base inset + lift-above-pill (0 when no
 * pill). A live calc() so the dock re-lays out for free if the pill mounts or
 * unmounts after the dock renders. */
export const dockBottomOffsetStyle = () => ({
  bottom: `calc(${DOCK_BASE_BOTTOM}px + var(${DOCK_LIFT_VAR}, 0px))`,
  right: `${DOCK_BASE_BOTTOM}px`,
});
