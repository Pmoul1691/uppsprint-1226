/* Production bundle + real disposable backend. All provider-host requests stay
 * local; the published site, real accounts and delivery providers are untouched. */
const { chromium, expect } = require("@playwright/test");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

(async () => {
  const config = JSON.parse(process.env.WHATS_NEXT_FIXTURE);
  const api = new URL(config.api);
  if (api.hostname !== "127.0.0.1") throw Error("Disposable local backend required");
  const build = path.resolve(`../generated-artifacts/${config.layoutAudit ? "wide-today" : "whats-next-fix"}/build`);
  if (!fs.existsSync(path.join(build, "index.html"))) throw Error("Production build required");
  const output = path.dirname(build);
  let origin = "https://fultongrace.upsprint.io";
  const writes = [];
  const types = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html",
    ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
    ".woff2": "font/woff2", ".ico": "image/x-icon" };
  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/api/")) {
      if (req.method !== "GET" && /\/(?:commitments|sprints|sprint-days)(?:\/|$)/.test(req.url))
        writes.push({ method: req.method, path: req.url });
      const upstream = http.request({
        hostname: api.hostname, port: api.port, path: req.url, method: req.method,
        headers: { ...req.headers, host: api.host, "x-forwarded-host": new URL(origin).hostname,
          "x-forwarded-proto": "https", "accept-encoding": "identity" },
      }, response => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      });
      upstream.on("error", () => res.writeHead(502).end());
      req.pipe(upstream);
      return;
    }
    const requested = path.resolve(build, "." + decodeURIComponent(req.url.split("?")[0]));
    if (!requested.startsWith(build + path.sep) && requested !== build) return res.writeHead(403).end();
    const file = fs.existsSync(requested) && fs.statSync(requested).isFile()
      ? requested : path.join(build, "index.html");
    res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const local = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(), headless: true,
    ...(config.layoutAudit ? { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] } : {}),
  });
  let lastPage;
  const failures = [];
  const lifecycles = [];
  try {
    for (const member of config.members) {
      origin = member.origin || "https://fultongrace.upsprint.io";
      const label = config.layoutAudit ? `${member.site}-${member.width}` : member.width;
      const context = await browser.newContext({ viewport: { width: member.width, height: 950 },
        timezoneId: "America/Chicago", reducedMotion: "reduce", serviceWorkers: "block",
        ...(config.layoutAudit ? { permissions: ["camera", "microphone"] } : {}) });
      const lifecycle = { closing: false };
      lifecycles.push(lifecycle);
      await context.route("**/*", async route => {
        try {
          const url = new URL(route.request().url());
          if (config.layoutAudit && url.origin === config.mediaUrl) return await route.continue();
          if (url.origin !== origin) return await route.abort();
          const response = await route.fetch({ url: local + url.pathname + url.search, maxRedirects: 0 });
          await route.fulfill({ response });
        } catch (error) {
          // Only ignore transport cancellation after every UI/write assertion
          // has finished and this context has explicitly begun closing.
          if (!lifecycle.closing || !/closed|disposed|already handled/i.test(error.message)) throw error;
        }
      });
      if (config.layoutAudit) await context.routeWebSocket("**/*", socket => {
        if (new URL(socket.url()).origin.replace(/^ws/, "http") === config.mediaUrl) socket.connectToServer();
        else socket.close();
      });
      await context.addInitScript(({ token }) => {
        localStorage.setItem("ultradia-token", token);
        localStorage.setItem("ultradia-dark-mode", "false");
        window.__wideTodayPCs = [];
        const Native = window.RTCPeerConnection;
        window.RTCPeerConnection = class extends Native {
          constructor(...args) { super(...args); window.__wideTodayPCs.push(this); }
        };
      }, member);
      const page = await context.newPage();
      lastPage = page;
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("response", response => {
        if (response.status() >= 400) failures.push(`${response.status()} ${new URL(response.url()).pathname}`);
      });
      page.on("pageerror", error => failures.push(error.message));
      const headers = { Authorization: `Bearer ${member.token}` };
      // Create real rows through the real API; scheduled dates exercise the
      // exact ordering used by the running application.
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
      const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
      for (const row of [
        { title: "Prep the Lincoln Park CMA", priority: "High" },
        { title: "Follow up open house leads", priority: "High", scheduled_date: today },
        { title: "Call expired listings", priority: "Low", scheduled_date: yesterday },
      ]) {
        const response = await fetch(config.api + "/api/commitments", {
          method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(row),
        });
        if (!response.ok) throw Error(`Seed Commitment failed: ${response.status}`);
      }
      await page.goto(origin + "/home");
      await expect(page.getByTestId("header")).toContainText(member.site === "upsprint" ? "UpSprint" : "Fulton Grace Focus", { timeout: 30000 });
      await expect(page.getByTestId("today-start-sprint")).toBeVisible({ timeout: 30000 });
      await expect(page.getByTestId("today-open-commitments").locator("li")).toHaveCount(3);
      const layout = async () => {
        // Read geometry in one frame: Circle/prompt responses may move both
        // columns between separate asynchronous boundingBox calls.
        const { timer, commitments, main, progress } = await page.evaluate(() => {
          const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
          return {
            timer: box('[data-testid="today-timer-panel"]'),
            commitments: box('[data-testid="today-commitments-panel"]'),
            main: box('main.member-column'),
            progress: box('[data-testid="today-progress-row"]'),
          };
        });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        if (member.width >= 1024) {
          expect(main.width).toBeGreaterThan(1000);
          expect(main.width).toBeLessThanOrEqual(1120);
          expect(commitments.x).toBeGreaterThanOrEqual(timer.x + timer.width);
          expect(Math.abs(commitments.y - timer.y)).toBeLessThan(2);
          const ratio = timer.width / (timer.width + commitments.width);
          expect(ratio).toBeGreaterThanOrEqual(0.40);
          expect(ratio).toBeLessThanOrEqual(0.45);
          expect(progress.width).toBeGreaterThanOrEqual(timer.width + commitments.width);
        } else {
          expect(main.width).toBeLessThanOrEqual(640);
          expect(commitments.y).toBeGreaterThanOrEqual(timer.y + timer.height);
          expect(Math.abs(commitments.x - timer.x)).toBeLessThan(2);
        }
        expect(await page.getByTestId("today-commitments-panel").evaluate(node =>
          getComputedStyle(node).overflowY)).not.toMatch(/auto|scroll/);
      };
      if (config.layoutAudit) {
        await layout();
        await page.getByRole("button", { name: "Account menu", exact: true }).click();
        await page.getByRole("button", { name: "Settings", exact: true }).click();
        await expect(page.getByTestId("today-sheet-settings")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("today-sheet-settings")).toHaveCount(0);
      }
      const dial = page.getByTestId("ultradian-dial-label");
      const next = page.getByTestId("today-whats-next");
      const whiteContrast = rgb => {
        const channels = rgb.match(/\d+/g).slice(0, 3).map(Number).map(v => v / 255)
          .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 1.05 / (0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2] + 0.05);
      };
      const checkNextColor = async () => {
        const start = page.getByTestId("today-start-sprint").or(page.getByTestId("today-start-next"));
        const startBefore = await start.evaluate(el => getComputedStyle(el).backgroundColor);
        const colors = async () => next.evaluate(el => {
          const css = getComputedStyle(el);
          return { bg: css.backgroundColor, fg: css.color, outline: css.outlineColor,
            outlineStyle: css.outlineStyle, outlineWidth: css.outlineWidth,
            height: el.getBoundingClientRect().height,
            fullWidth: Math.abs(el.getBoundingClientRect().width - el.parentElement.clientWidth) < 3 };
        });
        const normal = await colors();
        expect(normal.bg).toBe("rgb(174, 79, 86)");
        expect(normal.fg).toBe("rgb(255, 255, 255)");
        expect(normal.height).toBeGreaterThanOrEqual(44);
        expect(normal.fullWidth).toBe(true);
        expect(whiteContrast(normal.bg)).toBeGreaterThanOrEqual(4.5);
        await next.hover();
        await expect.poll(async () => (await colors()).bg).toBe("rgb(143, 65, 72)");
        expect(whiteContrast((await colors()).bg)).toBeGreaterThanOrEqual(4.5);
        await page.mouse.down();
        await expect.poll(async () => (await colors()).bg).toBe("rgb(120, 55, 61)");
        expect(whiteContrast((await colors()).bg)).toBeGreaterThanOrEqual(4.5);
        // Release away from the button so checking pressed color does not cycle.
        await page.mouse.move(1, 1);
        await page.mouse.up();
        await next.focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Shift+Tab");
        await expect(next).toBeFocused();
        const focus = await colors();
        expect(focus.outline).toBe("rgb(174, 79, 86)");
        expect(focus.outlineStyle).toBe("solid");
        expect(parseFloat(focus.outlineWidth)).toBeGreaterThanOrEqual(2);
        expect(whiteContrast(focus.outline)).toBeGreaterThanOrEqual(3);
        expect(await start.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(startBefore);
      };
      const cycle = async (titles, mode) => {
        if (config.layoutAudit) await checkNextColor();
        const count = writes.length;
        for (const title of titles) {
          await next.click();
          await expect(dial).toHaveText(title);
          await expect(page.getByTestId("today-working-on")).toContainText(title);
          await expect(page.getByTestId("today-whats-next-input")).toHaveCount(0);
        }
        expect(writes.length).toBe(count);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.mouse.move(1, 1);
        await page.screenshot({ path: `${output}/${mode}-${label}.png`, fullPage: true });
      };
      await cycle(["Call expired listings", "Follow up open house leads", "Prep the Lincoln Park CMA",
        "Call expired listings"], "idle");
      if (config.layoutAudit) await page.getByTestId("today-with-others-toggle").check();
      await page.getByTestId("today-start-sprint").click();
      await expect(page.getByTestId("today-finish-sprint")).toBeVisible();
      await expect(dial).toHaveText("Call expired listings");
      if (config.layoutAudit) {
        const dock = page.getByTestId(member.width >= 1024 ? "today-room-strip" : "today-room-bar");
        await expect(dock).toBeVisible({ timeout: 30000 });
        await expect.poll(() => page.evaluate(() =>
          window.__wideTodayPCs.some(pc => pc.connectionState === "connected")), { timeout: 30000 }).toBe(true);
        await layout();
        const mic = page.getByTestId("today-room-mic").filter({ visible: true });
        const before = await mic.getAttribute("aria-pressed");
        await mic.click();
        await expect(mic).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
        await page.getByTestId("today-room-expand").filter({ visible: true }).click();
        await expect(page.getByTestId("sprint-room-fullscreen")).toBeVisible();
        // The unchanged phone Room header overlaps the middle of this label.
        // Exercise its visible Back arrow with a real pointer, never force.
        await page.getByTestId("sprint-room-back-btn").click(
          member.width < 1024 ? { position: { x: 12, y: 22 } } : {});
        await expect(dock).toBeVisible();
        await expect(dial).toHaveText("Call expired listings");
        await page.screenshot({ path: `${output}/docked-${label}.png`, fullPage: true });
        await page.getByTestId("today-room-leave").filter({ visible: true }).click();
        await expect(page.getByTestId("today-room-dock")).toHaveCount(0);
      }
      await page.getByTestId("today-finish-sprint").click();
      await expect(page.getByTestId("today-sprint-saved")).toBeVisible({ timeout: 30000 });
      await expect(page.getByTestId("today-recovery-countdown")).toBeVisible();
      const saved = await page.getByTestId("today-sprint-saved-title").textContent();
      await cycle(["Follow up open house leads", "Prep the Lincoln Park CMA",
        "Call expired listings", "Follow up open house leads"], "recovery");
      await expect(page.getByTestId("today-sprint-saved-title")).toHaveText(saved);
      await expect(page.getByTestId("today-sprint-saved")).toContainText("Recovery");
      const nextCreated = page.waitForResponse(response =>
        new URL(response.url()).pathname === "/api/sprints" && response.request().method() === "POST");
      await page.getByTestId("today-start-next").click();
      expect((await nextCreated).ok()).toBe(true);
      await expect(page.getByTestId("today-sprint-saved")).toHaveCount(0);
      await expect(dial).toHaveText("Follow up open house leads");
      await expect(page.getByTestId("today-working-on")).toContainText("Follow up open house leads");
      expect(errors).toEqual([]);
      console.log(`PASS built ${member.site || "Fulton Grace"} ${member.width}px: idle + recovery cycling/wrap, immediate titles, frozen saved title, no selection writes or overflow${config.layoutAudit ? ", column geometry, Settings sheet, native connected Today dock/mic/expand/return/leave" : ""}`);
      lifecycle.closing = true;
      await context.close();
    }
  } catch (error) {
    if (lastPage && !lastPage.isClosed()) {
      await lastPage.screenshot({ path: `${output}/browser-failure.png`, fullPage: true });
      console.log("Browser failure:", JSON.stringify({
        path: new URL(lastPage.url()).pathname, errors: failures,
        visible: (await lastPage.locator("body").innerText()).slice(0, 1800),
      }));
    }
    throw error;
  } finally {
    lifecycles.forEach(lifecycle => { lifecycle.closing = true; });
    await browser.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
