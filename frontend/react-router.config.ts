import type { Config } from "@react-router/dev/config";

// Marketing-only SSG "island". Built ALONGSIDE the existing CRA/craco app via
// a separate script (`npm run build:marketing`) into its own output directory
// (`marketing-build/`) — it never touches the CRA `build`/`start` pipeline.
//
// `ssr: false` + `prerender` = SPA mode with build-time static prerendering:
// each listed public route is rendered to real, visible HTML at build time and
// served by FastAPI, then hydrated on the client. No runtime Node process.
//
// Keep this list in sync with marketing/routes.ts (plus the "/" home index).
export default {
  appDirectory: "marketing",
  buildDirectory: "marketing-build",
  ssr: false,
  async prerender() {
    return [
      "/",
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
      "/claude-connector",
      "/why-ultradia",
      "/collaborative-accountability",
      "/ultradian-rhythm-productivity",
      "/team-accountability-software",
      "/ultradia-vs-focusmate",
      "/ultradian-vs-pomodoro",
      "/ultradian-vs-time-blocking",
      "/blog",
      "/blog/how-to-work-in-90-minute-sprints",
      "/blog/beat-the-afternoon-energy-slump",
      "/blog/body-doubling-for-focus",
      "/blog/adhd-task-initiation",
      "/blog/how-to-body-double-with-adhd",
      "/blog/adhd-time-blindness",
      "/blog/adhd-focus-better-around-others",
      "/blog/adhd-friendly-daily-routine",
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
    ];
  },
} satisfies Config;
