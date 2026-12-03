const { test, expect } = require("@playwright/test");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const resetDemo = () => execFileSync("python", [
  path.join(__dirname, "../../../backend/scripts/reset_fulton_grace_demo.py"),
]);

test.beforeAll(async ({ baseURL }) => {
  expect(["127.0.0.1", "localhost"]).toContain(new URL(baseURL).hostname);
  resetDemo();
});
test.afterAll(() => resetDemo());

test.beforeEach(async ({ baseURL }) => {
  expect(["127.0.0.1", "localhost"]).toContain(new URL(baseURL).hostname);
});

for (const width of [1280]) {
  test(`Fulton Grace working workspace and leadership at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 960 });
    await page.goto("/demo/fulton-grace");
    await expect(page.getByRole("img", { name: "Fulton Grace Focus", exact: true })).toBeVisible();
    await expect(page.getByText("Sample accounts · Development preview")).toBeVisible();
    await page.screenshot({ path: `test-results/fg-entry-${width}.png`, fullPage: true });
    await page.getByTestId("fg-demo-enter").click();
    await expect(page).toHaveURL(/\/group-spaces\/group_space_fulton-grace-demo/);
    await expect(page.getByTestId("fg-working-demo-banner")).toBeVisible();
    await expect.poll(() => page.evaluate(() =>
      JSON.parse(localStorage.getItem("ultradia-user") || "{}").user_id,
    )).toBe("user_fg_demo_alex");
    await expect(page.getByTestId("workspace-name")).toHaveText("Fulton Grace");
    await expect(page.getByTestId("stage1-intention")).toBeVisible();
    await page.screenshot({ path: `test-results/fg-agent-${width}.png`, fullPage: true });
    await page.getByTestId("stage1-intention").fill("Call 10 past clients for the demo");
    const start = page.waitForResponse(response =>
      response.url().includes("/api/sprint-days/start") && response.request().method() === "POST",
    );
    await page.getByTestId("stage1-start-solo").click();
    const startResponse = await start;
    expect(startResponse.status()).toBe(200);
    // Solo start hard-reloads the existing app. Wait for its lazy workspace
    // chunks and the real one-time timer handoff, not just the saved API row.
    await expect(page.getByTestId("active-task-timer")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("pause-timer").click();
    await expect(page.getByTestId("resume-timer")).toBeVisible();
    await page.getByTestId("resume-timer").click();
    await expect(page.getByTestId("pause-timer")).toBeVisible();
    await page.screenshot({ path: `test-results/fg-running-${width}.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("active-task-timer")).toBeVisible();
    await page.screenshot({ path: "test-results/fg-running-390.png", fullPage: true });
    await page.setViewportSize({ width, height: 960 });
    await page.getByTestId("finish-sprint-btn").click();
    // Early finishing uses the real app's summary, not the natural-expiry
    // Done/Not done ritual. Do not fabricate the latter in the demo.
    await expect(page.getByRole("dialog", { name: "Sprint saved" })).toBeVisible();
    await page.getByRole("button", { name: "Finish for now", exact: true }).click();

    await page.goto("/demo/fulton-grace");
    await page.getByTestId("fg-demo-leadership").click();
    await expect(page.getByTestId("fg-working-demo-banner")).toBeVisible();
    await expect.poll(() => page.evaluate(() =>
      JSON.parse(localStorage.getItem("ultradia-user") || "{}").user_id,
    )).toBe("user_fg_demo_leader");
    await expect(page.getByTestId("workspace-name")).toHaveText("Fulton Grace");
    await page.getByTestId("workspace-progress-link").click();
    await expect(page.getByTestId("member-shared-commitments-user_fg_demo_alex")).toBeVisible();
    await expect(page.getByTestId("member-shared-commitments-user_fg_demo_jamie")).toBeVisible();
    await expect(page.getByTestId("shared-commitment-fg-demo-alex-open")).toBeVisible();
    await expect(page.getByTestId("shared-commitment-fg-demo-alex-done")).toContainText("Complete");
    await page.reload();
    await expect(page.getByTestId("workspace-name")).toHaveText("Fulton Grace");
    await page.getByTestId("workspace-progress-link").click();
    await expect(page.getByTestId("member-shared-commitments-user_fg_demo_alex")).toBeVisible();
    await page.screenshot({ path: `test-results/fg-leadership-${width}.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: "test-results/fg-leadership-390.png", fullPage: true });
    const noOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(noOverflow).toBeTruthy();
  });
}
