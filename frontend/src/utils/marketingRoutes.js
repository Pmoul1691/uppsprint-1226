// Public marketing routes (mirror of marketing/routes.ts). The CRA app uses this
// to scope the warm `.theme-warm` visual system to PUBLIC pages only, the
// logged-in app surface keeps its Material look. Keep in lockstep with
// marketing/routes.ts and backend/seo_meta.py PUBLIC_PAGES.
const MARKETING_PATHS = new Set([
  "/focus-sprint-app-for-real-estate-agents",
  "/upsprint-vs-sisu-follow-up-boss",
  "/what-is-the-ultradian-method",
  "/method",
  "/science",
  "/how-it-works",
  "/privacy",
  "/terms",
  "/sms",
  "/book",
  "/faq",
  "/features",
  "/pricing",
  "/about",
  "/community",
  "/circles",
  "/integrations",
  "/why-ultradia",
  "/collaborative-accountability",
  "/ultradian-rhythm-productivity",
  "/team-accountability-software",
  "/ultradia-vs-focusmate",
  "/ultradian-vs-pomodoro",
  "/ultradian-vs-time-blocking",
  "/blog",
  "/focusmate-alternative",
  "/for-real-estate-agents",
  "/for-sales",
  "/for-founders",
  "/for-students",
  "/for-small-business",
  "/for-coaches-consultants",
  "/caveday-alternative",
  "/virtual-coworking-on-zoom",
  "/ultradia-vs-zoom",
  "/ultradia-vs-google-meet",
  "/body-doubling-for-adhd",
  "/what-is-body-doubling",
  "/what-is-virtual-coworking",
  "/the-90-minute-cycle",
  "/pomodoro-vs-90-minute-cycle",
  "/flow-club-alternative",
  "/best-body-doubling-apps",
]);

// Returns true when `pathname` should render with the warm marketing theme.
// "/" is marketing only for anonymous visitors (logged-in => app shell).
export function isMarketingPath(pathname, isLoggedIn) {
  if (!pathname) return false;
  const path =
    pathname !== "/" && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  if (path === "/") return !isLoggedIn;
  if (path === "/blog" || path.startsWith("/blog/")) return true;
  // Auth pages carry the shared marketing nav/footer, so they render warm too.
  // (Visual-theme-only special case, auth is NOT a prerendered/SEO page, so it
  // stays out of MARKETING_PATHS / routes.ts / seo_meta.py PUBLIC_PAGES.)
  if (path === "/auth" || path === "/login") return true;
  return MARKETING_PATHS.has(path);
}
