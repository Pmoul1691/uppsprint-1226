import { type RouteConfig, route, index } from "@react-router/dev/routes";

// Public marketing routes prerendered into the island. Paths are relative to
// `appDirectory` (marketing/). Each must also exist in backend/seo_meta.py
// PUBLIC_PAGES (serving gate + sitemap) and in marketing/seo.ts (per-route head).
// "/" (home index) is prerendered as the anonymous landing page; a pre-paint
// script in root.tsx bounces logged-in visitors to the CRA app.
export default [
  index("routes/home.tsx"),
  route("focus-sprint-app-for-real-estate-agents", "routes/focus-sprint-app-for-real-estate-agents.tsx"),
  route("upsprint-vs-sisu-follow-up-boss", "routes/upsprint-vs-sisu-follow-up-boss.tsx"),
  route("what-is-the-ultradian-method", "routes/what-is-the-ultradian-method.tsx"),
  route("method", "routes/method.tsx"),
  route("science", "routes/science.tsx"),
  route("how-it-works", "routes/how-it-works.tsx"),
  route("privacy", "routes/privacy.tsx"),
  route("terms", "routes/terms.tsx"),
  route("sms", "routes/sms.tsx"),
  route("book", "routes/book.tsx"),
  route("faq", "routes/faq.tsx"),
  route("features", "routes/features.tsx"),
  route("pricing", "routes/pricing.tsx"),
  route("about", "routes/about.tsx"),
  route("community", "routes/community.tsx"),
  route("circles", "routes/circles.tsx"),
  route("integrations", "routes/integrations.tsx"),
  route("claude-connector", "routes/claude-connector.tsx"),
  route("why-ultradia", "routes/why-ultradia.tsx"),
  route("collaborative-accountability", "routes/collaborative-accountability.tsx"),
  route("ultradian-rhythm-productivity", "routes/ultradian-rhythm-productivity.tsx"),
  route("team-accountability-software", "routes/team-accountability-software.tsx"),
  route("ultradia-vs-focusmate", "routes/ultradia-vs-focusmate.tsx"),
  route("ultradian-vs-pomodoro", "routes/ultradian-vs-pomodoro.tsx"),
  route("ultradian-vs-time-blocking", "routes/ultradian-vs-time-blocking.tsx"),
  route("blog", "routes/blog.tsx"),
  route("blog/:slug", "routes/blog.slug.tsx"),
  route("focusmate-alternative", "routes/focusmate-alternative.tsx"),
  route("for-real-estate-agents", "routes/for-real-estate-agents.tsx"),
  route("for-sales", "routes/for-sales.tsx"),
  route("for-founders", "routes/for-founders.tsx"),
  route("for-students", "routes/for-students.tsx"),
  route("for-small-business", "routes/for-small-business.tsx"),
  route("for-coaches-consultants", "routes/for-coaches-consultants.tsx"),
  route("caveday-alternative", "routes/caveday-alternative.tsx"),
  route("virtual-coworking-on-zoom", "routes/virtual-coworking-on-zoom.tsx"),
  route("ultradia-vs-zoom", "routes/ultradia-vs-zoom.tsx"),
  route("ultradia-vs-google-meet", "routes/ultradia-vs-google-meet.tsx"),
  route("body-doubling-for-adhd", "routes/body-doubling-for-adhd.tsx"),
  route("what-is-body-doubling", "routes/what-is-body-doubling.tsx"),
  route("what-is-virtual-coworking", "routes/what-is-virtual-coworking.tsx"),
  route("the-90-minute-cycle", "routes/the-90-minute-cycle.tsx"),
  route("pomodoro-vs-90-minute-cycle", "routes/pomodoro-vs-90-minute-cycle.tsx"),
  route("flow-club-alternative", "routes/flow-club-alternative.tsx"),
  route("best-body-doubling-apps", "routes/best-body-doubling-apps.tsx"),
  // Catch-all: client-side navigation to any path the island does NOT own
  // (e.g. /auth, /app, /rooms) hands off to the CRA app via a full page load.
  route("*", "routes/catchall.tsx"),
] satisfies RouteConfig;
