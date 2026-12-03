/* Uses the disposable Python test API. Does not connect to a video provider. */
const { chromium, expect } = require("@playwright/test");
const http = require("node:http");
const { mkdirSync } = require("node:fs");
const { execFileSync } = require("node:child_process");

(async () => {
  const config = JSON.parse(process.env.DAILY_ENTRY_FIXTURE);
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(config.api)) throw new Error("Disposable local API required");
  const backend = new URL(config.api);
  const proxy = http.createServer((incoming, outgoing) => {
    const target = incoming.url.startsWith("/api/") ? backend : new URL("http://127.0.0.1:5000");
    const upstream = http.request({
      hostname: target.hostname, port: target.port, path: incoming.url,
      method: incoming.method, headers: {
        ...incoming.headers, host: target.host,
        ...(config.fulton ? { "x-forwarded-host": "fultongrace.upsprint.io", "x-forwarded-proto": "https" } : {}),
      },
    }, response => {
      outgoing.writeHead(response.statusCode, response.headers);
      response.pipe(outgoing);
    });
    upstream.on("error", () => { if (!outgoing.headersSent) outgoing.writeHead(502); outgoing.end(); });
    incoming.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${proxy.address().port}`;
  const browser = await chromium.launch({
    headless: true,
    executablePath: execFileSync("bash", ["-lc", "command -v chromium"], { encoding: "utf8" }).trim(),
    args: ["--no-sandbox"],
  });
  const output = `generated-artifacts/daily-entry-review/${config.fulton ? "fulton" : "upsprint"}`;
  mkdirSync(output, { recursive: true });
  let lastPage;
  const open = async (session, width) => {
    const context = await browser.newContext({ viewport: { width, height: 920 } });
    await context.addInitScript(({ token, user, fulton }) => {
      localStorage.setItem("ultradia-token", token);
      localStorage.setItem("ultradia-user", JSON.stringify(user));
      if (fulton) sessionStorage.setItem("upsprint-dev-partner-host", "fultongrace");
    }, { ...session, fulton: config.fulton });
    const page = await context.newPage();
    lastPage = page;
    await page.goto(origin + (config.fulton ? "/?host=fultongrace" : "/app"));
    // The daily plan follows existing optional account questions. Exercise
    // their real dismissal rather than bypassing any app gate in the fixture.
    const profileQuestion = page.getByRole("heading", { name: "Help UpSprint feel like yours.", exact: true });
    await expect(page.getByTestId("stage1-today").or(profileQuestion)).toBeVisible({ timeout: 45000 });
    if (await profileQuestion.isVisible().catch(() => false)) {
      await page.getByRole("button", { name: "Not now", exact: true }).click();
    }
    return { context, page };
  };
  const assertNoOverflow = async page =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  try {
    for (const width of [1280, 375]) {
      const roomSession = config.users[width].room;
      let { context, page } = await open(roomSession, width);
      let popup = page.getByTestId("daily-entry-popup");
      await expect(popup).toBeVisible({ timeout: 45000 });
      for (const count of [1, 2, 3, 4]) await expect(popup.getByTestId(`daily-entry-count-${count}`)).toBeVisible();
      await expect(popup.getByTestId("daily-entry-count-5")).toHaveCount(0);
      await expect(popup.getByTestId("daily-entry-count-6")).toHaveCount(0);
      await popup.getByTestId("daily-entry-close").click();
      await expect(popup).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId("stage1-today")).toBeVisible({ timeout: 30000 });
      await expect(popup).toHaveCount(0);
      const choiceBefore = await context.request.get(origin + "/api/sprints/daily-choice", {
        headers: { Authorization: `Bearer ${roomSession.token}` },
      });
      expect((await choiceBefore.json()).chosen).toBe(false);
      await context.close();

      // A different browser has not dismissed the prompt. Draft-only changes
      // must not become a saved plan or a phantom Sprint.
      ({ context, page } = await open(roomSession, width));
      popup = page.getByTestId("daily-entry-popup");
      await expect(popup).toBeVisible({ timeout: 30000 });
      await popup.getByTestId("daily-entry-count-4").click();
      await popup.getByTestId("daily-entry-intention").fill("Call four past clients");
      await page.screenshot({ path: `${output}/plan-${width}.png`, fullPage: true });
      await popup.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(popup).toContainText("Want to join a Room?");
      await assertNoOverflow(page);
      await page.screenshot({ path: `${output}/room-choice-${width}.png`, fullPage: true });
      await popup.getByTestId("daily-entry-submit").click();
      await expect(popup).toHaveCount(0);
      if (config.fulton) {
        await expect(page.getByTestId("sprint-room-modal")).toBeVisible({ timeout: 30000 });
        await expect(page.getByTestId("sprint-room-modal")).toContainText("Fulton Grace Focus");
        await expect(page.getByTestId("sprint-room-modal")).not.toContainText("Open Focus");
        await page.getByTestId("sprint-room-cancel-btn").click();
      } else {
        // Standard members may choose a permitted Room from the directory.
        await expect(page).toHaveURL(/coworking|join/);
      }
      const saved = await context.request.get(origin + "/api/sprints/daily-choice", {
        headers: { Authorization: `Bearer ${roomSession.token}` },
      });
      expect(await saved.json()).toMatchObject({ chosen: true, count: 4 });
      await context.close();
      ({ context, page } = await open(roomSession, width));
      await expect(page.getByTestId("stage1-today")).toBeVisible({ timeout: 30000 });
      await expect(page.getByTestId("daily-entry-popup")).toHaveCount(0);
      await context.close();

      const soloSession = config.users[width].solo;
      ({ context, page } = await open(soloSession, width));
      popup = page.getByTestId("daily-entry-popup");
      await expect(popup).toBeVisible({ timeout: 30000 });
      await popup.getByTestId("daily-entry-count-2").click();
      await popup.getByTestId("daily-entry-intention").fill("Prepare the listing");
      await popup.getByRole("button", { name: "Continue", exact: true }).click();
      await popup.getByRole("button", { name: /^(Start a )?Sprint solo$/i }).click();
      await expect(page.getByTestId("active-task-timer")).toContainText("Prepare the listing", { timeout: 30000 });
      await expect(page.getByTestId("daily-entry-popup")).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId("active-task-timer")).toContainText("Prepare the listing", { timeout: 30000 });
      await expect(page.getByTestId("daily-entry-popup")).toHaveCount(0);
      await assertNoOverflow(page);
      await page.screenshot({ path: `${output}/solo-${width}.png`, fullPage: true });
      await context.close();
      console.log(`PASS ${config.fulton ? "Fulton Grace" : "UpSprint"} ${width}px: 1–4 choices, skip without writes, Room choice, persisted plan, solo start and reload`);
    }
  } catch (error) {
    if (lastPage && !lastPage.isClosed()) await lastPage.screenshot({ path: `${output}/failure.png`, fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await browser.close();
    await new Promise(resolve => proxy.close(resolve));
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
