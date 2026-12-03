// Seed content for the marketing blog / resource hub. Each article renders via
// ArticleLayout.jsx and is wrapped by both a CRA route (/blog/:slug) and the
// prerendered island route. Every article's `path` must be enumerated as a
// concrete path in react-router.config.ts prerender(), seo.ts PUBLIC_PAGES, and
// backend/seo_meta.py PUBLIC_PAGES (the seo-lockstep validation guards this).
//
// Content sticks to attributable, verifiable facts and names its sources inline
// so the pages are safe to cite (and to be cited by AI answer engines).

export const articles = [
  {
    slug: "how-to-work-in-90-minute-sprints",
    path: "/blog/how-to-work-in-90-minute-sprints",
    title: "How to Work in 90-Minute Sprints: A Practical Guide",
    metaTitle: "How to Work in 90-Minute Sprints | A Practical Guide (2026)",
    metaDescription:
      "A step-by-step guide to working in 90-minute focus sprints aligned to your brain's ultradian rhythm: how to run a sprint, why recovery matters, and how to build up to a full focused day.",
    excerpt:
      "Pick one task, protect 90 minutes, then take a real recovery break. Here's how to run focus sprints that match your brain's natural cycle, and build up to a full focused day.",
    dateISO: "2026-05-12",
    dateDisplay: "May 12, 2026",
    author: "Pete Moulton",
    readingTime: "6 min read",
    answer:
      "To work in 90-minute sprints, pick one task, set a timer for 90 minutes, and protect that block from interruptions, no email, no messages, no task-switching. Work until the timer ends, then take a genuine 15–20 minute recovery break before the next sprint. The 90-minute length mirrors your brain's natural ultradian cycle, so you reach deep focus and stop before burnout sets in.",
    keyStats: [
      { value: "~90 min", label: "Length of one natural focus-and-recovery cycle", source: "Kleitman, Basic Rest-Activity Cycle" },
      { value: "~4 hrs", label: "Daily focused-practice ceiling seen in elite performers", source: "Ericsson et al., 1993" },
    ],
    keyTakeaways: [
      "Work in 90-minute sprints to match your brain's natural ultradian (Basic Rest-Activity) cycle, long enough for deep focus, short enough to stop before burnout.",
      "Run each sprint on one task with notifications off, and stop when the timer ends; the hard boundary is what makes the method repeatable.",
      "Treat the 15–20 minute recovery break as part of the method, not a reward, skipping it is how people burn out.",
      "Start with two sprints a day and build up; even elite performers cap focused work at about four hours, so quality beats quantity.",
    ],
    sections: [
      {
        heading: "Why 90 minutes?",
        paragraphs: [
          "Sleep scientist Nathaniel Kleitman identified a roughly 90-minute cycle that the brain moves through during sleep, the Basic Rest-Activity Cycle (BRAC). Later research found the same rhythm continues during waking hours: every 90 minutes or so, your capacity for focus rises, peaks, and then naturally declines.",
          "A 90-minute sprint is long enough to reach a state of deep concentration and actually finish meaningful work, but short enough that you stop before your brain forces a decline. You are working with your biology instead of pushing against it.",
        ],
      },
      {
        heading: "How to run a single sprint",
        paragraphs: ["A focus sprint is simple, but the details matter. Run it like this:"],
        list: [
          "Choose one outcome, a single task you want to finish, not a vague category of work.",
          "Silence notifications. Close email, messages, and any tab that isn't the work.",
          "Set a 90-minute timer and begin immediately.",
          "Single-task. If a distraction pops into your head, jot it on paper and keep going.",
          "Stop when the timer ends, even mid-thought. The boundary is what makes the system repeatable.",
        ],
      },
      {
        heading: "The recovery break is part of the method",
        paragraphs: [
          "The 15–20 minute break after a sprint is not optional, it is where the method does half its work. Step away from screens, move your body, get daylight if you can. Recovery clears mental fatigue, lets your attention reset, and helps consolidate what you just did.",
          "Skipping recovery is how people burn out and conclude that 'deep work doesn't work for them.' The break is what makes the next sprint possible.",
        ],
      },
      {
        heading: "Building up to a full sprint day",
        paragraphs: [
          "Don't try to do six sprints on day one. Most people start with two sprints a day and add one each week as their focus capacity grows. Anders Ericsson's research on elite performers found that even world-class experts cap deliberate, focused practice at around four hours a day, quality of focus beats raw hours.",
          "Sprints also get easier with accountability. Working a sprint alongside other people, in a coworking room or with a partner, makes the commitment visible and far easier to keep.",
        ],
      },
    ],
    faqs: [
      {
        q: "How many 90-minute sprints can I do in a day?",
        a: "Most people start with two and build up to four to six over several weeks. Research on elite performers suggests around four hours of truly focused work per day is a realistic ceiling, so prioritize quality of focus over the number of sprints.",
      },
      {
        q: "What if I lose focus before the 90 minutes are up?",
        a: "Note the distraction on paper and return to the task. If 90 minutes feels too long at first, start with 60-minute sprints and extend as your focus capacity grows. Consistency builds the muscle.",
      },
      {
        q: "Is 90 minutes too long compared to the Pomodoro Technique?",
        a: "It depends on the work. Pomodoro's 25-minute intervals are great for shallow tasks and beating procrastination, but deep, complex work benefits from longer blocks that let you reach and sustain flow, which is what 90-minute sprints are built for.",
      },
      {
        q: "Do I really need a break between sprints?",
        a: "Yes. The recovery break clears fatigue and helps your brain consolidate focus. Working through it leads to diminishing returns and burnout, which defeats the purpose of the method.",
      },
    ],
  },

  {
    slug: "beat-the-afternoon-energy-slump",
    path: "/blog/beat-the-afternoon-energy-slump",
    title: "How to Beat the Afternoon Energy Slump (Without More Caffeine)",
    metaTitle: "Beat the Afternoon Energy Slump Without Caffeine (2026)",
    metaDescription:
      "The afternoon energy slump is driven by your natural circadian and ultradian rhythms. Learn why more coffee backfires and how to restore focus with recovery breaks and 90-minute sprints.",
    excerpt:
      "That 2 p.m. crash isn't a willpower problem, it's biology. Here's why more caffeine backfires and how to restore focus by working with your rhythm instead of against it.",
    dateISO: "2026-05-26",
    dateDisplay: "May 26, 2026",
    author: "Pete Moulton",
    readingTime: "5 min read",
    answer:
      "The afternoon energy slump happens because your body runs on natural ~90-minute ultradian cycles layered on a daily circadian dip that bottoms out in the early afternoon. Instead of fighting it with caffeine, schedule a genuine recovery break when your energy falls, then start a fresh 90-minute focus sprint. Working with the dip, rather than pushing through it, restores alertness faster and more durably than another coffee.",
    keyStats: [
      { value: "~90 min", label: "Interval at which alertness naturally rises and dips through the day", source: "Kleitman / Lavie, ultradian rhythms" },
      { value: "1–3 pm", label: "Typical window of the circadian post-lunch dip in alertness", source: "Circadian rhythm research" },
    ],
    keyTakeaways: [
      "The afternoon slump is biology, a circadian post-lunch dip colliding with an ultradian trough, not a willpower failure.",
      "More caffeine masks fatigue without restoring focus and can erode that night's sleep, deepening tomorrow's slump.",
      "Treat the slump as a scheduled 15–20 minute recovery break, then start a fresh 90-minute focus sprint.",
      "Plan demanding work for your mid-morning peak and save lighter, mechanical tasks for the early-afternoon dip.",
    ],
    sections: [
      {
        heading: "What actually causes the afternoon slump",
        paragraphs: [
          "Two natural rhythms collide in the early afternoon. Your circadian rhythm, the 24-hour body clock, produces a predictable dip in alertness in the post-lunch window, which sleep researchers have documented even in people who skip lunch entirely. On top of that sits the ultradian rhythm: a roughly 90-minute cycle of rising and falling focus that repeats all day.",
          "When a circadian dip and an ultradian trough line up, you feel it as a wall. It is biology, not a lack of discipline.",
        ],
      },
      {
        heading: "Why more caffeine backfires",
        paragraphs: [
          "Caffeine masks the feeling of fatigue, but it doesn't replenish the cognitive resources a recovery break would restore. Worse, caffeine consumed in the afternoon can linger in your system for hours and erode that night's sleep, which deepens tomorrow's slump. It's a loop that compounds.",
        ],
      },
      {
        heading: "Work with your rhythm instead",
        paragraphs: [
          "When the slump hits, treat it as a scheduled recovery break rather than a failure. Step away from your screen, move, and get some daylight for 15–20 minutes. Then start a fresh 90-minute sprint, you'll often find your focus returns faster than it would have under another coffee.",
          "Even better, plan around the dip: schedule your most demanding work for your natural mid-morning peak, and save lighter, more mechanical tasks for the early-afternoon trough.",
        ],
      },
    ],
    faqs: [
      {
        q: "Why do I always get tired around 2 or 3 p.m.?",
        a: "Because your circadian rhythm produces a natural post-lunch dip in alertness, and it often coincides with a trough in your ~90-minute ultradian focus cycle. The combination feels like a sudden wall of fatigue.",
      },
      {
        q: "Does eating lunch cause the afternoon slump?",
        a: "A heavy lunch can make it worse, but the dip is primarily driven by your body clock, researchers observe the post-lunch dip even in people who haven't eaten. Lunch contributes; it isn't the root cause.",
      },
      {
        q: "What should I do during the slump instead of drinking coffee?",
        a: "Take a genuine 15–20 minute recovery break: move, get daylight, step away from screens. Then begin a fresh 90-minute focus sprint. Active recovery restores alertness more durably than caffeine.",
      },
      {
        q: "Is a short nap better than caffeine?",
        a: "For many people a brief nap can help during the circadian dip. If a nap isn't practical, active recovery, movement and daylight, followed by a focus sprint is an effective alternative.",
      },
    ],
  },

  {
    slug: "body-doubling-for-focus",
    path: "/blog/body-doubling-for-focus",
    title: "Body Doubling for Focus: Why Working Alongside Others Helps You Get More Done",
    metaTitle: "Body Doubling for Focus | Why Working Alongside Others Works (2026)",
    metaDescription:
      "Body doubling means working alongside another person so their presence keeps you on task. Learn why it works, the research on task-switching, and how to combine it with 90-minute sprints.",
    excerpt:
      "Working alongside someone, even silently, makes it dramatically easier to start and stay on task. Here's the research behind body doubling and how to put it to work.",
    dateISO: "2026-06-09",
    dateDisplay: "June 9, 2026",
    author: "Pete Moulton",
    readingTime: "6 min read",
    answer:
      "Body doubling means working alongside another person, in the same room or on a video call, so their presence helps you stay on task. It works because visible accountability and shared focus reduce the pull of distractions and the time lost to task-switching. You don't need a partner directing your work; you just need someone working in parallel while you do your own focused work.",
    keyStats: [
      { value: "~23 min", label: "Average time to fully refocus after an interruption", source: "Mark et al., UC Irvine" },
      { value: "Attention residue", label: "Lingering focus on a prior task after switching", source: "Leroy, 2009" },
    ],
    keyTakeaways: [
      "Body doubling means working alongside another person, their presence, not their help, is what keeps you on task.",
      "It works by reducing task-switching (about 23 minutes to refocus after an interruption) and adding gentle accountability.",
      "It doesn't require conversation, parallel, mostly silent work with a short check-in is the point.",
      "Rhythm-based coworking adds 90-minute sprint structure and shared recovery on top of simple presence.",
    ],
    sections: [
      {
        heading: "What is body doubling?",
        paragraphs: [
          "Body doubling is the practice of working in the presence of another person to make it easier to start and sustain a task. The other person doesn't help with your work, their presence is the point. The technique grew popular in the ADHD community as a way to overcome task-initiation barriers, and remote work has since made it mainstream through video coworking.",
        ],
      },
      {
        heading: "Why it works",
        paragraphs: [
          "Two well-documented effects explain a lot of body doubling's power. First, task-switching is expensive: research by Gloria Mark at UC Irvine found it takes an average of about 23 minutes to fully return to a task after an interruption. Second, Sophie Leroy's work on 'attention residue' shows that part of your focus stays stuck on the previous task when you switch. Working alongside someone reduces the temptation to switch in the first place.",
          "On top of that, simply being seen creates gentle accountability. When someone knows what you sat down to do, you're far more likely to actually do it.",
        ],
      },
      {
        heading: "Body doubling vs. coworking on a rhythm",
        paragraphs: [
          "Classic body doubling is often one-on-one and unstructured. Coworking on an ultradian rhythm adds structure to the presence: everyone works the same 90-minute sprint, takes recovery together, and shares visible commitments. Instead of a single partner, you focus alongside a whole room of people working the same way, accountability plus a method, not just company.",
        ],
      },
      {
        heading: "How to start body doubling",
        paragraphs: [
          "Getting started is low-effort: join a live coworking room or pair with one focused partner, state the one thing you intend to finish, then work a sprint in parallel. A brief check-in at the start and end keeps the accountability real without turning the session into a meeting.",
        ],
      },
    ],
    faqs: [
      {
        q: "Does body doubling actually work?",
        a: "Many people find it highly effective. The mechanism is a mix of accountability and reduced task-switching, and research shows interruptions and task-switching carry a real cognitive cost. It's especially popular in the ADHD community for overcoming task-initiation barriers.",
      },
      {
        q: "Do I need to talk to my body double?",
        a: "No. Parallel, mostly silent work is the point. A short check-in at the start and end to state and review your intention is helpful, but the session itself is for focused work, not conversation.",
      },
      {
        q: "Can body doubling work remotely?",
        a: "Yes. Video coworking rooms let you body double from anywhere, you get the presence and accountability of working alongside others without being in the same physical space.",
      },
      {
        q: "What's the difference between body doubling and coworking?",
        a: "Coworking is the broader practice of working alongside others. Body doubling specifically emphasizes another person's presence as a focus aid. Rhythm-based coworking adds 90-minute sprint structure and shared recovery on top of that presence.",
      },
    ],
  },

  {
    slug: "adhd-task-initiation",
    path: "/blog/adhd-task-initiation",
    title: "ADHD and Task Initiation: Why Starting Is the Hardest Part",
    metaTitle: "ADHD & Task Initiation: Why Starting Is So Hard (2026)",
    metaDescription:
      "For many people with ADHD, the hardest part of any task is starting it. Here's why task initiation is so hard, and practical, non-clinical ways to make starting easier.",
    excerpt:
      "If you can do the work once you start but can't get yourself to begin, you're not lazy, that's task initiation. Here's why it's so hard with ADHD, and how to lower the barrier to starting.",
    dateISO: "2026-06-11",
    dateDisplay: "June 11, 2026",
    author: "Pete Moulton",
    readingTime: "5 min read",
    answer:
      "For many people with ADHD, the hardest part of a task is task initiation, actually starting. It is not about effort or willpower; the brain struggles to bridge the gap between intending to begin and beginning. You can make starting easier by shrinking the first step, adding an external start cue like a timer or a set start time, and working alongside other people so beginning feels like joining rather than forcing. These are focus strategies, not medical treatment.",
    keyStats: [
      { value: "~85%", label: "of neurodivergent people reported better task initiation when body doubling", source: "2024 survey of neurodivergent adults" },
      { value: "~23 min", label: "to fully refocus after a single interruption", source: "Gloria Mark, UC Irvine" },
    ],
    keyTakeaways: [
      "For many people with ADHD the hardest part is task initiation, getting from intending to start to actually starting, not the work itself.",
      "It's an executive-function gap, not laziness, which is why 'just start' rarely helps.",
      "Shrink the first step, add an external start cue (a set time or visible timer), and pre-decide the single task.",
      "Starting alongside other people turns beginning into joining a room rather than forcing yourself, a focus strategy, not a treatment.",
    ],
    sections: [
      {
        heading: "What task initiation actually is",
        paragraphs: [
          "Task initiation is the executive-function step of getting yourself from intending to do something to actually doing it. For a lot of people with ADHD, that first step is the wall: once they are moving, the work flows, but starting feels almost physically hard.",
          "This is why 'just start' is such unhelpful advice. The problem is not effort or character, it is the gap between intention and action, and it is one of the most commonly reported ADHD experiences.",
        ],
      },
      {
        heading: "Why starting is so hard with ADHD",
        paragraphs: [
          "A few things stack up. ADHD brains tend to be driven by interest and urgency, so a task that is important but not yet urgent gives little to push against. Ambiguity makes it worse, if the first move is unclear, the brain stalls. And without an external cue, there is nothing to convert 'later' into 'now.'",
        ],
      },
      {
        heading: "How to make starting easier",
        paragraphs: ["You can lower the barrier to starting with a few simple changes:"],
        list: [
          "Shrink the first step until it feels almost too small to refuse, open the document, write one sentence.",
          "Add an external start cue: a set start time or a visible timer that turns 'later' into 'now.'",
          "Body double, start alongside other people so beginning feels like joining a room, not forcing yourself.",
          "Remove the decision: choose the single task before the session so you are not deciding at the hard moment.",
        ],
      },
    ],
    faqs: [
      {
        q: "Why can I do a task once I start but not begin it?",
        a: "Because the difficulty is in task initiation, not the work itself. Getting from intention to action is its own executive-function step, and it is often the hardest part for people with ADHD. Once you cross it, momentum usually takes over.",
      },
      {
        q: "Is difficulty starting tasks a sign of ADHD?",
        a: "Trouble with task initiation is a very common ADHD experience, but it happens to many people for many reasons. Difficulty starting tasks on its own is not a diagnosis, if it is affecting your life, a qualified professional can help you understand why.",
      },
      {
        q: "Does body doubling help with task initiation?",
        a: "Many people find it does. Starting alongside someone else turns beginning into joining a shared session rather than forcing yourself alone, which is often enough to get over the initial wall. It is a focus strategy, not a treatment.",
      },
      {
        q: "Is UpSprint.io a treatment for ADHD?",
        a: "No. UpSprint.io is a focus and coworking tool, not a medical treatment. It does not diagnose, treat, or cure ADHD or any condition, and it complements rather than replaces clinical care. If you are struggling, talk to a qualified professional.",
      },
    ],
    related: [
      { to: "/body-doubling-for-adhd", label: "Body doubling for ADHD: the full guide" },
      { to: "/blog/how-to-body-double-with-adhd", label: "How to body double with ADHD" },
      { to: "/blog/body-doubling-for-focus", label: "Body doubling for focus: why it works" },
      { to: "/what-is-virtual-coworking", label: "What is virtual coworking?" },
    ],
  },

  {
    slug: "how-to-body-double-with-adhd",
    path: "/blog/how-to-body-double-with-adhd",
    title: "How to Body Double with ADHD: A Practical Guide",
    metaTitle: "How to Body Double with ADHD | Practical Guide (2026)",
    metaDescription:
      "Body doubling, working alongside someone else, is one of the most popular ADHD focus strategies. Here's how to do it, in person or virtually, and why it works.",
    excerpt:
      "Body doubling means working next to another person so their presence keeps you on task. Here's how to set it up, in person or in a live virtual room, when you have ADHD.",
    dateISO: "2026-06-16",
    dateDisplay: "June 16, 2026",
    author: "Pete Moulton",
    readingTime: "6 min read",
    answer:
      "To body double with ADHD, work alongside another person, in the same room or in a live virtual coworking room, while you each do your own task. Name one task, start at the same time, and let the other person's quiet presence keep you accountable. A 90-minute focus block followed by a recovery break fits the body's natural cycle and gives a clear start and finish. Body doubling is a focus strategy, not a medical treatment.",
    keyStats: [
      { value: "~85%", label: "of neurodivergent people reported better task initiation when body doubling", source: "2024 survey of neurodivergent adults" },
      { value: "90 min", label: "natural focus-and-recovery cycle to structure a session", source: "Kleitman, Basic Rest-Activity Cycle" },
    ],
    keyTakeaways: [
      "Body doubling means doing your own task in the presence of someone else who is also working, they don't coach or check you.",
      "Pick one task in advance, start at the same time, and state your intention to keep the accountability real.",
      "Structure the session as a 90-minute focus block (or shorter to start) followed by a genuine recovery break; camera is optional.",
      "Virtual coworking rooms give presence on demand, removing the friction of finding a person, a focus strategy, not a treatment.",
    ],
    sections: [
      {
        heading: "What body doubling is (and isn't)",
        paragraphs: [
          "Body doubling means doing your own work in the presence of another person who is also working. They are not coaching you, checking your output, or even doing the same task, their presence is the whole point. It became popular in the ADHD community because it makes the hardest part, starting, much easier.",
        ],
      },
      {
        heading: "How to run a body-doubling session",
        paragraphs: ["A good session is simple. Run it like this:"],
        list: [
          "Pick one task before you begin, so you are not deciding at the hard moment.",
          "Find your double: a focused friend, or a live virtual coworking room you can join on demand.",
          "State your intention, a quick note of what you will finish keeps the accountability real.",
          "Set a 90-minute timer (or shorter to start) and work in parallel; camera optional.",
          "Take a genuine recovery break afterward before the next block.",
        ],
      },
      {
        heading: "In person vs. virtual",
        paragraphs: [
          "In-person body doubling, a friend at the same table, a library, a café, works well but depends on someone being available. Virtual coworking rooms solve the availability problem: there are people already working whenever you need to start, so you get presence on demand without leaving your desk.",
          "Many people with ADHD prefer virtual rooms precisely because the friction of 'finding a person' disappears, you just join and start.",
        ],
      },
    ],
    faqs: [
      {
        q: "Does body doubling work for ADHD?",
        a: "Many people with ADHD find it one of their most reliable focus strategies. In a 2024 survey of neurodivergent adults, about 85% reported improved task initiation when working alongside another person. It is a focus strategy, not a medical treatment.",
      },
      {
        q: "Do I need to turn my camera on?",
        a: "No. Camera is optional. Some people find a visible presence more motivating; others prefer cameras off. The accountability comes from working in parallel with others, not from being watched.",
      },
      {
        q: "What if I get distracted while body doubling?",
        a: "That is normal, it takes about 23 minutes to fully refocus after an interruption. When you look up and everyone is still working, it is much easier to drop back in instead of drifting off. The shared block gives distraction a natural reset point.",
      },
      {
        q: "Is body doubling a treatment for ADHD?",
        a: "No. It is a focus strategy that many people find genuinely helpful, and it complements rather than replaces clinical care. UpSprint.io does not diagnose, treat, or cure ADHD. If you are struggling, talk to a qualified professional.",
      },
    ],
    related: [
      { to: "/body-doubling-for-adhd", label: "Body doubling for ADHD: the full guide" },
      { to: "/best-body-doubling-apps", label: "The best body doubling apps, compared" },
      { to: "/blog/adhd-task-initiation", label: "ADHD and task initiation: why starting is hard" },
      { to: "/blog/body-doubling-for-focus", label: "Body doubling for focus: why it works" },
    ],
  },

  {
    slug: "adhd-time-blindness",
    path: "/blog/adhd-time-blindness",
    title: "ADHD and Time Blindness: Working With the Clock, Not Against It",
    metaTitle: "ADHD & Time Blindness: How to Work With the Clock (2026)",
    metaDescription:
      "Time blindness makes it hard to feel time passing, a common ADHD experience. Learn practical, non-clinical ways to make time visible and structure your day around it.",
    excerpt:
      "If hours vanish or you always underestimate how long things take, that's time blindness. Here's how to make time visible and structure focus around it.",
    dateISO: "2026-06-19",
    dateDisplay: "June 19, 2026",
    author: "Pete Moulton",
    readingTime: "5 min read",
    answer:
      "Time blindness is difficulty sensing how much time has passed or how long a task will take, a common experience for people with ADHD. You can work with it by making time external and visible: use a visible timer, break work into fixed 90-minute blocks with defined start and end points, and add recovery breaks so the day has a rhythm you can feel. Working alongside others in timed sessions adds an external clock you do not have to track yourself. These are focus strategies, not medical treatment.",
    keyStats: [
      { value: "~23 min", label: "to refocus after an interruption, time that is easy to lose track of", source: "Gloria Mark, UC Irvine" },
      { value: "90 min", label: "fixed focus block that turns abstract time into a concrete finish line", source: "Kleitman, Basic Rest-Activity Cycle" },
    ],
    keyTakeaways: [
      "Time blindness, difficulty sensing how time passes or how long tasks take, is a common ADHD experience, not poor planning.",
      "Make time external: use a visible timer and work in fixed blocks with a clear start and end.",
      "Schedule recovery breaks at the end of each block instead of 'whenever you notice.'",
      "Timed coworking sessions give you a shared, external clock you don't have to track yourself, a focus strategy, not a treatment.",
    ],
    sections: [
      {
        heading: "What time blindness feels like",
        paragraphs: [
          "Time blindness is the sense that time is slippery: you sit down for 'a few minutes' and an hour is gone, or you are certain a task will take twenty minutes and it takes two hours. It is a common ADHD experience and a big reason planning feels unreliable.",
        ],
      },
      {
        heading: "Make time external and visible",
        paragraphs: ["The fix is to stop relying on your internal sense of time and put it outside your head:"],
        list: [
          "Use a visible timer or clock so elapsed time is something you can see, not estimate.",
          "Work in fixed blocks with a clear start and a clear end, so time has edges.",
          "Schedule recovery breaks at the end of each block instead of 'whenever you notice.'",
          "Join timed coworking sessions so the clock is shared and external, not yours to track.",
        ],
      },
      {
        heading: "Build a rhythm you can feel",
        paragraphs: [
          "A 90-minute focus block followed by a real recovery break gives the day a repeating shape. Over time that rhythm becomes something you can feel, a built-in sense of 'we are mid-block' or 'a break is coming', which is far more reliable than trying to track minutes in your head.",
        ],
      },
    ],
    faqs: [
      {
        q: "What is time blindness?",
        a: "Time blindness is difficulty perceiving the passage of time and estimating how long things take. It is a commonly described ADHD experience, and it is why hours can vanish or tasks routinely run long.",
      },
      {
        q: "Is time blindness only an ADHD thing?",
        a: "No. Many people lose track of time, especially when absorbed or stressed. It is frequently reported with ADHD, but experiencing it does not by itself mean you have ADHD. A qualified professional can help if it is affecting your life.",
      },
      {
        q: "How do timers help with time blindness?",
        a: "A visible timer moves time from your unreliable internal sense to something external you can see. Fixed blocks give time edges, a clear start and end, so you can feel progress instead of guessing.",
      },
      {
        q: "Is UpSprint.io a treatment for ADHD?",
        a: "No. UpSprint.io is a focus and coworking tool, not a medical treatment. It does not diagnose, treat, or cure ADHD or any condition, and it complements rather than replaces clinical care. If you are struggling, talk to a qualified professional.",
      },
    ],
    related: [
      { to: "/body-doubling-for-adhd", label: "Body doubling for ADHD: the full guide" },
      { to: "/blog/adhd-friendly-daily-routine", label: "An ADHD-friendly daily routine" },
      { to: "/blog/how-to-work-in-90-minute-sprints", label: "How to work in 90-minute sprints" },
      { to: "/what-is-virtual-coworking", label: "What is virtual coworking?" },
    ],
  },

  {
    slug: "adhd-focus-better-around-others",
    path: "/blog/adhd-focus-better-around-others",
    title: "Why People with ADHD Often Focus Better Around Others",
    metaTitle: "Why ADHD Focus Improves Around Other People (2026)",
    metaDescription:
      "Many people with ADHD focus better in a library, café, or coworking room than alone. Here's the non-clinical explanation, and how to recreate it on demand.",
    excerpt:
      "Ever notice you focus better in a café or library than at home alone? Here's why the presence of others helps ADHD focus, and how to get it on demand.",
    dateISO: "2026-06-23",
    dateDisplay: "June 23, 2026",
    author: "Pete Moulton",
    readingTime: "5 min read",
    answer:
      "Many people with ADHD focus better around others because another person's presence adds gentle external accountability and structure that the ADHD brain finds easier to borrow than to generate alone. This is the basis of body doubling. You can recreate it on demand by joining a live virtual coworking room, you get the focusing effect of other people working without leaving your desk. It is a focus strategy, not a medical treatment.",
    keyStats: [
      { value: "~85%", label: "of neurodivergent people reported better task initiation when body doubling", source: "2024 survey of neurodivergent adults" },
      { value: "~23 min", label: "lost refocusing after each interruption when working alone", source: "Gloria Mark, UC Irvine" },
    ],
    keyTakeaways: [
      "Many people with ADHD focus better around others because another person's presence supplies accountability and structure that's easier to borrow than to generate alone.",
      "This is the basis of body doubling, the 'café effect' is the presence of others doing real work.",
      "It doesn't mean you can't work alone; it means your focus responds well to external structure you can deliberately add.",
      "Live virtual coworking rooms recreate the effect on demand, without the commute, a focus strategy, not a treatment.",
    ],
    sections: [
      {
        heading: "The café effect",
        paragraphs: [
          "It is a common experience: you cannot focus at your own desk, but put yourself in a busy café or a quiet library and the work suddenly happens. For many people with ADHD this is not a coincidence, the presence of other people is doing real work.",
        ],
      },
      {
        heading: "What's happening (a non-clinical explanation)",
        paragraphs: [
          "A few effects combine. Other people add gentle accountability, being seen working makes drifting off less tempting. Their steady focus is something you can mirror rather than generate from scratch. And a shared setting reduces the pull to task-switch, which matters because every switch costs real time to recover from.",
          "None of this means anything is wrong with you. It means your focus responds well to external structure, and structure is something you can deliberately add.",
        ],
      },
      {
        heading: "How to get it on demand",
        paragraphs: [
          "The catch with cafés and libraries is that you have to go to them. Live virtual coworking rooms give you the same presence on demand: open your laptop, join a room of people already working, name your task, and start. The focusing effect of other people, without the commute.",
        ],
      },
    ],
    faqs: [
      {
        q: "Why do I focus better in a coffee shop?",
        a: "For many people with ADHD, the presence of others adds accountability and structure that is easier to borrow than to create alone, and a shared setting reduces task-switching. That combination makes focus come more easily than at an empty desk.",
      },
      {
        q: "Does this mean I can't focus alone?",
        a: "No. It means your focus responds well to external structure. Working around others is simply a strategy that makes focusing easier, you can use it when you need it, not because you are incapable of solo work.",
      },
      {
        q: "Can virtual coworking replace a café?",
        a: "For a lot of people, yes, and it is available on demand. A live coworking room gives you the presence and accountability of other people working without needing to find a venue or leave home.",
      },
      {
        q: "Is body doubling a treatment for ADHD?",
        a: "No. It is a focus strategy many people find helpful, and it complements rather than replaces clinical care. UpSprint.io does not diagnose, treat, or cure ADHD. If you are struggling, talk to a qualified professional.",
      },
    ],
    related: [
      { to: "/body-doubling-for-adhd", label: "Body doubling for ADHD: the full guide" },
      { to: "/best-body-doubling-apps", label: "The best body doubling apps, compared" },
      { to: "/blog/body-doubling-for-focus", label: "Body doubling for focus: why it works" },
      { to: "/what-is-virtual-coworking", label: "What is virtual coworking?" },
    ],
  },

  {
    slug: "adhd-friendly-daily-routine",
    path: "/blog/adhd-friendly-daily-routine",
    title: "An ADHD-Friendly Daily Routine Built on 90-Minute Cycles",
    metaTitle: "ADHD-Friendly Daily Routine with 90-Minute Cycles (2026)",
    metaDescription:
      "A flexible, ADHD-friendly daily routine that uses 90-minute focus cycles, recovery breaks, and body doubling to structure your day without rigid scheduling.",
    excerpt:
      "Rigid hour-by-hour schedules rarely stick with ADHD. Here's a flexible daily routine built on 90-minute focus cycles and recovery breaks instead.",
    dateISO: "2026-06-25",
    dateDisplay: "June 25, 2026",
    author: "Pete Moulton",
    readingTime: "6 min read",
    answer:
      "An ADHD-friendly daily routine works best when it is built on a few repeatable 90-minute focus cycles rather than a rigid hour-by-hour plan. Pick one task per cycle, protect it with a timer, take a real recovery break afterward, and use body doubling for the cycles you most want to avoid. The structure is predictable but flexible, which fits how ADHD brains actually work. This is a focus strategy, not a medical treatment.",
    keyStats: [
      { value: "90 min", label: "length of one natural focus-and-recovery cycle to build the day around", source: "Kleitman, Basic Rest-Activity Cycle" },
      { value: "~85%", label: "of neurodivergent people reported better task initiation when body doubling", source: "2024 survey of neurodivergent adults" },
    ],
    keyTakeaways: [
      "Build an ADHD-friendly day from a few repeatable 90-minute cycles rather than a rigid hour-by-hour schedule.",
      "Give each cycle one pre-decided task, a visible timer, and a real recovery break afterward.",
      "Reserve body doubling for the cycles you most want to avoid, so the hardest blocks have built-in accountability.",
      "Because the day is built from independent cycles, a bad block doesn't ruin it, you just start the next one. This is a focus strategy, not a treatment.",
    ],
    sections: [
      {
        heading: "Why rigid schedules fail with ADHD",
        paragraphs: [
          "Hour-by-hour plans assume the day goes exactly as written. With ADHD, one slipped block can topple the whole schedule, and the plan gets abandoned by 10 a.m. The fix is not more discipline, it is a routine with fewer, sturdier pieces that can absorb a bad start.",
        ],
      },
      {
        heading: "Build the day from 90-minute cycles",
        paragraphs: ["Instead of mapping every hour, build the day from a small number of repeatable cycles:"],
        list: [
          "Plan two to four focus cycles, not a full timetable.",
          "Give each cycle a single task decided in advance.",
          "Protect the cycle with a visible timer and silenced notifications.",
          "Take a genuine recovery break after each cycle, movement, daylight, off-screen.",
          "Body double the cycles you most want to avoid, so the hardest blocks have built-in accountability.",
        ],
      },
      {
        heading: "A sample flexible day",
        paragraphs: [
          "Front-load demanding work onto your mid-morning peak with one or two focus cycles, then use the early-afternoon dip for lighter, more mechanical tasks or a recovery-heavy cycle. Keep one cycle in reserve for the thing you have been avoiding, and join a coworking room for it.",
          "If a cycle goes sideways, you have not blown the day, you just start the next one. That recoverability is what makes the routine stick.",
        ],
      },
    ],
    faqs: [
      {
        q: "How many focus cycles should I do in a day?",
        a: "Most people start with two and build up to three or four as their focus capacity grows. Quality of focus matters more than the number of cycles, so it is better to protect a few good blocks than to overschedule.",
      },
      {
        q: "What if I fall off the routine partway through the day?",
        a: "That is expected, and the routine is designed for it. Because the day is built from independent 90-minute cycles, a bad block does not ruin the day, you simply begin the next cycle fresh.",
      },
      {
        q: "Does body doubling fit into a daily routine?",
        a: "Yes. Reserving body doubling for the cycles you most want to avoid gives those blocks built-in accountability, which makes them far more likely to actually happen. It is a focus strategy, not a treatment.",
      },
      {
        q: "Is UpSprint.io a treatment for ADHD?",
        a: "No. UpSprint.io is a focus and coworking tool, not a medical treatment. It does not diagnose, treat, or cure ADHD or any condition, and it complements rather than replaces clinical care. If you are struggling, talk to a qualified professional.",
      },
    ],
    related: [
      { to: "/body-doubling-for-adhd", label: "Body doubling for ADHD: the full guide" },
      { to: "/blog/adhd-time-blindness", label: "ADHD and time blindness" },
      { to: "/blog/how-to-work-in-90-minute-sprints", label: "How to work in 90-minute sprints" },
      { to: "/blog/beat-the-afternoon-energy-slump", label: "Beat the afternoon energy slump" },
    ],
  },
];

export const articleBySlug = Object.fromEntries(articles.map((a) => [a.slug, a]));
export const ARTICLE_SLUGS = articles.map((a) => a.slug);
