/* Invoked by the isolated backend pytest harness, never with production data.
 * API requests are forwarded unchanged to that real disposable backend.
 * No response payloads are mocked; email delivery is represented by a valid,
 * test-signed, one-use link consumed through the normal authentication route.
 */
const { chromium, expect } = require("@playwright/test");
const http = require("node:http");
const { mkdirSync } = require("node:fs");
const { execFileSync } = require("node:child_process");

(async () => {
  const config = JSON.parse(process.env.FG_BROWSER_FIXTURE);
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(config.api)) throw new Error("Local harness required");
  // Use a real same-origin reverse proxy, not intercepted Playwright requests.
  // Browser cancellation cannot dispose the backend forwarding transport.
  const frontend = new URL("http://127.0.0.1:5000");
  const backend = new URL(config.api);
  const partnerOrigin = "https://fultongrace.upsprint.io";
  const proxy = http.createServer((incoming, outgoing) => {
    const target = incoming.url.startsWith("/api/") ? backend : frontend;
    const upstream = http.request({
      hostname: target.hostname, port: target.port, path: incoming.url,
       method: incoming.method, headers: { ...incoming.headers, host: target.host,
         "accept-encoding": "identity",
        ...(config.hostMode ? {"x-forwarded-host": "fultongrace.upsprint.io", "x-forwarded-proto": "https"} : {}),
         ...(config.hostMode && incoming.headers.origin === origin
           ? {origin: "https://fultongrace.upsprint.io"} : {}),
      },
    }, response => {
      const headers = { ...response.headers };
      // The real backend emits the real approved partner origin. Keep this
      // provider-return navigation inside the isolated development harness.
      if (config.hostMode && headers.location?.startsWith(partnerOrigin + "/")) {
        headers.location = `http://${incoming.headers.host}` + headers.location.slice(partnerOrigin.length);
      }
       if (target === frontend && headers["content-type"]?.includes("text/html")) {
         const chunks = [];
         response.on("data", chunk => chunks.push(chunk));
         response.on("end", () => {
           const html = Buffer.concat(chunks).toString("utf8")
             .replace("</head>", config.installHead + "</head>");
           delete headers["content-length"];
           delete headers["transfer-encoding"];
           delete headers["content-encoding"];
           outgoing.writeHead(response.statusCode, headers);
           outgoing.end(html);
         });
       } else {
         outgoing.writeHead(response.statusCode, headers);
         // Keep the actual feed response, but deliver it late. Today must
         // preserve a just-saved Commitment when startup hydration settles.
         if (config.hostMode && incoming.method === "GET" && incoming.url === "/api/feed") {
           setTimeout(() => response.pipe(outgoing), 1500);
         } else {
           response.pipe(outgoing);
         }
       }
    });
    upstream.on("error", () => {
      if (!outgoing.headersSent && !outgoing.destroyed) outgoing.writeHead(502);
      outgoing.end();
    });
    incoming.on("aborted", () => upstream.destroy());
    outgoing.on("close", () => { if (!outgoing.writableEnded) upstream.destroy(); });
    incoming.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${proxy.address().port}`;
  const output = `../generated-artifacts/stage4-fulton-grace/${config.hostMode ? 'host' : 'path'}`;
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
    headless: true,
  });
  let lastPage;
  try {
    for (const width of [1280, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 950 } });
      await context.route(/^https:\/\/(?:[^/]+\.)?(?:upsprint\.io|ultradia\.io)\//,
        route => route.abort("blockedbyclient"));
      const page = await context.newPage();
      lastPage = page;
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(origin + (config.hostMode ? "/?host=fultongrace" : "/fulton-grace"));
      await expect(page.getByRole("heading", { name: "Make room for the work that grows your business." })).toBeVisible({ timeout: 60000 });
       await expect(page.locator('header').first()).toContainText("Fulton Grace Focus");
       await expect(page.getByTestId("shared-room-preview")).toBeVisible();
       await page.screenshot({ path: `${output}/entry-${width}.png`, fullPage: true });
      if (config.hostMode) {
        // Public pages use the partner marketing title; the signed-in timer
        // below has its own exact "Fulton Grace Focus" title.
        await expect(page).toHaveTitle(/^Fulton Grace Focus$/);
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
        await page.goto(origin + "/auth?mode=signup");
         await expect(page.getByTestId("auth-heading")).toContainText("Fulton Grace Focus");
        await expect(page.getByRole("button", { name: "UpSprint home", exact: true })).toHaveCount(0);
        await expect(page.getByTestId("auth-promo-input")).toHaveCount(0);
        await expect(page.locator('input[name="partner-role"]')).toHaveCount(0);
      }
       await page.screenshot({ path: `${output}/auth-${width}.png`, fullPage: true });
      // Follow the same one-use email-link consume route a newly verified
      // member uses. Each width has a different new email and fresh nonce.
      await page.goto(origin + "/api/auth/email-link/consume/" + config.magic[width]);
      if (config.hostMode) await expect(page).toHaveURL(/\/(?:$|(?:app|home)(?:\?|$))/, { timeout: 30000 });
       else await expect(page).toHaveURL(/\/(app|home)(?:\?|$)/, { timeout: 30000 });
      expect(new URL(page.url()).hash).toBe("");
      await expect(page.getByTestId("input-partner-code")).toHaveCount(0);
      const walkthrough = page.getByTestId("first-run-skip");
      if (await walkthrough.isVisible().catch(() => false)) await walkthrough.click();
      // Optional existing onboarding prompts may be dismissed, never faked.
      for (let attempt = 0; attempt < 4; attempt++) {
        const skip = page.getByRole("button", { name: /^(Not now|Skip|Skip for now|Maybe later)$/ }).first();
        if (await skip.isVisible().catch(() => false)) await skip.click();
        else break;
      }
       await expect(page.getByTestId("header")).toContainText("Fulton Grace Focus", { timeout: 30000 });
      await page.goto(origin + "/fulton-grace");
      if (config.hostMode) await expect(page).toHaveURL(/\/(?:$|(?:app|home)(?:\?|$))/, {timeout: 30000});
       else await expect(page).toHaveURL(/\/(app|home)(?:\?|$)/, {timeout: 30000});
      await expect(page).toHaveTitle("Fulton Grace Focus");
      if (config.hostMode) {
        await page.goto(origin + "/");
        await page.reload();
         await expect(page.getByTestId("header")).toContainText("Fulton Grace Focus", { timeout: 30000 });
        expect(await page.evaluate(() => Boolean(localStorage.getItem("ultradia-token")))).toBeTruthy();
      }
       await expect(page.getByTestId("today-start-sprint")).toBeVisible({ timeout: 30000 });
      const title = `Call back 5 expired listings ${width}`;
       await page.getByTestId("today-whats-next").click();
       await page.getByTestId("today-whats-next-input").fill(title);
       const commitmentCreated = page.waitForResponse(response =>
         response.url().endsWith("/api/commitments") && response.request().method() === "POST");
       await page.getByTestId("today-whats-next-input").press("Enter");
       expect((await commitmentCreated).status()).toBe(200);
       await expect(page.getByTestId("today-working-on")).toContainText(title);
       await page.screenshot({ path: `${output}/today-${width}.png`, fullPage: true });
       // Exercise the actual install handoff, not a physical device install.
       await page.evaluate(() => {
         window.__testInstallPrompts = 0;
         const event = new Event("beforeinstallprompt", { cancelable: true });
         event.prompt = () => { window.__testInstallPrompts += 1; };
         event.userChoice = Promise.resolve({ outcome: "accepted" });
         window.dispatchEvent(event);
       });
       await page.getByRole("button", { name: "Account menu", exact: true }).click();
       await page.getByTestId("menu-install-app").click();
       expect(await page.evaluate(() => window.__testInstallPrompts)).toBe(1);
       await expect(page.getByTestId("today-start-sprint")).toHaveCSS("background-color", "rgb(4, 59, 135)");
       const sprintStarted = page.waitForResponse(response =>
         response.url().endsWith("/api/sprint-days/start") && response.request().method() === "POST");
       await page.getByTestId("today-start-sprint").click();
       expect((await sprintStarted).status()).toBe(200);
       await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing", { timeout: 30000 });
      await expect(page.getByTestId("header")).toContainText("Fulton Grace");
       await page.screenshot({ path: `${output}/timer-${width}.png`, fullPage: true });
       await page.getByTestId("today-progress-row").click();
       await expect(page.locator("#today-panel-progress")).toBeVisible();
       await page.locator("#today-panel-progress").screenshot({ path: `${output}/results-${width}.png` });
       await page.locator("#today-panel-progress").getByRole("button", { name: "Collapse", exact: true }).click();
      const roomChoice = page.getByRole("button", { name: /Not now|Stay solo|Keep working/i }).first();
      if (await roomChoice.isVisible().catch(() => false)) await roomChoice.click();
       await page.getByTestId("today-rooms-now-more").click();
      const fgRooms = page.getByTestId("fulton-grace-rooms");
      await expect(fgRooms).toBeVisible({ timeout: 30000 });
      await expect(fgRooms.getByRole("heading", { name: "Office hours", exact: true })).toBeVisible();
      await expect(fgRooms.getByTestId("fg-focus-room")).toContainText("Open 24 hours");
      await expect(fgRooms.getByRole("heading", { name: "Your rooms", exact: true })).toBeVisible();
      await expect(fgRooms.getByTestId("button-create-fg-private")).toBeVisible();
      if (config.hostMode) {
        await expect(page.getByTestId("rooms-circles")).toHaveCount(0);
        await expect(page.getByTestId("rooms-live-now")).toHaveCount(0);
      }
      // A global Sprint CTA on the restricted Rooms tab must not expose the
      // ordinary invitation/share flow. If present, it remains a no-op here.
      const globalRoomCta = page.getByTestId("create-room-now-fab");
      if (await globalRoomCta.isVisible().catch(() => false)) await globalRoomCta.click();
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("ultradia:open-sprint-guide", { cancelable: true })));
      await expect(page.getByTestId("sprint-launch-guide")).toHaveCount(0);
       // Today panels keep Focus as the active tab. A global Sprint event
       // while already focusing must not launch another Sprint or an external
       // share flow. Use the visible Room action to create the private Room.
      const privateName = `FG private room ${width} ${Date.now()}`;
      await fgRooms.getByTestId("button-create-fg-private").click();
      await fgRooms.getByTestId("input-fg-room-type-private").check({ force: true });
      await fgRooms.getByTestId("input-fg-room-name").fill(privateName);
      const roomCreated = page.waitForResponse(response =>
        response.url().includes("/api/fulton-grace/rooms") && response.request().method() === "POST");
      await fgRooms.getByTestId("button-save-fg-room").click();
      expect((await roomCreated).status()).toBe(200);
      await expect(fgRooms.getByText(privateName, { exact: true })).toBeVisible({ timeout: 30000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      await page.screenshot({ path: `${output}/rooms-${width}.png`, fullPage: true });
      console.log(`PASS ${width}px: branded Today, Fulton Grace Rooms, private-room creation, no external share flow, no horizontal overflow`);
      // A distinct, authenticated Leadership account uses the same backend.
      await context.close();
      const leadership = await browser.newContext({ viewport: { width, height: 950 } });
      const leaderPage = await leadership.newPage();
      lastPage = leaderPage;
       // Google provider exchange is covered separately. Use an isolated
       // pre-authenticated session here, never put a bearer token in a URL.
       await leaderPage.addInitScript(({ token, user, hostMode }) => {
          localStorage.setItem("ultradia-token", token);
          localStorage.setItem("ultradia-user", JSON.stringify(user));
           if (hostMode) sessionStorage.setItem("upsprint-dev-host-fultongrace", "1");
       }, { ...config.leader, hostMode: config.hostMode });
      await leaderPage.goto(origin + "/program/fulton-grace");
      await expect(leaderPage.getByTestId("brokerage-execution-summary")).toContainText(title, { timeout: 30000 });
      await expect(leaderPage.getByTestId("fulton-grace-members")).toContainText("of 50 seats");
      await expect(leaderPage.getByTestId("tab-admin-codes")).toHaveCount(0);
      await leaderPage.getByTestId("button-add-fg-office-hours").click();
      await expect(leaderPage.getByTestId("input-fg-room-date")).toBeVisible();
      await expect(leaderPage.getByTestId("input-fg-room-time")).toBeVisible();
      await leaderPage.getByTestId("button-close-fg-room-form").click();
      if (config.hostMode) {
        await leaderPage.reload();
        await expect(leaderPage.getByTestId("brokerage-execution-summary")).toContainText(title, { timeout: 30000 });
      }
      await expect(leaderPage.getByTestId("fulton-grace-members")).toContainText(
        `Synthetic FG Agent ${config.hostMode ? "host" : "path"} ${width}`, { timeout: 30000 });
      await leaderPage.locator("#today-panel-team").screenshot({
        path: `${output}/leadership-${width}.png`,
      });
      await leadership.close();
      console.log(`PASS ${width}px: Leadership sees the new agent's real saved Commitment`);
      expect(errors).toEqual([]);
    }
    const normal = await browser.newContext();
    const page = await normal.newPage();
    lastPage = page;
    await page.addInitScript(({ token, user }) => {
      localStorage.setItem("ultradia-token", token);
      localStorage.setItem("ultradia-user", JSON.stringify(user));
    }, config.normal);
    await page.goto(origin + "/app");
     const standardHeader = page.getByTestId("header").filter({ hasText: "UpSprint" });
    const profileLater = page.getByTestId("button-profile-not-now");
    // Profile completion is fetched asynchronously for returning accounts.
    // Wait for its decision instead of racing an immediate isVisible probe.
    await expect(standardHeader.or(profileLater).first()).toBeVisible({ timeout: 30000 });
    if (await profileLater.isVisible()) await profileLater.click();
    await expect(standardHeader).toBeVisible({ timeout: 30000 });
    await expect(standardHeader.getByTestId("active-partner-brand")).toHaveText("UpSprint");
    console.log("PASS normal non-Fulton Grace account retains standard UpSprint header");
    if (config.hostMode) {
      await page.goto(origin + "/?host=fultongrace");
      await expect(page.getByRole("heading", {
        name: "This site is for Fulton Grace agents. Sign in with your @fultongrace.com email.",
      })).toBeVisible({timeout: 30000});
      await expect(page.getByRole("button", { name: "UpSprint home", exact: true })).toHaveCount(0);
      console.log("PASS signed-in nonmember cannot enter Fulton Grace Today");
    }
    await normal.close();
    for (const kind of ["gmail", "removed"]) {
      const denied = await browser.newContext({ viewport: {width: 390, height: 950} });
      const refused = await denied.newPage();
      lastPage = refused;
      if (config.hostMode) await refused.goto(origin + "/?host=fultongrace");
      await refused.goto(origin + "/api/auth/email-link/consume/" + config.magic[kind]);
      await expect(refused.getByRole("heading", {
        name: "This site is for Fulton Grace agents. Sign in with your @fultongrace.com email.",
      })).toBeVisible({timeout: 30000});
      await expect(refused.getByRole("button", {name: "Sign out and try again"})).toBeVisible();
      // Prove the actual permission boundary, not an old assumption about
      // where the main site's authenticated alias navigation lands.
      const protectedResult = await refused.evaluate(async () => {
        const headers = {Authorization: `Bearer ${localStorage.getItem("ultradia-token")}`};
        const response = await fetch("/api/fulton-grace/rooms", {
          headers,
        });
        const directory = await response.json();
        const join = await fetch("/api/live-rooms/fulton-grace/join", {
          method: "POST", headers: {...headers, "Content-Type": "application/json"}, body: "{}",
        });
        return {status: response.status, directory, joinStatus: join.status};
      });
      expect(protectedResult.status).toBe(200);
      expect(protectedResult.directory.is_member).toBe(false);
      expect(protectedResult.directory.rooms).toEqual([]);
      expect(protectedResult.directory.members).toEqual([]);
      expect(protectedResult.joinStatus).toBe(403);
      await expect(refused.getByTestId("input-partner-code")).toHaveCount(0);
      expect(await refused.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
      await refused.screenshot({path: `${output}/refused-${kind}-${config.hostMode ? "host" : "path"}.png`, fullPage: true});
      await expect(refused.getByRole("button", {name: /^Start a Sprint$/i})).toHaveCount(0);
      if (kind === "gmail") {
        await refused.getByRole("button", {name: "Sign out and try again"}).click();
        await expect(refused).toHaveURL(/\/auth\?mode=login/, {timeout: 30000});
       await expect(refused.getByTestId("auth-heading")).toContainText("Fulton Grace Focus");
        await expect(refused.getByTestId("auth-promo-input")).toHaveCount(0);
      }
      await denied.close();
      console.log(`PASS ${kind}: refused with Fulton Grace branding and no code form`);
    }
    const oneDay = await browser.newContext();
    const oneDayPage = await oneDay.newPage();
    lastPage = oneDayPage;
    await oneDayPage.addInitScript(({token, user}) => {
      localStorage.setItem("ultradia-token", token);
      localStorage.setItem("ultradia-user", JSON.stringify(user));
    }, config.normal);
    await oneDayPage.goto(origin + "/join?program=" + encodeURIComponent(config.onedaySlug));
    const memberChoice = oneDayPage.locator('input[name="partner-role"][value="member"]');
    await memberChoice.locator("..").click();
    await expect(memberChoice).toBeChecked();
    await oneDayPage.getByTestId("input-partner-code").fill(config.onedayCode);
    const redeemed = oneDayPage.waitForResponse(r => r.url().endsWith("/api/partner-organizations/codes/redeem") && r.request().method() === "POST");
    await oneDayPage.getByTestId("button-redeem-partner-code").click();
    const response = await redeemed;
    expect(response.status()).toBe(200);
    expect((await response.json()).slug).toBe(config.onedaySlug);
    await oneDay.close();
    console.log("PASS OneDay monthly member code still redeems through the existing join screen");
  } catch (error) {
    if (lastPage && !lastPage.isClosed()) {
      await lastPage.screenshot({ path: `${output}/failure.png`, fullPage: true }).catch(() => {});
      console.error("Visible test page:", (await lastPage.locator("body").innerText()).slice(0, 7000));
    }
    throw error;
  } finally {
    await browser.close();
    await new Promise(resolve => { proxy.close(resolve); proxy.closeAllConnections(); });
  }
})().catch(error => { console.error(error.message); process.exit(1); });
