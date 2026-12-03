const { test, expect } = require("@playwright/test");

test.setTimeout(60_000);

const draft = {
  version: 1,
  answers: {
    clarity: 75, protectedTime: 75, distractions: 75, recovery: 75,
    wake: "early", sleep: "early", sharpest: "early",
    incomeShare: 25, availableStart: "flexible",
  },
};

test.beforeEach(async ({ page }) => {
  // Keep the real browser hostname so App's OneDay host branch is exercised,
  // while serving every first-party request from development, never production.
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
  test(`new OneDay visitor can complete the shared-entry quiz and ideal day at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const membershipWrites = [];
    page.on("request", request => {
      if (request.method() === "POST" && /\/api\/oneday\//.test(request.url())) membershipWrites.push(request.url());
    });
    await page.goto("https://oneday.upsprint.io/");
    await expect(page.getByTestId("oneday-entry")).toBeVisible();
    await expect(page.locator("#public-entry-title")).toHaveText("Disconnection and underperformance quietly cost businesses more than almost anything else.");
    await expect(page.getByTestId("public-entry-room-preview")).toBeVisible();
    await page.waitForTimeout(1700);
    await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
    await page.getByTestId("focus-quiz-reopen").click();
    await expect(page.getByTestId("focus-quiz-dialog")).toContainText("OneDay · Focus check-in");
    await page.getByTestId("focus-quiz-start").click();
    for (const [id, value] of Object.entries(draft.answers).slice(0, 7)) {
      await page.getByTestId(`focus-quiz-option-${id}-${value}`).check();
      await page.getByTestId("focus-quiz-next").click();
    }
    await page.getByTestId("focus-quiz-income-zero").click();
    await page.getByTestId("focus-quiz-next").click();
    await page.getByTestId("focus-quiz-availability-flexible").click();
    await page.getByTestId("focus-quiz-next").click();
    await expect(page.getByTestId("focus-quiz-score")).toContainText("75");
    await expect(page.getByTestId("focus-quiz-chronotype")).toContainText("Morning type");
    await expect(page.getByTestId("focus-quiz-ideal-day")).toContainText("Your ideal day");
    await expect(page.getByTestId("focus-quiz-day-start")).toContainText("8 am");
    await expect(page.getByTestId("focus-quiz-day-stop")).toContainText("4 pm");
    const sprint = page.getByTestId("focus-quiz-day-block-sprint-1");
    await sprint.locator("summary").click();
    await expect(sprint.getByTestId("focus-quiz-sprint-recovery")).toBeVisible();
    await expect(sprint).toContainText("Move your main Commitment forward");
    expect(await page.getByTestId("focus-quiz-dialog").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(membershipWrites).toEqual([]);
    await expect(page.getByTestId("focus-quiz-start-free")).toHaveText("Join OneDay free");
    await page.getByTestId("focus-quiz-start-free").click();
    await expect(page).toHaveURL("https://oneday.upsprint.io/auth?mode=signup&redirect=%2Foneday");
    await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
    expect(membershipWrites).toEqual([]);
    await page.goto("https://oneday.upsprint.io/");
    await page.waitForTimeout(1700);
    await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
    await expect(page.getByTestId("public-entry-description")).toHaveText("That's why we built one place for virtual coworking, collaborative accountability, transparent execution and results tracking.");
    await page.getByTestId("focus-quiz-reopen").click();
    await expect(page.getByTestId("focus-quiz-score")).toContainText("75");
  });
}

test("OneDay entry stays uninterrupted and the quiz opens only on request", async ({ page }) => {
  await page.goto("/oneday#oneday-access");
  await page.waitForTimeout(1700);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
  await page.goto("/oneday");
  await page.waitForTimeout(1700);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
  await page.getByTestId("focus-quiz-reopen").click();
  await expect(page.getByTestId("focus-quiz-dialog")).toContainText("OneDay · Focus check-in");
  await page.getByTestId("focus-quiz-not-now").click();
  await page.reload();
  await page.waitForTimeout(1700);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
  await page.getByTestId("focus-quiz-reopen").click();
  await expect(page.getByTestId("focus-quiz-start")).toBeVisible();
});

test("mobile shared entry keeps sign-in and the main action without auto-opening the quiz", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("https://oneday.upsprint.io/");
  await expect(page.getByTestId("nav-signin-btn")).toBeVisible();
  await expect(page.getByTestId("oneday-access-create-account")).toBeVisible();
  await page.waitForTimeout(1700);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
  await page.getByTestId("focus-quiz-reopen").click();
  await expect(page.getByTestId("focus-quiz-dialog")).toBeVisible();
});

test("an optional quiz does not replace code-free enrollment or open automatically", async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({
    json: { user_id: "oneday-quiz-test", name: "Quiz visitor", is_admin: false, oneday_cohort_member: false, subscription_plan: "free" },
  }));
  await page.addInitScript(saved => {
    localStorage.setItem("upsprint-focus-quiz-answers-v1", JSON.stringify(saved));
  }, draft);
  let joins = 0;
  await page.route("**/api/oneday/join", route => {
    joins += 1;
    return route.fulfill({ status: 503, json: { detail: "Temporarily unavailable" } });
  });
  await page.goto("https://oneday.upsprint.io/");
  await expect(page.getByTestId("oneday-join")).toBeVisible();
  expect(joins).toBe(0);
  await page.getByTestId("oneday-join").click();
  await expect(page.getByTestId("oneday-join-retry")).toBeAttached();
  await page.waitForTimeout(1700);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
  await page.getByTestId("focus-quiz-reopen").click();
  await expect(page.getByTestId("focus-quiz-start-free")).toHaveText("Try again");
  await page.getByTestId("focus-quiz-start-free").click();
  await expect(page.getByTestId("input-oneday-access-code")).toHaveCount(0);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText("couldn't open OneDay");
  expect(joins).toBeGreaterThan(0);
});