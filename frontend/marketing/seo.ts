// Per-route <head> SEO for the marketing island.
//
// This is the frontend mirror of backend/seo_meta.py PUBLIC_PAGES (title +
// description). Keep the two in lockstep: together they are the single source of
// truth for per-route SEO. The backend list ALSO drives sitemap.xml / robots.txt
// and the FastAPI serving gate, so a route must exist in both to be served by
// the island with correct metadata.

export const SITE_URL = "https://upsprint.io";

type Page = { title: string; description: string };

const RAW_PUBLIC_PAGES: Record<string, Page> = {
  "/focus-sprint-app-for-real-estate-agents": {
    title: "Focus Sprint App for Real Estate Agents | UpSprint.io",
    description: "UpSprint.io is a focus sprint app built for real estate agents. Pick one Commitment, work it for 75 minutes, recover for 15, and let your team see it got done. 7 days free.",
  },
  "/upsprint-vs-sisu-follow-up-boss": {
    title: "UpSprint.io vs Sisu and Follow Up Boss | Tracking the Work vs Doing It",
    description: "Follow Up Boss is a real estate CRM. Sisu tracks team performance. UpSprint.io is where agents do the work, in 75-minute focus sprints their team can see. Here is how they compare.",
  },
  "/what-is-the-ultradian-method": {
    title: "What Is the Ultradian Method? Peter Moulton's 75/15 Focus System | UpSprint.io",
    description: "The Ultradian Method is a focus and execution system created by Peter Moulton: 75 minutes of focus on one Commitment, then 15 minutes of recovery, repeated 1 to 6 times a day.",
  },
  "/book": {
    title: "Free Download: Your First Day With Your Other Brain | UpSprint.io",
    description: "The free companion to The 90 Minute Business Plan by Pete Moulton. A one-day lab for handing the busywork to AI, plus every worksheet from the book, ready to print.",
  },
  "/": {
    title: "Focus & Follow-Through for Real Estate Teams | UpSprint.io",
    description:
      "Do focused work in timed Sprints with others, share Commitments and see your progress.",
  },
  "/method": {
    title: "Ultradian Method©: Focus & Recovery | UpSprint.io",
    description:
       "See how Upsprint structures a workday around 75 minutes of focused work and 15 minutes of recovery, with live rooms available throughout the day.",
  },
  "/science": {
    title: "The research behind UpSprint",
    description:
      "I did not start with the science. I started with people.",
  },
  "/how-it-works": {
    title: "How It Works | UpSprint.io",
    description:
      "Start a Sprint, choose a Commitment, and work solo or optionally in a Room with Pro. Save your Sprint, recover, and repeat with UpSprint.io.",
  },
  "/sms": {
    title: "SMS Notifications | Text Message Opt-In | Upsprint",
    description:
       "Opt in to Sprint reminders, live Room nudges and evening check-ins from UpSprint.io (1691 Inc). Up to 10 messages per week. Reply STOP to stop, HELP for help.",
  },
  "/pricing": {
    title: "Pricing | 7-Day Trial, Then $29/month | Upsprint",
    description:
       "Try UpSprint for 7 days without a card. Then choose $29/month or $265/year for Commitments, Sprints, coworking Rooms, and progress tracking. OneDay stays free.",
  },
  "/about": {
    title: "About | Built by Pete Moulton | Upsprint",
    description:
       "The team and philosophy behind Upsprint: intentional, collaborative execution built on your brain's natural 90-minute ultradian rhythms.",
  },
  "/features": {
    title: "Focus Sprints, Timers & Accountability | UpSprint.io",
    description:
      "Start a Sprint, choose a Commitment, and work solo or optionally in a Room with Pro. Record focused work, recover, and repeat with UpSprint.io.",
  },
  "/faq": {
    title: "FAQ | Ultradian Rhythms & How Upsprint Works",
    description:
      "Answers to common questions about upsprint.io: virtual coworking, collaborative accountability, transparent execution, the Ultradian Method©, and who it's for.",
  },
  "/community": {
    title: "Community | Collaborative Accountability | Upsprint",
    description:
      "Join a community of real-estate agents, sales pros, solo founders, and self-driven professionals, using the ultradian rhythm to execute together with real accountability.",
  },
  "/circles": {
    title: "Community Sprints | Focus Alongside Others | Upsprint",
    description:
       "This former page now directs members to UpSprint Community Sprints for live, saved, and scheduled focus rooms.",
  },
  "/integrations": {
    title: "Integrations | Connect Your Tools to Upsprint",
    description:
       "Connect Upsprint with the tools you already use, like calendars, tasks, and contacts, to plan and execute your ultradian work cycles.",
  },
  "/claude-connector": {
    title: "Claude Connector Documentation | UpSprint.io",
    description:
      "How to connect Claude to UpSprint, what it can read or change at your direction, what it cannot access, and how to revoke access.",
  },
  "/why-ultradia": {
    title: "Why Upsprint | Stop Executing in Isolation",
    description:
       "Solo productivity tools leave you isolated. Upsprint adds community accountability to 90-minute ultradian cycles so you actually follow through.",
  },
  "/collaborative-accountability": {
    title: "Collaborative Accountability Software | Upsprint",
    description:
      "Collaborative accountability software for focused work. See and be seen as you execute 90-minute ultradian sprints alongside your community.",
  },
  "/ultradian-rhythm-productivity": {
    title: "Ultradian Productivity: 90-Minute Cycles | UpSprint.io",
    description:
      "Boost productivity with ultradian rhythms. Work in 90-minute cycles aligned to your brain's natural focus and recovery for sustainable output.",
  },
  "/team-accountability-software": {
    title: "Team Accountability Software | Upsprint for Teams",
    description:
      "Team accountability software built on ultradian rhythms. Give remote teams transparent execution, shared focus sprints, and real-time presence.",
  },
  "/ultradia-vs-focusmate": {
    title: "Upsprint vs Focusmate | Virtual Coworking Compared (2026)",
    description:
      "UpSprint.io vs Focusmate: compare 90-minute ultradian focus sprints and community accountability with 1-on-1 body-doubling sessions to find your fit.",
  },
  "/ultradian-vs-pomodoro": {
    title: "Ultradian Method© vs Pomodoro | UpSprint.io",
    description:
      "Ultradian Method© vs the Pomodoro Technique compared: longer focus sprints with recovery versus 25-minute time-boxes. Learn which better fits your work.",
  },
  "/ultradian-vs-time-blocking": {
    title: "Ultradian Sprints vs Time Blocking | UpSprint.io",
    description:
      "Compare ultradian sprints with time blocking: schedule work around 90-minute energy cycles or task-based calendar blocks, and learn how to combine both.",
  },
  "/blog": {
    title: "Blog | Focus, Ultradian Rhythms & Deep Work | Upsprint",
    description:
      "Practical guides on ultradian rhythms, 90-minute focus sprints, beating the afternoon slump, and body doubling. Work with your brain's natural cycles, not against them.",
  },
  "/blog/how-to-work-in-90-minute-sprints": {
    title: "How to Work in 90-Minute Sprints | A Practical Guide (2026)",
    description:
      "Learn to work in 90-minute focus sprints aligned to your ultradian rhythm: run a sprint, use recovery well, and build toward a focused day.",
  },
  "/blog/beat-the-afternoon-energy-slump": {
    title: "Beat the Afternoon Energy Slump Without Caffeine (2026)",
    description:
      "The afternoon energy slump follows natural circadian and ultradian rhythms. Learn why more coffee can backfire and restore focus with recovery and 90-minute sprints.",
  },
  "/blog/body-doubling-for-focus": {
    title: "Body Doubling for Focus: How It Works | UpSprint.io",
    description:
      "Body doubling means working alongside someone whose presence helps you stay on task. Learn why it works and how to pair it with 90-minute focus sprints.",
  },
  "/blog/adhd-task-initiation": {
    title: "ADHD & Task Initiation: Why Starting Is So Hard (2026)",
    description:
      "For many people with ADHD, the hardest part of any task is starting it. Here's why task initiation is so hard, plus practical, non-clinical ways to make starting easier.",
  },
  "/blog/how-to-body-double-with-adhd": {
    title: "How to Body Double with ADHD | Practical Guide (2026)",
    description:
      "Body doubling means working alongside someone else. It's one of the most popular ADHD focus strategies. Here's how to do it, in person or virtually, and why it works.",
  },
  "/blog/adhd-time-blindness": {
    title: "ADHD & Time Blindness: How to Work With the Clock (2026)",
    description:
      "Time blindness makes it hard to feel time passing, a common ADHD experience. Learn practical, non-clinical ways to make time visible and structure your day around it.",
  },
  "/blog/adhd-focus-better-around-others": {
    title: "Why ADHD Focus Improves Around Other People (2026)",
    description:
      "Many people with ADHD focus better in a library, café, or coworking room than alone. Here's the non-clinical explanation, plus how to recreate it on demand.",
  },
  "/blog/adhd-friendly-daily-routine": {
    title: "ADHD-Friendly Daily Routine with 90-Minute Cycles (2026)",
    description:
      "A flexible, ADHD-friendly daily routine that uses 90-minute focus cycles, recovery breaks, and body doubling to structure your day without rigid scheduling.",
  },
  "/privacy": {
    title: "Privacy Policy | Upsprint",
    description: "How Upsprint collects, uses, and protects your data.",
  },
  "/terms": {
    title: "Terms of Service | Upsprint",
    description: "The terms governing your use of Upsprint.",
  },
  "/focusmate-alternative": {
    title: "Focusmate Alternative: 90-Minute Coworking | UpSprint.io",
    description:
      "Try a group coworking alternative to Focusmate: live rooms on 90-minute ultradian cycles with visible commitments for people who value follow-through. Free to start.",
  },
  "/for-real-estate-agents": {
    title: "Coworking for Real Estate Agents | UpSprint.io",
    description:
      "Turn “I'll make the calls later” into calls actually made. Join live coworking rooms for agents on 90-minute cycles with visible prospecting commitments. Free to start.",
  },
  "/for-sales": {
    title: "Sales Prospecting Accountability | UpSprint.io",
    description:
      "Follow-up is where deals die. Block your prospecting and follow-up in a live room with closers holding the same line, on 90-minute cycles. Free to start.",
  },
  "/for-founders": {
    title: "Coworking and Focus Rooms for Solo Founders | Upsprint",
    description:
      "Run your business with a team's structure and momentum, without working alone. Live 90-minute sprints, one real commitment each, your work out in the open. Free to start.",
  },
  "/for-students": {
    title: "Virtual Study Rooms & Body Doubling | UpSprint.io",
    description:
      "Open the document, panic, close it? Body double in a live study room with others heads-down in real time, on 90-minute cycles. Beat procrastination. Free to start.",
  },
  "/for-small-business": {
    title: "Focused Work Sessions for Small Teams | UpSprint.io",
    description:
      "Turn a busy office into a productive one. Set the pace with focused 90-minute work sessions, commitments visible, recovery built in. Free to start.",
  },
  "/for-coaches-consultants": {
    title: "Coworking for Consultants' Deep Work | UpSprint.io",
    description:
      "Protect the deep, billable work from a day of small fires. Live 90-minute focus sprints alongside people doing the same. Free to start.",
  },
  "/caveday-alternative": {
    title: "Caveday Alternative: 90-Minute Focus | UpSprint.io",
    description:
      "Want facilitated group focus on a science-based 90-minute rhythm? UpSprint.io offers rooms built around revenue work for results-driven execution. Free to start.",
  },
  "/virtual-coworking-on-zoom": {
    title: "Virtual Coworking on Zoom vs UpSprint.io",
    description:
      "You can cowork on Zoom or Google Meet, but a room already scheduled on a shared rhythm is easier to sustain than building your own. Free to start.",
  },
  "/ultradia-vs-zoom": {
    title: "UpSprint.io vs Zoom for Focus & Execution",
    description:
       "Zoom is built for meetings. Upsprint is built for focus and execution: live rooms on a 90-minute cycle where you commit to one task and finish it. Free to start.",
  },
  "/ultradia-vs-google-meet": {
    title: "UpSprint.io vs Google Meet for Focus",
    description:
       "Google Meet is for meetings. Upsprint is designed for focus and execution: live 90-minute work rooms where you commit to one task and finish it. Free to start.",
  },
  "/body-doubling-for-adhd": {
    title: "Body Doubling for ADHD | UpSprint.io",
    description:
      "Body doubling helps many ADHD brains start tasks they keep avoiding. Join live rooms on a 90-minute cycle, name one task, and get moving. Free to start.",
  },
  "/what-is-body-doubling": {
    title: "What Is Body Doubling? | UpSprint.io",
    description:
      "Body doubling means working alongside someone else so you actually focus and follow through. Here is what it is, why it works, and how to try it. Free to start.",
  },
  "/what-is-virtual-coworking": {
    title: "What Is Virtual Coworking? | UpSprint.io",
    description:
      "Virtual coworking means doing focused work alongside others over video, on a shared rhythm. Here is what it is and how to start. Free to start.",
  },
  "/the-90-minute-cycle": {
    title: "The 90-Minute Ultradian Cycle | UpSprint.io",
    description:
       "Your brain runs on roughly 90-minute cycles of focus and recovery. Upsprint is built on that rhythm. Here is the science and how to use it. Free to start.",
  },
  "/pomodoro-vs-90-minute-cycle": {
    title: "Pomodoro vs 90-Minute Cycle | UpSprint.io",
    description:
      "The Pomodoro Technique uses 25-minute sprints. The 90-minute ultradian cycle works with your brain's natural rhythm. Here is the difference. Free to start.",
  },
  "/flow-club-alternative": {
    title: "Flow Club Alternative | Upsprint vs Flow Club (2026)",
    description:
      "Looking for a Flow Club alternative? UpSprint.io offers drop-in group coworking on a 90-minute ultradian cycle, with recovery and visible commitments built in.",
  },
  "/best-body-doubling-apps": {
    title: "Best Body Doubling Apps (2026) | UpSprint.io",
    description:
      "An honest 2026 round-up of body doubling apps: Focusmate, Flow Club, Caveday, free options, and UpSprint.io. Find the format that fits how you focus.",
  },
};

const canonicalizeBrand = (value: string) =>
  value.replace(/Upsprint(?:\.io)?/g, "UpSprint.io");

export const PUBLIC_PAGES: Record<string, Page> = Object.fromEntries(
  Object.entries(RAW_PUBLIC_PAGES).map(([path, page]) => [
    path,
    {
      title: canonicalizeBrand(page.title),
      description: path === "/" ? page.description : canonicalizeBrand(page.description),
    },
  ]),
);

export function canonical(path: string): string {
  return SITE_URL + (path === "/" ? "/" : path);
}

// Per-route og:image overrides (mirror of backend/seo_meta.py _PAGE_OG_IMAGES
// for routes with bespoke share cards). Routes not listed fall back to the
// site-wide default card. root.tsx intentionally emits NO og:image of its own
// so each page carries exactly one social image tag set.
const DEFAULT_OG_IMAGE = "og-image.png?v=2026-06-21";
const PAGE_OG_IMAGES: Record<string, string> = {
  "/": "og-home.png?v=2026-12-04",
  "/science": "og-science.png",
  "/how-it-works": "og-how-it-works.png",
};

// Returns the React Router meta descriptor array for a public route: title,
// description, the per-page Open Graph / Twitter fields, and canonical link.
// Site-wide constants (og:type, default og:image, twitter:card, etc.) live in
// root.tsx; routes in PAGE_OG_IMAGES additionally emit their bespoke image.
export function pageMeta(path: string) {
  const page = PUBLIC_PAGES[path];
  if (!page) return [];
  const url = canonical(path);
  const { title, description } = page;
  const ogType = path.startsWith("/blog/") ? "article" : "website";
  const descriptors: Record<string, string>[] = [
    { title },
    { name: "description", content: description },
    { property: "og:type", content: ogType },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: url },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:url", content: url },
    { tagName: "link", rel: "canonical", href: url },
  ];
  const ogImage = PAGE_OG_IMAGES[path];
  const imageUrl = `${SITE_URL}/${ogImage ?? DEFAULT_OG_IMAGE}`;
  const imageAlt = path === "/"
    ? "UpSprint.io homepage showing the focused work headline and shared Sprint Room preview."
    : ogImage ? title : "UpSprint.io: live coworking on 90-minute cycles";
  descriptors.push(
    { property: "og:image", content: imageUrl },
    { property: "og:image:width", content: "1408" },
    { property: "og:image:height", content: "768" },
    { property: "og:image:alt", content: imageAlt },
    { name: "twitter:image", content: imageUrl },
    { name: "twitter:image:alt", content: imageAlt },
  );
  return descriptors;
}
