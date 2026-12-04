"""SEO helpers for the single-page React app served by FastAPI in production.

Provides:
- build_sitemap_xml() / build_robots_txt(): authoritative, single-source-of-truth
  sitemap and robots content.
- render_index_html(raw_html, path): inject per-route <title>, meta description,
  canonical, and Open Graph / Twitter tags into the SPA shell so that crawlers and
  social link-preview bots (which do NOT execute JavaScript) receive correct,
  per-page metadata instead of the homepage defaults. Private/app routes get a
  noindex robots tag.

The injection works by replacing whole tags identified by their stable attribute
(e.g. name="description", property="og:title"), so it is tolerant of the HTML
minification applied by the production build (attribute quotes are preserved and
attributes are not reordered by CRA's minifier).
"""
import json
import re

SITE_URL = "https://upsprint.io"
BRAND_NAME = "UpSprint.io"
WEBSITE_ID = f"{SITE_URL}/#website"
ORGANIZATION_ID = f"{SITE_URL}/#organization"
FOUNDER_ID = f"{SITE_URL}/#pete-moulton"
SOFTWARE_ID = f"{SITE_URL}/#softwareapplication"
SCHEMA_LOGO_URL = f"{SITE_URL}/upsprint-logo-red-dots.svg"

# Every public, indexable route -> sitemap hints + per-page <head> meta.
PUBLIC_PAGES = {
    "/focus-sprint-app-for-real-estate-agents": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "Focus Sprint App for Real Estate Agents | UpSprint.io",
        "description": "UpSprint.io is a focus sprint app built for real estate agents. Pick one Commitment, work it for 75 minutes, recover for 15, and let your team see it got done. 7 days free.",
    },
    "/upsprint-vs-sisu-follow-up-boss": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "UpSprint.io vs Sisu and Follow Up Boss | Tracking the Work vs Doing It",
        "description": "Follow Up Boss is a real estate CRM. Sisu tracks team performance. UpSprint.io is where agents do the work, in 75-minute focus sprints their team can see. Here is how they compare.",
    },
    "/what-is-the-ultradian-method": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "What Is the Ultradian Method? Peter Moulton's 75/15 Focus System | UpSprint.io",
        "description": "The Ultradian Method is a focus and execution system created by Peter Moulton: 75 minutes of focus on one Commitment, then 15 minutes of recovery, repeated 1 to 6 times a day.",
    },
    "/book": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "Free Download: Your First Day With Your Other Brain | UpSprint.io",
        "description": "The free companion to The 90 Minute Business Plan by Pete Moulton. A one-day lab for handing the busywork to AI, plus every worksheet from the book, ready to print.",
    },
    "/": {
        "priority": 1.0, "changefreq": "weekly",
        "title": "Focus & Follow-Through for Real Estate Teams | UpSprint.io",
        "description": "Do focused work in timed Sprints with others, share Commitments and see your progress.",
    },
    "/method": {
        "priority": 0.9, "changefreq": "monthly",
        "title": "Ultradian Method©: Focus & Recovery | UpSprint.io",
        "description": "See how Upsprint structures a workday around 75 minutes of focused work and 15 minutes of recovery, with live rooms available throughout the day.",
    },
    "/science": {
        "priority": 0.9, "changefreq": "monthly",
        "title": "The research behind UpSprint",
        "description": "I did not start with the science. I started with people.",
    },
    "/how-it-works": {
        "priority": 0.9, "changefreq": "monthly",
        "title": "How It Works | UpSprint.io",
        "description": "Start a Sprint, choose a Commitment, and work solo or optionally in a Room with Pro. Save your Sprint, recover, and repeat with UpSprint.io.",
    },
    "/sms": {
        "priority": 0.3, "changefreq": "monthly",
        "title": "SMS Notifications | Text Message Opt-In | Upsprint",
        "description": "Opt in to Sprint reminders, live Room nudges and evening check-ins from UpSprint.io (1691 Inc). Up to 10 messages per week. Reply STOP to stop, HELP for help.",
    },
    "/pricing": {
        "priority": 0.9, "changefreq": "monthly",
        "title": "Pricing | 7-Day Trial, Then $29/month | Upsprint",
        "description": "Try UpSprint for 7 days without a card. Then choose $29/month or $265/year for Commitments, Sprints, coworking Rooms, and progress tracking. OneDay stays free.",
    },
    "/about": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "About | Built by Pete Moulton | Upsprint",
        "description": "The team and philosophy behind Upsprint: intentional, collaborative execution built on your brain's natural 90-minute ultradian rhythms.",
    },
    "/features": {
        "priority": 0.9, "changefreq": "monthly",
        "title": "Focus Sprints, Timers & Accountability | UpSprint.io",
        "description": "Start a Sprint, choose a Commitment, and work solo or optionally in a Room with Pro. Record focused work, recover, and repeat with UpSprint.io.",
    },
    "/faq": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "FAQ | Ultradian Rhythms & How Upsprint Works",
        "description": "Answers to common questions about upsprint.io: virtual coworking, collaborative accountability, transparent execution, the Ultradian Method©, and who it's for.",
    },
    "/community": {
        "priority": 0.8, "changefreq": "weekly",
        "title": "Community | Collaborative Accountability | Upsprint",
        "description": "Join a community of real-estate agents, sales pros, solo founders, and self-driven professionals, using the ultradian rhythm to execute together with real accountability.",
    },
    "/circles": {
        "priority": 0.95, "changefreq": "daily",
        "title": "Circles | Public Accountability Groups | Upsprint",
        "description": "Browse and join Upsprint circles: small accountability groups working in real time using 90-minute focus sprints.",
    },
    "/integrations": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Integrations | Connect Your Tools to Upsprint",
        "description": "Connect Upsprint with the tools you already use, like calendars, tasks, and contacts, to plan and execute your ultradian work cycles.",
    },
    "/why-ultradia": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Why Upsprint | Stop Executing in Isolation",
        "description": "Solo productivity tools leave you isolated. Upsprint adds community accountability to 90-minute ultradian cycles so you actually follow through.",
    },
    "/collaborative-accountability": {
        "priority": 0.9, "changefreq": "monthly",
        "title": "Collaborative Accountability Software | Upsprint",
        "description": "Collaborative accountability software for focused work. See and be seen as you execute 90-minute ultradian sprints alongside your community.",
    },
    "/ultradian-rhythm-productivity": {
        "priority": 0.9, "changefreq": "monthly",
        "title": "Ultradian Productivity: 90-Minute Cycles | UpSprint.io",
        "description": "Boost productivity with ultradian rhythms. Work in 90-minute cycles aligned to your brain's natural focus and recovery for sustainable output.",
    },
    "/team-accountability-software": {
        "priority": 0.9, "changefreq": "monthly",
        "title": "Team Accountability Software | Upsprint for Teams",
        "description": "Team accountability software built on ultradian rhythms. Give remote teams transparent execution, shared focus sprints, and real-time presence.",
    },
    "/ultradia-vs-focusmate": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Upsprint vs Focusmate | Virtual Coworking Compared (2026)",
        "description": "UpSprint.io vs Focusmate: compare 90-minute ultradian focus sprints and community accountability with 1-on-1 body-doubling sessions to find your fit.",
    },
    "/ultradian-vs-pomodoro": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Ultradian Method© vs Pomodoro | UpSprint.io",
        "description": "Ultradian Method© vs the Pomodoro Technique compared: longer focus sprints with recovery versus 25-minute time-boxes. Learn which better fits your work.",
    },
    "/ultradian-vs-time-blocking": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Ultradian Sprints vs Time Blocking | UpSprint.io",
        "description": "Compare ultradian sprints with time blocking: schedule work around 90-minute energy cycles or task-based calendar blocks, and learn how to combine both.",
    },
    "/blog": {
        "priority": 0.8, "changefreq": "weekly",
        "title": "Blog | Focus, Ultradian Rhythms & Deep Work | Upsprint",
        "description": "Practical guides on ultradian rhythms, 90-minute focus sprints, beating the afternoon slump, and body doubling. Work with your brain's natural cycles, not against them.",
    },
    "/blog/how-to-work-in-90-minute-sprints": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "How to Work in 90-Minute Sprints | A Practical Guide (2026)",
        "description": "Learn to work in 90-minute focus sprints aligned to your ultradian rhythm: run a sprint, use recovery well, and build toward a focused day.",
    },
    "/blog/beat-the-afternoon-energy-slump": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "Beat the Afternoon Energy Slump Without Caffeine (2026)",
        "description": "The afternoon energy slump follows natural circadian and ultradian rhythms. Learn why more coffee can backfire and restore focus with recovery and 90-minute sprints.",
    },
    "/blog/body-doubling-for-focus": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "Body Doubling for Focus: How It Works | UpSprint.io",
        "description": "Body doubling means working alongside someone whose presence helps you stay on task. Learn why it works and how to pair it with 90-minute focus sprints.",
    },
    "/blog/adhd-task-initiation": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "ADHD & Task Initiation: Why Starting Is So Hard (2026)",
        "description": "For many people with ADHD, the hardest part of any task is starting it. Here is why task initiation is so hard, plus practical, non-clinical ways to make starting easier.",
    },
    "/blog/how-to-body-double-with-adhd": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "How to Body Double with ADHD | Practical Guide (2026)",
        "description": "Body doubling means working alongside someone else. It is one of the most popular ADHD focus strategies. Here is how to do it, in person or virtually, and why it works.",
    },
    "/blog/adhd-time-blindness": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "ADHD & Time Blindness: How to Work With the Clock (2026)",
        "description": "Time blindness makes it hard to feel time passing, a common ADHD experience. Learn practical, non-clinical ways to make time visible and structure your day around it.",
    },
    "/blog/adhd-focus-better-around-others": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "Why ADHD Focus Improves Around Other People (2026)",
        "description": "Many people with ADHD focus better in a library, café, or coworking room than alone. Here is the non-clinical explanation, plus how to recreate it on demand.",
    },
    "/blog/adhd-friendly-daily-routine": {
        "priority": 0.7, "changefreq": "monthly",
        "title": "ADHD-Friendly Daily Routine with 90-Minute Cycles (2026)",
        "description": "A flexible, ADHD-friendly daily routine that uses 90-minute focus cycles, recovery breaks, and body doubling to structure your day without rigid scheduling.",
    },
    "/privacy": {
        "priority": 0.3, "changefreq": "yearly",
        "title": "Privacy Policy | Upsprint",
        "description": "How Upsprint collects, uses, and protects your data.",
    },
    "/claude-connector": {
        "priority": 0.5, "changefreq": "monthly",
        "title": "Claude Connector Documentation | UpSprint.io",
        "description": "How to connect Claude to UpSprint, what it can read or change at your direction, what it cannot access, and how to revoke access.",
    },
    "/terms": {
        "priority": 0.3, "changefreq": "yearly",
        "title": "Terms of Service | Upsprint",
        "description": "The terms governing your use of Upsprint.",
    },
    "/focusmate-alternative": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Focusmate Alternative: 90-Minute Coworking | UpSprint.io",
        "description": "Try a group coworking alternative to Focusmate: live rooms on 90-minute ultradian cycles with visible commitments for people who value follow-through. Free to start.",
    },
    "/for-real-estate-agents": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Coworking for Real Estate Agents | UpSprint.io",
        "description": "Turn “I'll make the calls later” into calls actually made. Join live coworking rooms for agents on 90-minute cycles with visible prospecting commitments. Free to start.",
    },
    "/for-sales": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Sales Prospecting Accountability | UpSprint.io",
        "description": "Follow-up is where deals die. Block your prospecting and follow-up in a live room with closers holding the same line, on 90-minute cycles. Free to start.",
    },
    "/for-founders": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Coworking and Focus Rooms for Solo Founders | Upsprint",
        "description": "Run your business with a team's structure and momentum, without working alone. Live 90-minute sprints, one real commitment each, your work out in the open. Free to start.",
    },
    "/for-students": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Virtual Study Rooms & Body Doubling | UpSprint.io",
        "description": "Open the document, panic, close it? Body double in a live study room with others heads-down in real time, on 90-minute cycles. Beat procrastination. Free to start.",
    },
    "/for-small-business": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Focused Work Sessions for Small Teams | UpSprint.io",
        "description": "Turn a busy office into a productive one. Set the pace with focused 90-minute work sessions, commitments visible, recovery built in. Free to start.",
    },
    "/for-coaches-consultants": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Coworking for Consultants' Deep Work | UpSprint.io",
        "description": "Protect the deep, billable work from a day of small fires. Live 90-minute focus sprints alongside people doing the same. Free to start.",
    },
    "/caveday-alternative": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Caveday Alternative: 90-Minute Focus | UpSprint.io",
        "description": "Want facilitated group focus on a science-based 90-minute rhythm? UpSprint.io offers rooms built around revenue work for results-driven execution. Free to start.",
    },
    "/virtual-coworking-on-zoom": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Virtual Coworking on Zoom vs UpSprint.io",
        "description": "You can cowork on Zoom or Google Meet, but a room already scheduled on a shared rhythm is easier to sustain than building your own. Free to start.",
    },
    "/ultradia-vs-zoom": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "UpSprint.io vs Zoom for Focus & Execution",
        "description": "Zoom is built for meetings. Upsprint is built for focus and execution: live rooms on a 90-minute cycle where you commit to one task and finish it. Free to start.",
    },
    "/ultradia-vs-google-meet": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "UpSprint.io vs Google Meet for Focus",
        "description": "Google Meet is for meetings. Upsprint is designed for focus and execution: live 90-minute work rooms where you commit to one task and finish it. Free to start.",
    },
    "/body-doubling-for-adhd": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Body Doubling for ADHD | UpSprint.io",
        "description": "Body doubling helps many ADHD brains start tasks they keep avoiding. Join live rooms on a 90-minute cycle, name one task, and get moving. Free to start.",
    },
    "/what-is-body-doubling": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "What Is Body Doubling? | UpSprint.io",
        "description": "Body doubling means working alongside someone else so you actually focus and follow through. Here is what it is, why it works, and how to try it. Free to start.",
    },
    "/what-is-virtual-coworking": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "What Is Virtual Coworking? | UpSprint.io",
        "description": "Virtual coworking means doing focused work alongside others over video, on a shared rhythm. Here is what it is and how to start. Free to start.",
    },
    "/the-90-minute-cycle": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "The 90-Minute Ultradian Cycle | UpSprint.io",
        "description": "Your brain runs on roughly 90-minute cycles of focus and recovery. Upsprint is built on that rhythm. Here is the science and how to use it. Free to start.",
    },
    "/pomodoro-vs-90-minute-cycle": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Pomodoro vs 90-Minute Cycle | UpSprint.io",
        "description": "The Pomodoro Technique uses 25-minute sprints. The 90-minute ultradian cycle works with your brain's natural rhythm. Here is the difference. Free to start.",
    },
    "/flow-club-alternative": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Flow Club Alternative | Upsprint vs Flow Club (2026)",
        "description": "Looking for a Flow Club alternative? UpSprint.io offers drop-in group coworking on a 90-minute ultradian cycle, with recovery and visible commitments built in.",
    },
    "/best-body-doubling-apps": {
        "priority": 0.8, "changefreq": "monthly",
        "title": "Best Body Doubling Apps (2026) | UpSprint.io",
        "description": "An honest 2026 round-up of body doubling apps: Focusmate, Flow Club, Caveday, free options, and UpSprint.io. Find the format that fits how you focus.",
    },
}

# Normalize every display-brand casing in static, generated metadata. Technical
# URL constants remain lowercase; titles and descriptions always use the brand.
for _path, _page in PUBLIC_PAGES.items():
    _page["title"] = re.sub(r"\bupsprint(?:\.io)?\b", BRAND_NAME, _page["title"], flags=re.IGNORECASE)
    if _path != "/":
        _page["description"] = re.sub(r"\bupsprint(?:\.io)?\b", BRAND_NAME, _page["description"], flags=re.IGNORECASE)

# Private / authenticated / utility routes that must never be indexed.
NOINDEX_PREFIXES = (
    "/app", "/admin", "/auth", "/coach", "/focus", "/profile",
    "/subscription", "/pick-plan", "/join", "/demo", "/my-coach", "/calendar",
    "/home", "/rooms",
)

# Per-route og:image overrides. Routes not listed use the default og-image.png.
_PAGE_OG_IMAGES: dict = {
    "/": "og-home.png?v=2026-12-04",
    "/pricing": "og-pricing.png",
    "/method": "og-explainer.png",
    "/science": "og-science.png",
    "/how-it-works": "og-how-it-works.png",
    "/what-is-virtual-coworking": "og-explainer.png",
    "/what-is-body-doubling": "og-explainer.png",
    "/body-doubling-for-adhd": "og-explainer.png",
    "/the-90-minute-cycle": "og-explainer.png",
    "/ultradian-rhythm-productivity": "og-explainer.png",
    # Comparison / alternative / "vs" pages share one branded comparison card.
    "/ultradia-vs-focusmate": "og-comparison.png",
    "/ultradian-vs-pomodoro": "og-comparison.png",
    "/ultradian-vs-time-blocking": "og-comparison.png",
    "/pomodoro-vs-90-minute-cycle": "og-comparison.png",
    "/ultradia-vs-zoom": "og-comparison.png",
    "/ultradia-vs-google-meet": "og-comparison.png",
    "/focusmate-alternative": "og-comparison.png",
    "/caveday-alternative": "og-comparison.png",
    "/virtual-coworking-on-zoom": "og-comparison.png",
    "/flow-club-alternative": "og-comparison.png",
    "/best-body-doubling-apps": "og-comparison.png",
}


def _canonical(path: str) -> str:
    return SITE_URL + ("/" if path == "/" else path)


# Real publish/update dates (W3C / ISO-8601) for the static "pillar" blog posts.
# Mirrors the dateISO values in frontend/src/data/articles.js. Only blog-post
# URLs carry <lastmod> in the sitemap; static marketing pages intentionally omit
# it (there is no honest single "last modified" date for them).
_PILLAR_DATES = {
    "/blog/how-to-work-in-90-minute-sprints": "2026-05-12",
    "/blog/beat-the-afternoon-energy-slump": "2026-05-26",
    "/blog/body-doubling-for-focus": "2026-06-09",
    "/blog/adhd-task-initiation": "2026-06-11",
    "/blog/how-to-body-double-with-adhd": "2026-06-16",
    "/blog/adhd-time-blindness": "2026-06-19",
    "/blog/adhd-focus-better-around-others": "2026-06-23",
    "/blog/adhd-friendly-daily-routine": "2026-06-25",
}


def build_sitemap_xml(extra_rows: str = "") -> str:
    """Build the sitemap from the static PUBLIC_PAGES. `extra_rows` is an
    already-formatted block of <url>...</url> entries (e.g. dynamic blog posts
    looked up from the DB) appended before the closing tag. Default empty keeps
    the static-only output stable (unit tests rely on this).

    Static pillar blog posts (those with a known real date in _PILLAR_DATES)
    emit a <lastmod>; every other static/marketing page omits it on purpose."""
    rows = []
    for path, p in PUBLIC_PAGES.items():
        lastmod = _PILLAR_DATES.get(path, "")
        lastmod_row = f"    <lastmod>{lastmod}</lastmod>\n" if lastmod else ""
        rows.append(
            "  <url>\n"
            f"    <loc>{_canonical(path)}</loc>\n"
            f"{lastmod_row}"
            f"    <changefreq>{p['changefreq']}</changefreq>\n"
            f"    <priority>{p['priority']}</priority>\n"
            "  </url>"
        )
    body = "\n".join(rows)
    if extra_rows.strip():
        body = body + "\n" + extra_rows.rstrip("\n")
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"{body}\n</urlset>\n"
    )


def build_robots_txt() -> str:
    _disallow = (
        "Disallow: /api/\n"
        "Disallow: /app\n"
        "Disallow: /admin\n"
        "Disallow: /auth\n"
        "Disallow: /coach\n"
        "Disallow: /profile\n"
        "Disallow: /subscription\n"
        "Disallow: /pick-plan\n"
    )
    # Explicitly permit every major AI answer-engine crawler so the site can be
    # discovered, read, and cited by ChatGPT, Perplexity, Claude, Gemini, Bing,
    # Apple Intelligence, and Common Crawl-based models.
    # Each named agent gets its own group with the same private-path Disallow
    # rules as the wildcard group. Under the robots exclusion standard, a
    # crawler uses its most-specific matching group, so the wildcard Disallows
    # would otherwise be silently skipped by these named bots.
    _ai_bot_names = [
        "GPTBot",
        "OAI-SearchBot",
        "ChatGPT-User",
        "ClaudeBot",
        "Claude-Web",
        "anthropic-ai",
        "PerplexityBot",
        "Perplexity-User",
        "Google-Extended",
        "CCBot",
        "Applebot-Extended",
        "Bingbot",
        "Amazonbot",
    ]
    _ai_bots_header = "".join(f"User-agent: {bot}\n" for bot in _ai_bot_names)
    _ai_bots_block = f"{_ai_bots_header}Allow: /\n{_disallow}"
    return (
        f"{_ai_bots_block}\n"
        "User-agent: *\n"
        "Allow: /\n"
        f"{_disallow}\n"
        f"Sitemap: {SITE_URL}/sitemap.xml\n"
    )


# Short, factual product summary surfaced to AI engines via /llms.txt. Written as
# self-contained, quotable statements (GEO: direct answerability + entity clarity).
_LLMS_SUMMARY = (
    "UpSprint.io is a focus app with a 7-day free trial, no card required. "
    "A subscription is required after the trial. Pro is "
    "$29/month or $265/year and includes Google Calendar and Google Tasks integrations, "
    "a built-in AI coach, Results tracking, and coworking Rooms."
)


def build_llms_txt() -> str:
    """Curated, plain-text site map for AI engines (the emerging /llms.txt
    convention). Derived from PUBLIC_PAGES so it never drifts from the sitemap."""
    lines = [
        "# UpSprint.io",
        "",
        f"> {_LLMS_SUMMARY}",
        "",
        f"Full version (method, FAQ, and key stats): {SITE_URL}/llms-full.txt",
        "",
        "## Key facts",
        "- Ultradian rhythms are ~90-minute cycles of focus and recovery, based on "
        "Nathaniel Kleitman's Basic Rest-Activity Cycle (BRAC).",
        "- Try Pro free for 7 days, no card required. Subscribe to continue. "
        "OneDay membership stays free.",
        "- It differs from Pomodoro (25-minute intervals) by aligning to the brain's "
        "natural ~90-minute rhythm, and from solo time-blocking by adding real-time "
        "community accountability.",
        "- Founder: Pete Moulton. Website: https://upsprint.io",
        "",
        "## Pages",
    ]
    for path, p in PUBLIC_PAGES.items():
        lines.append(f"- [{p['title']}]({_canonical(path)}): {p['description']}")
    lines.append("")
    return "\n".join(lines)


def build_llms_full_txt() -> str:
    """Expanded plain-text brief for AI answer engines (the /llms-full.txt
    convention): the full method explanation, every FAQ answer, key stats with
    sources, and the page list. Written as self-contained, quotable statements
    so an engine can cite Upsprint accurately. Derived from the same sources as
    /llms.txt (PUBLIC_PAGES, _FAQ_QA) so it never drifts."""
    lines = [
        "# UpSprint.io: full reference",
        "",
        f"> {_LLMS_SUMMARY}",
        "",
        "## What UpSprint.io is",
        "UpSprint.io is a virtual coworking and intentional-productivity app. Members "
        "join live online rooms, name one task they will work on, and complete a "
        "focus sprint alongside other people in real time. It is built for "
        "real-estate agents, sales professionals, founders, consultants, students, "
        "and anyone whose results depend on consistent daily execution.",
        "",
        "## The method: 90-minute ultradian work cycles",
        "UpSprint.io structures the workday around the ultradian rhythm, the brain's "
        "natural ~90-minute cycle of higher and lower energy, first documented by "
        "sleep researcher Nathaniel Kleitman as the Basic Rest-Activity Cycle "
        "(BRAC). Each cycle is roughly 75 minutes of focused effort followed by "
        "about 15 minutes of recovery.",
        "",
        "How to run a cycle:",
        "1. Set your intention. Before the sprint starts, name the single task or "
        "outcome you commit to finishing this session.",
        "2. Run a 90-minute focus sprint. Work on that one task with notifications "
        "silenced and unrelated tabs closed. Single-task until the timer ends.",
        "3. Take a real recovery break. Step away from the screen for about 15 "
        "minutes; move, get daylight, and let your attention reset.",
        "4. Repeat. Most people complete two to four sprints a day. Quality of "
        "focus matters more than raw hours.",
        "",
        "Why it works: aligning effort and rest to the body's own rhythm sustains "
        "attention and reduces burnout compared with pushing through fatigue. Doing "
        "the work alongside others (body doubling / virtual coworking) adds "
        "real-time accountability that makes it far easier to start and finish.",
        "",
        "## How UpSprint.io differs from other methods",
        "- vs Pomodoro: Pomodoro uses fixed 25-minute intervals; UpSprint.io aligns to "
        "the brain's natural ~90-minute cycle for deeper, more sustained work.",
        "- vs solo time-blocking: time-blocking schedules tasks but you still work "
        "alone; UpSprint.io adds live coworking and visible commitments so follow-"
        "through is social, not just planned.",
        "- vs 1-on-1 body-doubling apps: UpSprint.io runs group rooms on a shared "
        "90-minute rhythm rather than pairing two strangers for a single session.",
        "",
        "## Key stats and facts",
        "- Ultradian cycle length: ~90 minutes (Kleitman, Basic Rest-Activity "
        "Cycle).",
        "- Sprint structure: ~75 minutes focused effort + ~15 minutes recovery.",
        "- Typical usage: 2–4 sprints per day.",
        "- Pricing: 7 days free, no card required. Then Pro is $29/month or "
        "$265/year. OneDay membership stays free.",
        "- Founder: Pete Moulton. Website: https://upsprint.io",
        "",
        "## Frequently asked questions",
    ]
    for item in _FAQ_QA:
        lines.append(f"### {item['q']}")
        lines.append(item["a"])
        lines.append("")
    lines.append("## Pages")
    for path, p in PUBLIC_PAGES.items():
        lines.append(f"- [{p['title']}]({_canonical(path)}): {p['description']}")
    lines.append("")
    return "\n".join(lines)



# ---------------------------------------------------------------------------
# AEO: per-page structured data helpers
# ---------------------------------------------------------------------------

_ARTICLE_PAGES: dict = {
    "/what-is-body-doubling": {
        "headline": "What is body doubling?",
        "description": "Body doubling is working on your own tasks alongside another person so their presence helps you focus and follow through.",
        "datePublished": "2025-01-15",
        "dateModified": "2025-01-15",
    },
    "/what-is-virtual-coworking": {
        "headline": "What is virtual coworking?",
        "description": "Virtual coworking is focused, independent work done alongside other people over video, on a shared rhythm.",
        "datePublished": "2025-01-22",
        "dateModified": "2025-01-22",
    },
    "/the-90-minute-cycle": {
        "headline": "The 90-minute cycle: work with your brain, not against it",
        "description": "Your brain runs on roughly 90-minute cycles of focus and recovery, the ultradian rhythm first documented by Nathaniel Kleitman.",
        "datePublished": "2025-02-03",
        "dateModified": "2025-02-03",
    },
    "/pomodoro-vs-90-minute-cycle": {
        "headline": "Pomodoro vs the 90-minute cycle",
        "description": "Pomodoro uses 25-minute intervals. The 90-minute cycle follows your brain's natural ultradian rhythm for deeper, sustained work.",
        "datePublished": "2025-02-17",
        "dateModified": "2025-02-17",
    },
    "/body-doubling-for-adhd": {
        "headline": "Body doubling for ADHD, in a live room that helps you actually start",
        "description": "Body doubling helps many ADHD brains start tasks they keep avoiding. Live rooms on a 90-minute cycle help you get moving.",
        "datePublished": "2025-03-10",
        "dateModified": "2025-03-10",
    },
}

_FAQ_QA = [
    {"q": "What is virtual coworking?", "a": "Virtual coworking is doing your real work alongside other people in a live online room. You join a focus sprint, name what you are about to tackle, put your head down, and execute together."},
    {"q": "What is body doubling?", "a": "Body doubling is working on your own tasks alongside another person so their presence helps you focus and follow through. It is especially effective for people who struggle to focus or begin a task alone."},
    {"q": "What is the 90-minute ultradian cycle?", "a": "The ultradian cycle is a roughly 90-minute rhythm of higher and lower brain energy, first documented by sleep researcher Nathaniel Kleitman. UpSprint.io structures work into about 75 minutes of focused effort then 15 minutes of recovery, aligned to this natural rhythm."},
    {"q": "What is UpSprint.io?", "a": "UpSprint.io is a virtual coworking platform built on the 90-minute ultradian cycle. Members drop into live focus rooms, name one task, and work alongside real people for about 75 minutes of focused effort then 15 minutes of recovery."},
    {"q": "How does the free trial work?", "a": "Try Pro for 7 days with no card required. Then subscribe for 29 dollars per month or 265 dollars per year to continue. Pro includes Google Calendar and Google Tasks integrations, a built-in AI coach, Results tracking, and coworking Rooms. OneDay membership stays free."},
    {"q": "Who is UpSprint.io for?", "a": "UpSprint.io is for real-estate agents, sales pros, founders, writers, developers, students, and anyone whose results depend on consistent daily execution alongside other people."},
]


def get_page_json_ld(path: str) -> str:
    """Return <script type='application/ld+json'> blocks for the given public
    route. Empty string for unlisted or private paths. Called by
    render_index_html() to inject structured data before </head>."""
    if _is_noindex(path) or path not in PUBLIC_PAGES:
        return ""

    blocks: list = []

    # Stable entity graph: gives search and answer engines one unambiguous
    # identity for the site, company, founder, and product on every fallback page.
    entity_graph = [
        {
            "@type": "WebSite",
            "@id": WEBSITE_ID,
            "name": BRAND_NAME,
            "url": SITE_URL,
            "publisher": {"@id": ORGANIZATION_ID},
        },
        {
            "@type": "Organization",
            "@id": ORGANIZATION_ID,
            "name": BRAND_NAME,
            "url": SITE_URL,
            "logo": SCHEMA_LOGO_URL,
            "founder": {"@id": FOUNDER_ID},
        },
        {
            "@type": "Person",
            "@id": FOUNDER_ID,
            "name": "Pete Moulton",
            "worksFor": {"@id": ORGANIZATION_ID},
        },
    ]

    # SoftwareApplication schema is intentionally limited to commercial pages.
    if path in ("/", "/pricing"):
        software = {
            "@type": "SoftwareApplication",
            "@id": SOFTWARE_ID,
            "name": BRAND_NAME,
            "description": "Live virtual coworking rooms built on 90-minute ultradian cycles for focus and execution.",
            "operatingSystem": "Web",
            "url": SITE_URL,
            "provider": {"@id": ORGANIZATION_ID},
            "creator": {"@id": FOUNDER_ID},
            "isPartOf": {"@id": WEBSITE_ID},
            "offers": [
                {"@type": "Offer", "name": "7-day Pro trial", "price": "0", "priceCurrency": "USD", "description": "Try Pro free for 7 days, no card required. Subscribe after the trial to continue. OneDay membership stays free."},
                {"@type": "Offer", "name": "Pro Monthly", "price": "29", "priceCurrency": "USD", "description": "Google Calendar and Google Tasks integrations, built-in AI coach for a concrete next step, Results for completed Commitments, Sprints, logged focus and check-ins, and coworking Rooms."},
                {"@type": "Offer", "name": "Pro Annual", "price": "265", "priceCurrency": "USD", "description": "Pro benefits billed annually: Google Calendar and Google Tasks integrations, built-in AI coach for a concrete next step, Results for completed Commitments, Sprints, logged focus and check-ins, and coworking Rooms."},
            ],
        }
        if path == "/pricing":
            software["applicationCategory"] = "ProductivityApplication"
        entity_graph.append(software)
    blocks.append(_ld_json({
        "@context": "https://schema.org",
        "@graph": entity_graph,
    }))

    # BreadcrumbList: all interior pages (not the homepage).
    if path != "/":
        page_title = PUBLIC_PAGES[path].get("title", path.lstrip("/").replace("-", " ").title())
        blocks.append(_ld_json({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE_URL},
                {"@type": "ListItem", "position": 2, "name": page_title, "item": _canonical(path)},
            ],
        }))

    # FAQPage schema for /faq is emitted by the FAQPage React component itself
    # (its visible faqData == the schema, by construction) and is captured in the
    # prerendered island HTML, so it is intentionally NOT injected here. Emitting
    # it again would create a duplicate FAQPage on the page. _FAQ_QA above still
    # powers llms.txt.

    # HowTo schema: the method page. Static, deterministic ordered steps (no DB
    # or hydration-varying data), describing how to run a 90-minute ultradian
    # sprint cycle.
    if path == "/method":
        blocks.append(_ld_json({
            "@context": "https://schema.org",
            "@type": "HowTo",
            "name": "How to work in 90-minute ultradian sprints",
            "description": "Structure your workday into 90-minute focus sprints aligned to your brain's natural ultradian rhythm, with built-in recovery between sprints.",
            "step": [
                {"@type": "HowToStep", "position": 1, "name": "Set your intention", "text": "Before the sprint starts, name the single task or outcome you commit to finishing in this session."},
                {"@type": "HowToStep", "position": 2, "name": "Run a 90-minute focus sprint", "text": "Work on that one task for about 75 minutes of focused effort. Silence notifications, close unrelated tabs, and single-task until the timer ends."},
                {"@type": "HowToStep", "position": 3, "name": "Take a real recovery break", "text": "Step away from the screen for about 15 minutes. Move, get daylight, and let your attention reset before the next sprint."},
                {"@type": "HowToStep", "position": 4, "name": "Repeat", "text": "Return for your next 90-minute sprint. Most people do two to four sprints a day; quality of focus matters more than raw hours."},
            ],
        }))

    # Article schema: explainer pages.
    if path in _ARTICLE_PAGES:
        art = _ARTICLE_PAGES[path]
        article_schema: dict = {
            "@context": "https://schema.org",
            "@type": "Article",
            "headline": art["headline"],
            "description": art["description"],
            "author": {"@id": ORGANIZATION_ID},
            "publisher": {"@id": ORGANIZATION_ID},
            "mainEntityOfPage": {"@type": "WebPage", "@id": _canonical(path)},
        }
        if art.get("datePublished"):
            article_schema["datePublished"] = art["datePublished"]
        if art.get("dateModified"):
            article_schema["dateModified"] = art["dateModified"]
        blocks.append(_ld_json(article_schema))

    return "\n".join(f'<script type="application/ld+json">{b}</script>' for b in blocks)


def build_review_ld(testimonials: list) -> str:
    """JSON-LD <script> block of customer Review items for the homepage, with an
    AggregateRating ONLY when numeric star ratings exist.

    `testimonials` is a list of db.testimonials documents. Pass the SAME featured
    set that is rendered on the homepage so the markup matches visible content (a
    Google structured-data requirement). Honesty rules:
      - ratingCount = number of testimonials carrying a numeric 1-5 rating.
      - ratingValue = the true average of those ratings (rounded to 1 dp).
      - If NONE carry a numeric rating, emit individual Review items with NO
        AggregateRating (never fabricate an aggregate).
    Returns "" when there are no usable testimonials."""
    if not testimonials:
        return ""

    reviews = []
    rated: list = []
    for t in testimonials:
        name = (t.get("name") or "").strip()
        body = (t.get("content") or "").strip()
        if not name or not body:
            continue
        review = {
            "@type": "Review",
            "author": {"@type": "Person", "name": name},
            "reviewBody": body,
        }
        rating = t.get("rating")
        if isinstance(rating, (int, float)) and not isinstance(rating, bool) and 1 <= rating <= 5:
            review["reviewRating"] = {
                "@type": "Rating",
                "ratingValue": str(int(rating)) if float(rating).is_integer() else str(rating),
                "bestRating": "5",
                "worstRating": "1",
            }
            rated.append(float(rating))
        reviews.append(review)

    if not reviews:
        return ""

    schema = {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "@id": SOFTWARE_ID,
        "name": BRAND_NAME,
        "applicationCategory": "ProductivityApplication",
        "operatingSystem": "Web",
        "url": SITE_URL,
        "review": reviews,
    }
    if rated:
        avg = round(sum(rated) / len(rated), 1)
        schema["aggregateRating"] = {
            "@type": "AggregateRating",
            "ratingValue": str(avg),
            "ratingCount": str(len(rated)),
            "bestRating": "5",
            "worstRating": "1",
        }

    return '<script type="application/ld+json">' + _ld_json(schema) + "</script>"


def _esc(s: str) -> str:
    return (
        s.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _is_noindex(path: str) -> bool:
    return any(path == p or path.startswith(p + "/") for p in NOINDEX_PREFIXES)


def _swap_meta(html: str, attr: str, key: str, value: str) -> str:
    """Replace the whole <meta {attr}="{key}" ...> tag with a fresh one."""
    pattern = r'<meta\b[^>]*\b' + attr + r'=["\']?' + re.escape(key) + r'["\']?[^>]*>'
    return re.sub(pattern, f'<meta {attr}="{key}" content="{_esc(value)}">', html, count=1)


def render_index_html(raw_html: str, path: str) -> str:
    """Return index.html with per-route <head> metadata injected."""
    if _is_noindex(path):
        return _swap_meta(raw_html, "name", "robots", "noindex, nofollow")

    page = PUBLIC_PAGES.get(path)
    if not page:
        # Unknown public path (e.g. soft 404). Keep the homepage defaults.
        return raw_html

    title = page["title"]
    desc = page["description"]
    url = _canonical(path)
    image = f"{SITE_URL}/{_PAGE_OG_IMAGES.get(path, 'og-image.png')}"
    image_alt = (
        "UpSprint.io homepage showing the focused work headline and shared Sprint Room preview."
        if path == "/" else title
    )

    html = re.sub(r"<title>.*?</title>", f"<title>{_esc(title)}</title>", raw_html, count=1, flags=re.DOTALL)
    html = _swap_meta(html, "name", "description", desc)
    html = _swap_meta(html, "property", "og:title", title)
    html = _swap_meta(html, "property", "og:description", desc)
    html = _swap_meta(html, "property", "og:url", url)
    html = _swap_meta(html, "property", "og:image", image)
    html = _swap_meta(html, "property", "og:image:alt", image_alt)
    html = _swap_meta(html, "name", "twitter:title", title)
    html = _swap_meta(html, "name", "twitter:description", desc)
    html = _swap_meta(html, "name", "twitter:url", url)
    html = _swap_meta(html, "name", "twitter:image", image)
    html = _swap_meta(html, "name", "twitter:image:alt", image_alt)
    html = re.sub(
        r'<link\b[^>]*\brel=["\']?canonical["\']?[^>]*>',
        f'<link rel="canonical" href="{url}">',
        html,
        count=1,
    )

    # The marketing SSG shell already contains its global entity graph and its
    # route components emit their own visible-content schema. Inject fallback
    # JSON-LD only into the CRA shell; otherwise the served HTML would duplicate
    # the same entities and breadcrumbs.
    if 'id="upsprint-entity-graph"' not in html:
        ld = get_page_json_ld(path)
        if ld:
            html = html.replace("</head>", ld + "\n</head>", 1)

    return html


def _strip_html(html: str) -> str:
    """Crude tag-strip + whitespace-collapse for a meta-description fallback."""
    text = re.sub(r"<[^>]+>", " ", html or "")
    text = re.sub(r"&[a-zA-Z#0-9]+;", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _ld_json(data) -> str:
    """Serialize JSON-LD for safe embedding inside a <script> element. Escapes
    `<`, `>`, and `&` to their \\u00xx forms so a title/excerpt containing
    `</script>` cannot break out of the script and inject markup (stored-XSS
    hardening). The result is still valid JSON the parsers accept."""
    return (
        json.dumps(data)
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
    )


def render_blog_404_html(raw_html: str) -> str:
    """Return a noindex 404 HTML shell for unknown /blog/<slug> URLs.

    Sets the robots tag to noindex/nofollow, updates title and description,
    and removes the canonical link so crawlers get the correct signals without
    any content to index or follow."""
    html = _swap_meta(raw_html, "name", "robots", "noindex, nofollow")
    html = re.sub(
        r"<title>.*?</title>",
        f"<title>Article Not Found | {BRAND_NAME}</title>",
        html,
        count=1,
        flags=re.DOTALL,
    )
    html = _swap_meta(html, "name", "description", f"This article could not be found on {BRAND_NAME}.")
    html = re.sub(r'<link\b[^>]*\brel=["\']?canonical["\']?[^>]*>', "", html, count=1)
    return html


_STATIC_BLOG_POSTS = [
    ("/blog/how-to-work-in-90-minute-sprints", "How to Work in 90-Minute Sprints: A Practical Guide"),
    ("/blog/beat-the-afternoon-energy-slump", "How to Beat the Afternoon Energy Slump (Without More Caffeine)"),
    ("/blog/body-doubling-for-focus", "Body Doubling for Focus: Why Working Alongside Others Helps You Get More Done"),
    ("/blog/adhd-task-initiation", "ADHD and Task Initiation: Why Starting Is the Hardest Part"),
    ("/blog/how-to-body-double-with-adhd", "How to Body Double with ADHD: A Practical Guide"),
    ("/blog/adhd-time-blindness", "ADHD and Time Blindness: Working With the Clock, Not Against It"),
    ("/blog/adhd-focus-better-around-others", "Why People with ADHD Often Focus Better Around Others"),
    ("/blog/adhd-friendly-daily-routine", "An ADHD-Friendly Daily Routine Built on 90-Minute Cycles"),
]


def render_blog_index_html(raw_html: str, db_posts: list) -> str:
    """Inject a crawler-visible published post list into the /blog index HTML.

    Builds a complete ItemList JSON-LD from static pillar posts + DB-published
    posts, and appends a <noscript> block of crawlable links before </body> so
    non-JS crawlers and AI fetchers discover every published article, not only
    the three static pillar posts baked into the island or client app.

    `db_posts` is a list of dicts with at minimum {"slug", "title"} keys,
    returned from a MongoDB query on db.posts (published=True, type=blog)."""
    seen = {path for path, _ in _STATIC_BLOG_POSTS}
    all_posts = list(_STATIC_BLOG_POSTS)
    for p in db_posts:
        slug = (p.get("slug") or "").strip()
        title = (p.get("title") or "").strip()
        if not slug or not title:
            continue
        path = f"/blog/{slug}"
        if path not in seen:
            all_posts.append((path, title))
            seen.add(path)

    item_list = {
        "@context": "https://schema.org",
        "@type": "ItemList",
        "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "url": _canonical(path), "name": title}
            for i, (path, title) in enumerate(all_posts)
        ],
    }
    ld = '<script type="application/ld+json">' + _ld_json(item_list) + "</script>"
    html = raw_html.replace("</head>", ld + "\n</head>", 1)

    # Crawlable links for ALL posts (static + dynamic) inside a <noscript> so
    # bots that don't execute JS still see internal links to every article.
    links = "".join(
        f'<li><a href="{_esc(path)}">{_esc(title)}</a></li>'
        for path, title in all_posts
    )
    noscript = f'<noscript><nav aria-label="Blog posts"><ul>{links}</ul></nav></noscript>'
    html = html.replace("</body>", noscript + "\n</body>", 1)

    return html


def render_post_html(raw_html: str, post: dict, body_html: str = "") -> str:
    """Inject per-article <head> metadata + JSON-LD into the SPA shell for a
    dynamic blog post at /blog/<slug>, and (for non-JS crawlers / AI fetchers)
    fill the #root placeholder with the rendered article body. React hydrates
    over it on mount in the browser.

    `post` is a db.posts document; `body_html` is its markdown rendered to HTML.
    """
    slug = post.get("slug", "")
    url = _canonical(f"/blog/{slug}")
    raw_title = (post.get("title") or f"{BRAND_NAME} Blog").strip()
    full_title = f"{raw_title} | {BRAND_NAME}"

    desc = (post.get("excerpt") or "").strip()
    if not desc and body_html:
        desc = _strip_html(body_html)[:160].strip()
    if not desc:
        desc = raw_title

    image = (post.get("thumbnail_url") or "").strip() or (SITE_URL + "/og-image.png")
    author = (post.get("author_name") or "Pete Moulton").strip()
    published = (post.get("published_at") or "").strip()
    updated = (post.get("updated_at") or published).strip()

    html = re.sub(
        r"<title>.*?</title>", f"<title>{_esc(full_title)}</title>", raw_html, count=1, flags=re.DOTALL
    )
    html = _swap_meta(html, "name", "description", desc)
    html = _swap_meta(html, "property", "og:title", full_title)
    html = _swap_meta(html, "property", "og:description", desc)
    html = _swap_meta(html, "property", "og:url", url)
    html = _swap_meta(html, "property", "og:image", image)
    html = _swap_meta(html, "property", "og:image:alt", raw_title)
    html = _swap_meta(html, "property", "og:type", "article")
    html = _swap_meta(html, "name", "twitter:title", full_title)
    html = _swap_meta(html, "name", "twitter:description", desc)
    html = _swap_meta(html, "name", "twitter:url", url)
    html = _swap_meta(html, "name", "twitter:image", image)
    html = _swap_meta(html, "name", "twitter:image:alt", raw_title)
    html = re.sub(
        r'<link\b[^>]*\brel=["\']?canonical["\']?[^>]*>',
        f'<link rel="canonical" href="{url}">',
        html,
        count=1,
    )

    # Structured data: BlogPosting + BreadcrumbList, injected before </head>.
    blog_posting = {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        "headline": raw_title,
        "description": desc,
        "url": url,
        "mainEntityOfPage": {"@type": "WebPage", "@id": url},
        "author": {"@type": "Person", "name": author},
        "publisher": {
            "@type": "Organization",
            "@id": ORGANIZATION_ID,
            "name": BRAND_NAME,
            "logo": {"@type": "ImageObject", "url": SCHEMA_LOGO_URL},
        },
    }
    if image:
        blog_posting["image"] = image
    if published:
        blog_posting["datePublished"] = published
    if updated:
        blog_posting["dateModified"] = updated

    breadcrumb = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE_URL + "/"},
            {"@type": "ListItem", "position": 2, "name": "Blog", "item": SITE_URL + "/blog"},
            {"@type": "ListItem", "position": 3, "name": raw_title, "item": url},
        ],
    }
    ld = (
        '<script type="application/ld+json">' + _ld_json(blog_posting) + "</script>"
        '<script type="application/ld+json">' + _ld_json(breadcrumb) + "</script>"
    )
    html = html.replace("</head>", ld + "</head>", 1)

    # Crawler/AI body fallback: fill the empty React root so non-JS fetchers see
    # the real article. The browser's React app replaces this on mount.
    if body_html:
        article = (
            "<main><article>"
            f"<h1>{_esc(raw_title)}</h1>"
            f"{body_html}"
            "</article></main>"
        )
        html = html.replace('<div id="root"></div>', f'<div id="root">{article}</div>', 1)

    return html
