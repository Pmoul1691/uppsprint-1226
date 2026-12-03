// Data for the marketing comparison pages (rendered by ComparisonPage.jsx and
// wrapped by both CRA routes and the prerendered marketing island). Each entry's
// `path` must stay in lockstep with routes.ts, react-router.config.ts prerender(),
// seo.ts PUBLIC_PAGES, and backend/seo_meta.py PUBLIC_PAGES (the seo-lockstep
// validation guards this).
//
// Cell copy sticks to stable, verifiable facts (interval lengths, origins,
// formats). We intentionally avoid quoting competitors' exact prices, which
// change often, paid tiers are described generally instead.

import { AEO_COMPARISONS } from "./aeoPages";

export const comparisons = {
  ...AEO_COMPARISONS,
  "ultradia-vs-focusmate": {
    path: "/ultradia-vs-focusmate",
    eyebrow: "Comparison",
    h1: "UpSprint.io vs Focusmate",
    subtitle:
      "Booked 1-on-1 sessions versus a group coworking room that's already running on the 90-minute rhythm, with recovery built in.",
    metaTitle: "UpSprint.io vs Focusmate | Virtual Coworking Compared (2026)",
    metaDescription:
      "UpSprint.io vs Focusmate compared: 90-minute ultradian focus sprints with community accountability versus 1-on-1 body-doubling sessions. See which virtual coworking app fits how you work.",
    answer:
      "Focusmate and UpSprint.io are both virtual coworking tools, and they fix the same problem: focusing alone is hard. Focusmate books you a 1-on-1 session with a matched partner for 25, 50, or 75 minutes, camera on. UpSprint.io drops you into a group coworking room that is already running on the 90-minute rhythm your focus is built for, with recovery built into every cycle and your one task visible in the room. Two things decide which fits you: UpSprint.io rooms run continuously, so you drop in when you are ready instead of booking and waiting to be matched; and UpSprint.io follows the ultradian rhythm, about 75 minutes of focus then about 15 minutes of recovery, instead of an arbitrary booked timer.",
    colA: "UpSprint.io",
    colB: "Focusmate",
    rows: [
      { label: "Session format", a: "Drop into a group coworking room", b: "Book a 1-on-1 session with a matched partner" },
      { label: "Group or 1-on-1", a: "A room of people working in parallel, with commitments visible to all", b: "One partner per session, on camera" },
      { label: "Scheduling", a: "Rooms run continuously on the clock; drop in when you are ready, no booking", b: "Book a slot in advance; the system matches you with a partner" },
      { label: "Session length and recovery", a: "90-minute sprint: about 75 minutes of focus, then about 15 minutes of recovery built in", b: "25, 50, or 75 minutes, with no recovery period in the session" },
      { label: "Accountability model", a: "Name your one task; it is visible to the room and closes in the open", b: "State your goal to your partner at the start, check in at the end" },
      { label: "Method and science", a: "Built on the ultradian rhythm (Kleitman's Basic Rest-Activity Cycle); recovery is part of the design", b: "Body doubling, with no specific work and rest cycle" },
      { label: "Price", a: "7 days free, no card required. Then Pro: $29/mo or $265/yr.", b: "Free plan for limited weekly use; paid tier for unlimited sessions" },
    ],
    verdict: {
      a: {
        title: "Choose UpSprint.io if…",
        points: [
          "You want a room that is already running, so you can start now without booking or waiting for a match",
          "You work better on the 90-minute rhythm, with recovery built in rather than bolted on",
          "You want your one task visible to a room, not just stated to one partner",
          "You do many kinds of focused work (calls, writing, admin, study) and want one place for all of it",
        ],
      },
      b: {
        title: "Choose Focusmate if…",
        points: [
          "You prefer a quiet 1-on-1 partner to a group",
          "You want to book a set time and be matched automatically",
          "You like sessions as short as 25 minutes",
          "A free plan for occasional use matters more to you than a built-in focus and recovery cycle",
        ],
      },
    },
    faqs: [
      {
        q: "Is UpSprint.io a Focusmate alternative?",
        a: "Yes. Both are virtual coworking tools for people who focus better around others. The difference is format. Focusmate books you a 1-on-1 session with a matched partner. UpSprint.io gives you group rooms that run continuously on the 90-minute rhythm, with recovery built in and your one task visible to the room. If you want a partner for a booked block, Focusmate fits. If you want a room you can drop into and a focus cycle with recovery, UpSprint.io fits.",
      },
      {
        q: "How is a 90-minute sprint different from a Focusmate session?",
        a: "A Focusmate session is 25, 50, or 75 minutes on a timer you book. An UpSprint.io sprint follows the ultradian rhythm: about 75 minutes of focus, then about 15 minutes of recovery. The recovery is part of the design, so you can run several sprints across a day without burning out.",
      },
      {
        q: "Do I have to schedule a session in advance?",
        a: "No. UpSprint.io rooms run continuously, so you drop in when you are ready. Focusmate works the other way: you book a slot and get matched with a partner for that time.",
      },
    ],
    related: [
      { to: "/focusmate-alternative", label: "Focusmate Alternative" },
      { to: "/body-doubling-for-adhd", label: "Body Doubling for ADHD" },
      { to: "/what-is-virtual-coworking", label: "What is Virtual Coworking?" },
      { to: "/ultradian-vs-pomodoro", label: "Ultradian Method© vs Pomodoro" },
    ],
  },

  "ultradian-vs-pomodoro": {
    path: "/ultradian-vs-pomodoro",
    eyebrow: "Comparison",
    h1: "Ultradian Method© vs Pomodoro Technique",
    subtitle:
      "90-minute focus sprints aligned to your biology versus 25-minute time-boxes. Which interval actually fits deep work?",
    metaTitle: "Ultradian Method© vs Pomodoro | 90 vs 25-Minute Focus (2026)",
    metaDescription:
      "Ultradian Method© vs the Pomodoro Technique compared: longer focus cycles with recovery versus 25-minute time-boxes. Learn which approach better fits deep work, flow, and avoiding burnout.",
    answer:
      "The Ultradian Method© and the Pomodoro Technique are both focus systems, but they use different intervals and different logic. Pomodoro, created by Francesco Cirillo in the late 1980s, breaks work into fixed 25-minute boxes with 5-minute breaks. The Ultradian Method© uses longer sprints followed by real recovery. Pomodoro can help with getting started and completing short work; the Ultradian Method© is designed for complex work that needs time to develop.",
    colA: "Ultradian Method©",
    colB: "Pomodoro Technique",
    rows: [
      { label: "Interval length", a: "~90-minute focus sprints", b: "25-minute work intervals" },
      { label: "Basis", a: "Biology: Kleitman's Basic Rest-Activity Cycle (BRAC)", b: "Time-boxing: fixed, arbitrary 25-minute units" },
      { label: "Break", a: "~15–20 minutes of genuine recovery", b: "5-minute breaks; 15–30 minutes after four pomodoros" },
      { label: "Flow state", a: "Long enough to reach and sustain flow", b: "Can interrupt flow right as it begins" },
      { label: "Origin", a: "Nathaniel Kleitman, 1950s–60s sleep science", b: "Francesco Cirillo, late 1980s" },
      { label: "Best for", a: "Deep, complex, creative work requiring flow", b: "Procrastination, task batching, shallow work" },
      { label: "Accountability", a: "Community + visible commitments (with UpSprint.io)", b: "Solo by default" },
    ],
    verdict: {
      a: {
        title: "Choose the Ultradian Method© if…",
        points: [
          "Your work is deep and complex and needs uninterrupted flow",
          "25 minutes feels like it cuts you off right as you get going",
          "You want sustainable output that respects your energy and recovery",
        ],
      },
      b: {
        title: "Choose Pomodoro if…",
        points: [
          "You're fighting procrastination and need small, frequent wins",
          "Your tasks are short, shallow, or easy to batch",
          "A 90-minute block feels intimidating to start",
        ],
      },
    },
    faqs: [
      {
        q: "Is the Ultradian Method© better than Pomodoro?",
        a: "Neither is universally better. It depends on the work. The Ultradian Method© gives complex work more time to develop, while Pomodoro's 25-minute intervals can be useful for getting started and completing shorter work.",
      },
      {
        q: "Can I combine Pomodoro and ultradian rhythms?",
        a: "Yes. Many people use Pomodoro-style short intervals to start a task and overcome resistance, then settle into a longer ~90-minute ultradian sprint once they're in flow.",
      },
      {
        q: "How long should a focus session be?",
        a: "For deep work, around 90 minutes aligns with your brain's natural Basic Rest-Activity Cycle, followed by a genuine recovery break. For shallow or daunting tasks, shorter 25-minute Pomodoro intervals can work better.",
      },
      {
        q: "What is the ultradian rhythm?",
        a: "The ultradian rhythm is a roughly 90-minute biological cycle of focus and recovery that repeats throughout the day, first documented by sleep scientist Nathaniel Kleitman as the Basic Rest-Activity Cycle (BRAC).",
      },
    ],
    related: [
      { to: "/pomodoro-vs-90-minute-cycle", label: "Pomodoro vs 90-Minute Cycle" },
      { to: "/the-90-minute-cycle", label: "The 90-Minute Cycle" },
      { to: "/ultradian-vs-time-blocking", label: "Ultradian Sprints vs Time Blocking" },
      { to: "/for-students", label: "For Students" },
    ],
  },

  "ultradian-vs-time-blocking": {
    path: "/ultradian-vs-time-blocking",
    eyebrow: "Comparison",
    h1: "Ultradian Sprints vs Time Blocking",
    subtitle:
      "Both put structure on your day. One sizes blocks to your calendar; the other sizes them to your biology.",
    metaTitle: "Ultradian Sprints vs Time Blocking | Schedule by Energy (2026)",
    metaDescription:
      "Ultradian sprints vs time blocking compared: scheduling work around your brain's 90-minute energy cycles versus dividing the day into task-based calendar blocks. See how to combine both.",
    answer:
      "Time blocking and ultradian sprints both add structure to your day, but they're sized differently. Time blocking divides your calendar into blocks assigned to specific tasks. Block sizes vary by task. Ultradian sprints fix the block at ~90 minutes to match your brain's natural focus-and-recovery cycle, with recovery built in between. In fact, ultradian sprints are a form of energy-based time blocking: you can keep your calendar blocks but size your deep-work sessions to 90 minutes so you're scheduling around your energy, not just your to-do list.",
    colA: "Ultradian Sprints",
    colB: "Time Blocking",
    rows: [
      { label: "Block sizing", a: "Fixed ~90-minute biological cycles", b: "Variable, task-dependent blocks" },
      { label: "Organized around", a: "Your brain's energy rhythm", b: "Your calendar and task list" },
      { label: "Recovery", a: "Built-in recovery between sprints", b: "Not inherent, depends on your planning" },
      { label: "Main risk", a: "Requires protecting 90-minute windows", b: "Over-scheduling and ignoring energy dips" },
      { label: "Best for", a: "Sustained deep focus without burnout", b: "Calendar control on meeting-heavy days" },
      { label: "Can they combine?", a: "Yes, size your deep-work blocks to 90 minutes", b: "Yes, ultradian sprints are energy-based time blocks" },
      { label: "Accountability", a: "Community + visible commitments (with UpSprint.io)", b: "Solo by default" },
    ],
    verdict: {
      a: {
        title: "Lean ultradian if…",
        points: [
          "Your days are dominated by deep work, not meetings",
          "Generic calendar blocks leave you drained by mid-afternoon",
          "You want recovery baked into the schedule, not an afterthought",
        ],
      },
      b: {
        title: "Lean time blocking if…",
        points: [
          "Your day is meeting-heavy and needs tight calendar control",
          "Your tasks vary widely in length and type",
          "You're just starting to add any structure at all",
        ],
      },
    },
    faqs: [
      {
        q: "Are ultradian sprints the same as time blocking?",
        a: "They overlap. Ultradian sprints are a form of energy-based time blocking: instead of sizing blocks purely by task, you size deep-work blocks to your brain's natural ~90-minute focus-and-recovery cycle.",
      },
      {
        q: "Can I use time blocking and ultradian rhythms together?",
        a: "Yes. Keep time blocking for meetings and admin, but schedule your most important deep-work blocks as 90-minute ultradian sprints with a recovery break after each.",
      },
      {
        q: "Why size focus blocks to 90 minutes?",
        a: "Because the brain runs on a roughly 90-minute Basic Rest-Activity Cycle (BRAC). Aligning deep-work blocks to that cycle lets you reach flow and sustain it, then recover, rather than pushing through diminishing returns.",
      },
    ],
    related: [
      { to: "/the-90-minute-cycle", label: "The 90-Minute Cycle" },
      { to: "/ultradian-vs-pomodoro", label: "Ultradian Method© vs Pomodoro" },
      { to: "/for-founders", label: "For Solo Founders" },
      { to: "/for-coaches-consultants", label: "For Coaches & Consultants" },
    ],
  },

  "flow-club-alternative": {
    path: "/flow-club-alternative",
    eyebrow: "Alternative",
    h1: "The Flow Club Alternative Built on the 90-Minute Cycle",
    subtitle:
      "Host-led, scheduled coworking sessions versus drop-in group rooms already running on the 90-minute rhythm, with recovery built in.",
    metaTitle: "Flow Club Alternative | UpSprint.io vs Flow Club (2026)",
    metaDescription:
      "Looking for a Flow Club alternative? UpSprint.io runs drop-in group coworking rooms on the 90-minute ultradian cycle, with recovery built in and your one task visible to the room. See how they compare.",
    answer:
      "Flow Club and UpSprint.io are both virtual coworking tools that fix the same problem: focusing alone is hard. Flow Club runs host-led sessions you book in advance, where a live host guides goal-setting, plays music, and checks you out at the end. UpSprint.io drops you into a group room that is already running on the 90-minute ultradian rhythm, with about 75 minutes of focus then about 15 minutes of recovery, your one task visible to the room, and no host or booking required. If you want a facilitated, scheduled session, Flow Club fits. If you want a room you can drop into on a science-based focus-and-recovery cycle, UpSprint.io fits.",
    colA: "UpSprint.io",
    colB: "Flow Club",
    rows: [
      { label: "Session format", a: "Drop into a group coworking room that is already running", b: "Book a host-led session scheduled in advance" },
      { label: "Facilitation", a: "Self-directed: name your one task and go; no host required", b: "A live host guides intros, goal-setting, music, and check-out" },
      { label: "Scheduling", a: "Rooms run continuously on the clock; drop in when you are ready", b: "Browse the calendar and book a session for a set time" },
      { label: "Session length and recovery", a: "90-minute sprint: about 75 minutes of focus, then about 15 minutes of recovery built in", b: "Sessions run roughly 1 to 3 hours, with breaks set by the host" },
      { label: "Accountability model", a: "Name your one task; it is visible to the room and closes in the open", b: "Share your goals with the group at the start, recap at the end" },
      { label: "Method and science", a: "Built on the ultradian rhythm (Kleitman's Basic Rest-Activity Cycle); recovery is part of the design", b: "Facilitated body doubling; not tied to a specific focus-and-recovery cycle" },
      { label: "Price", a: "7 days free, no card required. Then Pro: $29/mo or $265/yr.", b: "Subscription after a trial; check Flow Club for current pricing" },
    ],
    verdict: {
      a: {
        title: "Choose UpSprint.io if…",
        points: [
          "You want a room that is already running, so you can start now without booking",
          "You prefer a science-based 90-minute rhythm with recovery built in over an open-ended session",
          "You want to work self-directed without a host running the room",
          "You want one place for every kind of focused work, with your one task visible to the room",
        ],
      },
      b: {
        title: "Choose Flow Club if…",
        points: [
          "You like a live host to set the tone and keep the session moving",
          "You prefer to browse a calendar and book a specific session",
          "You enjoy music and a guided intro and check-out",
          "You want longer sessions with breaks decided by the host",
        ],
      },
    },
    faqs: [
      {
        q: "Is UpSprint.io a Flow Club alternative?",
        a: "Yes. Both are virtual coworking tools for people who focus better around others. The difference is format. Flow Club runs host-led sessions you book in advance. UpSprint.io gives you drop-in group rooms that run continuously on the 90-minute rhythm, with recovery built in and your one task visible to the room. If you want a facilitated session, Flow Club fits. If you want a room you can drop into on a focus-and-recovery cycle, UpSprint.io fits.",
      },
      {
        q: "Does UpSprint.io have a host like Flow Club?",
        a: "No. UpSprint.io rooms are self-directed: you name your one task, work alongside the room for about 75 minutes, then take about 15 minutes of recovery on the shared rhythm. There is no host guiding the session, which means you can drop in any time a room is running rather than waiting for a scheduled, hosted slot.",
      },
      {
        q: "Do I have to book a session in advance?",
        a: "No. UpSprint.io rooms run continuously, so you drop in when you are ready. Flow Club works the other way: you browse the calendar and book a host-led session for a set time.",
      },
    ],
    related: [
      { to: "/focusmate-alternative", label: "Focusmate Alternative" },
      { to: "/best-body-doubling-apps", label: "Best Body Doubling Apps" },
      { to: "/body-doubling-for-adhd", label: "Body Doubling for ADHD" },
      { to: "/what-is-virtual-coworking", label: "What is Virtual Coworking?" },
    ],
  },
};

export const COMPARISON_SLUGS = Object.keys(comparisons);
