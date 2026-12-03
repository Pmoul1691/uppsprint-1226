const { test, expect } = require("@playwright/test");
const { returningVisitor } = require("./helpers/visitor-state");

test.setTimeout(60_000);

test.beforeEach(async ({ page }) => {
  await returningVisitor({ page });
  // Render the real host branch using only the local application.
  await page.route("https://oneday.upsprint.io/**", async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `http://127.0.0.1:5000${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
  await page.route("**/api/**", route => route.fulfill({ json: {} }));
  await page.route("**/api/stats/public", route => route.fulfill({ json: { sprints_completed: 12 } }));
  await page.route("**/api/auth/me", route => route.fulfill({ status: 401, json: { detail: "Not signed in" } }));
});

for (const width of [1280, 390]) {
  test(`OneDay uses the shared entry and Room preview at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("https://oneday.upsprint.io/");
    await expect(page.getByTestId("oneday-entry")).toBeVisible();
    await expect(page.getByTestId("oneday-entry")).toHaveAttribute("data-entry-brand", "OneDay");
    await expect(page.locator("#public-entry-title")).toHaveText("Disconnection and underperformance quietly cost businesses more than almost anything else.");
    await expect(page.getByTestId("public-entry-description")).toHaveText("That's why we built one place for virtual coworking, collaborative accountability, transparent execution and results tracking.");
    await expect(page.getByTestId("nav-signin-btn")).toHaveAttribute("href", "/auth?mode=signin&redirect=%2Foneday");
    await expect(page.getByTestId("public-entry-room-preview")).toBeVisible();
    await expect(page.getByTestId("public-entry-room-preview").getByTestId("shared-room-preview")).toBeVisible();
    await expect(page.getByTestId("oneday-entry")).toContainText("Camera and microphone start off.");
    await expect(page.getByTestId("oneday-entry")).toContainText("Private work stays private unless you choose to share it.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.getByTestId("oneday-access-create-account").click();
    await expect(page).toHaveURL(/\/auth\?mode=signup&redirect=%2Foneday$/);
  });
}

test("the local OneDay route also uses the shared entry and Room preview", async ({ page }) => {
  await page.goto("/oneday");
  await expect(page.getByTestId("oneday-entry")).toBeVisible();
  await expect(page.locator("#public-entry-title")).toHaveText("Disconnection and underperformance quietly cost businesses more than almost anything else.");
  await expect(page.locator("#oneday-access")).toBeAttached();
  await expect(page.getByTestId("public-entry-room-preview").getByTestId("shared-room-preview")).toBeVisible();
});

test("a signed-in visitor receives an honest enrollment error without access codes", async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({
    json: { user_id: "oneday-parity-visitor", name: "Local visitor", oneday_cohort_member: false, is_admin: false, subscription_status: "trialing", subscription_tier: "pro", requires_checkout: false },
  }));
  let joins = 0;
  await page.route("**/api/oneday/join", route => {
    joins += 1;
    return route.fulfill({ status: 503, json: { detail: "Temporarily unavailable" } });
  });
  await page.goto("https://oneday.upsprint.io/");
  await expect(page.getByTestId("input-oneday-access-code")).toHaveCount(0);
  await expect(page.getByTestId("oneday-join")).toBeVisible();
  expect(joins).toBe(0);
  await page.getByTestId("oneday-join").click();
  await expect(page.getByRole("alert")).toContainText("couldn't open OneDay");
  expect(joins).toBe(1);
  const beforeRetry = joins;
  await page.getByTestId("oneday-join-retry").click();
  await expect.poll(() => joins).toBe(beforeRetry + 1);
  await expect(page).not.toHaveURL(/\/pick-plan/);
});
