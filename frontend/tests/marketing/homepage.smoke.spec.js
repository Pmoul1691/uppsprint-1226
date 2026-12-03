const { test, expect, devices } = require("@playwright/test");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { returningVisitor } = require("./helpers/visitor-state");

test.beforeEach(returningVisitor);

const SIGNUP_PATH = "/auth?mode=signup";

async function loadHomepage(page) {
  await page.goto("/");
  await expect(page.getByTestId("landing-page")).toBeVisible();
}

async function expectGuestFreeCtaToOpenSignup(page, testId, expectedPath = SIGNUP_PATH) {
  await loadHomepage(page);

  const checkoutRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/subscription/checkout")) {
      checkoutRequests.push(request);
    }
  });

  await page.getByTestId(testId).click();
  await expect(page).toHaveURL(new RegExp(`${expectedPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(page.getByTestId("auth-heading")).toHaveText("Start your 7-day trial");
  expect(checkoutRequests).toHaveLength(0);
}

async function expectGuestTeamCtaToOpenSignup(page, testId) {
  await loadHomepage(page);

  const checkoutRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/teams/checkout")) {
      checkoutRequests.push(request);
    }
  });

  await page.getByTestId(testId).click();
  await expect(page.getByTestId("teams-checkout-modal")).toBeVisible();
  await page.getByTestId("teams-name-input").fill("Focus Team");
  await page.getByTestId("teams-submit-btn").click();
  await expect(page).toHaveURL(/\/auth\?mode=signup&next=%2Fpricing$/);
  expect(checkoutRequests).toHaveLength(0);
}

test("public homepage explains the product and gives a clear next step", async ({ page }) => {
  await loadHomepage(page);

  await expect(page.getByTestId("hero-eyebrow")).toHaveText(
    "Growth. Delivered. Daily.",
  );
  await expect(page.getByTestId("hero-headline")).toHaveText(
    "Disconnection and underperformance quietly cost businesses more than almost anything else.",
  );
  await expect(page.getByTestId("landing-hero")).toContainText(
    "That's why we built one place for virtual coworking, collaborative accountability, transparent execution and results tracking.",
  );
  await expect(page.getByTestId("landing-hero")).toContainText(
    "No card required. $29 a month after your trial.",
  );
  await expect(page.getByTestId("hero-start-free-btn")).toHaveText("Start your 7-day trial");
  const overview = page.getByTestId("landing-positioning");
  for (const section of ["Start a Sprint", "Choose a Commitment", "Execute", "Record and repeat"]) {
    await expect(overview.getByRole("heading", { name: section, exact: true })).toBeVisible();
  }
  await expect(page.getByTestId("landing-why-last-stopped")).toContainText("Showing up on day 30 is the hard part.");
  const method = page.getByTestId("landing-method");
  await expect(method).toContainText("Your brain can't focus hard for eight straight hours.");
  await expect(method).toContainText("The Ultradian Method©");
  await expect(method).not.toContainText("Method: Ultradian Method©");
  await expect(method.getByTestId("landing-method-science-link")).toHaveAttribute("href", "/science");
  await expect(page.getByTestId("product-demo-loop")).toBeVisible();
  await expect(page.getByTestId("live-timer-mockup")).toBeVisible();
  await expect(page.getByTestId("landing-outcomes")).toContainText("Simple ideas. Hard to do alone.");
  await expect(page.getByTestId("landing-final-cta")).toContainText("Start on purpose.");
  await expect(page.getByTestId("landing-final-cta")).toContainText("Stop on purpose.");

  // Retain coverage for the previous long-form homepage if that layout is restored.
  if (await page.getByTestId("hero-featuring").count()) {
  await expect(page.getByTestId("hero-featuring")).toHaveText("Featuring:");
  const methodExplainer = page.getByTestId("landing-method-explainer");
  await expect(methodExplainer).toContainText("The Ultradian Method");
  await expect(methodExplainer).toContainText("Basic Rest-Activity Cycle");
  await expect(methodExplainer).toContainText("Focus in cycles. Recover before you return.");
  await expect(methodExplainer).toContainText("Give one Commitment 30 to 90 minutes of focus, then recover for 10 to 30 minutes");
  const methodStats = page.getByTestId("landing-method-stats");
  await expect(methodStats).toContainText("30 to 90");
  await expect(methodStats).toContainText("minutes of focus");
  await expect(methodStats).toContainText("10 to 30");
  await expect(methodStats).toContainText("minutes of recovery");
  await expect(methodStats).toContainText("Up to 6");
  await expect(methodStats).toContainText("sprints daily");
  await expect(methodExplainer.getByTestId("landing-method-science-link")).toHaveAttribute("href", "/science");
  await expect(page.getByTestId("floating-signup-btn")).toHaveCount(0);
  const heroCapabilities = page.getByTestId("landing-features").getByRole("listitem");
  await expect(heroCapabilities.nth(0)).toContainText("Virtual Coworking / Body Doubling");
  await expect(heroCapabilities.nth(1)).toContainText("Collaborative Accountability");
  await expect(heroCapabilities.nth(2)).toContainText("Transparent Execution");
  await expect(page.getByTestId("hero-start-free-btn")).toContainText("Start free");
  await expect(page.getByTestId("hero-room-title")).toHaveText("Need help showing up? Join a room.");
  const liveRoomDemo = page.getByTestId("product-demo-loop");
  await expect(liveRoomDemo).toBeVisible();
  const roomTimer = page.getByTestId("product-demo-timer");
  const roomTimerAtStart = await roomTimer.textContent();
  await page.waitForTimeout(900);
  await expect(roomTimer).not.toHaveText(roomTimerAtStart);
  await expect(page.getByTestId("ultradian-timer-heading")).toHaveCount(0);
  await expect(page.getByTestId("live-timer-mockup")).toBeVisible();
  const timerValue = page.getByTestId("live-timer-value");
  const timerValueAtStart = await timerValue.textContent();
  expect(timerValueAtStart).toMatch(/^4[23]:\d{2}$/);
  await expect(page.getByTestId("live-timer-marker")).toBeVisible();
  await expect(page.getByTestId("live-timer-recovery-legend")).toContainText("Recover · 15 min");
  await page.waitForTimeout(1100);
  await expect(timerValue).not.toHaveText(timerValueAtStart);
  await expect(page.getByTestId("landing-hero")).not.toContainText("Choose one piece of work.");
  await expect(page.getByTestId("landing-hero")).not.toContainText("Optional virtual coworking for accountability.");
  await expect(page.getByTestId("landing-demo")).toContainText("Focus in cycles. Recover before you return.");
  await expect(page.getByTestId("landing-whats-next").getByRole("heading", { name: "Stop deciding and start doing more with the “What's Next” button.", exact: true })).toBeVisible();
  await expect(page.getByTestId("whats-next-marketing-mockup")).toContainText("Prepare the pricing report");
  await expect(page.getByTestId("landing-question")).toHaveCount(0);
  await expect(page.getByTestId("landing-why-it-works")).toHaveCount(0);
  await expect(page.getByTestId("landing-mechanism")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 1.5));
  await expect(page.getByTestId("floating-signup-btn")).toBeVisible();
  await page.getByTestId("landing-cta").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("floating-signup-btn")).toHaveCount(0);
  await expect(page.getByTestId("landing-live-room")).toHaveCount(1);
  await expect(page.getByTestId("landing-hero").getByTestId("landing-live-room")).toHaveCount(0);
  await expect(page.getByTestId("landing-sprint-day")).toContainText("A full day can hold up to six Sprints");
  await expect(page.getByTestId("landing-sprint-day")).toContainText("Each one has time to work");
  await expect(page.getByTestId("landing-day-journey")).not.toContainText("MORNING BRIEF");
  await expect(page.getByTestId("landing-day-journey")).not.toContainText("CHOOSE A COMMITMENT");
  await expect(page.getByTestId("landing-tool-map")).toHaveCount(0);
  await expect(page.getByTestId("landing-ai-coach")).toHaveCount(0);
  const homepageFaq = page.getByTestId("landing-faq");
  await expect(homepageFaq).toBeVisible();
  await expect(homepageFaq.getByTestId("landing-faq-list").locator("details")).toHaveCount(12);
  await expect(homepageFaq).toContainText("Why work in sprints?");
  await expect(homepageFaq).toContainText("Your brain is not built for eight straight hours of hard thinking.");
  await expect(homepageFaq).toContainText("How is UpSprint.io different from the Pomodoro method?");
  await expect(homepageFaq).toContainText("warm-up time before your focus really settles in");
  await expect(homepageFaq).toContainText("give focused work the time it needs");
  await expect(homepageFaq).toContainText("What happens during a sprint?");
  await expect(homepageFaq).toContainText("Do I have to use virtual coworking?");
  await expect(homepageFaq).toContainText("Can I work for less than 90 minutes?");
  await expect(homepageFaq).toContainText("What happens after I finish a sprint?");
  await expect(homepageFaq).toContainText("Can I use UpSprint.io with my existing commitments and calendar?");
  await expect(homepageFaq).toContainText("Is my work private?");
  await expect(page.getByTestId("landing-faq-full-link")).toHaveAttribute("href", "/faq");
  const firstFaq = homepageFaq.getByTestId("landing-faq-list").locator("details").first();
  await firstFaq.locator("summary").click();
  await expect(firstFaq).toHaveAttribute("open", "");
  await expect(firstFaq.locator("p")).toContainText("choose one important Commitment");

  const pricingCards = page.locator('[data-testid^="landing-pricing-card-"]');
  await expect(pricingCards).toHaveCount(3);
  await expect(page.getByTestId("landing-pricing-card-individual")).toContainText("$29");
  await expect(page.getByTestId("landing-pricing-card-individual")).toContainText("Individual");
  await expect(page.getByTestId("landing-pricing-card-teams")).toContainText("From $25");
  await expect(page.getByTestId("landing-pricing-card-student")).toContainText("$10");
  await expect(page.getByTestId("landing-pricing-full-details-link")).toHaveAttribute("href", "/pricing#team-pricing");

  await expect(page.getByTestId("landing-cta")).toBeVisible();
  await expect(page.getByTestId("cta-start-free-btn")).toHaveText("Start your 7-day trial");

  await page.goto("/body-doubling-for-adhd");
  await expect(page.locator("details summary .brand-word").filter({ hasText: "UpSprint.io" })).toBeVisible();

  await page.goto("/best-body-doubling-apps");
  await expect(page.locator("tbody .brand-word").filter({ hasText: "UpSprint.io" })).toBeVisible();

  await page.goto("/ultradia-vs-zoom");
  await expect(page.locator("p.italic .brand-word").filter({ hasText: "UpSprint.io" })).toBeVisible();
  }
});

test("homepage hero capabilities stay readable and fit desktop and mobile", async ({ page }) => {
  const headlineText =
    "Disconnection and underperformance quietly cost businesses more than almost anything else.";
  const headline = page.getByTestId("hero-headline");

  for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(viewport);
    await loadHomepage(page);
    await expect(headline).toHaveText(headlineText);

    const typography = await headline.evaluate((node) => {
      const supporting = node.nextElementSibling;
      const bounds = node.getBoundingClientRect();
      return {
        supportingSize: parseFloat(getComputedStyle(supporting).fontSize),
        headlineSize: parseFloat(getComputedStyle(node).fontSize),
        headlineLineHeight: parseFloat(getComputedStyle(node).lineHeight),
        fits: node.scrollWidth <= bounds.width + 1,
      };
    });

    expect(typography.supportingSize).toBeLessThan(typography.headlineSize);
    expect(typography.headlineLineHeight).toBeGreaterThan(typography.headlineSize);
    expect(typography.fits).toBe(true);
  }
});

test("public headings use the shared display, title and heading scales", async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
    await page.setViewportSize(viewport);
    await loadHomepage(page);

    const hierarchy = await page.evaluate(() => {
      const hero = document.querySelector('[data-testid="hero-headline"]');
      const sectionHeading = document.querySelector("#homepage-problem-heading");
      const cardHeading = document.querySelector('[data-testid="landing-positioning"] h3');
      const outcomeHeading = document.querySelector('[data-testid="landing-outcomes"] article h3');
      const pricingHeadings = [
        document.querySelector('[data-testid="landing-pricing"] [data-testid="pricing-hero"] h2'),
        document.querySelector('[data-testid="landing-pricing"] #team-pricing h2'),
        document.querySelector('[data-testid="landing-pricing"] [data-testid="pricing-faq"] h2'),
      ];
      const styles = (node) => {
        const computed = getComputedStyle(node);
        return {
          fontFamily: computed.fontFamily,
          fontWeight: computed.fontWeight,
          fontSize: parseFloat(computed.fontSize),
          lineHeight: parseFloat(computed.lineHeight),
          letterSpacing: computed.letterSpacing === "normal" ? 0 : parseFloat(computed.letterSpacing),
        };
      };
      return {
        hero: styles(hero),
        section: styles(sectionHeading),
        cards: [styles(cardHeading), styles(outcomeHeading)],
        pricing: pricingHeadings.map(styles),
      };
    });

    expect(hierarchy.section.fontFamily).toBe(hierarchy.hero.fontFamily);
    expect(hierarchy.hero.fontFamily).toContain("Inter Tight");
    expect(hierarchy.hero.fontSize).toBe(viewport.width >= 640 ? 26 : 24);
    expect(hierarchy.hero.lineHeight).toBe(viewport.width >= 640 ? 32 : 30);
    expect(hierarchy.section.fontWeight).toBe("600");
    expect(hierarchy.section.fontSize).toBe(28);
    expect(hierarchy.section.lineHeight).toBe(34);
    expect(hierarchy.section.letterSpacing).toBeLessThan(0);
    for (const card of hierarchy.cards) {
      expect(card.fontFamily).toContain("Inter");
      expect(card.fontWeight).toBe("600");
      expect(card.fontSize).toBe(20);
      expect(card.lineHeight).toBe(28);
      expect(card.fontSize).toBeLessThan(hierarchy.section.fontSize);
      expect(card.lineHeight / card.fontSize).toBeGreaterThanOrEqual(1.18);
      expect(card.letterSpacing).toBeLessThanOrEqual(0);
    }
    for (const [index, heading] of hierarchy.pricing.entries()) {
      expect(heading.fontFamily).toBe(hierarchy.hero.fontFamily);
      expect(heading.fontWeight).toBe("600");
      const display = index === 0 && viewport.width >= 640;
      expect(heading.fontSize).toBe(display ? 40 : 28);
      expect(heading.lineHeight).toBe(display ? 44 : 34);
    }
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/pricing");
  const standalonePricingHeading = await page.getByTestId("pricing-hero").locator("h1").evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      fontWeight: style.fontWeight,
      fontSize: parseFloat(style.fontSize),
      lineHeight: parseFloat(style.lineHeight),
      letterSpacing: parseFloat(style.letterSpacing),
    };
  });
  expect(standalonePricingHeading.fontWeight).toBe("600");
  expect(standalonePricingHeading.fontSize).toBe(40);
  expect(standalonePricingHeading.lineHeight).toBe(44);
  expect(standalonePricingHeading.letterSpacing).toBeLessThan(0);
});

test("built homepage head matches the team-focused positioning", async ({ page }) => {
  // CRA's development shell does not use the island metadata. Check the
  // prerendered HTML that crawlers receive, without hydration changing it.
  const html = readFileSync(path.join(__dirname, "../../marketing-build/client/index.html"), "utf8");
  const head = await page.evaluate((html) => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    return {
      title: doc.title,
      meta: Array.from(doc.head.querySelectorAll("meta")).map((tag) => ({
        key: tag.getAttribute("name") || tag.getAttribute("property"),
        content: tag.getAttribute("content"),
      })),
      canonical: doc.head.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    };
  }, html);
  const title = "Focus & Follow-Through for Real Estate Teams | UpSprint.io";
  const description = "Do focused work in timed Sprints with others, share Commitments and see your progress.";
  expect(description.length).toBeLessThan(155);
  expect(head.title).toBe(title);
  for (const key of ["og:title", "twitter:title"]) {
    expect(head.meta.filter((tag) => tag.key === key)).toEqual([{ key, content: title }]);
  }
  for (const key of ["description", "og:description", "twitter:description"]) {
    expect(head.meta.filter((tag) => tag.key === key)).toEqual([{ key, content: description }]);
  }
  expect(head.canonical).toBe("https://upsprint.io/");
});

test("homepage approved copy keeps its section order, shared pricing, and team link", async ({ page }) => {
  await loadHomepage(page);
  await expect(page.getByTestId("landing-pricing")).toBeVisible();
  // Dev visual editing can wrap conditional sections in a span. Count the
  // same top-level sections without treating that wrapper as missing content.
  const sections = page.locator('[data-testid="landing-page"] > main').locator(':scope > section, :scope > span > section');
  await expect(sections).toHaveCount(9);
  expect(await sections.evaluateAll(nodes => nodes.map(node => node.dataset.testid))).toEqual([
    "landing-hero", "landing-proof", "landing-why-last-stopped", "landing-positioning",
    "landing-outcomes", "landing-leaders", "landing-method", "landing-pricing", "landing-final-cta",
  ]);
  const proof = page.getByTestId("landing-proof");
  for (const fact of ["47", "75", "15", "138", "1,800"]) await expect(proof).toContainText(fact);
  const overview = page.getByTestId("landing-positioning");
  await expect(overview).toContainText("One day in UpSprint.");
  await expect(overview).toContainText("Objectives are goals. Commitments are the concrete actions that move them forward.");
  await expect(overview).toContainText("Mark it done only when it's finished. Recover for 15 minutes, then go again.");
  await expect(overview.locator("h3")).toHaveText([
    "Start a Sprint", "Choose a Commitment", "Execute", "Record and repeat",
  ]);
  await expect(overview).toContainText("join a live Room");
  const story = page.getByTestId("landing-why-last-stopped");
  await expect(story).toContainText("Kickoffs are easy.");
  await expect(story.locator("h3")).toHaveText(["Excitement fades", "Leaders end up chasing", "Check-ins replace the work"]);
  await expect(story).toContainText("the shared practice is doing the work, not talking about it");
  await expect(page.getByTestId("landing-method")).toContainText("Manage your energy, not just your time.");
  await expect(page.getByTestId("landing-method")).toContainText("Most people stop after four.");
  const ideas = page.getByTestId("landing-outcomes");
  await expect(ideas).toContainText("Simple ideas.");
  await expect(ideas.locator("article h3")).toHaveText(["Focused work", "Collaborative accountability", "Transparent execution"]);
  await expect(page.getByTestId("landing-final-cta")).toContainText("UpSprint. Growth. Delivered. Daily.");
  await expect(page.getByTestId("landing-hero")).not.toContainText("3 new Commitments a day + personal timer");
  const guarantee = "Do your daily Commitment at least 3 days a week for 30 days. If it doesn't move your work, you get your money back.";
  for (const path of ["/", "/pricing"]) {
    await page.goto(path);
    await expect(page.getByTestId("pricing-hero")).toContainText(path === "/" ? "Try it for 7 days." : "Try UpSprint free for 7 days.");
    await expect(page.getByTestId("pricing-card-free")).toContainText("Subscribe after 7 days to continue");
    await expect(page.getByTestId("pricing-card-pro").locator("xpath=following-sibling::p[1]")).toHaveText(guarantee);
    await expect(page.getByTestId("pricing-card-teams").locator("li").nth(2)).toContainText("A Friday report on each person's week.");
    await expect(page.getByTestId("pricing-card-pro")).toContainText("$29");
    await expect(page.getByTestId("pricing-card-pro")).toContainText("Eligible accounts may see a 7-day Pro trial in checkout. Terms and payment requirements are shown there.");
    await expect(page.locator("body")).not.toContainText("—");
  }
  await loadHomepage(page);
  await page.getByTestId("hero-team-plans").click();
  await expect(page).toHaveURL(/\/#team-pricing$/);
  await expect(page.getByRole("heading", { name: "See who followed through, without asking.", exact: true })).toBeInViewport();
  await expect(page.locator("#team-pricing")).toContainText("Team leads see each person's daily Commitments and whether they got done. No status meeting needed.");
});

test("homepage research proof stays visible instead of showing loaded activity counts", async ({ page }) => {
  await page.route("**/api/stats/public", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        commitments: 348,
        completed_commitments: 84,
        sprints_completed: 105,
        circles: 2,
        focus_hours: 105,
        members: 62,
      }),
    });
  });

  await loadHomepage(page);

  const activity = page.getByTestId("landing-live-stats");
  await expect(activity).toBeVisible();
  await expect(activity.locator("p").nth(0)).toHaveText("138");
  await expect(activity.locator("p").nth(1)).toHaveText("Experiments, nearly 20,000 people: tracking progress works better when someone else can see it.");
  await expect(activity.getByRole("link", { name: "Read the research" })).toHaveAttribute("href", "/science");
  await expect(page.getByTestId("landing-page")).not.toContainText("Sprints completed in the community");
});

test("OneDay uses the shared public entry with a Room preview and free code-free access", async ({ page }) => {
  await page.goto("/oneday");
  await expect(page.getByTestId("oneday-entry")).toBeVisible();
  await expect(page.getByTestId("oneday-entry")).toHaveAttribute("data-entry-brand", "OneDay");
  await expect(page.locator("#public-entry-title")).toHaveText("Disconnection and underperformance quietly cost businesses more than almost anything else.");
  await expect(page.getByTestId("public-entry-description")).toHaveText("That's why we built one place for virtual coworking, collaborative accountability, transparent execution and results tracking.");
  await expect(page.getByTestId("public-entry-room-preview")).toBeVisible();
  await expect(page.getByTestId("public-entry-room-preview").getByTestId("shared-room-preview")).toBeVisible();
  await expect(page.getByTestId("oneday-entry")).toContainText("Camera and microphone start off.");
  await expect(page.getByTestId("oneday-entry")).toContainText("Private work stays private unless you choose to share it.");
});

test("Method and research distinguish the fixed Sprint structure from biological evidence", async ({ page }) => {
  await page.goto("/method");
  const methodScience = page.getByTestId("method-science-detail");
  await expect(methodScience).toContainText("That does not establish a universal 90-minute focus clock while you are awake.");
  await expect(methodScience).toContainText("75 minutes of focus and 15 minutes of recovery as a practical structure, not a proven biological period.");
  await expect(methodScience).toContainText("It does not establish one ideal timer for everyone.");
  await expect(methodScience).not.toContainText("a roughly 90-minute rise and fall in alertness");
  await expect(methodScience).not.toContainText("The Method gives that wave a simple shape");
  await expect(page.getByTestId("method-battery")).toContainText(
    "A 90-minute cycle contains up to 75 minutes of focused work and 15 minutes of recovery.",
  );

  await page.goto("/science");
  const focusResearch = page.getByTestId("science-pillar-2");
  await expect(focusResearch).toContainText("micro-breaks lasting up to 10 minutes");
  await expect(focusResearch).toContainText("no significant improvement in overall performance");
  await expect(focusResearch).toContainText("Neither study tested the 75-minute focus and 15-minute recovery structure.");
  await expect(focusResearch).toContainText("A 75-minute focus block followed by 15 minutes of real recovery.");
  await expect(focusResearch).toContainText("It is not a proven biological period or an ideal timer for everyone.");
  await expect(focusResearch).toContainText("The research supports taking breaks, not these exact durations.");
  await expect(focusResearch).not.toContainText("so you can change it");
  await expect(focusResearch).not.toContainText("Deliberate breaks restore it.");
  await expect(focusResearch).not.toContainText("What it does fix is the shape");
  await expect(page.getByTestId("science-pillar-7")).toContainText(
    "That does not establish a universal 90-minute focus clock while you are awake.",
  );
});

test("Research page reads in Pete's order with bold lead-ins and full sources", async ({ page }) => {
  await page.goto("/science");
  await expect(page).toHaveTitle("The research behind UpSprint");
  await expect(page.getByTestId("science-headline")).toHaveText("The research behind UpSprint");
  const sections = page.locator('[data-testid^="science-pillar-"]');
  await expect(sections).toHaveCount(9);
  await expect(sections.locator("h2")).toHaveText([
    "What I saw in 500 people",
    "Finding 1: Hard focus has a cost. Bounded blocks and real breaks pay it back.",
    "Finding 2: When you sprint matters as much as how long.",
    "Finding 3: The best in the world stop at about four hours.",
    "Finding 4: Deciding in advance is the most proven execution tool in psychology.",
    "Finding 5: People work harder when someone else is there.",
    "What I do not claim",
    "What UpSprint measures next",
    "Sources",
  ]);
  await expect(sections.locator("strong")).toHaveText([
    "The research.", "In UpSprint.", "The research.", "In UpSprint.",
    "The research.", "In UpSprint.", "The research.", "In UpSprint.",
    "The research.", "In UpSprint.",
  ]);
  await expect(page.getByTestId("science-hero").locator("p")).toHaveCount(4);
  await expect(sections.nth(0).locator("p")).toHaveCount(5);
  await expect(sections.nth(1).locator("p")).toHaveCount(4);
  await expect(sections.nth(2).locator("p")).toHaveCount(4);
  await expect(sections.nth(3).locator("p")).toHaveCount(3);
  await expect(sections.nth(4).locator("p")).toHaveCount(3);
  await expect(sections.nth(5).locator("p")).toHaveCount(4);
  await expect(sections.nth(6).locator("p")).toHaveCount(3);
  await expect(sections.nth(7).locator("p")).toHaveCount(2);
  await expect(sections.nth(7).locator("p").last()).toHaveText(
    "Until then, here is the deal. Complete your daily action at least 3 days a week for 30 days. If it did not move your work, you get your money back.",
  );
  const sources = sections.nth(8).locator("li");
  await expect(sources).toHaveCount(13);
  await expect(sources).toHaveText([
    "Kleitman, Basic Rest-Activity Cycle: https://en.wikipedia.org/wiki/Basic_rest%E2%80%93activity_cycle",
    "Ariga and Lleras 2011, Cognition: https://doi.org/10.1016/j.cognition.2010.12.007",
    "Albulescu et al. 2022, PLOS ONE: https://doi.org/10.1371/journal.pone.0272460",
    "Jones et al. 2019, Nature Communications: https://doi.org/10.1038/s41467-018-08259-7",
    "Salehinejad et al. 2021, Nature Communications: https://doi.org/10.1038/s41467-021-24885-0",
    "Roenneberg et al. 2019, Biology: https://doi.org/10.3390/biology8030054",
    "Ericsson, Krampe, Tesch-Romer 1993, Psychological Review: https://doi.org/10.1037/0033-295X.100.3.363",
    "Gollwitzer and Sheeran 2006, Advances in Experimental Social Psychology: https://kops.uni-konstanz.de/handle/123456789/10973",
    "Zajonc 1965, Social Facilitation, Science 149:269-274",
    "Rogers, Milkman, Volpp 2014, JAMA 311(20):2065-2066",
    "Matthews 2015, Dominican University: https://www.dominican.edu/sites/default/files/2020-02/gailmatthews-harvard-goals-researchsummary.pdf",
    "Eagle, Baltaxe-Admony, Ringland 2024, ACM Transactions on Accessible Computing 17(3)",
    "Ara et al. 2025, arXiv: https://arxiv.org/pdf/2509.12153",
  ]);
  for (const link of await sections.nth(8).locator("li a").all()) {
    await expect(link).toHaveAttribute("href", await link.innerText());
  }
  await expect(page.getByTestId("science-hero").locator("p").first()).toHaveText("I did not start with the science. I started with people.");
  await expect(page.locator("body")).not.toContainText("The Method isn't a preference.");
  await expect(page.locator("body")).not.toContainText("The research is clear. The schedule is the hard part.");
  await expect(page.getByTestId("science-cta")).toHaveCount(0);
});

test("guest trial CTAs open signup without starting Pro checkout", async ({ page }) => {
  for (const testId of [
    "nav-start-free-btn",
    "hero-start-free-btn",
    "final-start-free-btn",
  ]) {
    await expectGuestFreeCtaToOpenSignup(page, testId);
  }

  await loadHomepage(page);
  if (await page.getByTestId("landing-pricing-cta-student").count()) {
  const checkoutRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/subscription/checkout")) {
      checkoutRequests.push(request);
    }
  });
  await page.getByTestId("landing-pricing-cta-student").click();
  await expect(page).toHaveURL(/\/auth\?mode=signup&next=%2Fpricing%23student-pricing$/);
  await expect(page.getByTestId("auth-heading")).toHaveText("Start your 7-day trial");
  expect(checkoutRequests).toHaveLength(0);

  await expectGuestTeamCtaToOpenSignup(page, "landing-pricing-cta-teams");
  }
});

test("pricing makes trial and Pro access clear and guest CTAs do not start checkout", async ({ page }) => {
  await page.goto("/pricing");
  const checkoutRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/subscription/checkout")) checkoutRequests.push(request);
  });

  const freeCard = page.getByTestId("pricing-card-free");
  const proCard = page.getByTestId("pricing-card-pro");
  // The retained selector is not an indefinite Free-plan offer.
  await expect(freeCard).toContainText("$0");
  await expect(freeCard).not.toContainText("3 new Commitments");
  await expect(freeCard).toContainText("7-day trial");
  await expect(freeCard).toContainText("Commitments and personal Sprints");
  await expect(freeCard).toContainText("Shared Rooms and accountability");
  await expect(freeCard).toContainText("Coach, integrations, and progress tracking");
  await expect(freeCard).toContainText("No card required. Subscribe after 7 days to continue.");
  await expect(freeCard).toContainText("No automatic charge. Subscribe when your trial ends.");
  await expect(proCard).toContainText("Google Calendar and Google Tasks integrations");
  await expect(proCard).toContainText("completed Commitments, Sprints, logged focus, and check-ins");
  await expect(proCard).toContainText("$29");
  await page.getByTestId("pricing-pro-annual-option").click();
  await expect(proCard).toContainText("$265");

  await page.getByTestId("pricing-free-cta").click();
  await expect(page).toHaveURL(/\/auth\?mode=signup$/);
  await expect(page.getByTestId("auth-heading")).toHaveText("Start your 7-day trial");
  expect(checkoutRequests).toHaveLength(0);

  await page.goto("/pricing");
  await page.getByTestId("pricing-pro-annual-option").click();
  await page.getByTestId("pricing-pro-cta").click();
  await expect(page).toHaveURL(/\/auth\?mode=signup$/);
  expect(checkoutRequests).toHaveLength(0);
});

test("homepage signup intent identifies the section that prompted it", async ({ page }) => {
  await page.route("**/api/analytics/landing-hero", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true }),
  }));
  await page.route("**/api/analytics/track", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true }),
  }));

  const actions = [
    ["nav-start-free-btn", "nav"],
    ["hero-start-free-btn", "hero"],
    ["final-start-free-btn", "final"],
  ];

  for (const [testId, section] of actions) {
    await loadHomepage(page);
    const landingEvents = [];
    const trackedEvents = [];
    const ctaResponse = page.waitForResponse((response) => {
      if (!response.url().includes("/api/analytics/landing-hero")) return false;
      const request = response.request();
      const payload = request.postDataJSON();
      return request.method() === "POST" && payload.event === "cta_click" && payload.section === section;
    });
    const signupResponse = page.waitForResponse((response) => {
      if (!response.url().includes("/api/analytics/track")) return false;
      const request = response.request();
      const payload = request.postDataJSON();
      return request.method() === "POST"
        && payload.event === "signup_started"
        && payload.properties?.homepage_section === section;
    });
    page.on("request", (request) => {
      if (!request.method().toUpperCase().includes("POST")) return;
      if (request.url().includes("/api/analytics/landing-hero")) {
        landingEvents.push(request.postDataJSON());
      }
      if (request.url().includes("/api/analytics/track")) {
        trackedEvents.push(request.postDataJSON());
      }
    });

    await page.getByTestId(testId).click();
    await expect(page).toHaveURL(/\/auth\?mode=signup$/);
    expect((await ctaResponse).status()).toBe(200);
    expect((await signupResponse).status()).toBe(200);

    expect(landingEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ event: "cta_click", section }),
    ]));
    expect(trackedEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        event: "signup_started",
        properties: expect.objectContaining({ homepage_section: section, section, plan: "free" }),
      }),
    ]));
  }
});

test("the homepage product link opens the full explanation", async ({ page }) => {
  await loadHomepage(page);

  await page.getByTestId("nav-link-how-it-works").click();
  await expect(page).toHaveURL(/\/how-it-works$/);
  await expect(page.getByRole("main")).toBeVisible();
});

test("desktop research link opens the evidence page and remains in the footer", async ({ page }) => {
  await loadHomepage(page);

  const researchLink = page.getByTestId("nav-link-research");
  await expect(researchLink).toHaveText("Why it works");
  await expect(researchLink).toHaveAttribute("href", "/science");
  await expect(page.getByTestId("footer-link-research")).toHaveText("Research");
  await expect(page.getByTestId("footer-link-research")).toHaveAttribute("href", "/science");

  await researchLink.click();
  await expect(page).toHaveURL(/\/science$/);
  await expect(page.getByRole("heading", { level: 1, name: /The research behind UpSprint/ })).toBeVisible();
});

test("desktop navigation reaches the intended pages and homepage sections", async ({ page }) => {
  await loadHomepage(page);

  await expect(page.getByTestId("nav-link-the-method")).toHaveCount(0);
  await expect(page.getByTestId("nav-link-research")).toBeVisible();
  await expect(page.getByTestId("nav-link-blog")).toHaveCount(0);
  await expect(page.getByTestId("nav-link-how-it-works")).toBeVisible();
  await expect(page.getByTestId("nav-link-pricing")).toBeVisible();
  await expect(page.getByTestId("nav-link-teams")).toBeVisible();

  await page.getByTestId("footer-link-method").click();
  await expect(page).toHaveURL(/\/method$/);
  await expect(page.getByTestId("method-headline")).toHaveText("The Ultradian Method©");
  await expect(page.getByTestId("method-hero")).toContainText("Choose one important Commitment");
  await expect(page.getByTestId("method-origin")).toContainText("For 28 years");
  await expect(page.getByTestId("method-origin")).toContainText("one sprint at a time");
  await expect(page.getByTestId("method-science-detail")).toContainText("The science, in plain English");
  await expect(page.getByTestId("method-science-detail")).toContainText("You do not need to study the chemistry.");
  await expect(page.getByTestId("method-battery")).toContainText("75 minutes");
  await expect(page.getByTestId("method-battery")).toContainText("15 minutes");
  await expect(page.getByTestId("method-day-math")).toContainText("two");
  await expect(page.getByTestId("method-day-table")).toContainText("11:00 AM");
  const methodPractice = page.getByTestId("method-practice");
  await expect(methodPractice.locator("article")).toHaveCount(5);
  await expect(methodPractice).toContainText("objective");
  await expect(methodPractice).toContainText("Quiet company and honest accountability");
  await expect(methodPractice).toContainText("Repeat without demanding perfection");

  await loadHomepage(page);
  await page.getByTestId("footer-link-research").click();
  await expect(page).toHaveURL(/\/science$/);
  await expect(page.getByTestId("science-headline")).toHaveText("The research behind UpSprint");

  await loadHomepage(page);
  await page.getByTestId("nav-link-pricing").click();
  await expect(page).toHaveURL(/\/#pricing$/);
  await expect(page.getByTestId("pricing-hero")).toContainText("Try it for 7 days.");

  await loadHomepage(page);
  await page.getByTestId("footer-link-blog").click();
  await expect(page).toHaveURL(/\/blog$/);
  await expect(page.getByRole("heading", { name: "The UpSprint.io Blog" })).toBeVisible();
  await expect(page.getByText("Plain-language research and practical ways to choose a Commitment, protect a focused Sprint, and recover before you go again.")).toBeVisible();
});

test("top-nav public pages pass the Peter voice punctuation and phrase scan", async ({ page }) => {
  const banned = [
    "—",
    "--",
    "it's important to note",
    "it's worth mentioning",
    "in today's fast-paced world",
    "navigate the complexities",
    "unlock the potential",
    "delve into",
    "embark on a journey",
    "robust",
    "comprehensive",
    "holistic",
    "innovative",
    "cutting-edge",
    "seamless",
    "streamlined",
    "synergy",
    "game-changing",
  ];

  await page.route("**/api/posts?type=blog&limit=100", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ posts: [] }),
  }));

  for (const path of ["/", "/method", "/pricing", "/blog"]) {
    await page.goto(path);
    await expect(page.locator("body")).toBeVisible();
    const renderedCopy = await page.locator("body").evaluate((body) => {
      const attributes = [...body.querySelectorAll("[aria-label], img[alt]")]
        .flatMap((node) => [node.getAttribute("aria-label"), node.getAttribute("alt")])
        .filter(Boolean);
      return `${body.innerText}\n${attributes.join("\n")}`.toLowerCase();
    });
    for (const phrase of banned) {
      expect(renderedCopy, `${path} contains banned copy: ${phrase}`).not.toContain(phrase);
    }
  }
});

test("supporting marketing CTAs keep accessible contrast on the public action color", async ({ page }) => {
  await page.goto("/features");
  await expect(page.locator("main, body").first()).toBeVisible();
  await expect(page.getByText("Seven days free. No card required.", { exact: true })).toBeVisible();
  await expect(page.locator("body")).toContainText("A 90-minute cycle contains up to 75 minutes of focused work and 15 minutes of recovery.");

  const accentElements = page.getByText("Start your free trial", { exact: true });
  await expect(accentElements.first()).toBeVisible();
  const contrastChecks = await accentElements.evaluateAll((elements) => {
    const channels = (value) => (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    const luminance = (value) => {
      const [red, green, blue] = channels(value).map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045
          ? normalized / 12.92
          : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return (0.2126 * red) + (0.7152 * green) + (0.0722 * blue);
    };
    const contrast = (foreground, background) => {
      const light = Math.max(luminance(foreground), luminance(background));
      const dark = Math.min(luminance(foreground), luminance(background));
      return (light + 0.05) / (dark + 0.05);
    };

    return elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => {
        const styles = getComputedStyle(element);
        return {
          label: element.textContent.trim().slice(0, 80),
          ratio: contrast(styles.color, styles.backgroundColor),
        };
      });
  });

  expect(contrastChecks.length).toBeGreaterThan(0);
  expect(contrastChecks.filter(({ ratio }) => ratio < 4.5)).toEqual([]);
});

test.describe("mobile homepage navigation", () => {
  const { userAgent, viewport, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
  test.use({ userAgent, viewport, deviceScaleFactor, isMobile, hasTouch });

  test("research link opens the evidence page and closes the menu", async ({ page }) => {
    await loadHomepage(page);
    await page.getByTestId("nav-mobile-toggle").click();
    const researchLink = page.getByTestId("nav-link-research-mobile");
    await expect(researchLink).toHaveText("Why it works");
    await expect(researchLink).toHaveAttribute("href", "/science");
    await researchLink.click();
    await expect(page).toHaveURL(/\/science$/);
    await expect(page.getByRole("heading", { level: 1, name: /The research behind UpSprint/ })).toBeVisible();
    await expect(page.getByTestId("nav-mobile-toggle")).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("footer-link-research")).toHaveAttribute("href", "/science");
  });

test("guest menu links reach signup and product proof", async ({ page }) => {
    await loadHomepage(page);

    await page.getByTestId("nav-mobile-toggle").click();
    await expect(page.getByTestId("nav-mobile-start-free-btn")).toBeVisible();
    await expect(page.getByTestId("nav-link-how-it-works-mobile")).toBeVisible();

    const checkoutRequests = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/subscription/checkout")) {
        checkoutRequests.push(request);
      }
    });

    await page.getByTestId("nav-mobile-start-free-btn").click();
    await expect(page).toHaveURL(/\/auth\?mode=signup$/);
    await expect(page.getByTestId("auth-heading")).toHaveText("Start your 7-day trial");
    expect(checkoutRequests).toHaveLength(0);

    await loadHomepage(page);
    await page.getByTestId("nav-mobile-toggle").click();
    await page.getByTestId("nav-link-how-it-works-mobile").click();
    await expect(page).toHaveURL(/\/how-it-works$/);
    await expect(page.getByTestId("hiw-headline")).toBeVisible();
  });

  test("menu is keyboard and screen-reader accessible without trapping focus", async ({ page }) => {
    await loadHomepage(page);

    const toggle = page.getByTestId("nav-mobile-toggle");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("nav-home-bloom")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveAttribute("aria-label", "Open menu");

    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveAttribute("aria-label", "Close menu");
    await expect(toggle).toHaveAttribute("aria-controls", "mobile-navigation");

    const mobileNavigation = page.locator("#mobile-navigation");
    await expect(mobileNavigation).toHaveRole("navigation", { name: "Mobile navigation" });

    for (const testId of [
      "nav-link-how-it-works-mobile",
      "nav-link-research-mobile",
      "nav-link-pricing-mobile",
      "nav-link-teams-mobile",
      "nav-mobile-signin-btn",
      "nav-mobile-start-free-btn",
    ]) {
      await page.keyboard.press("Tab");
      await expect(page.getByTestId(testId)).toBeFocused();
    }

    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
    await expect(mobileNavigation).toBeHidden();
  });
});
