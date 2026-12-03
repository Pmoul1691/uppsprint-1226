const { test, expect } = require("@playwright/test");
const { openMemberTab } = require("./member-navigation");

// Python's test_member_journey_browser creates a disposable local account and
// supplies a short-lived session. This is not a mocked successful API.
test.skip(!process.env.LOCAL_JOURNEY_ORIGIN, "Run through the opt-in backend browser test.");
const api = process.env.LOCAL_JOURNEY_ORIGIN;
// Real test credentials must not be saved in network traces.
test.use({ trace: "off" });
test.setTimeout(60_000);
test.afterEach(async ({ context, request }) => {
  // Closing the browser cancels requests through native HTTP. The proxy stays
  // alive until after Playwright exits, independently of the request fixture.
  await context.close();
  await expect.poll(async () => {
    const status = await request.get(`${api}/__journey_proxy__/status`);
    return (await status.json()).pending;
  }).toBe(0);
  const status = await request.get(`${api}/__journey_proxy__/status`);
  for (const failure of (await status.json()).failures) {
    // The model is deliberately unavailable in this isolated environment.
    // Preserve its real 503 and verify its contract below. No transport
    // failure or other application 5xx is allowed, including on this path.
    expect(failure).toEqual({
      method: "GET", path: "/api/coach/results-narration", status: 503,
    });
  }
});
async function read(page, path, headers) {
  const response = await page.request.get(`${api}${path}`, { headers });
  expect(response.status(), `GET ${path}`).toBe(200);
  return response.json();
}

for (const width of [1280, 390]) {
  test(`real local API persists the member journey at ${width}px`, async ({ page }, testInfo) => {
    const member = JSON.parse(process.env.LOCAL_JOURNEY_MEMBERS)
      .find(m => m.width === width && m.repeat === testInfo.repeatEachIndex);
    const headers = { Authorization: `Bearer ${member.token}` };
    const get = path => read(page, path, headers);
    expect((await page.request.get(`${api}/api/commitments`)).status()).toBe(401);
    // Check the honest provider-disabled response before the UI's normal
    // retries and repeated visits can exhaust this endpoint's real rate limit.
    const narration = await page.request.get(`${api}/api/coach/results-narration`, { headers });
    expect(narration.status()).toBe(503);
    expect(await narration.json()).toEqual({
      detail: "Your coach's weekly note is unavailable right now.",
    });
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(token => {
      localStorage.setItem("ultradia-token", token);
      localStorage.setItem("ultradia-dark-mode", "false");
    }, member.token);
    const created = await page.request.post(`${api}/api/commitments`, {
      headers, data: { title: `Call the buyer ${width}`, priority: "High", due: "Today" },
    });
    expect(created.status()).toBeLessThan(300);
    const commitment = await created.json();
    const before = await get("/api/stats/execution-snapshot");
    expect(before.sprints_done).toBe(0); // The historic seed is outside this week.
    await page.goto("/app");
    const today = page.getByTestId("stage1-today");
    await expect(today).toBeVisible();
    await openMemberTab(page, "Commitments");
    await page.locator(`summary[aria-label="Actions for Call the buyer ${width}"]:visible`).click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Edit Commitment" });
    const title = `Confirm the showing ${width}`;
    await edit.getByLabel("Commitment", { exact: true }).fill(title);
    await edit.getByRole("combobox", { name: "Priority", exact: true }).selectOption("Low");
    await edit.getByLabel("Due", { exact: true }).fill("2026-10-29");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await expect(edit).toHaveCount(0);
    let stored = (await get("/api/commitments")).find(c => c.id === commitment.id);
    expect(stored).toMatchObject({ title, priority: "Low" });
    expect(stored.deadline).toContain("2026-10-29");
    await page.reload();
    await page.getByRole("button", { name: "Today", exact: true }).click();
    // Prime Progress before completing so the test also checks cache freshness.
    await page.getByRole("button", { name: "Progress", exact: true }).click();
    await expect(page.getByTestId("accountability-no-data")).toBeVisible();
    await page.getByRole("button", { name: "Today", exact: true }).click();
    await today.getByTestId("stage1-details").locator("summary").click();
    await today.getByRole("group", { name: "Sprints today", exact: true })
      .getByRole("button", { name: "2", exact: true }).click();
    await page.getByTestId("stage1-choose-existing").click();
    await page.getByTestId("stage1-commitment-select").selectOption(commitment.id);
    await page.getByTestId("stage1-start-solo").click();
    await expect(page.getByTestId("active-task-timer")).toContainText(title);
    expect((await get("/api/sprints/daily-choice")).count).toBe(2);
    await page.getByTestId("active-sprint-options").locator("summary").click();
    await page.getByTestId("whats-next-btn").click();
    await expect(page.getByTestId("active-task-timer")).toHaveCount(0);
    await page.getByRole("button", { name: "Close Sprint summary" }).click();
    stored = (await get("/api/commitments")).find(c => c.id === commitment.id);
    expect(stored.completed).toBe(true);
    const after = await get("/api/stats/execution-snapshot");
    expect(after.sprints_done).toBe(before.sprints_done + 1);
    await page.getByRole("button", { name: "Progress", exact: true }).click();
    await expect(page.getByTestId("accountability-hero")).toContainText(
      `${after.sprints_done} of ${after.sprints_chosen} chosen Sprints`);
    await page.reload();
    await openMemberTab(page, "Progress");
    await expect(page.getByTestId("accountability-hero")).toContainText(
      `${after.sprints_done} of ${after.sprints_chosen} chosen Sprints`);
    await page.getByRole("button", { name: "Today", exact: true }).click();
    await expect(page.getByTestId("active-task-timer")).toHaveCount(0);
    expect((await get("/api/sprints/daily-choice")).count).toBe(2);
    await openMemberTab(page, "Commitments");
    await page.getByRole("button", { name: "Completed", exact: true }).click();
    await page.locator(`summary[aria-label="Actions for ${title}"]:visible`).click();
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect.poll(async () => (await get("/api/commitments")).some(c => c.id === commitment.id)).toBe(false);
    await page.reload();
    await openMemberTab(page, "Commitments");
    await page.getByRole("button", { name: "Completed", exact: true }).click();
    await expect(page.locator(`summary[aria-label="Actions for ${title}"]`)).toHaveCount(0);
  });
}
