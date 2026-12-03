const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const { returningVisitor } = require("./helpers/visitor-state");

test.beforeEach(async ({ page }) => {
  await returningVisitor({ page });
  await page.route("**/api/**", route => route.fulfill({ json: {} }));
  await page.route("**/api/auth/me", route =>
    route.fulfill({ status: 401, json: { detail: "Not signed in" } }));
});

for (const width of [1280, 390]) {
  test(`How it works explains the Sprint-first journey at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/how-it-works");
    await expect(page.getByTestId("hiw-headline")).toContainText("Start a Sprint.");
    await expect(page.getByTestId("hiw-journey-visual")).toBeVisible();
    await expect(page.getByTestId("hiw-journey-visual")).toContainText("Start a Sprint");
    const steps = page.getByTestId("hiw-steps");
    await expect(steps.locator("h2")).toHaveText([
      "Start a Sprint", "Choose a Commitment", "Execute", "Record, recover, repeat",
    ]);
    await expect(steps).toContainText("Objectives are goals. Commitments are the concrete actions");
    await expect(page.getByTestId("hiw-step-3")).toContainText("Work on your own, or join a Room or invite others to one with Pro.");
    await expect(page.getByTestId("hiw-step-3")).toContainText("A Room is optional.");
    await expect(page.getByTestId("hiw-step-4")).toContainText("Saving a Sprint does not mark the Commitment done.");
    await expect(page.getByTestId("hiw-step-4")).toContainText("Mark it done only when the action is finished. Recover, then return for your next Sprint.");
    const loop = page.getByTestId("hiw-loop-grid").locator("li");
    await expect(loop).toHaveCount(4);
    await expect(loop.nth(0)).toContainText("Start a Sprint.");
    await expect(loop.nth(1)).toContainText("Choose a Commitment");
    await expect(loop.nth(2)).toContainText("Optionally join a Room or invite others with Pro, then execute.");
    await expect(loop.nth(3)).toContainText("Save the Sprint. Mark the Commitment done only when it is finished. Recover, then repeat.");
    await expect(page.getByTestId("hiw-cta")).toContainText("Seven days free. No card required.");
    for (const href of ["/method", "/science", "/pricing"]) {
      await expect(page.getByTestId("hiw-cta").locator(`a[href="${href}"]`)).toBeAttached();
    }
    await page.getByTestId("hiw-cta-button").click();
    await expect(page).toHaveURL(/\/auth\?mode=signup$/);
  });

  test(`Features explains solo and shared Sprints without conflating completion at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/features");
    const hero = page.getByTestId("features-hero-headline").locator("xpath=ancestor::section");
    await expect(hero).toContainText("Start a Sprint. Choose a Commitment. Work solo, or join a Room or invite others with Pro. Execute, record, recover, repeat.");
    const sprint = page.getByTestId("feature-title-0").locator("xpath=ancestor::section");
    await expect(sprint).toContainText("Objectives are goals. Commitments are the concrete actions");
    await expect(sprint).toContainText("up to 75 minutes of focused work and 15 minutes of recovery");
    const room = page.getByTestId("feature-title-1").locator("xpath=ancestor::section");
    await expect(room).toContainText("A Room is optional. Work solo, or use Pro to join a Room or invite others to one.");
    const record = page.getByTestId("feature-title-2").locator("xpath=ancestor::section");
    await expect(record).toContainText("Saving a Sprint does not mark the Commitment done.");
    await expect(record).toContainText("Mark it done only when the action is finished.");
    await expect(record).toContainText("An unfinished Commitment can stay open for your next Sprint.");
    const calendar = page.getByTestId("feature-title-3").locator("xpath=ancestor::section");
    await expect(calendar).toContainText("After recording your Sprint, recover before you repeat.");
    // Keep the five visual feature rows, their mockups, pricing, and existing links.
    await expect(page.locator('[data-testid^="feature-title-"]')).toHaveCount(5);
    for (const label of [
      "Write the Q3 project proposal", "Morning Focus Sprint",
      "Today in Community Sprints", "Sprint 1 . Work the lead follow-up list",
      "Sprints completed this week",
    ]) {
      await expect(page.getByText(label, { exact: true }).first()).toBeAttached();
    }
    await expect(page.getByTestId("features-page")).toContainText("$29 a month or $265 a year");
    await expect(hero.locator('a[href="#sprint-mode"]')).toBeAttached();
    await hero.locator('a[href="#sprint-mode"]').click();
    await expect(page.getByTestId("feature-title-0")).toBeInViewport();
    await expect(page.locator('footer a[href="/community"]')).toBeAttached();
    await page.getByTestId("features-final-cta").click();
    await expect(page).toHaveURL(/\/auth$/);
  });
}

for (const route of ["how-it-works", "features"]) {
  test(`${route} prerender ships the same corrected journey before hydration`, async ({ browser }) => {
    const html = fs.readFileSync(path.resolve(__dirname, `../../marketing-build/client/${route}/index.html`), "utf8");
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    try {
      await page.route(`**/${route}`, request => request.fulfill({ contentType: "text/html", body: html }));
      await page.goto(`http://127.0.0.1:5000/${route}`);
      await expect(page.locator("body")).toContainText("Start a Sprint");
      await expect(page.locator("body")).toContainText("Objectives are goals. Commitments are the concrete actions");
      await expect(page.locator("body")).toContainText("Saving a Sprint does not mark the Commitment done.");
      await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /^Start a Sprint, choose a Commitment,/);
      await expect(page.locator("body")).not.toContainText("Choose a Commitment. Join a Sprint.");
      await expect(page.locator("body")).not.toContainText("Commit to one concrete action before the clock begins.");
    } finally {
      await context.close();
    }
  });
}
