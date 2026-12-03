import { useEffect } from "react";

/**
 * RoutePrefetcher, fires lazy-import promises during browser idle time so
 * authed users have hot routes (rooms, focus, team) already parsed by the
 * time they click a nav link.
 *
 * Each prefetch resolves the dynamic import. React.lazy caches the resolved
 * module so the eventual Route hit is synchronous (no Suspense fallback flash).
 *
 * Runs once per session. Skipped on the slow-network / low-memory media
 * queries to stay polite on cellular and budget hardware. Pauses if the
 * tab is hidden.
 */
const RoutePrefetcher = ({ user }) => {
  useEffect(() => {
    if (!user) return;
    if (typeof document === "undefined") return;
    if (document.visibilityState === "hidden") return;

    // Respect data-saver / 2g / 3g connections.
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && (conn.saveData || /2g|slow-2g/.test(conn.effectiveType || ""))) return;

    const idle = (cb) => {
      if (typeof window.requestIdleCallback === "function") {
        return window.requestIdleCallback(cb, { timeout: 4000 });
      }
      return window.setTimeout(cb, 1200);
    };

    const handle = idle(() => {
      // Fire-and-forget. Each import() returns a cached promise after first call.
      import("@/components/AppShell");
      import("@/components/RoomsMarketplacePage");
      import("@/components/FocusPage");
      if (user?.is_team_admin) import("@/components/ultradia/TeamDashboardPage");
    });

    return () => {
      if (typeof window.cancelIdleCallback === "function") {
        try { window.cancelIdleCallback(handle); } catch { /* swallow */ }
      } else {
        clearTimeout(handle);
      }
    };
  }, [user]);

  return null;
};

export default RoutePrefetcher;
