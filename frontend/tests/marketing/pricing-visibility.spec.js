const { test, expect } = require("@playwright/test");
const { returningVisitor } = require("./helpers/visitor-state");

test.beforeEach(returningVisitor);

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`homepage makes trial and subscription prices visible at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const note = page.getByTestId("hero-pricing-note");
    await expect(note).toContainText("No card required. $29 a month after your trial.");
    await expect(note).toBeInViewport();
    await expect(page.getByTestId("hero-start-free-btn")).toHaveText("Start your 7-day trial");
    await expect(page.getByTestId("hero-start-free-btn")).toHaveCSS("background-color", "rgb(174, 79, 86)");
    await page.getByTestId("hero-compare-pricing").click();
    await expect(page).toHaveURL(/\/#pricing$/);
    await expect(page.getByTestId("pricing-hero")).toBeInViewport();
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("header")).toHaveCount(1);
    await expect(page.locator("footer")).toHaveCount(1);

    const free = page.getByTestId("pricing-card-free");
    const pro = page.getByTestId("pricing-card-pro");
    await expect(free).toContainText("$0");
    await expect(free).toContainText("7-day trial");
    await expect(free).toContainText("No card required");
    await expect(free).not.toContainText("/ always");
    await expect(page.getByTestId("pricing-free-cta")).toHaveText("Start my 7-day trial");
    await expect(page.getByTestId("pricing-free-cta")).toHaveCSS("color", "rgb(11, 11, 18)");
    // Repeated embedded actions are secondary; the hero remains primary.
    await expect(page.getByTestId("pricing-pro-cta")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.getByTestId("pricing-pro-cta")).toHaveCSS("color", "rgb(11, 11, 18)");
    await expect(pro).toContainText("$29");
    await page.getByTestId("pricing-pro-annual-option").click();
    await expect(pro).toContainText("$265");
    await expect(pro).toContainText("$22.08 per month");
    for (const feature of ["Unlimited Commitments", "integrations", "AI coach", "Results", "Rooms"]) {
      await expect(pro).toContainText(new RegExp(feature, "i"));
    }
    const features = pro.locator("ul > li");
    await expect(features.nth(1)).toContainText("Coworking Rooms");
    await expect(features.nth(2)).toContainText("Google Calendar");
    await expect(features.nth(2)).toContainText("Google Tasks");
    for (const service of ["google-calendar", "google-tasks"]) {
      const logo = features.nth(2).locator(`img[src="/integrations/${service}.svg"]`);
      await expect(logo).toBeVisible();
      await expect.poll(() => logo.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
    }
    await expect(page.getByTestId("pricing-student-section")).toHaveCount(0);
    await expect(page.getByTestId("pricing-student-nudge")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("student and teacher price");
    await expect(page.getByTestId("pricing-card-teams")).toContainText("$25");
    await expect(page.getByTestId("pricing-card-brokerages")).toContainText("$15");
    await page.getByTestId("pricing-faq-0").locator("summary").click();
    await expect(page.getByTestId("pricing-faq-0").locator("p")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const checkoutRequests = [];
    page.on("request", request => {
      if (request.url().includes("/api/subscription/checkout")) checkoutRequests.push(request.url());
    });
    await page.getByTestId("pricing-pro-cta").click();
    await expect(page).toHaveURL(/\/auth\?mode=signup$/);
    await page.goto("/");
    await page.getByTestId("pricing-free-cta").click();
    await expect(page).toHaveURL(/\/auth\?mode=signup$/);
    expect(checkoutRequests).toHaveLength(0);
    // Standalone pricing keeps Pro checkout as its one primary action.
    await page.goto("/pricing");
    await expect(page.getByTestId("pricing-pro-cta")).toHaveCSS("background-color", "rgb(174, 79, 86)");
  });

  test(`pricing navigation stays on the homepage at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/science");
    await page.getByTestId("footer-link-pricing").click();
    await expect(page).toHaveURL(/\/#pricing$/);
    await expect(page.getByTestId("pricing-hero")).toBeInViewport();
    if (viewport.width < 1024) {
      await page.getByTestId("nav-mobile-toggle").click();
      await page.getByTestId("nav-link-teams-mobile").click();
      await expect(page.getByTestId("nav-mobile-toggle")).toHaveAttribute("aria-expanded", "false");
    } else {
      await page.getByTestId("nav-link-teams").click();
    }
    await expect(page).toHaveURL(/\/#team-pricing$/);
    await expect(page.locator("#team-pricing > div > h2")).toBeInViewport();
    await page.goto("/#pricing");
    await expect(page.getByTestId("pricing-hero")).toBeInViewport();
    await page.reload();
    await expect(page.getByTestId("pricing-hero")).toBeInViewport();
    if (viewport.width < 1024) {
      await page.getByTestId("nav-mobile-toggle").click();
      await page.getByTestId("nav-link-pricing-mobile").click();
    } else {
      await page.getByTestId("nav-link-pricing").click();
    }
    await expect(page).toHaveURL(/\/#pricing$/);
    await expect(page.getByTestId("pricing-hero")).toBeInViewport();
  });

  test(`pricing shows the initial price without scrolling at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/pricing");
    await expect(page.getByTestId("pricing-card-free").getByText("$0", { exact: true })).toBeInViewport();
    const pro = page.getByTestId("pricing-card-pro");
    if (viewport.width > 800) {
      // Visual-edit wrappers use display: contents, so their element box is
      // empty even when the price is visible. Measure the rendered text.
      expect(await pro.getByText("$29", { exact: true }).evaluate(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const rect = range.getBoundingClientRect();
        return rect.width > 0 && rect.top < window.innerHeight && rect.bottom > 0;
      })).toBe(true);
    }
    await expect(pro).toContainText("Unlimited Commitments");
    await page.getByTestId("pricing-pro-annual-option").click();
    await expect(pro).toContainText("$265");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}