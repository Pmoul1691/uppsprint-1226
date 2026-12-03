const { test, expect } = require("@playwright/test");
const { openMemberTab } = require("./member-navigation");

const AUTH_TOKEN = "local-browser-fixture-token";

for (const host of ["https://upsprint.io", "https://fultongrace.upsprint.io"]) {
  for (const width of [1280, 390]) {
    test(`Personal progress matches Results: ${new URL(host).hostname} ${width}px`, async ({ page, baseURL }) => {
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.setViewportSize({ width, height: 844 });
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== host) return route.abort();
        return route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
      });
      await page.routeWebSocket("**/*", socket => socket.close());
      await installLocalMemberFixture(page, { access: "trial", savedCommitments: [
        { id: "first", title: "Call five buyers", completed: false },
        { id: "second", title: "Prepare the CMA", completed: false },
      ] });
      if (host.includes("fultongrace")) await installLeaderRoutes(page, { org: FULTON_GRACE_ORG, role: "member", brand: FULTON_GRACE_ORG });
      await page.route("**/api/me/features", route => fulfillJson(route, {
        features: { one_screen_today: true, meet_room_layout: false, outreach_notes: false },
      }));
      let done = 3, unavailable = false;
      await page.route("**/api/sprint-days/*/result", async route => {
        if (route.request().method() === "POST") done += 1;
        return route.fallback();
      });
      await page.route("**/api/stats/personal-results?*", route => {
        if (unavailable) return fulfillJson(route, { detail: "Unavailable" }, 503);
        const period = new URL(route.request().url()).searchParams.get("period");
        return fulfillJson(route, { period, start_date: "2026-12-03", end_date: "2026-12-04",
          timezone: "America/Chicago", sprints_completed: period === "today" ? 1 : done,
          commitments_completed: period === "today" ? 2 : 4, focus_minutes: period === "today" ? 45 : 135,
          weekly_goal: 5, daily: [], history: [] });
      });
      await page.goto(host + "/home");
      const strip = page.getByTestId("personal-progress").first();
      await expect(strip.getByTestId("personal-progress-sprints")).toHaveText("3");
      await expect(strip.getByTestId("progress-period-week")).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("today-one-screen-controls")).toBeVisible();
      const start = page.getByTestId("today-start-sprint");
      await expect(start).toBeVisible();
      await page.screenshot({ path: `../generated-artifacts/personal-progress/initial-${new URL(host).hostname}-${width}.png` });
      const initialLayout = await page.evaluate(() => {
        const summary = document.querySelector('[data-testid="personal-progress"]').getBoundingClientRect();
        const action = document.querySelector('[data-testid="today-start-sprint"]')?.getBoundingClientRect();
        const task = document.querySelector('[data-testid="today-working-on"]').getBoundingClientRect();
        return { overflow: document.documentElement.scrollWidth > innerWidth,
          summaryHeight: summary.height, actionBottom: action?.bottom, taskBottom: task.bottom, height: innerHeight };
      });
      expect(initialLayout.overflow).toBe(false);
      expect(initialLayout.summaryHeight).toBeLessThan(180);
      expect(initialLayout.actionBottom).toBeLessThanOrEqual(initialLayout.height);
      expect(initialLayout.taskBottom).toBeLessThanOrEqual(initialLayout.height);
      await strip.getByTestId("progress-period-today").click();
      await expect(strip.getByTestId("personal-progress-sprints")).toHaveText("1");
      await strip.getByTestId("personal-progress-results").click();
      await expect(page.getByTestId("today-panel-progress")).toBeVisible();
      const results = page.getByTestId("today-panel-progress");
      await expect(results.getByTestId("personal-progress-sprints")).toHaveText("1");
      await expect(results.getByTestId("progress-period-today")).toHaveAttribute("aria-pressed", "true");
      await page.goto(host + "/home");
      done = 4;
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("ultradia-sprint-completed")));
      await expect(page.getByTestId("personal-progress-sprints").first()).toHaveText("4");
      await page.screenshot({ path: `../generated-artifacts/personal-progress/${new URL(host).hostname}-${width}.png` });
      await page.getByTestId("today-whats-next").click();
      await page.getByTestId("today-start-sprint").click();
      await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
      await page.getByTestId("today-finish-sprint").click();
      const closeSummary = page.getByRole("button", { name: "Close Sprint summary" });
      if (await closeSummary.isVisible()) await closeSummary.click();
      await expect(page.getByTestId("today-sprint-saved-done")).toBeVisible();
      await page.getByTestId("today-sprint-saved-done").click();
      await expect(page.getByTestId("personal-progress-sprints").first()).toHaveText("5");
      await page.goto(host + "/home");
      unavailable = true;
      await page.evaluate(() => window.dispatchEvent(new CustomEvent("ultradia-sprint-completed")));
      await expect(page.getByTestId("personal-progress-error").first()).toBeVisible();
      await expect(page.getByTestId("today-start-sprint").or(page.getByTestId("today-pause-resume")).first()).toBeEnabled();
      await page.getByTestId("today-whats-next").click();
      await expect(page.getByTestId("ultradian-dial-label")).toHaveText(/Call five buyers|Prepare the CMA/);
      expect(errors).toEqual([]);
    });
  }
}

for (const host of ["https://upsprint.io", "https://fultongrace.upsprint.io"]) {
  for (const width of [1280, 390]) {
    for (const meet of [false, true]) {
      for (const outreach of [false, true]) {
        test(`Work first: ${new URL(host).hostname} ${width}px room=${meet} outreach=${outreach}`, async ({ page, baseURL }) => {
          const errors = [];
          page.on("pageerror", error => errors.push(error.message));
          await page.setViewportSize({ width, height: 950 });
          await page.route("**/*", async route => {
            const url = new URL(route.request().url());
            if (url.origin !== host) return route.abort();
            return route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
          });
          await page.routeWebSocket("**/*", socket => socket.close());
          await installLocalMemberFixture(page, { access: "trial", savedCommitments: [
            { id: "first", title: "Call five buyers", completed: false },
            { id: "second", title: "Prepare the CMA", completed: false },
          ] });
          if (host.includes("fultongrace")) await installLeaderRoutes(page, {
            org: FULTON_GRACE_ORG, role: "member", brand: FULTON_GRACE_ORG,
          });
          await page.route("**/api/me/features", route => fulfillJson(route, {
            features: { one_screen_today: true, meet_room_layout: meet, outreach_notes: outreach },
          }));
          await page.route("**/api/outreach/**", route => fulfillJson(route, {
            plan: null, contacts: [], notes: [], counts: {}, has_more: false,
          }));
          await page.route("**/api/member-messages/your-people", route => fulfillJson(route, { people: [] }));
          await page.goto(host + "/home");
          const timer = page.getByTestId("today-timer-panel");
          const tasks = page.getByTestId("today-commitments-panel");
          await expect(timer).toBeVisible();
          await expect(tasks).toBeAttached();
          await expect(page.getByTestId("today-utilities").getByTestId("header-share")).toBeAttached();
          await expect(page.getByTestId("outreach-today")).toHaveCount(outreach ? 1 : 0);
          await expect(page.getByTestId("your-people-row-empty")).toHaveCount(meet ? 1 : 0);

          const layout = await page.evaluate(() => {
            const main = document.querySelector("main.member-column");
            const timer = document.querySelector('[data-testid="today-timer-panel"]');
            const tasks = document.querySelector('[data-testid="today-commitments-panel"]');
            const workBottom = Math.max(timer.getBoundingClientRect().bottom, tasks.getBoundingClientRect().bottom);
            const visible = node => {
              const box = node.getBoundingClientRect();
              return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== "hidden";
            };
            const controls = "button, a[href], input, select, textarea, summary";
            return {
              firstContainsBoth: main.firstElementChild.contains(timer) && main.firstElementChild.contains(tasks),
              headerControls: [...document.querySelector('[data-testid="header"]').querySelectorAll(controls)].filter(visible)
                .map(node => node.getAttribute("data-testid")),
              beforeWork: [...main.querySelectorAll(controls)].filter(visible)
                .filter(node => !timer.contains(node) && !tasks.contains(node) && !node.closest('[data-testid="personal-progress"]') && node.getBoundingClientRect().top < workBottom - 1)
                .map(node => node.getAttribute("data-testid") || node.textContent.slice(0, 60)),
              overflow: document.documentElement.scrollWidth > innerWidth,
              timerX: timer.getBoundingClientRect().x,
              tasksX: tasks.getBoundingClientRect().x,
            };
          });
          expect(layout.firstContainsBoth).toBe(true);
          expect(layout.headerControls).toHaveLength(2);
          expect(layout.headerControls).toContain("settings-menu-btn");
          expect(layout.beforeWork).toEqual([]);
          expect(layout.overflow).toBe(false);
          if (width >= 1024) expect(layout.tasksX).toBeGreaterThan(layout.timerX);
          else expect(layout.tasksX).toBeCloseTo(layout.timerX, 0);

          const notifications = page.getByTestId("dnd-toggle");
          await expect(notifications).toBeVisible();
          const previousDnd = await notifications.getAttribute("aria-pressed");
          await notifications.click();
          await expect(notifications).toHaveAttribute("aria-pressed", previousDnd === "true" ? "false" : "true");
          for (const title of ["Call five buyers", "Prepare the CMA", "Call five buyers"]) {
            await page.getByTestId("today-whats-next").click();
            await expect(page.getByTestId("ultradian-dial-label")).toHaveText(title);
          }
          await page.getByTestId("header-help").click();
          await expect(page.getByTestId("header-help-menu")).toBeVisible();
          await page.getByTestId("header-help").click();
          await page.getByRole("button", { name: "Account menu", exact: true }).click();
          if (outreach) {
            await page.getByTestId("account-menu-outreach-notes").click();
            await expect(page.getByTestId("outreach-notes-sheet")).toBeVisible();
          }
          await page.keyboard.press("Escape");
          if (meet === outreach) {
            await page.evaluate(() => scrollTo(0, 0));
            await page.screenshot({ path: `../generated-artifacts/timer-first/${new URL(host).hostname}-${width}-${meet ? "on" : "off"}.png`, fullPage: true });
          }
          expect(errors).toEqual([]);
        });
      }
    }
  }
}

for (const { width, host } of ["https://fultongrace.upsprint.io", "https://upsprint.io"]
  .flatMap(host => [1280, 390].map(width => ({ host, width })))) {
  test(`Session reliability: built app restores missing token on ${new URL(host).hostname} at ${width}px`, async ({ page, baseURL }) => {
    const installTab = async target => {
      await target.setViewportSize({ width, height: 950 });
      await target.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== host) return route.abort();
        return route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
      });
      await target.routeWebSocket("**/*", socket => socket.close());
      await installLocalMemberFixture(target, {
        resetSession: false, startSignedOut: true, recoverableCookie: true,
        savedCommitments: [{ id: "recovered-task", title: "Call five buyers", completed: false }],
      });
      if (host.includes("fultongrace")) {
        await installLeaderRoutes(target, { org: FULTON_GRACE_ORG, role: "member", brand: FULTON_GRACE_ORG });
      }
      await installRecovery(target);
    };
    // Remove local storage on every navigation to exercise cookie recovery on
    // the initial visit and reload, not just cached React state.
    await page.context().addInitScript(() => localStorage.removeItem("ultradia-token"));
    let recoveries = 0;
    const installRecovery = async target => {
      await target.route("**/api/auth/recover", route => {
        expect(route.request().method()).toBe("POST");
        recoveries++;
        return fulfillJson(route, { token: AUTH_TOKEN });
      });
      await target.route("**/api/me/features", route => fulfillJson(route, { features: { one_screen_today: true } }));
    };
    await installTab(page);
    await page.goto(host + "/home");
    await expect(page.getByTestId("today-start-sprint")).toBeVisible();
    await expect(page.getByTestId("today-working-on")).toBeVisible();
    const headerColumn = await page.getByTestId("header-column").boundingBox();
    const todayColumn = await page.locator("main.member-column").boundingBox();
    expect(headerColumn.width).toBeCloseTo(todayColumn.width, 0);
    expect(headerColumn.x).toBeCloseTo(todayColumn.x, 0);
    if (width >= 1024) expect(headerColumn.width).toBeCloseTo(1120, 0);
    else expect(headerColumn.width).toBeLessThanOrEqual(640);
    expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBe(AUTH_TOKEN);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `../generated-artifacts/fg-signin/${new URL(host).hostname}-today-${width}.png`, fullPage: true });
    await page.reload();
    await expect(page.getByTestId("today-start-sprint")).toBeVisible();
    expect(recoveries).toBe(2);
    const secondTab = await page.context().newPage();
    await installTab(secondTab);
    await secondTab.goto(host + "/home");
    await expect(secondTab.getByTestId("today-start-sprint")).toBeVisible();
    await expect(secondTab.getByTestId("today-working-on")).toBeVisible();
    expect(await secondTab.evaluate(() => localStorage.getItem("ultradia-token"))).toBe(AUTH_TOKEN);
    expect(recoveries).toBe(3);
    await secondTab.close();
  });
}

for (const host of ["https://upsprint.io", "https://fultongrace.upsprint.io"]) {
  for (const width of [1280, 390]) for (const darkMode of [false, true]) {
    test(`Accessibility: built dialogs, targets and colors on ${new URL(host).hostname} at ${width}px, dark ${darkMode}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: 950 });
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== host) return route.abort();
        return route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
      });
      await page.routeWebSocket("**/*", socket => socket.close());
      await installLocalMemberFixture(page, { darkMode, savedCommitments: [
        { id: "accessible-task", title: "Call five buyers", completed: false },
      ] });
      if (host.includes("fultongrace")) await installLeaderRoutes(page, {
        org: FULTON_GRACE_ORG, role: "member", brand: FULTON_GRACE_ORG,
      });
      await page.route("**/api/me/features", route => fulfillJson(route, {
        features: { one_screen_today: true, meet_room_layout: false },
      }));
      await page.route("**/api/live-rooms", route => fulfillJson(route, {
        rooms: [{ key: "deep-work", name: "Focus room", occupancy: 0, locked: false }],
      }));
      await page.goto(host + "/home");
      await expect(page.getByTestId("today-start-sprint")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const id of ["today-start-sprint", "today-whats-next", "settings-menu-btn",
        "today-length-30", "today-length-45", "today-length-60", "today-length-75"]) {
        const button = page.getByTestId(id);
        await expect(button).toHaveAccessibleName(/\S/);
        const box = await button.boundingBox();
        expect(box.height, id).toBeGreaterThanOrEqual(43.9);
        expect(box.width, id).toBeGreaterThanOrEqual(43.9);
      }
      const checkboxTarget = await page.getByTestId("today-with-others-toggle").evaluate(el => {
        const box = (el.closest("label") || el).getBoundingClientRect();
        return { width: box.width, height: box.height };
      });
      expect(checkboxTarget.height).toBeGreaterThanOrEqual(43.9);
      expect(checkboxTarget.width).toBeGreaterThanOrEqual(43.9);
      const details = page.getByTestId("today-detailed-add");
      await details.click();
      const modal = page.getByRole("dialog").filter({ has: page.getByTestId("commitment-title-input") });
      await expect(modal).toBeVisible();
      await expect(modal).toHaveAccessibleName(/\S/);
      for (let step = 0; step < 18; step++) {
        await page.keyboard.press(step % 4 ? "Tab" : "Shift+Tab");
        expect(await modal.evaluate(el => el.contains(document.activeElement))).toBe(true);
      }
      await modal.locator("summary").first().click();
      const sprintSelect = modal.getByTestId("commitment-sprint-select");
      await sprintSelect.click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await expect(modal).toBeVisible();
      await expect(sprintSelect).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(modal).toHaveCount(0);
      await expect(details).toBeFocused();
      const account = page.getByTestId("settings-menu-btn");
      await account.click();
      await page.getByTestId("account-menu-settings").click();
      const sheet = page.getByTestId("today-sheet-settings");
      await expect(sheet).toHaveRole("dialog");
      await expect(sheet).toHaveAccessibleName(/\S/);
      for (let step = 0; step < 12; step++) {
        await page.keyboard.press(step % 3 ? "Tab" : "Shift+Tab");
        expect(await sheet.evaluate(el => el.contains(document.activeElement))).toBe(true);
      }
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await expect(account).toBeFocused();
      const colors = await page.evaluate(() => {
        const parse = value => {
          const n = (value.match(/-?[\d.]+/g) || []).map(Number);
          return value.startsWith("color(srgb")
            ? [...n.slice(0, 3).map(c => c * 255), n[3] ?? 1] : [...n.slice(0, 3), n[3] ?? 1];
        };
        const blend = (front, back) => front.slice(0, 3).map((c, i) => c * front[3] + back[i] * (1 - front[3]));
        const background = el => !el ? [255, 255, 255] : blend(parse(getComputedStyle(el).backgroundColor), background(el.parentElement));
        const luminance = rgb => rgb.map(c => {
          const v = c / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
        }).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
        const ratio = el => {
          const bg = background(el), fg = blend(parse(getComputedStyle(el).color), bg);
          const a = luminance(bg), b = luminance(fg);
          return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        };
        return ["today-start-sprint", "today-whats-next"].map(id => ({
          id, ratio: ratio(document.querySelector(`[data-testid="${id}"]`)),
        }));
      });
      for (const color of colors) expect(color.ratio, color.id).toBeGreaterThanOrEqual(4.5);
      await page.screenshot({ path: `../generated-artifacts/a11y/${new URL(host).hostname}-${width}-${darkMode ? "dark" : "light"}.png`, fullPage: true });
    });
  }
}

for (const site of ["upsprint", "oneday", "soberfounders", "fultongrace"]) {
  for (const width of [1280, 390]) {
    test(`Accessibility: first-visit quiz stays requested-only on ${site} at ${width}px`, async ({ page, baseURL }) => {
      const host = `https://${site === "upsprint" ? "upsprint.io" : site + ".upsprint.io"}`;
      await page.setViewportSize({ width, height: 900 });
      await page.routeWebSocket("**/*", socket => socket.close());
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== host) return route.abort();
        if (url.pathname.startsWith("/api/")) {
          if (url.pathname === "/api/auth/me" || url.pathname === "/api/auth/recover") {
            return fulfillJson(route, { detail: "Not signed in" }, 401);
          }
          if (url.pathname.startsWith("/api/partner-organizations/slug/")) {
            const slug = site === "soberfounders" ? "sober-founders" : site === "fultongrace" ? "fulton-grace" : site;
            return fulfillJson(route, { organization_id: `partner_org_${site}`, slug,
              name: site === "soberfounders" ? "Sober Founders" : site === "oneday" ? "OneDay" : "Fulton Grace",
              branding_mode: "white_label", program_style: site === "fultongrace" ? "brokerage" : "community",
              primary_color: site === "fultongrace" ? "#043B87" : site === "soberfounders" ? "#0F8A5F" : "#BD625F",
            });
          }
          return fulfillJson(route, {});
        }
        return route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
      });
      await page.goto(host);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(1500);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(500);
      await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (site === "fultongrace") {
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Make room for the work that grows your business.");
      } else {
        const trigger = page.getByTestId("focus-quiz-reopen");
        await trigger.click();
        const quiz = page.getByTestId("focus-quiz-dialog");
        await expect(quiz).toHaveRole("dialog");
        await expect(quiz).toHaveAccessibleName(/\S/);
        await page.keyboard.press("Escape");
        await expect(quiz).toHaveCount(0);
        await expect(trigger).toBeFocused();
      }
    });
  }
}

for (const width of [1440, 390]) {
  test(`Google destination default: built Fulton Grace saves safely at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 950 });
    const host = "https://fultongrace.upsprint.io";
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin !== host) return route.abort();
      return route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
    });
    await page.routeWebSocket("**/*", socket => socket.close());
    await installLocalMemberFixture(page, { resetSession: false, savedCommitments: [] });
    await installLeaderRoutes(page, { org: FULTON_GRACE_ORG, role: "member", brand: FULTON_GRACE_ORG });
    await page.route("**/api/me/features", route => fulfillJson(route, { features: { one_screen_today: true, meet_room_layout: false } }));
    let connected = true;
    let failGoogle = false;
    const rows = [];
    const requests = [];
    await page.route("**/api/tasks/lists", route => fulfillJson(route,
      connected ? { task_lists: [{ id: "my-list", title: "My Tasks" }] } : {}, connected ? 200 : 401));
    await page.route("**/api/tasks/sync-settings", route => fulfillJson(route,
      { connected, enabled: false, list_id: "my-list" }));
    await page.route("**/api/commitments", async route => {
      if (route.request().method() === "GET") return fulfillJson(route, rows);
      if (route.request().method() !== "POST") return route.fallback();
      const body = route.request().postDataJSON();
      requests.push(body);
      const google = body.save_destination === "google" && connected && !failGoogle;
      const row = { ...body, id: `saved-${rows.length + 1}`, completed: false,
        google_task_id: google ? `remote-${rows.length + 1}` : null,
        google_list_id: google ? "my-list" : null,
        google_sync_excluded: !google,
        google_save_notice: body.save_destination === "google" && !google ? "Saved here; Google Tasks unavailable" : null };
      rows.push(row);
      return fulfillJson(route, row);
    });
    await page.goto(host + "/home");
    await expect(page.getByTestId("today-save-destination")).toHaveValue("google");
    await expect(page.getByTestId("today-save-destination")).toContainText("My Tasks");
    if (width >= 1024) {
      expect(await page.getByTestId("today-quick-add-input").evaluate(el =>
        el.getBoundingClientRect().width >= el.parentElement.clientWidth - 2)).toBe(true);
    }
    await page.getByTestId("today-whats-next").click();
    await page.getByTestId("today-whats-next-input").fill("Google from empty timer");
    await page.getByTestId("today-whats-next-input").press("Enter");
    await expect(page.getByTestId("ultradian-dial-label")).toHaveText("Google from empty timer");
    const list = page.getByTestId("today-open-commitments");
    const rowFor = title => list.locator("li").filter({ hasText: title });
    await expect(rowFor("Google from empty timer")).toContainText("Google Tasks");
    const add = async (title, enter = false) => {
      await page.getByTestId("today-quick-add-input").fill(title);
      if (enter) await page.getByTestId("today-quick-add-input").press("Enter");
      else await page.getByTestId("today-quick-add-submit").click();
      await expect(rowFor(title)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    };
    await add("Call a buyer", true);
    await expect(rowFor("Call a buyer")).toContainText("Google Tasks");
    await page.getByTestId("today-save-destination").selectOption("upsprint");
    await add("Workspace just once");
    expect(requests.at(-1).save_destination).toBeUndefined();
    await expect(rowFor("Workspace just once")).not.toContainText("Google Tasks");
    await expect(page.getByTestId("today-save-destination")).toHaveValue("google");
    await add("Google again");
    expect(requests.at(-1).save_destination).toBe("google");
    await expect(rowFor("Google again")).toContainText("Google Tasks");
    failGoogle = true;
    await add("Retained when Google fails");
    await expect(page.getByTestId("today-save-notice")).toHaveText("Saved here; Google Tasks unavailable");
    await expect(rowFor("Retained when Google fails")).not.toContainText("Google Tasks");
    await expect(page.getByTestId("today-quick-add-input")).toHaveValue("");
    await page.screenshot({ path: `../generated-artifacts/tasks-default-google/fulton-grace-${width}.png`, fullPage: true });
    await page.reload();
    await expect(list.locator("li")).toHaveCount(5);
    await expect(rowFor("Google again")).toContainText("Google Tasks");
    await expect(rowFor("Retained when Google fails")).toBeVisible();
    connected = false;
    await page.reload();
    await expect(page.getByTestId("google-tasks-card")).toBeVisible();
    await expect(page.getByTestId("today-save-destination")).toHaveCount(0);
    await add("Saved without Google", true);
    expect(requests.at(-1).save_destination).toBeUndefined();
    await expect(page.getByTestId("today-save-notice")).toHaveText("Saved here; Google Tasks unavailable");
  });
}

async function useLocalSoberHost(page, site = 'soberfounders') {
  const host = `https://${site}.upsprint.io`;
  await page.routeWebSocket(/.*/, socket => socket.close());
  await page.route(`${host}/**`, async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `http://127.0.0.1:5000${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
  return host;
}

for (const site of ['soberfounders', 'oneday']) {
for (const width of [1280, 390]) {
  test(`${site} shared screens: Today, running timer and Results at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 920 });
    const host = await useLocalSoberHost(page, site);
    const directory = site === 'oneday' ? 'stage3-oneday' : 'stage2-sober';
    await installLocalMemberFixture(page, {
      onedayMember: site === 'oneday',
      savedCommitments: [{ id: "sober-proposal", title: "Prepare the proposal", completed: false, priority: "High" }],
    });
    if (site === 'oneday') {
      await page.addInitScript(() => sessionStorage.setItem('oneday-founders-opened:local-member', 'true'));
      await page.route("**/api/oneday/**", route => {
        const path = new URL(route.request().url()).pathname;
        return fulfillJson(route, path.endsWith('/setup') ? { eligible: false, setup_completed: true }
          : path.endsWith('/scoreboard') ? { community: { focus_minutes: 180, sprints: 4, commitments_completed: 3, room_visits: 2 } }
          : { requests: [] });
      });
    }
    await page.route("**/api/me/features", route => fulfillJson(route, { features: { one_screen_today: true } }));
    await page.goto(host + (site === 'oneday' ? "/oneday" : "/app"));
    await expect(page.getByTestId("today-start-sprint")).toBeEnabled();
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--site-accent").trim())).toBe(site === 'oneday' ? "#B45D5A" : "#0F875D");
    await expect(page.getByTestId("header")).toContainText(site === 'oneday' ? "OneDay" : "Sober Founders");
    const timerBounds = await page.getByTestId("today-timer-panel").boundingBox();
    expect(timerBounds.x).toBeGreaterThanOrEqual(24);
    expect(timerBounds.x + timerBounds.width).toBeLessThanOrEqual(width - 24);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `../generated-artifacts/${directory}/today-${width}.png`, fullPage: true });
    await page.getByTestId("today-start-commitment-sober-proposal").click();
    const started = page.waitForRequest(request => new URL(request.url()).pathname === "/api/sprint-days/start");
    await page.getByTestId("today-start-sprint").click();
    expect((await started).postDataJSON()).toMatchObject({ commitment_id: "sober-proposal", mode: "solo" });
    if (site === 'oneday') expect((await started).postDataJSON().scope).toBe('oneday');
    await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
    await expect(page.getByTestId("today-working-on")).toContainText("Prepare the proposal");
    await page.screenshot({ path: `../generated-artifacts/${directory}/timer-${width}.png`, fullPage: true });
    await page.getByTestId("today-progress-row").click();
    await expect(page.locator("#today-panel-progress")).toBeVisible();
    await page.locator("#today-panel-progress").screenshot({ path: `../generated-artifacts/${directory}/results-${width}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
}

for (const width of [1280, 390]) {
  test(`OneDay shared entry and sign-in at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 920 });
    const host = await useLocalSoberHost(page, 'oneday');
    await installLocalMemberFixture(page, { startSignedOut: true });
    await page.goto(host + '/');
    await expect(page.getByTestId('oneday-access-create-account')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `../generated-artifacts/stage3-oneday/entry-${width}.png`, fullPage: true });
    await page.getByTestId('nav-signin-btn').click();
    await expect(page.getByTestId('auth-email-link-input')).toBeVisible();
    await expect(page.getByTestId('auth-heading')).toBeVisible();
    await page.screenshot({ path: `../generated-artifacts/stage3-oneday/auth-${width}.png`, fullPage: true });
    expect(new URL(page.url()).hostname).toBe('oneday.upsprint.io');
  });

  test(`OneDay shared workspace stays on its main-host route after panels and refresh at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 920 });
    await installLocalMemberFixture(page, {
      onedayMember: true,
      savedCommitments: [{ id: 'oneday-scope', title: 'Keep the workspace context', completed: false, priority: 'High' }],
    });
    await page.addInitScript(() => sessionStorage.setItem('oneday-founders-opened:local-member', 'true'));
    await page.route('**/api/oneday/**', route => {
      const path = new URL(route.request().url()).pathname;
      return fulfillJson(route, path.endsWith('/setup') ? { eligible: false, setup_completed: true }
        : path.endsWith('/scoreboard') ? { community: { focus_minutes: 180 } } : { requests: [] });
    });
    await page.route('**/api/me/features', route => fulfillJson(route, { features: { one_screen_today: true } }));
    await page.goto('/oneday');
    await page.getByTestId('today-progress-row').click();
    await expect(page).toHaveURL(/\/oneday\?panel=progress$/);
    await expect(page.locator('#today-panel-progress')).toBeVisible();
    await page.reload();
    await expect(page.locator('#today-panel-progress')).toBeVisible();
    await page.locator('#today-panel-progress').getByRole('button', { name: 'Collapse', exact: true }).click();
    await expect(page).toHaveURL(/\/oneday$/);
    await page.getByRole('button', { name: 'Account menu', exact: true }).click();
    await page.getByTestId('account-menu-settings').click();
    await expect(page).toHaveURL(/\/oneday\?sheet=settings$/);
    await page.reload();
    await expect(page.getByTestId('today-sheet-settings')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/oneday$/);
    await expect(page.getByTestId('header')).toContainText('OneDay');
    await expect(page.getByTestId('community-summary')).toBeVisible();
    await page.getByTestId('button-open-rooms').click();
    await expect(page).toHaveURL(/\/oneday\?panel=rooms$/);
    await page.locator('#today-panel-rooms').getByRole('button', { name: 'Collapse', exact: true }).click();
    await expect(page).toHaveURL(/\/oneday$/);
    await page.getByTestId('today-start-commitment-oneday-scope').click();
    const started = page.waitForRequest(request => new URL(request.url()).pathname === '/api/sprint-days/start');
    await page.getByTestId('today-start-sprint').click();
    expect((await started).postDataJSON()).toMatchObject({ scope: 'oneday', commitment_id: 'oneday-scope' });
  });
}

for (const width of [1280, 390]) {
  for (const darkMode of [false, true]) {
    test(`Shared foundation: Today, timer and account sheet at ${width}px in ${darkMode ? "dark" : "light"}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 920 });
      await installLocalMemberFixture(page, {
        darkMode,
        savedCommitments: [{ id: "foundation-proposal", title: "Prepare the proposal", completed: false, priority: "High" }],
      });
      await page.route("**/api/me/features", route => fulfillJson(route, { features: { one_screen_today: true } }));
      await page.goto("/app");
      const header = page.getByTestId("header");
      await expect(header).toBeVisible();
      await expect(page.getByTestId("today-start-sprint")).toBeEnabled();
      const initial = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const headerElement = document.querySelector('[data-testid="header"]');
        return {
          canvas: root.getPropertyValue("--canvas").trim(),
          ink: root.getPropertyValue("--ink").trim(),
          accent: root.getPropertyValue("--site-accent").trim(),
          headerHeight: Math.round(headerElement.getBoundingClientRect().height),
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      expect(initial).toMatchObject({
        canvas: darkMode ? "#121215" : "#FFFFFF",
        ink: darkMode ? "#ECECEF" : "#0B0B12",
        accent: darkMode ? "#E07A80" : "#AE4F56",
        headerHeight: 56,
        overflow: false,
      });
      await page.screenshot({ path: `../generated-artifacts/shared-foundation/today-${width}-${darkMode ? "dark" : "light"}.png`, fullPage: true });
      await page.getByTestId("today-start-commitment-foundation-proposal").click();
      const started = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/sprint-days/start");
      await page.getByTestId("today-start-sprint").click();
      expect((await started).postDataJSON()).toMatchObject({ commitment_id: "foundation-proposal", mode: "solo" });
      await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
      await expect(page.getByTestId("today-working-on")).toContainText("Prepare the proposal");
      const commitmentTitle = page.getByTestId("today-commitment-foundation-proposal")
        .locator("p").filter({ hasText: /^Prepare the proposal$/ });
      await expect(commitmentTitle).toBeVisible();
      const titleBounds = await commitmentTitle.boundingBox();
      expect(titleBounds).not.toBeNull();
      expect(titleBounds.width).toBeGreaterThan(100);
      expect(titleBounds.height).toBeLessThanOrEqual(72);
      await page.screenshot({ path: `../generated-artifacts/shared-foundation/timer-${width}-${darkMode ? "dark" : "light"}.png`, fullPage: true });
      await page.getByRole("button", { name: "Account menu", exact: true }).click();
      const menu = page.getByRole("dialog", { name: "Navigation and account" });
      await expect(menu).toBeVisible();
      await expect(menu.getByTestId("account-menu-settings")).toBeVisible();
      await menu.getByTestId("account-menu-settings").click();
      await expect(page.getByTestId("today-sheet-settings")).toBeVisible();
      await page.screenshot({ path: `../generated-artifacts/shared-foundation/settings-${width}-${darkMode ? "dark" : "light"}.png`, fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("today-sheet-settings")).not.toBeVisible();
      await page.getByTestId("today-progress-row").click();
      await expect(page.locator("#today-panel-progress")).toBeVisible();
      await page.screenshot({ path: `../generated-artifacts/shared-foundation/results-${width}-${darkMode ? "dark" : "light"}.png`, fullPage: true });
    });
  }
}

for (const width of [1280, 390]) {
  test(`Shared foundation: sign-in form remains usable at ${width}px`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 920 });
    await page.goto("/auth?mode=login");
    await expect(page.getByTestId("google-login-btn")).toBeVisible();
    await page.getByTestId("auth-email-link-input").fill("layout-check@example.com");
    await expect(page.getByTestId("auth-email-link-submit")).toHaveText("Send me a sign-in link");
    await page.getByRole("tab", { name: "Create account", exact: true }).click();
    await expect(page.getByTestId("auth-email-link-submit")).toHaveText("Send me a signup link");
    await page.getByRole("tab", { name: "Sign in", exact: true }).click();
    await expect(page.getByTestId("auth-email-link-submit")).toHaveText("Send me a sign-in link");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `../generated-artifacts/shared-foundation/auth-${width}.png`, fullPage: true });
  });
}

test.describe("SMS onboarding", () => {
  async function prepareSms(page, { newMember = false, question = false } = {}) {
    await installLocalMemberFixture(page, { newMember });
    await page.route("**/api/profile/me", route => fulfillJson(route, {
      ...(newMember ? NEW_MEMBER_PROFILE : MEMBER_PROFILE), do_not_disturb: false,
    }));
    // The existing questions/walkthrough are finished before this permission step.
    await page.route("**/api/walkthrough", route => fulfillJson(route, {
      version: 1, role: "member", status: "skipped", eligible: false,
    }));
    let pendingQuestion = question;
    await page.route("**/api/focus-price-interest", route => {
      if (route.request().method() === "POST") pendingQuestion = false;
      return fulfillJson(route, { eligible: pendingQuestion });
    });
    const state = { dismissed: false, sends: 0, preferences: {} };
    const config = {
      eligible: true, attempt: 1, phone: "", prompt_id: "browser-sms-prompt",
      source: newMember ? "onboarding" : "existing-member prompt",
      consent_text: "Text me the reminders, nudges and check-ins I select from UpSprint (1691 Inc). Up to 10 messages per week. Message and data rates may apply. Reply STOP to stop, HELP for help. Consent is not required to use UpSprint.",
    };
    await page.route("**/api/sms/onboarding**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/not-now")) {
        state.dismissed = true;
        return fulfillJson(route, { success: true });
      }
      if (path.endsWith("/opt-in")) {
        const body = route.request().postDataJSON();
        if (!state.preferences.sms_consent) state.sends += 1;
        state.preferences = {
          phone: body.phone, sms_consent: body.consent,
          sms_morning_enabled: body.sms_morning_enabled,
          sms_checkin_enabled: body.sms_checkin_enabled,
          sms_live_nudges_enabled: body.sms_live_nudges_enabled,
          sms_session_reminders_enabled: body.sms_session_reminders_enabled,
        };
        return fulfillJson(route, { success: true, confirmation_status: "queued" });
      }
      return fulfillJson(route, state.dismissed || state.preferences.sms_consent ? { eligible: false } : config);
    });
    await page.route("**/api/sms/preferences", route => fulfillJson(route, state.preferences));
    return state;
  }

  for (const width of [1280, 390]) {
    test(`top-right popup controls skip to Today without enabling texts at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const state = await prepareSms(page, { newMember: true, question: true });
      await page.route("**/api/focus-price-interest", route =>
        route.request().method() === "POST"
          ? route.abort("failed")
          : fulfillJson(route, { eligible: true }),
      );
      await page.goto("/app");
      await page.getByRole("button", { name: "Close price question", exact: true }).click();
      const closeTexts = page.getByRole("button", { name: "Skip text reminders", exact: true });
      await expect(closeTexts).toBeVisible();
      const box = await closeTexts.boundingBox();
      expect(box.x + box.width).toBeGreaterThan(width - 35);
      expect(box.y).toBeLessThan(100);
      await page.screenshot({ path: `test-results/popup-close-${width}.png`, fullPage: true });
      await closeTexts.click();
      await expect(page.getByTestId("sms-onboarding-step")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Start sprint 1", exact: true })).toBeVisible();
      expect(state.sends).toBe(0);
      expect(state.preferences.sms_consent).toBeUndefined();
    });
  }

  test("new member gets the step after existing questions and can skip straight to Today", async ({ page }) => {
    const state = await prepareSms(page, { newMember: true, question: true });
    await page.goto("/app");
    await expect(page.getByRole("dialog")).toContainText("Just out of curiosity");
    await expect(page.getByTestId("sms-onboarding-step")).toHaveCount(0);
    await page.getByRole("dialog").getByRole("button", { name: "Skip this question", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Want text reminders?" })).toBeVisible();
    await page.screenshot({ path: "/tmp/sms-onboarding-desktop.png", fullPage: true });
    await page.getByRole("button", { name: "Not now", exact: true }).click();
    await expect(page.getByTestId("sms-onboarding-step")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Start sprint 1", exact: true })).toBeVisible();
    expect(state.sends).toBe(0);
    await expect.poll(() => state.dismissed).toBe(true);
    await page.reload();
    await expect(page.getByRole("button", { name: "Start sprint 1", exact: true })).toBeVisible();
    await expect(page.getByTestId("sms-onboarding-step")).toHaveCount(0);
  });

  test("existing member chooses text types on a phone and Preferences preserves them", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const state = await prepareSms(page);
    await page.goto("/app");
    const step = page.getByTestId("sms-onboarding-step");
    await expect(step).toBeVisible();
    const primary = step.getByRole("button", { name: "Turn on texts", exact: true });
    const checkbox = step.getByRole("checkbox", { name: /Text me the reminders/ });
    await expect(checkbox).not.toBeChecked();
    await expect(primary).toBeDisabled();
    await step.getByLabel("Mobile number").fill("(312) 555-0101");
    await expect(primary).toBeDisabled();
    await checkbox.check();
    await expect(primary).toBeDisabled();
    await step.getByRole("checkbox", { name: "Booked Sprint reminders", exact: true }).check();
    await step.getByRole("checkbox", { name: "Evening check-in", exact: true }).check();
    await expect(primary).toBeEnabled();
    await expect(primary).toHaveCSS("opacity", "1");
    await expect(primary).toHaveCSS("background-color", "rgb(197, 160, 89)");
    await page.screenshot({ path: "/tmp/sms-onboarding-mobile.png", fullPage: true });
    await primary.click();
    await expect(step).toHaveCount(0);
    expect(state.sends).toBe(1);
    expect(state.preferences.phone).toBe("+13125550101");
    await openMemberTab(page, "Preferences");
    await expect(page.getByTestId("sms-phone-input")).toHaveValue("+13125550101");
    await expect(page.getByTestId("sms-consent-checkbox")).toBeChecked();
    for (const id of ["sms-checkin", "sms-session-reminders"]) {
      await expect(page.getByTestId(`toggle-${id}`)).toHaveAttribute("aria-checked", "true");
    }
    for (const id of ["sms-morning", "sms-live-nudges"]) {
      await expect(page.getByTestId(`toggle-${id}`)).toHaveAttribute("aria-checked", "false");
    }
    await page.reload();
    await expect(page.getByTestId("sms-onboarding-step")).toHaveCount(0);
    await openMemberTab(page, "Preferences");
    for (const [id, value] of [["sms-morning", "false"], ["sms-checkin", "true"], ["sms-live-nudges", "false"], ["sms-session-reminders", "true"]]) {
      await expect(page.getByTestId(`toggle-${id}`)).toHaveAttribute("aria-checked", value);
    }
    expect(state.sends).toBe(1);
  });
});

for (const width of [1280, 375]) {
  test(`Member card layout: three Circles, two private Rooms, keyboard and fresh browser at ${width}px`, async ({ browser }) => {
    test.setTimeout(120_000);
    let states = {}, active = 1, sprints = 4;
    const realApi = process.env.CARD_LAYOUT_TEST_API_URL;
    const realToken = process.env.CARD_LAYOUT_TEST_TOKEN;
    const names = ["Layout Circle One", "Layout Circle Two", "Layout Circle Three"];
    const circles = names.map((name, index) => ({ circle_id: `layout-circle-${index}`, name }));
    const rooms = [
      { key: "sober-founders", name: "Sober Founders", cohort_only: true, mode: "freeform", theme: "focus", occupancy: 1 },
      { key: "oneday-lounge", name: "OneDay Founders", cohort_only: true, mode: "freeform", theme: "oneday", occupancy: 0 },
    ];
    const errors = [];
    async function prepare(page) {
      page.on("pageerror", error => errors.push(error.message));
      await installLocalMemberFixture(page, { liveRooms: rooms });
      await page.route("**/api/circle-layer/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (realApi && ["/me", "/boards", "/card-preferences"].some(end => url.pathname.endsWith(end))) {
          const response = await route.fetch({ url: `${realApi}${url.pathname}${url.search}`,
            headers: { ...request.headers(), authorization: `Bearer ${realToken}` } });
          return route.fulfill({ response });
        }
        if (url.pathname.endsWith("/card-preferences")) {
          if (request.method() === "PATCH") Object.assign(states, request.postDataJSON().states);
          return fulfillJson(route, { states });
        }
        if (url.pathname.endsWith("/boards")) return fulfillJson(route, { circles });
        if (url.pathname.endsWith("/me")) {
          const id = url.searchParams.get("circle_id") || circles[0].circle_id;
          return fulfillJson(route, {
            circle: { ...circles.find(c => c.circle_id === id), member_count: 2, week: { sprints_done: sprints, members_active: 1 } },
            members: [{ user_id: "layout-member", name: "Layout Member", presence: active ? "focusing" : "offline", intentions: [] }],
            notifications: [], recap_enabled: false,
          });
        }
        return fulfillJson(route, { ok: true });
      });
    }
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    await prepare(page);
    await page.goto("/app");
    await expect(page.getByTestId("stage1-today")).toBeVisible();
    await expect(page.getByTestId("circle-board")).toHaveCount(0);
    await expect(page.getByTestId("today-circle-link")).toBeVisible();
    await page.getByTestId("today-circle-link").getByRole("button").click();
    await expect(page.getByTestId("rooms-circles")).toBeVisible();
    const cards = page.getByTestId("rooms-circles").locator('[data-card-key^="circle:"]');
    await expect(cards).toHaveCount(3);
    const first = cards.nth(0), second = cards.nth(1);
    const title = await first.locator("h2").innerText();
    const firstKey = await first.getAttribute("data-card-key");
    const toggle = first.getByRole("button", { name: `Collapse ${title}`, exact: true });
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(first).toHaveAttribute("data-collapsed", "true");
    await expect(second).toHaveAttribute("data-collapsed", "false");
    await expect(first).toContainText("Sprints this week");
    await expect(first).toContainText("active now");
    await expect(first.getByRole("button", { name: `Expand ${title}`, exact: true })).toHaveAttribute("aria-expanded", "false");
    await page.waitForTimeout(200);
    expect((await first.boundingBox()).height).toBeLessThanOrEqual(64);
    // Start/finish updates come from the real server when run by the local
    // integration test; the standalone UI run uses a stateful API fixture.
    if (realApi) {
      const headers = { Authorization: `Bearer ${realToken}` };
      const current = await page.request.get(`${realApi}/api/sprint-days/active`, { headers });
      expect(current.ok()).toBe(true);
      const session = (await current.json()).session;
      expect(session).toBeTruthy();
      expect((await page.request.post(`${realApi}/api/sprint-days/${session.id}/solo-state`, {
        headers, data: { phase: "recovery", remaining_seconds: 0, paused: false },
      })).ok()).toBe(true);
      expect((await page.request.post(`${realApi}/api/sprint-days/${session.id}/result`, {
        headers, data: { result: "done" },
      })).ok()).toBe(true);
    } else { active = 0; sprints += 1; }
    await expect(first).not.toContainText("active now", { timeout: 15000 });
    await expect(first).toHaveAttribute("data-collapsed", "true");
    await first.getByRole("button", { name: `Expand ${title}`, exact: true }).focus();
    await page.keyboard.press("Space");
    await expect(first).toHaveAttribute("data-collapsed", "false");
    await first.locator("h2").getByRole("button").click();
    await expect(first).toHaveAttribute("data-collapsed", "true");
    await expect(first.getByRole("button", { name: `Expand ${title}`, exact: true })).toBeEnabled();
    const all = page.getByRole("button", { name: "Collapse all", exact: true });
    await all.click();
    await expect(cards.locator('[aria-expanded="true"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Expand all", exact: true }).click();
    await expect(first).toHaveAttribute("data-collapsed", "false");
    await first.getByRole("button", { name: `Collapse ${title}`, exact: true }).click();
    const privateOne = page.locator('[data-card-key="group:live-sober-founders"]');
    const privateTwo = page.locator('[data-card-key="group:live-oneday-lounge"]');
    await privateOne.getByRole("button", { name: "Collapse Sober Founders", exact: true }).click();
    await expect(privateOne).toHaveAttribute("data-collapsed", "true");
    await expect(privateTwo).toHaveAttribute("data-collapsed", "false");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Collapse Joining a Circle?", exact: true }).click();
    await expect(page.locator('[data-card-key="card:circle-join"]')).toHaveAttribute("data-collapsed", "true");
    await expect(page.getByRole("button", { name: `Expand ${title}`, exact: true })).toBeEnabled();
    // A completely separate browser context has no previous localStorage or cache.
    const fresh = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const freshPage = await fresh.newPage();
    await prepare(freshPage);
    await freshPage.goto("/coworking#your-circles");
    await expect(freshPage.locator(`[data-card-key="${firstKey}"]`)).toHaveAttribute("data-collapsed", "true");
    await expect(freshPage.locator('[data-card-key="group:live-sober-founders"]')).toHaveAttribute("data-collapsed", "true");
    await expect(freshPage.locator('[data-card-key="group:live-oneday-lounge"]')).toHaveAttribute("data-collapsed", "false");
    await expect(freshPage.locator('[data-card-key="card:circle-join"]')).toHaveAttribute("data-collapsed", "true");
    await expect(freshPage.locator(".member-collapse-grid").first()).toHaveCSS("transition-duration", "0s");
    expect(errors).toEqual([]);
    await context.close();
    await fresh.close();
  });
}

for (const [method, width] of [["email", 390], ["google", 1280]]) {
  test(`Sober Founders subdomain preserves ${method} signup and joins free at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    const host = "https://soberfounders.upsprint.io";
    const path = "/group-spaces/group_space_sober-productivity-group";
    await page.setViewportSize({ width, height: 844 });
    await page.route(`${host}/**`, async route => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: `http://127.0.0.1:5000${url.pathname}${url.search}` });
      await route.fulfill({ response });
    });
    await page.routeWebSocket(/.*/, socket => socket.close());
    await installLocalMemberFixture(page, { startSignedOut: true, newMember: true });
    let joined = false;
    const member = { ...NEW_MEMBER, requires_checkout: false, entitlements: { pro: true } };
    await page.route("**/api/auth/me", route => {
      if (route.request().headers().authorization !== `Bearer ${AUTH_TOKEN}`) {
        return fulfillJson(route, { detail: "Sign in" }, 401);
      }
      // A lapsed account must reach the free joining screen, not checkout.
      return fulfillJson(route, { ...member, requires_checkout: !joined });
    });
    const space = { space_id: "group_space_sober-productivity-group", name: "Sober Founders", logo_url: "/brands/sober-founders.png",
      is_member: true, can_manage: false, link_join_enabled: true };
    await page.route("**/api/group-spaces**", async route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/join")) {
        joined = true;
        return fulfillJson(route, { ok: true, space_id: space.space_id });
      }
      if (url.pathname.endsWith("/week")) return fulfillJson(route, {
        space, is_member: true, can_manage: false,
        week: { start: "2026-11-09", is_current: true }, members: [], my_commitments: [],
      });
      return fulfillJson(route, { spaces: joined ? [space] : [], can_setup: false });
    });
    await page.goto(host);
    await expect(page.getByTestId("sober-founders-landing")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Disconnection and underperformance quietly cost businesses more than almost anything else." })).toBeVisible();
    await expect(page.getByText("Built as a gift for the members of Sober Founders", { exact: true })).toBeVisible();
    await expect(page.getByTestId("sober-founders-room-preview").getByTestId("shared-room-preview")).toBeVisible();
    await expect(page.getByTestId("button-join-sober-founders-room")).toHaveCSS("background-color", "rgb(15, 135, 93)");
    await page.screenshot({ path: `../generated-artifacts/stage2-sober/entry-${width}.png`, fullPage: true });
    const logo = page.getByTestId("sober-founders-landing").getByRole("img");
    await expect(logo).toBeVisible();
    await expect.poll(() => logo.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(joined).toBe(false);
    await page.getByTestId("button-join-sober-founders-room").click();
    await expect(page).toHaveURL(new RegExp("/auth\\?.*redirect="));
    await expect(page.getByTestId("auth-heading")).toHaveText("Join Sober Founders");
    await expect(page.getByText("Free membership. No card or access code needed.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("auth-promo-toggle")).not.toBeVisible();
    await page.screenshot({ path: `../generated-artifacts/stage2-sober/auth-${width}.png`, fullPage: true });
    if (method === "email") {
      await page.route("**/api/auth/email-link/request", async route => {
        expect(route.request().postDataJSON().final_destination).toBe(host + path);
        return fulfillJson(route, { ok: true, dispatched: true, message: "Check your email" });
      });
      await page.getByPlaceholder("you@company.com").fill("sober-founder@example.com");
      await page.getByTestId("auth-email-link-submit").click();
      // The backend consume test verifies this trusted cross-origin handoff.
      await page.route("**/api/auth/handoff", route => fulfillJson(route, {
        token: AUTH_TOKEN, auth_method: "magic_link", is_new_user: true, next_path: path,
      }));
      const fragment = new URLSearchParams({ code: "local-sign-in-code" });
      await page.goto(`${host}/auth/callback#${fragment}`);
    } else {
      await page.route("**/api/oauth/start/google?**", async route => {
        const url = new URL(route.request().url());
        expect(url.searchParams.get("final_destination")).toBe(host + path);
        // An HTTP redirect can escape the host-rewrite fixture and load the
        // live deployment's HTML. Simulate the provider return as a fresh
        // navigation, so the real local callback stays under test.
        const callback = "/auth/callback#code=local-sign-in-code";
        return route.fulfill({ status: 200, contentType: "text/html",
          body: `<script>location.replace(${JSON.stringify(callback)})</script>` });
      });
      await page.getByRole("button", { name: "Sign up with Google" }).click();
    }
    await expect(page.getByTestId("sprint-room-modal")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: "Drop into Sober Founders" })).toBeVisible();
    await expect(page.getByTestId("sprint-room-modal").getByRole("img", { name: "Sober Founders logo" })).toBeVisible();
    await expect(page.getByTestId("sprint-room-media-audio")).toHaveClass(/bg-\[var\(--section-tint\)\]/);
    expect(new URL(page.url()).hash).toBe("");
    expect(joined).toBe(true);
    // Cancel is always available; closing the entry does not reopen it on reload.
    await page.getByTestId("sprint-room-cancel-btn").click();
    await expect(page.getByTestId("today-start-sprint")).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(host + path);
    await page.reload();
    await expect(page.getByTestId("today-start-sprint")).toBeVisible();
    await expect(page.getByTestId("sprint-room-modal")).toHaveCount(0);
    await page.goto(host);
    await expect(page.getByTestId("sober-founders-landing")).toBeVisible();
    await expect(page.getByTestId("link-sober-founders-sign-in")).toHaveCount(0);
    await expect(page.getByTestId("button-join-sober-founders-room")).toHaveAttribute("href", path);
    await page.getByTestId("button-join-sober-founders-room").click();
    await expect(page.getByTestId("button-open-workspace-room")).toBeVisible();
  });
}

// Shared state, separate browser contexts. Only the external video transport
// is inert; intention/result writes and subsequent reads obey one shared ledger.
for (const site of ['upsprint', 'soberfounders', 'oneday']) {
test(`Stage 2 publish: ${site} two members see intentions and both closing results in one Room`, async ({ browser }) => {
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1280, height: 920 }, serviceWorkers: "block" }),
    browser.newContext({ viewport: { width: 390, height: 920 }, serviceWorkers: "block" }),
  ]);
  const pages = await Promise.all(contexts.map(context => context.newPage()));
  const ledger = new Map();
  const roomId = "two-member-room";
  let focusEndsAt = new Date(Date.now() + 300_000).toISOString();
  const endsAt = new Date(Date.now() + 1_200_000).toISOString();
  try {
    for (const [index, page] of pages.entries()) {
      const host = site !== 'upsprint' ? await useLocalSoberHost(page, site) : "";
      // This is a REST/Room-ritual fixture, not an SFU test. Drive the polling
      // clock explicitly so a deliberately unanswered mock signaling socket
      // cannot disconnect the first browser while the second browser loads.
      await page.clock.install({ time: new Date() });
      await installLocalMemberFixture(page);
      await page.routeWebSocket("wss://mock-livekit.test/**", socket => socket.onMessage(() => {}));
      await page.route(`**/api/scheduled-rooms/public/${roomId}`, route => fulfillJson(route, {
        id: roomId, name: "Shared rehearsal", timed: false, privacy: "shareable",
        participant_count: 2, participants: [],
      }));
      await page.route("**/api/scheduled-rooms/join", route => fulfillJson(route, {
        token: "mock-video-token", server_url: "wss://mock-livekit.test",
        room_name: roomId, scheduled_room_id: roomId, timed: false,
        display_name: index ? "Sam" : "Philip", room_meta: { name: "Shared rehearsal" },
      }));
      const arrival = Date.now();
      await page.route("**/api/sprint-days/room-clock", route => fulfillJson(route, {
        clock: {
          focus_minutes: 75,
          focus_ends_at: new Date(arrival + 75 * 60000).toISOString(),
          ends_at: new Date(arrival + 90 * 60000).toISOString(),
        },
      }));
      await page.route("**/api/sprint-days/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path.endsWith("/active")) return fulfillJson(route, { session: ledger.get(index) || null });
        if (path.endsWith("/attach")) {
          const intention = request.postDataJSON().intention;
          if (index) expect(request.postDataJSON().commitment_id).toBe("daily-proposal");
          ledger.set(index, { id: `member-${index}`, user_id: `person-${index}`,
            name: index ? "Sam" : "Philip", mode: "room", room_id: roomId,
            intention, ordinal: 1, status: "active", result: null,
            focus_ends_at: focusEndsAt, ends_at: endsAt });
          return fulfillJson(route, { session: ledger.get(index) });
        }
        if (path.endsWith("/result")) {
          ledger.get(index).result = request.postDataJSON().result;
          ledger.get(index).status = "finished";
          return fulfillJson(route, { session: ledger.get(index) });
        }
        if (path.endsWith("/room")) return fulfillJson(route, {
          participants: [...ledger.values()].map(session => ({ ...session, session_id: session.id })),
          focus_ends_at: focusEndsAt, ends_at: endsAt,
        });
        return route.fallback();
      });
      await page.goto(`${host}/join/${roomId}`);
      await expect(page.getByTestId("room-join-authed-btn")).toBeVisible();
      if (site !== 'upsprint') {
        await expect(page.getByRole("img", { name: `${site === 'oneday' ? 'OneDay' : 'Sober Founders'} logo`, exact: true })).toBeVisible();
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--site-accent").trim())).toBe(site === 'oneday' ? "#B45D5A" : "#0F875D");
      }
      // Let lazy modules and React's Suspense retry finish before freezing time.
      await page.clock.pauseAt(new Date(Date.now() + 1000));
      if (index) {
        await page.evaluate(async ({ roomId }) => {
          const now = Date.now();
          const today = await (await fetch("/api/sprint-days/today?scope=public")).json();
          localStorage.setItem("upsprint-daily-entry-pending", JSON.stringify({
            userId: "local-member", roomId, serverDay: today.date,
            scope: "public", count: 2, intention: "Send the proposal",
            commitmentId: "daily-proposal", createdAt: now, expiresAt: now + 1800000,
          }));
        }, { roomId });
      }
      await page.getByTestId("room-join-authed-btn").click();
      await expect(page.getByTestId("personal-room-timer").locator("svg")).toBeVisible();
      await expect(page.getByTestId("personal-room-countdown")).toContainText(/7[45]:[0-5]\d/);
      const roomInk = await page.getByTestId("personal-room-countdown")
        .evaluate((element) => getComputedStyle(element).getPropertyValue("--ink").trim());
      expect(roomInk).toMatch(/^#[0-9a-f]{6}$/i);
      const inkChannels = [1, 3, 5].map((offset) => parseInt(roomInk.slice(offset, offset + 2), 16));
      await expect(page.getByTestId("personal-room-countdown")).toHaveCSS("color", `rgb(${inkChannels.join(", ")})`);
      const intentionPanel = page.getByTestId(index ? "stage1-room-ritual" : "stage1-room-ritual-attach");
      await expect(intentionPanel).toBeVisible();
      const timerBounds = await page.getByTestId("personal-room-timer").boundingBox();
      const intentionBounds = await intentionPanel.boundingBox();
      expect(timerBounds.y + timerBounds.height).toBeLessThanOrEqual(intentionBounds.y);
      const preview = page.getByTestId("sprint-room-self-preview");
      const previewBounds = await preview.boundingBox();
      const tileBounds = await preview.locator('[data-testid^="sprint-room-tile-"]').first().boundingBox();
      expect(previewBounds).not.toBeNull();
      expect(tileBounds).not.toBeNull();
      expect(tileBounds.width).toBeLessThanOrEqual(previewBounds.width + 1);
      await page.screenshot({
        path: site !== 'upsprint'
          ? `../generated-artifacts/${site === 'oneday' ? 'stage3-oneday' : 'stage2-sober'}/room-${index ? 390 : 1280}.png`
          : `../generated-artifacts/shared-foundation/room-${index ? 390 : 1280}-light.png`,
        fullPage: true,
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (!index) {
        await page.getByTestId("input-room-sprint-intention").fill("Call three buyers");
        await page.getByRole("button", { name: "Start with this room" }).click();
      } else {
        await expect(page.getByTestId("stage1-room-ritual")).toContainText("Send the proposal");
        expect(await page.evaluate(() => localStorage.getItem("upsprint-daily-entry-pending"))).toBeNull();
      }
    }
    focusEndsAt = "2020-01-01T00:00:00Z";
    for (const page of pages) {
      await page.clock.runFor(5000);
      const board = page.getByTestId("stage1-room-ritual");
      await expect(board).toContainText("Philip: Call three buyers");
      await expect(board).toContainText("Sam: Send the proposal");
    }
    for (const [index, page] of pages.entries()) {
      const saved = page.waitForResponse((response) =>
        response.request().method() === "POST"
        && new URL(response.url()).pathname.endsWith(`/member-${index}/result`));
      await page.getByRole("button", { name: index ? "Not done" : "Done", exact: true }).click();
      await saved;
    }
    for (const page of pages) {
      await page.clock.runFor(5000);
      const board = page.getByTestId("stage1-room-ritual");
      await expect(board).toContainText("Philip: Call three buyers · Done");
      await expect(board).toContainText("Sam: Send the proposal · Not done");
      await expect(page.getByTestId("stage1-room-ritual-attach")).toHaveCount(0);
    }
    expect([...ledger.values()].map(row => row.result)).toEqual(["done", "not_done"]);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
});
}

test("Stage 2 publish: Today starts a server-owned daily Sprint and restores it after reload", async ({ page }) => {
  await installLocalMemberFixture(page);
  await page.goto("/app");
  await expect(page.getByTestId("today-timer-countdown")).toContainText("75:00");
  await expect(page.getByTestId("today-workspace")).toBeVisible();
  await expect(page.getByTestId("daily-entry-popup")).toHaveCount(0);
  await expect(page.getByTestId("today-working-on")).toContainText("Pick a Commitment, or just start");
  await expect(page.getByTestId("nav-start-sprint")).toHaveCount(0);
  const saved = page.waitForRequest(request => new URL(request.url()).pathname === "/api/sprint-days/start");
  await page.getByTestId("today-start-sprint").click();
  expect((await saved).postDataJSON()).toMatchObject({ mode: "solo", intention: "Focused work" });
  await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
  await expect(page.getByTestId("today-working-on")).toContainText("Focused work");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-stage1-session"))))
    .toMatchObject({ mode: "solo", intention: "Focused work", commitment_id: "daily-commitment-1" });
  await expect(page.getByTestId("active-sprint-room-actions")).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-member-sprint-v1:local-member")) || null)).not.toBeNull();
  await page.reload();
  await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
  await expect(page.getByTestId("today-working-on")).toContainText("Focused work");
  await expect(page.getByTestId("today-start-sprint")).toHaveCount(0);
  await expect(page.getByTestId("today-finish-sprint")).toBeVisible();
  await expect(page.getByTestId("daily-sprint-error")).toHaveCount(0);
});

for (const width of [360, 390]) {
  test(`Stage 2 publish: header Share opens the phone share sheet in one tap at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await installLocalMemberFixture(page);
    await page.route("**/api/referral/me", route => fulfillJson(route, { referral_code: "LOCALREF" }));
    await page.addInitScript(() => {
      window.__shared = [];
      Object.defineProperty(navigator, "share", { configurable: true, value: async data => { window.__shared.push(data); } });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: () => true });
    });
    const referral = page.waitForResponse(response => new URL(response.url()).pathname === "/api/referral/me");
    await page.goto("/app");
    await referral;
    const share = page.getByTestId("header-share");
    await expect(share).toBeVisible();
    // Below 380px the button is icon-only so the header never crowds.
    await expect(share.getByText("Share", { exact: true })).toBeVisible({ visible: width >= 380 });
    const header = await page.locator("header").first().boundingBox();
    expect(header.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const shareBox = await share.boundingBox();
    const helpBox = await page.getByTestId("header-help").boundingBox();
    expect(shareBox.x + shareBox.width).toBeLessThanOrEqual(helpBox.x);
    await share.click();
    const shared = await page.evaluate(() => window.__shared);
    expect(shared).toHaveLength(1);
    expect(shared[0].text).toMatch(/invited you to focus with them on UpSprint\. Join a Sprint: https:\/\/upsprint\.io\/auth\?ref=LOCALREF\nPowered by UpSprint\.io$/);
  });
}

test("Stage 2 publish: header Share copies the link on desktop browsers without a share sheet", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await installLocalMemberFixture(page);
  await page.route("**/api/referral/me", route => fulfillJson(route, { referral_code: "LOCALREF" }));
  await page.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async text => { window.__copied.push(text); } } });
  });
  const referral = page.waitForResponse(response => new URL(response.url()).pathname === "/api/referral/me");
  await page.goto("/app");
  await referral;
  await expect(page.getByTestId("header-share").getByText("Share", { exact: true })).toBeVisible();
  await page.getByTestId("header-share").click();
  await expect(page.getByTestId("header-share-label")).toHaveText("Link copied");
  expect(await page.evaluate(() => window.__copied)).toEqual(["https://upsprint.io/auth?ref=LOCALREF"]);
});

test("Stage 2 publish: opening Rooms after starting preserves the daily Sprint", async ({ page }) => {
  await installLocalMemberFixture(page);
  await page.goto("/app");
  await page.getByTestId("today-quick-add-input").fill("Prepare buyer notes");
  await page.getByTestId("today-quick-add-submit").click();
  await expect(page.getByTestId("today-working-on")).toContainText("Prepare buyer notes");
  const request = page.waitForRequest(req => new URL(req.url()).pathname === "/api/sprint-days/start");
  await page.getByTestId("today-start-sprint").click();
  expect((await request).postDataJSON()).toMatchObject({ commitment_id: "local-commitment-1", intention: "Prepare buyer notes" });
  await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
  await page.getByTestId("today-join-room").click();
  await expect(page.getByRole("heading", { name: "Rooms for shared focus.", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to Today", exact: true }).click();
  await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-stage1-session"))))
    .toMatchObject({ commitment_id: "local-commitment-1", intention: "Prepare buyer notes" });
});

test("Stage 2 publish: brand-new signup reaches a first Sprint and the Circle prompt", async ({ page }) => {
  await installLocalMemberFixture(page, { newMember: true, startSignedOut: true });
  await page.route("**/api/oauth/start/google**", route => route.fulfill({
    status: 302, headers: { location: "/auth/callback#code=local-sign-in-code" },
  }));
  let session = null;
  let result = null;
  const room = { id: "first-sprint-room", name: "First Sprint Room",
    start_at: new Date(Date.now() + 60_000).toISOString(),
    focus_ends_at: new Date(Date.now() + 4_560_000).toISOString(),
    ends_at: new Date(Date.now() + 5_460_000).toISOString(), joined_count: 1 };
  await page.route("**/api/sprint-days/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/start")) {
      expect(request.postDataJSON().mode).toBe("solo");
      session = { id: "first-sprint", user_id: "local-new-member", ordinal: 1,
        intention: request.postDataJSON().intention, commitment_id: "first-action",
        mode: "solo", status: "active",
        focus_ends_at: room.focus_ends_at, result: null };
      return fulfillJson(route, { session, room });
    }
    if (path.endsWith("/result")) {
      result = request.postDataJSON().result;
      session = { ...session, result, status: "finished" };
      return fulfillJson(route, { session });
    }
    if (path.endsWith("/solo-state")) {
      const body = request.postDataJSON();
      if (body.phase !== "focus") session = { ...session, focus_completed_at: new Date().toISOString() };
      return fulfillJson(route, { session });
    }
    return fulfillJson(route, { date: "2026-10-30", count: 2, chosen: Boolean(session),
      completed_count: result ? 1 : 0, sessions: session ? [session] : [], next_room: room });
  });
  await page.route("**/api/circle-layer/**", route => fulfillJson(route, {
    circle: null, first_done: result === "done", can_match: true, recap_enabled: false,
    // Actual API returns no roster until this member joins a Circle.
    members: [],
  }));
  await page.goto("/auth?mode=signup");
  await page.getByRole("button", { name: "Sign up with Google" }).click();
  await expect(page.getByTestId("today-workspace")).toBeVisible();
  await expect(page.getByTestId("daily-entry-popup")).toHaveCount(0);
  await expect(page.getByTestId("today-start-sprint")).toBeVisible();
  await expect(page.getByTestId("circle-first-result-match")).toHaveCount(0);
  await page.getByTestId("today-quick-add-input").fill("Call my first prospect");
  await page.getByTestId("today-quick-add-submit").click();
  const startRequest = page.waitForRequest(request => new URL(request.url()).pathname === "/api/sprint-days/start");
  await page.getByTestId("today-start-sprint").click();
  expect((await startRequest).postDataJSON()).toMatchObject({ mode: "solo", intention: "Call my first prospect" });
  await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
  await page.getByTestId("today-finish-sprint").click();
  await expect(page.getByRole("button", { name: "Close Sprint summary" })).toBeVisible();
  await page.getByRole("button", { name: "Close Sprint summary" }).click();
  await expect(page.getByTestId("daily-sprint-result")).toBeVisible();
  await page.getByTestId("daily-sprint-result-done").click();
  await expect(page.getByTestId("daily-sprint-result")).toHaveCount(0);
  expect(session.commitment_id).toBe("first-action");
  await page.reload();
  await openMemberTab(page, "Circle");
  await expect(page.getByTestId("circle-first-result-match")).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText("Want people expecting you tomorrow?")).toBeVisible();
});

for (const width of [1280, 390]) {
  test(`Daily Sprint plan waits for community, records a result, and advances at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installLocalMemberFixture(page);
    const startAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const room = { id: "community-test", name: "Community Sprint", scope: "public",
      join_path: "/join/community-test", start_at: startAt, joined_count: 2,
      focus_ends_at: new Date(Date.now() + 135 * 60 * 1000).toISOString() };
    let state = { date: new Date().toISOString().slice(0, 10), count: 2,
      chosen: false, completed_count: 0, sessions: [], next_room: room, is_admin: false };
    let starts = 0;
    await page.route("**/api/sprint-days/**", async route => {
      const path = new URL(route.request().url()).pathname;
      const input = route.request().postDataJSON();
      if (path.endsWith("/plan")) state = { ...state, chosen: true, count: input.count };
      if (path.endsWith("/start")) {
        starts += 1;
        expect(input.mode).toBe("community");
        expect(input.count).toBe(4);
        expect(input.intention).toBe("Finish the proposal");
        const session = { id: "stage1-browser-sprint", user_id: "local-member",
          ordinal: 1, intention: input.intention, mode: input.mode, scope: "public",
          room_id: room.id, room, status: "scheduled", result: null,
          occurrence_start: startAt, focus_ends_at: room.focus_ends_at, commitment_id: "saved-proposal" };
        state = { ...state, sessions: [session] };
        return route.fulfill({ json: { session, room } });
      }
      if (path.endsWith("/result")) {
        state = { ...state, completed_count: 1,
          sessions: [{ ...state.sessions[0], result: input.result, status: "finished" }] };
        return route.fulfill({ json: { session: state.sessions[0] } });
      }
      if (path.endsWith("/schedule")) {
        return route.fulfill({ json: { times: ["08:00", "09:30"], is_admin: false } });
      }
      return route.fulfill({ json: state });
    });
    await page.goto("/app");
    await expect(page.getByRole("heading", { name: "How many sprints today?" })).toBeVisible();
    await page.getByRole("button", { name: "4", exact: true }).click();
    await page.getByTestId("stage1-intention").fill("Finish the proposal");
    await page.screenshot({ path: `test-results/stage1-daily-plan-${width}.png` });
    await page.getByTestId("stage1-start-community").click();
    await expect(page.getByText("Finish the proposal", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Join opens soon", exact: true })).toBeDisabled();
    await expect(page).toHaveURL(/\/app$/);
    await page.reload();
    await expect(page.getByText("Finish the proposal", { exact: true })).toBeVisible();
    expect(starts).toBe(1);
    state.sessions[0].focus_ends_at = "2020-01-01T00:00:00Z";
    await page.reload();
    await page.getByRole("button", { name: "Not done", exact: true }).click();
    await expect(page.getByTestId("stage1-start-community")).toHaveText("Start sprint 2");
    await expect(page.getByLabel("1 of 4 sprints complete")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("stage1-start-community")).toHaveText("Start sprint 2");
    expect(starts).toBe(1);
    await expect(page.locator("body")).toHaveJSProperty("scrollWidth", width);
  });
}

for (const width of [1280, 390]) {
  test(`Sober group link joins without a code and survives reload at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installLocalMemberFixture(page);
    const id = "group_space_sober-productivity-group";
    const space = { space_id: id, name: "Sober Founders", is_member: true, can_manage: false, link_join_enabled: true };
    let joined = false;
    let joins = 0;
    let weekReads = 0;
    await page.route("**/api/group-spaces**", async route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (pathname === "/api/group-spaces") {
        return fulfillJson(route, { spaces: joined ? [space] : [], can_setup: false });
      }
      if (pathname === `/api/group-spaces/${id}/join` && request.method() === "POST") {
        joins += 1;
        if (joins === 1) return fulfillJson(route, { detail: "Please try joining again." }, 503);
        joined = true;
        return fulfillJson(route, { ok: true, space_id: id });
      }
      if (pathname === `/api/group-spaces/${id}/week`) {
        weekReads += 1;
        if (!joined) return fulfillJson(route, { detail: "Join first" }, 403);
        return fulfillJson(route, {
          space, is_member: true, can_manage: false,
          week: { start: "2026-10-26", end: "2026-11-02", is_current: true },
          members: [], my_commitments: [],
        });
      }
      return fulfillJson(route, { detail: "Unavailable" }, 403);
    });
    await page.goto(`/group-spaces/${id}`);
    await expect(page.getByTestId("group-space-link-join")).toBeVisible();
    await expect(page.getByTestId("group-space-link-join")).toContainText("Join Sober Founders");
    await expect(page.getByTestId("group-space-link-join")).toContainText("free Pro access with no expiration");
    await expect(page.getByTestId("group-space-link-join")).toContainText("No member code needed.");
    await expect(page.getByTestId("group-space-link-join")).toContainText("Any existing paid subscription stays unchanged.");
    await expect(page.getByTestId("group-space-link-join")).toContainText("only the Commitments you choose to share");
    expect(joins).toBe(0);
    expect(weekReads).toBe(0);
    await page.getByTestId("button-join-by-link").click();
    await expect(page.getByRole("alert")).toContainText("Please try joining again");
    await expect(page.getByTestId("button-join-by-link")).toBeEnabled();
    await page.screenshot({ path: `test-results/sober-join-link-${width}.png` });
    await page.getByTestId("button-join-by-link").click();
    await expect(page.getByTestId("today-start-sprint")).toBeVisible();
    await expect(page.getByTestId("group-space-link-join")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("today-start-sprint")).toBeVisible();
    expect(joins).toBe(2);
    await page.goto("/group-spaces/group_space_rg-group");
    await expect(page.getByTestId("group-space-link-join")).toHaveCount(0);
    await expect(page.getByTestId("group-space-week-error")).toBeVisible();
  });
}

test("Sober group link preserves its destination when sign-in is required", async ({ page }) => {
  await installLocalMemberFixture(page, { startSignedOut: true });
  const destination = "/group-spaces/group_space_sober-productivity-group";
  await page.goto(destination);
  await expect(page).toHaveURL(/\/auth\?/);
  expect(new URL(page.url()).searchParams.get("redirect")).toBe(destination);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
});

test.describe("first-login walkthrough", () => {
  async function walkthroughFixture(page, role = "member") {
    let status = "new";
    const saves = [];
    await installLocalMemberFixture(page, { newMember: true });
    await page.route("**/api/walkthrough", async route => {
      if (route.request().method() === "PUT") {
        const body = route.request().postDataJSON();
        status = body.status;
        saves.push(status);
      }
      return fulfillJson(route, { version: 1, role, status, eligible: status === "new" });
    });
    return saves;
  }

  test("member can skip, reload and replay on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const saves = await walkthroughFixture(page);
    await page.goto("/app");
    await expect(page.getByTestId("member-start-walkthrough")).toBeVisible();
    await page.getByTestId("walkthrough-skip").click();
    await expect(page.getByTestId("member-start-walkthrough")).toHaveCount(0);
    await expect.poll(() => saves).toContain("skipped");
    await page.reload();
    await expect(page.getByTestId("header-help")).toBeVisible();
    await expect(page.getByTestId("member-start-walkthrough")).toHaveCount(0);
    await page.getByTestId("header-help").click();
    await page.getByTestId("help-replay-walkthrough").click();
    await expect(page.getByTestId("first-run-flow")).toBeVisible();
    await expect(page.getByTestId("first-run-task-input")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test("member follows the actual Start Sprint control", async ({ page }) => {
    await walkthroughFixture(page);
    await page.goto("/app");
    await expect(page.getByTestId("member-start-walkthrough")).toBeVisible();
    await page.getByTestId("walkthrough-find-start-sprint").click();
    await page.locator('[data-walkthrough-target="start-sprint"]').first().click();
    await expect(page.getByTestId("sprint-guide-task-input")).toBeVisible();
    await expect(page.getByTestId("sprint-guide-start")).toBeDisabled();
  });

  test("coach starts with the workspace instead of personal Commitments", async ({ page }) => {
    const saves = await walkthroughFixture(page, "coach");
    await page.goto("/app");
    await expect(page.getByTestId("coach-walkthrough-callout")).toBeVisible();
    await expect(page.getByTestId("member-start-walkthrough")).toHaveCount(0);
    await expect(page.getByTestId("coach-walkthrough-callout")).toContainText("Rooms");
    await page.getByTestId("walkthrough-skip").click();
    await expect.poll(() => saves).toContain("skipped");
    await expect(page.getByTestId("coach-walkthrough-callout")).toHaveCount(0);
  });
});

test.describe("RG Group direct entry", () => {
  const spaceId = "group_space_rg-group";
  const workspacePath = `/group-spaces/${spaceId}`;

  async function installRGSpace(page, { authorized = true } = {}) {
    const space = {
      space_id: spaceId, name: "The RG Group", timezone: "America/Chicago",
      is_member: true, can_manage: false,
    };
    await page.route("**/api/group-spaces**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/group-spaces") {
        return fulfillJson(route, { spaces: authorized ? [space] : [], can_setup: false });
      }
      if (!authorized) {
        return fulfillJson(route, { detail: "Active group membership is required" }, 403);
      }
      if (path === `/api/group-spaces/${spaceId}/week`) {
        return fulfillJson(route, {
          space, week: { start: "2026-10-26", end: "2026-11-01", timezone: "America/Chicago", is_current: true },
          is_member: true, can_manage: false, my_commitments: [],
          members: [{ user_id: MEMBER.user_id, name: MEMBER.name, is_self: true, commitments: [] }],
        });
      }
      return fulfillJson(route, { detail: "Not found" }, 404);
    });
  }

  for (const width of [1280, 390]) {
    test(`RG workday uses the real Today Sprint and Commitment flow at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const fixture = await installLocalMemberFixture(page, {
        savedCommitments: [
          { id: "rg-focus-action", title: "Call three listing prospects", completed: false, priority: "High" },
        ],
      });
      await installRGSpace(page);
      const sharingWrites = [];
      page.on("request", request => {
        if (new URL(request.url()).pathname.includes("/api/group-spaces/") &&
            ["PUT", "POST"].includes(request.method())) sharingWrites.push(request.url());
      });
      await page.goto("/rg-group");
      await expect(page.getByTestId("today-timer-countdown")).toContainText("75:00");
      await expect(page.getByTestId("today-join-room")).toBeVisible();
      await expect(page.getByTestId("today-commitment-rg-focus-action")).toContainText("Call three listing prospects");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath("rg-workday.png"), fullPage: true });

      await page.getByTestId("today-start-commitment-rg-focus-action").click();
      await expect(page.getByTestId("today-working-on")).toContainText("Call three listing prospects");
      const startRequest = page.waitForRequest(request => new URL(request.url()).pathname === "/api/sprint-days/start");
      await page.getByTestId("today-start-sprint").click();
      expect((await startRequest).postDataJSON()).toMatchObject({ commitment_id: "rg-focus-action", mode: "solo" });
      await expect(page.getByTestId("today-working-on")).toContainText("Call three listing prospects");
      await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
      await expect(page).toHaveURL(new RegExp(`${workspacePath}$`));
      await page.getByTestId("today-finish-sprint").click();
      await expect(page.getByRole("heading", { name: "Sprint saved", exact: true })).toBeVisible();
      expect(fixture.sprintLogs.size).toBe(1);
      expect(sharingWrites).toEqual([]);
      await page.getByRole("button", { name: "Close Sprint summary" }).click();
      await expect(page.getByTestId("daily-sprint-result")).toBeVisible();
      await page.getByTestId("daily-sprint-result-not-done").click();
      await expect(page.getByTestId("daily-sprint-result")).toHaveCount(0);
    });

    test(`RG Group link opens the member workspace and survives reload at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await installLocalMemberFixture(page);
      await installRGSpace(page);
      await page.goto("/rg-group");
      await expect(page).toHaveURL(new RegExp(`${workspacePath}$`));
      await expect(page.getByRole("heading", { name: "The RG Group", exact: true })).toBeVisible();
      await expect(page.getByTestId("group-workspace-progress-details")).not.toHaveAttribute("open", "");
      await page.getByTestId("workspace-progress-link").click();
      await expect(page.getByTestId("group-week-summary")).toBeVisible();
      await page.reload();
      await page.getByTestId("workspace-progress-link").click();
      await expect(page.getByTestId("group-week-summary")).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath("rg-direct-entry.png"), fullPage: true });
    });
  }

  test("RG Group link returns to its workspace after Google sign-in", async ({ page }) => {
    await installLocalMemberFixture(page, { startSignedOut: true });
    await installRGSpace(page);
    await page.goto("/rg-group");
    await expect(page).toHaveURL(new RegExp(`/auth\\?mode=login&redirect=${encodeURIComponent(workspacePath)}$`));
    await page.getByTestId("google-login-btn").click();
    await expect(page).toHaveURL(new RegExp(`${workspacePath}$`));
    await page.getByTestId("workspace-progress-link").click();
    await expect(page.getByTestId("group-week-summary")).toBeVisible();
  });

  test("RG Group link does not grant access to a nonmember", async ({ page }) => {
    await installLocalMemberFixture(page);
    await installRGSpace(page, { authorized: false });
    await page.goto("/rg-group");
    await expect(page).toHaveURL(new RegExp(`${workspacePath}$`));
    await expect(page.getByRole("alert")).toHaveText("This room is not available to your account.");
    await expect(page.getByTestId("group-week-summary")).toHaveCount(0);
  });
});

for (const groupWidth of [1280, 390]) {
  test(`Room access keeps weekly sharing separate and completion persists at ${groupWidth}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: groupWidth, height: 900 });
    const fixture = await installLocalMemberFixture(page, { savedCommitments: [
      { id: "group-action", title: "Confirm the buyer meeting", completed: false },
      { id: "private-action", title: "My private action", completed: false },
    ] });
    const spaces = [
      { space_id: "rg", name: "The RG Group", timezone: "America/Chicago", is_member: true, can_manage: false },
      { space_id: "sober", name: "Sober Founders", timezone: "America/Chicago", is_member: true, can_manage: false },
    ];
    const sharing = { rg: new Set(), sober: new Set() };
    await page.route("**/api/group-spaces**", async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      let result;
      if (path === "/api/group-spaces") {
        result = { spaces, can_setup: false };
      } else {
        const [, , , id, action, cid] = path.split("/");
        if (action === "commitments") {
          const body = request.postDataJSON();
          if (body.shared) sharing[id].add(cid);
          else sharing[id].delete(cid);
          result = { ok: true, shared: body.shared };
        } else if (action === "week") {
          const previous = new URL(request.url()).searchParams.get("week_start") === "2026-10-19";
          const sharedRows = previous ? [] : fixture.localCommitments.filter(c => sharing[id].has(c.id));
          result = {
            space: spaces.find(s => s.space_id === id),
            week: { start: previous ? "2026-10-19" : "2026-10-26",
              end: previous ? "2026-10-26" : "2026-11-02", timezone: "America/Chicago", is_current: !previous },
            is_member: true, can_manage: false,
            members: [{ user_id: "local-member", name: "Local Member", is_self: true, commitments: sharedRows },
              { user_id: "peer", name: "Group Member", is_self: false, commitments: [] }],
            my_commitments: fixture.localCommitments.map(c => ({ ...c, shared: sharing[id].has(c.id) })),
          };
        }
      }
      await route.fulfill({ status: result ? 200 : 404, contentType: "application/json",
        body: JSON.stringify(result || { detail: "Not found" }) });
    });
    await page.goto("/app");
    await page.getByTestId("settings-menu-btn").click();
    await page.getByRole("button", { name: "Your organization’s Rooms", exact: true }).click();
    await page.getByTestId("link-group-space-rg").click();
    await page.getByTestId("workspace-progress-link").click();
    const members = page.getByTestId("group-space-members");
    await expect(members).not.toContainText("My private action");
    await expect(page.getByTestId("group-total-shared")).toHaveText("0");
    await expect(page.getByTestId("group-total-complete")).toHaveText("0 of 0");
    await expect(page.getByTestId("group-total-participating")).toHaveText("0");
    await page.getByTestId("input-share-commitment-group-action").click();
    await expect(page.getByTestId("input-share-commitment-group-action")).toBeChecked();
    await expect(members.getByTestId("shared-commitment-group-action")).toBeVisible();
    await expect(page.getByTestId("group-total-shared")).toHaveText("1");
    await expect(page.getByTestId("group-total-complete")).toHaveText("0 of 1");
    await expect(page.getByTestId("group-total-participating")).toHaveText("1");
    await page.getByTestId("input-complete-commitment-group-action").click();
    await expect(page.getByTestId("input-complete-commitment-group-action")).toBeChecked();
    await expect(page.getByTestId("member-week-total-local-member")).toHaveText("1 of 1 complete");
    await expect(page.getByTestId("group-total-complete")).toHaveText("1 of 1");
    expect(fixture.localCommitments.find(c => c.id === "group-action").completed).toBe(true);
    await page.reload();
    await page.getByTestId("workspace-progress-link").click();
    await expect(page.getByTestId("input-complete-commitment-group-action")).toBeChecked();
    await expect(page.getByTestId("group-total-complete")).toHaveText("1 of 1");
    await page.screenshot({ path: testInfo.outputPath("group-shared-week.png"), fullPage: true });
    await page.getByTestId("button-previous-week").click();
    await expect(page.getByTestId("group-space-share-panel")).toHaveCount(0);
    await expect(page.getByTestId("shared-commitment-group-action")).toHaveCount(0);
    await expect(page.getByTestId("group-week-summary")).toContainText("Selected week");
    await expect(page.getByTestId("group-total-shared")).toHaveText("0");
    await page.getByTestId("button-current-week").click();
    await expect(page.getByTestId("shared-commitment-group-action")).toBeVisible();
    await page.getByTestId("workspace-all-spaces-link").click();
    await page.getByTestId("link-group-space-sober").click();
    await page.getByTestId("workspace-progress-link").click();
    await expect(page.getByTestId("group-space-members")).not.toContainText("Confirm the buyer meeting");
    await expect(page.getByTestId("group-total-shared")).toHaveText("0");
    await expect(page.getByTestId("group-total-participating")).toHaveText("0");
    await page.getByTestId("workspace-all-spaces-link").click();
    await page.getByTestId("link-group-space-rg").click();
    await page.getByTestId("workspace-progress-link").click();
    await page.getByTestId("button-unshare-commitment-group-action").click();
    await expect(page.getByTestId("shared-commitment-group-action")).toHaveCount(0);
    await expect(page.getByTestId("group-total-complete")).toHaveText("0 of 0");
    await expect(page.getByTestId("group-total-participating")).toHaveText("0");
    expect(fixture.localCommitments.find(c => c.id === "group-action").completed).toBe(true);
    await page.getByTestId("workspace-all-spaces-link").click();
    await page.getByTestId("link-back-today").click();
    await expect(page).toHaveURL(/\/app$/);
  });
}

const MEMBER = {
  user_id: "local-member",
  id: "local-member",
  name: "Local Member",
  first_name: "Local",
  email: "member@example.test",
  total_sprints_completed: 3,
  requires_checkout: false,
  is_coach: false,
  entitlements: { pro: true },
};

// Explicit server entitlements drive access, including stale personal trials.
const EXPIRED_MEMBER = {
  ...MEMBER,
  user_id: "local-expired-member",
  id: "local-expired-member",
  name: "Expired Member",
  first_name: "Expired",
  subscription_status: "expired",
  subscription_tier: "pro",
  trial_expires_at: "2020-01-01T00:00:00Z",
  timezone: "America/Chicago",
  requires_checkout: true,
  entitlements: { pro: false },
};

const MEMBER_PROFILE = {
  ...MEMBER,
  onboarding_completed: true,
  current_streak: 2,
  current_streak_days: 2,
  completion_rate: 80,
  total_commitments_completed: 6,
  first_name: "Local",
  last_name: "Member",
  profession: "Product builder",
  timezone: "UTC",
  team_id: null,
  do_not_disturb: true,
};

const NEW_MEMBER = {
  ...MEMBER,
  user_id: "local-new-member",
  id: "local-new-member",
  name: "New Member",
  first_name: "New",
  total_sprints_completed: 0,
};

const NEW_MEMBER_PROFILE = {
  ...MEMBER_PROFILE,
  ...NEW_MEMBER,
  onboarding_completed: false,
  current_streak: 0,
  current_streak_days: 0,
  completion_rate: 0,
  total_commitments_completed: 0,
};

const EMPTY_SCHEDULE = {
  date: "2026-08-26",
  rooms: [],
  slots: [],
  my_slots: [],
  open_slots: [],
};

const INVITABLE_LIVE_ROOM = {
  key: "local-focus",
  name: "Local Focus Room",
  description: "A deterministic local room fixture for invite routing.",
  mode: "freeform",
  theme: "focus",
  students_only: false,
  locked: false,
  occupancy: 0,
  instances: 1,
  capacity_per_room: 25,
  phase: "open",
  focus_ends_at: null,
  break_ends_at: null,
  occupants: [],
  scheduled: [],
};

async function fulfillJson(route, value, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(value),
  });
}

/**
 * This is deliberately a browser-local API fixture. It avoids MongoDB,
 * production accounts, and backend seed data while still exercising the
 * complete App -> auth check -> AppShell -> lazy page handoff.
 */
async function installLocalMemberFixture(
  page,
  {
    newMember = false,
    access = "paid",
    onedayMember = false,
    teamMember = false,
    liveRooms = [],
    livePeek = { rooms: [], total_live: 0 },
    darkMode = false,
    resetSession = true,
    profileDelayMs = 0,
    countdownAlreadyShown = true,
    seedCachedProfile = false,
    startSignedOut = false,
    recoverableCookie = false,
    savedCommitments = [],
    chosenToday = true,
    adminMember = false,
  } = {},
) {
  const accessFields = {
    paid: { subscription_tier: "pro", subscription_status: "active" },
    trial: {
      subscription_tier: "pro", subscription_status: "trialing",
      trial_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    },
    expired: EXPIRED_MEMBER,
    legacyFree: { ...EXPIRED_MEMBER, subscription_tier: "free", subscription_status: "active" },
    paidSeat: {
      subscription_tier: "team", subscription_status: "trialing", team_id: "local-team",
      trial_expires_at: "2020-01-01T00:00:00Z",
    },
    complimentary: {
      subscription_tier: "free", subscription_status: "expired", is_permanent_pro: true,
      trial_expires_at: "2020-01-01T00:00:00Z",
    },
  };
  if (!accessFields[access]) throw new Error(`Unknown access fixture: ${access}`);
  const user = {
    ...(newMember ? NEW_MEMBER : MEMBER),
    ...accessFields[access],
    ...(adminMember ? { is_admin: true } : {}),
    ...(onedayMember ? {
      subscription_tier: "free", subscription_status: "expired",
      trial_expires_at: "2020-01-01T00:00:00Z", oneday_cohort_member: true,
      requires_checkout: false, entitlements: { pro: true },
    } : {}),
  };
  const profile = newMember
    ? {
        ...NEW_MEMBER_PROFILE,
        ...user,
        ...(teamMember ? { team_id: "local-team" } : {}),
      }
    : { ...MEMBER_PROFILE, ...user };
  const localCommitments = savedCommitments.map((commitment) => ({ ...commitment }));
  const commitmentsByIdempotencyKey = new Map();
  let localDay = "2026-10-27";
  const dailyChoices = new Map(chosenToday ? [[localDay, 2]] : []);
  const sprintLogs = new Map();
  const dailySessions = new Map();

  await page.addInitScript(
    ({
      token,
      darkMode: useDarkMode,
      shouldResetSession,
      hasShownCountdown,
      cachedProfile,
      shouldStartSignedOut,
    }) => {
      if (
        shouldStartSignedOut
        && sessionStorage.getItem("ultradia-playwright-sign-in-started")
      ) return;
      if (shouldResetSession) sessionStorage.clear();
      if (shouldStartSignedOut) {
        sessionStorage.setItem("ultradia-playwright-sign-in-started", "true");
      }
      if (shouldStartSignedOut) {
        localStorage.removeItem("ultradia-token");
        localStorage.removeItem("ultradia-post-auth-redirect");
      } else {
        localStorage.setItem("ultradia-token", token);
      }
      localStorage.setItem("ultradia-dark-mode", String(useDarkMode));
      localStorage.removeItem("ultradia-first-run-launched");
      if (hasShownCountdown) {
        const now = new Date();
        localStorage.setItem(
          "ultradia-countdown-last-shown",
          `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`,
        );
      } else {
        localStorage.removeItem("ultradia-countdown-last-shown");
      }
      if (cachedProfile) {
        localStorage.setItem(
          `ultradia.swr.dashboard.${token.slice(-16)}`,
          JSON.stringify({
            v: 1,
            ts: Date.now(),
            data: { profile: cachedProfile },
          }),
        );
      }
    },
    {
      token: AUTH_TOKEN,
      darkMode,
      shouldResetSession: resetSession,
      hasShownCountdown: countdownAlreadyShown,
      cachedProfile: seedCachedProfile
        ? { ...profile, do_not_disturb: false }
        : null,
      shouldStartSignedOut: startSignedOut,
    },
  );

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;

    if (path === "/api/sprint-days/today") {
      return fulfillJson(route, { date: localDay, chosen: dailyChoices.has(localDay),
        count: dailyChoices.get(localDay) || 2, is_admin: false, next_room: null,
        sessions: [...dailySessions.values()], completed_count: [...dailySessions.values()].filter(s => s.result).length });
    }
    if (path === "/api/sprint-days/plan" && request.method() === "PUT") {
      const count = request.postDataJSON().count;
      dailyChoices.set(localDay, count);
      return fulfillJson(route, { date: localDay, chosen: true, count, completed_count: [...dailySessions.values()].filter(s => s.result).length });
    }
    if (path === "/api/sprint-days/start") {
      const body = request.postDataJSON();
      if (dailySessions.has(body.operation_id)) {
        return fulfillJson(route, { session: dailySessions.get(body.operation_id) });
      }
      let commitment = localCommitments.find(c => c.id === body.commitment_id);
      if (!commitment) {
        commitment = { id: `daily-commitment-${dailySessions.size + 1}`, title: body.intention,
          completed: false, priority: "Med" };
        localCommitments.push(commitment);
      }
      const start = new Date();
      const session = { id: `daily-session-${dailySessions.size + 1}`, user_id: user.user_id,
        commitment_id: commitment.id, intention: body.intention, mode: body.mode,
        ordinal: dailySessions.size + 1, scope: body.scope, status: "active", result: null,
        started_at: start.toISOString(), focus_duration_min: 75,
        focus_ends_at: new Date(start.getTime() + 75 * 60000).toISOString(),
        ends_at: new Date(start.getTime() + 90 * 60000).toISOString() };
      dailySessions.set(body.operation_id, session);
      dailyChoices.set(localDay, body.count);
      return fulfillJson(route, { session, room: null });
    }
    if (/\/api\/sprint-days\/[^/]+\/(?:solo-state|result)$/.test(path)) {
      const session = [...dailySessions.values()].find(s => path.includes(`/${s.id}/`));
      if (!session) return fulfillJson(route, { detail: "Sprint not found" }, 404);
      const body = request.postDataJSON();
      if (path.endsWith("/result")) {
        session.result = body.result;
        session.status = "finished";
        if (body.result === "done") {
          const commitment = localCommitments.find(item => item.id === session.commitment_id);
          if (commitment) commitment.completed = true;
        }
      }
      else if (body.phase !== "focus") session.focus_completed_at = new Date().toISOString();
      return fulfillJson(route, { session });
    }
    if (path === "/api/oauth/start/google" && startSignedOut) {
      return route.fulfill({
        status: 302,
        headers: {
          location: "/auth/callback#code=local-sign-in-code",
        },
      });
    }
    if (path === "/api/auth/handoff") {
      expect(request.method()).toBe("POST");
      expect(request.postDataJSON()).toEqual({ code: "local-sign-in-code" });
      return fulfillJson(route, { token: AUTH_TOKEN, auth_method: "google_oauth", is_new_user: newMember });
    }
    if (path === "/api/auth/me") {
      if (startSignedOut && request.headers().authorization !== `Bearer ${AUTH_TOKEN}`) {
        if (recoverableCookie) {
          return route.fulfill({ status: 200, contentType: "application/json",
            headers: { "X-Session-Recovery": "required", "Cache-Control": "no-store" },
            body: JSON.stringify(user) });
        }
        return fulfillJson(route, { detail: "Not authenticated" }, 401);
      }
      return fulfillJson(route, user);
    }
    if (path === "/api/profile/completion") {
      return fulfillJson(route, {
        complete: true,
        fields: {
          first_name: user.first_name,
          last_name: "Member",
          occupation: "Independent professional",
          timezone: "UTC",
        },
        google_prompt: { eligible: false, connected: false },
      });
    }
    if (path === "/api/profile/me") {
      if (profileDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, profileDelayMs));
      }
      return fulfillJson(route, profile);
    }
    if (path === "/api/commitments/allowance") {
      if (user.requires_checkout) {
        return fulfillJson(route, { detail: { code: "subscription_required" } }, 402);
      }
      const used = localCommitments.length;
      const reset = { resets_at: "2026-10-02T05:00:00Z", timezone: "America/Chicago" };
      return fulfillJson(route, user.entitlements?.pro
        ? { is_pro: true, limit: null, used, remaining: null, ...reset }
        : { is_pro: false, limit: 3, used, remaining: Math.max(0, 3 - used), ...reset });
    }
    if (path === "/api/billing/subscription") {
      return fulfillJson(route, onedayMember
        ? { has_subscription: false, has_pro_access: true, access_type: "oneday", tier: "pro", status: "active" }
        : { has_subscription: false, has_pro_access: !!user.entitlements?.pro,
            access_type: access === "trial" ? "trial" : access === "paidSeat" ? "team" : "permanent",
            tier: user.subscription_tier, status: user.subscription_status,
            trial_expires_at: user.trial_expires_at });
    }
    if (path === "/api/sprints/model") {
      return fulfillJson(route, require("../../src/config/sprintModel.json"));
    }
    if (path === "/api/sprints/daily-choice") {
      if (request.method() === "PUT") dailyChoices.set(localDay, request.postDataJSON().count);
      const previous = [...dailyChoices.keys()].filter(day => day < localDay).sort().pop();
      const count = dailyChoices.get(localDay) || dailyChoices.get(previous) || 2;
      return fulfillJson(route, { date: localDay, chosen: dailyChoices.has(localDay), count, focus_minutes_goal: count * 75 });
    }
    const itemId = path.startsWith("/api/commitments/") ? decodeURIComponent(path.slice("/api/commitments/".length)) : null;
    const itemIndex = localCommitments.findIndex(item => item.id === itemId);
    if (itemIndex >= 0 && request.method() === "PUT") {
      const values = request.postDataJSON();
      Object.assign(localCommitments[itemIndex], values);
      if (values.status === "completed") localCommitments[itemIndex].completed = true;
      return fulfillJson(route, localCommitments[itemIndex]);
    }
    if (itemIndex >= 0 && request.method() === "DELETE") {
      localCommitments.splice(itemIndex, 1);
      return fulfillJson(route, { success: true });
    }
    if (path === "/api/sprints" && request.method() === "POST") {
      return fulfillJson(route, { sprint: { sprint_id: `local-sprint-${sprintLogs.size + 1}` } }, 201);
    }
    if (path === "/api/sprints/active") return fulfillJson(route, { sprint: null });
    if (path === "/api/stats/execution-snapshot") {
      const goal = [...dailyChoices.values()].reduce((sum, n) => sum + n, 0);
      const done = localCommitments.filter(c => c.completed).length;
      return fulfillJson(route, { local_date: localDay, week_start: "2026-10-26",
        sprints_done: sprintLogs.size, sprints_chosen: goal, commitments_done: done,
        commitments_total: localCommitments.length, circle_members_working_today: 0,
        score: sprintLogs.size ? Math.round(50 * (Math.min(sprintLogs.size / (goal || 1), 1) + done / (localCommitments.length || 1))) : null });
    }
    if (path === "/api/stats/personal-results") {
      const period = new URL(request.url()).searchParams.get("period") || "week";
      return fulfillJson(route, { period, start_date: localDay, end_date: localDay,
        timezone: "America/Chicago", sprints_completed: sprintLogs.size,
        commitments_completed: localCommitments.filter(c => c.completed).length,
        focus_minutes: 0, weekly_goal: null, daily: [], history: [] });
    }
    if (path === "/api/commitments" && request.method() === "GET") {
      return fulfillJson(route, localCommitments);
    }
    if (path === "/api/commitments" && request.method() === "POST") {
      const payload = JSON.parse(request.postData() || "{}");
      const operationKey = payload.idempotency_key;
      if (operationKey && commitmentsByIdempotencyKey.has(operationKey)) {
        return fulfillJson(route, commitmentsByIdempotencyKey.get(operationKey));
      }
      if (user.requires_checkout) {
        return fulfillJson(route, {
          detail: { code: "subscription_required" },
        }, 402);
      }
      const saved = { ...payload, id: `local-commitment-${localCommitments.length + 1}` };
      localCommitments.push(saved);
      if (operationKey) commitmentsByIdempotencyKey.set(operationKey, saved);
      return fulfillJson(route, saved, 201);
    }
    if (path === "/api/circles") return fulfillJson(route, []);
    if (path === "/api/feed") return fulfillJson(route, { items: [] });
    if (path === "/api/community/benchmarks") return fulfillJson(route, {});
    if (path === "/api/user/preferences") return fulfillJson(route, {});
    if (path === "/api/onboarding/checklist") {
      return fulfillJson(route, { complete: true, items: [], done: 0, total: 0 });
    }
    if (path === "/api/stats/public") {
      return fulfillJson(route, {
        members: 0,
        sprints_completed: 0,
        focus_hours: 0,
      });
    }
    if (path === "/api/demo/status") return fulfillJson(route, { demo_mode: false });
    if (path === "/api/sprint-plans/config") return fulfillJson(route, { enabled: true });
    if (path === "/api/people/config") return fulfillJson(route, { enabled: true });
    if (path === "/api/experiences/config") return fulfillJson(route, { enabled: true });
    if (path === "/api/operating-plans/config") return fulfillJson(route, { enabled: true });
    if (path === "/api/live-rooms/peek") {
      return fulfillJson(route, livePeek);
    }
    if (path === "/api/live-rooms") return fulfillJson(route, { rooms: liveRooms });
    if (path === "/api/coaching/status") return fulfillJson(route, { status: "active" });
    if (path === "/api/sprints/quick-complete") {
      const body = request.postDataJSON();
      if (!body.completion_event_id || !Number.isFinite(body.duration_minutes)) {
        return fulfillJson(route, { detail: "A measured duration and completion identity are required." }, 422);
      }
      if (!sprintLogs.has(body.completion_event_id)) sprintLogs.set(body.completion_event_id, body);
      return fulfillJson(route, { log_id: body.completion_event_id, total_sprints_completed: (profile.total_sprints_completed || 0) + sprintLogs.size });
    }
    if (path === "/api/coworking/overview") {
      return fulfillJson(route, {
        live_rooms: [],
        today: [],
        recent: [],
      });
    }
    if (path === "/api/scheduled-rooms") return fulfillJson(route, { scheduled_rooms: [] });
    if (path === "/api/scheduled-rooms/history") return fulfillJson(route, { rooms: [] });
    if (path === "/api/cowork/schedule") return fulfillJson(route, EMPTY_SCHEDULE);
    if (path === "/api/people/contacts") return fulfillJson(route, { contacts: [] });
    if (path === "/api/experiences") return fulfillJson(route, { experiences: [] });
    if (path === "/api/reports") return fulfillJson(route, { reports: [] });
    if (path === "/api/coach/history") return fulfillJson(route, { history: [] });
    if (path === "/api/tasks/sync") return fulfillJson(route, { status: "disabled" });
    if (path === "/api/tasks/sync-settings") return fulfillJson(route, { enabled: false });
    if (path === "/api/presence/heartbeat") return fulfillJson(route, { ok: true });
    if (request.method() !== "GET") return fulfillJson(route, { ok: true });

    // Keep newly-added read-only authenticated requests local as well. A
    // missing fixture should never cause this suite to hit real project data.
    return fulfillJson(route, {});
  });
  return { dailyChoices, sprintLogs, localCommitments, setDay: day => { localDay = day; } };
}

async function expectHome(page, path, expectedPath = path) {
  await page.goto(path);
  await expect(page.getByTestId("focus-page")).toBeVisible();
  await expect(page.getByTestId("authenticated-home")).toHaveCount(0);
  await expect(page.getByTestId("upsprint-feature-guide")).toHaveCount(0);
  await expect(page.getByTestId("first-run-flow")).toHaveCount(0);
  await expect(page.getByTestId("header")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`${expectedPath.split("?")[0].replace("/", "\\/")}$`));
}

async function expectSharedSprintChooser(page) {
  await expect(page.getByTestId("sprint-guide-task-input")).toBeVisible();
  await page.getByTestId("sprint-guide-task-input").fill("Prepare the browser test brief");
  await expect(page.getByTestId("sprint-guide-alone")).toHaveText(/On my own/);
  await expect(page.getByTestId("sprint-guide-invite")).toHaveText(/Invite others/);
  await expect(page.getByTestId("sprint-guide-community")).toHaveText(/Join a Room/);
}

async function openTodayAddCommitment(page) {
  if (!(await page.getByTestId("add-commitment-btn").isVisible())) {
    await openMemberTab(page, "Commitments");
  }
  await page.getByTestId("add-commitment-btn").click();
}

test.describe("authenticated entry points", () => {
  test.beforeEach(async ({ page }) => {
    await installLocalMemberFixture(page);
  });

  test("all normal app entries land on the same Today workspace", async ({ page }) => {
    for (const path of ["/", "/home", "/login", "/app", "/auth"]) {
      await expectHome(page, path);
    }

    for (const path of ["/calendar", "/my-coach"]) {
      await expectHome(page, path, "/home");
    }
  });

  test("purpose-specific deep links open their destination without Home or a modal", async ({ page }) => {
    const destinations = [
      ["/focus", () => page.getByTestId("focus-page")],
      ["/coworking", () => page.getByTestId("coworking-page")],
      ["/schedule", () => page.getByTestId("cowork-calendar-page")],
      ["/profile", () => page.getByTestId("user-profile-page")],
      ["/people", () => page.getByRole("heading", { name: "People", exact: true })],
      ["/experiences", () => page.getByRole("heading", { name: "Experiences", exact: true })],
      ["/reports", () => page.getByTestId("meeting-reports-panel")],
    ];

    for (const [path, destination] of destinations) {
      await page.goto(path);
      await expect(destination()).toBeVisible();
      await expect(page.getByTestId("authenticated-home")).toHaveCount(0);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByTestId("header")).toBeVisible();
    }
  });

  test("the retired year countdown stays absent on Today and Progress", async ({ page }) => {
    await installLocalMemberFixture(page, {
      profileDelayMs: 750,
      countdownAlreadyShown: false,
      seedCachedProfile: true,
    });

    await page.goto("/focus");
    await expect(page.getByTestId("focus-page")).toBeVisible();

    // No daily countdown appears, including before preferences hydrate.
    await page.waitForTimeout(150);
    await expect(page.getByTestId("year-countdown-popup")).toHaveCount(0);

    // Hydrating preferences must not resurrect the retired popup.
    await expect(page.getByTestId("dnd-banner")).toBeVisible();
    await expect(page.getByTestId("year-countdown-popup")).toHaveCount(0);

    await page
      .getByTestId("main-nav")
      .getByText("Progress", { exact: true })
      .click();
    await expect(page.getByTestId("refresh-dashboard-btn")).toBeVisible();
    await expect(page.getByTestId("open-countdown-btn")).toHaveCount(0);
    await expect(page.getByTestId("year-countdown-popup")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("year-countdown-popup")).toHaveCount(0);
  });
});

test.describe("seven-day trial and retained member access", () => {
  test("expired trial requires a subscription and keeps account access available", async ({ page }) => {
    await installLocalMemberFixture(page, { access: "expired" });
    await page.goto("/focus");
    await expect(page).toHaveURL(/\/pick-plan$/);
    await expect(page.getByRole("heading", { name: "Your trial has ended." })).toBeVisible();
    await expect(page.getByTestId("plan-monthly")).toContainText("$29");
    await expect(page.getByTestId("plan-annual")).toContainText("$265");
    await expect(page.getByTestId("pick-plan-free-continue")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("pick-plan-page")).toBeVisible();
    await page.getByRole("link", { name: "Manage your account" }).click();
    await expect(page.getByTestId("user-profile-page")).toBeVisible();
    await expect(page).toHaveURL(/\/profile$/);
  });

  test("active trial can save more than three Commitments and keep solo Sprints running", async ({ page }) => {
    await installLocalMemberFixture(page, { access: "trial" });
    await page.goto("/focus");

    for (let index = 1; index <= 4; index += 1) {
      await openTodayAddCommitment(page);
      await expect(page.getByTestId("commitment-daily-allowance")).toContainText("Unlimited new Commitments");
      await page.getByTestId("commitment-title-input").fill(`Trial commitment ${index}`);
      await page.getByTestId("save-commitment-btn").click();
      await expect(page.getByTestId("add-commitment-modal")).toHaveCount(0);
    }

    await page.reload();
    // The stateful API fixture retains saved Commitments across reload.
    await page.getByTestId("main-nav").getByText("Today", { exact: true }).click();
    await page.getByTestId("stage1-choose-existing").click();
    await expect(page.getByTestId("stage1-commitment-select").locator("option")).toHaveCount(5);
    await page.getByTestId("stage1-commitment-select").selectOption({ label: "Trial commitment 1" });
    const saved = page.waitForRequest(request =>
      new URL(request.url()).pathname === "/api/sprint-days/start" && request.method() === "POST");
    await page.getByTestId("stage1-start-solo").click();
    expect((await saved).postDataJSON()).toMatchObject({
      mode: "solo", commitment_id: "local-commitment-1",
    });
    await expect(page.getByTestId("active-task-timer")).toBeVisible();
    await expect(page).not.toHaveURL(/\/pick-plan/);
    await page.getByTestId("main-nav").getByText("Progress", { exact: true }).click();
    await expect(page.getByTestId("refresh-dashboard-btn")).toBeVisible();
    await page.getByTestId("main-nav").getByText("Today", { exact: true }).click();
    await expect(page.getByTestId("active-task-timer")).toBeVisible();
    await expect(page).not.toHaveURL(/\/pick-plan/);
  });

  test("Pro fixture keeps Progress accessible", async ({ page }) => {
    await installLocalMemberFixture(page);
    await page.goto("/focus");
    await page.getByTestId("main-nav").getByText("Progress", { exact: true }).click();
    await expect(page.getByTestId("pro-feature-gate")).toHaveCount(0);
    await expect(page.getByTestId("refresh-dashboard-btn")).toBeVisible();
    await expect(page.getByTestId("header")).toBeVisible();
  });

  for (const access of ["paidSeat", "complimentary"]) {
    test(`${access} retains workspace access despite an expired personal trial`, async ({ page }) => {
      await installLocalMemberFixture(page, { access });
      await page.goto("/focus");
      await openTodayAddCommitment(page);
      await expect(page.getByTestId("commitment-daily-allowance")).toContainText("Unlimited new Commitments");
      await expect(page.getByTestId("commitment-allowance-upgrade")).toHaveCount(0);
      await page.getByTestId("add-commitment-modal").getByRole("button", { name: "Cancel" }).click();
      await page.getByTestId("main-nav").getByText("Progress", { exact: true }).click();
      await expect(page.getByTestId("refresh-dashboard-btn")).toBeVisible();
      await page.reload();
      await expect(page.getByTestId("focus-page")).toBeVisible();
      await page.getByTestId("main-nav").getByText("Progress", { exact: true }).click();
      await expect(page.getByTestId("refresh-dashboard-btn")).toBeVisible();
      await expect(page).not.toHaveURL(/\/pick-plan/);
    });
  }

  test("OneDay complimentary membership keeps Pro access without upgrade prompts", async ({ page }) => {
    await installLocalMemberFixture(page, { onedayMember: true });
    await page.goto("/focus");
    await openTodayAddCommitment(page);
    await expect(page.getByTestId("commitment-daily-allowance")).toContainText("Unlimited new Commitments");
    await expect(page.getByTestId("commitment-allowance-upgrade")).toHaveCount(0);
    await page.getByTestId("add-commitment-modal").getByRole("button", { name: "Cancel" }).click();
    await page.getByTestId("main-nav").getByText("Progress", { exact: true }).click();
    await expect(page.getByTestId("refresh-dashboard-btn")).toBeVisible();
    await expect(page.getByTestId("pro-feature-gate")).toHaveCount(0);
    await openMemberTab(page, "Profile");
    await expect(page.getByTestId("user-profile-page")).toContainText("Complimentary Pro");
    await page.getByTestId("settings-menu-btn").click();
    await page.getByTestId("mobile-more-billing").click();
    await expect(page.getByTestId("billing-pro-access")).toContainText("Complimentary Pro");
    await expect(page.getByTestId("billing-pro-access")).toContainText("included with OneDay");
    await expect(page.getByTestId("billing-pick-plan")).toHaveCount(0);
    await page.screenshot({ path: "/tmp/upsprint-oneday-billing.png" });
  });

  for (const access of ["expired", "legacyFree"]) {
    test(`${access} cannot bypass checkout through workspace entry routes`, async ({ page }) => {
      await installLocalMemberFixture(page, { access });
      for (const path of ["/app", "/focus", "/coworking", "/home"]) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/pick-plan$/);
        await expect(page.getByTestId("pick-plan-page")).toBeVisible();
        await expect(page.getByTestId("active-task-timer")).toHaveCount(0);
        await expect(page.getByTestId("add-commitment-modal")).toHaveCount(0);
      }
    });
  }

  test("expired member can sign out of plan selection", async ({ page }) => {
    await installLocalMemberFixture(page, { access: "expired" });
    await page.goto("/focus");
    await expect(page.getByTestId("pick-plan-page")).toBeVisible();
    await page.getByTestId("pick-plan-signout").click();
    expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBeNull();
    // Known product gap: the button clears storage, but not App's user state,
    // so the signed-in home redirects back to plan selection. Keep this strict
    // expected failure until the actual sign-out callback is wired up.
    test.fail(true, "Plan selection sign-out does not clear in-memory authentication.");
    await expect(page).toHaveURL("http://127.0.0.1:5000/");
  });
});

test.describe("shared Sprint chooser entry points", () => {
  test.beforeEach(async ({ page }) => {
    await installLocalMemberFixture(page);
  });

  test("the nav Start a Sprint action opens the shared chooser", async ({ page }) => {
    await page.goto("/commitments");
    await page.getByTestId("nav-start-sprint").click();
    await expectSharedSprintChooser(page);
  });

  test("the Sprint page action opens the shared chooser", async ({ page }) => {
    await page.goto("/coworking");
    await page.getByTestId("create-room-now-btn").first().click();
    await expectSharedSprintChooser(page);
  });

  test("the public rooms action carries its request into AppShell once", async ({ page }) => {
    await page.goto("/rooms");
    await page.getByTestId("create-room-now-btn-public").click();

    await expect(page).toHaveURL(/\/app$/);
    await expectSharedSprintChooser(page);
    await page.getByTestId("sprint-guide-alone").click();
    await page.getByTestId("sprint-guide-start").click();
    await expect(page.getByTestId("active-task-timer")).toBeVisible();
    // Assert consumption directly; finishing has its own persistence fixtures.
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem("ultradia-open-sprint-guide"))).toBeNull();
    await expect(page.getByTestId("sprint-guide-task-input")).toHaveCount(0);
  });

  test("an active Sprint returns to its timer instead of opening another chooser", async ({ page }) => {
    await page.goto("/home");
    await page.getByTestId("today-start-sprint").click();
    await expectSharedSprintChooser(page);
    await page.getByTestId("sprint-guide-alone").click();
    await page.getByTestId("sprint-guide-start").click();

    await expect(page.getByTestId("active-task-timer")).toBeVisible();
    await openMemberTab(page, "Rooms");
    await page.getByTestId("main-nav").getByText("Today", { exact: true }).click();

    await expect(page.getByTestId("focus-page")).toBeVisible();
    await expect(page.getByTestId("active-task-timer")).toBeVisible();
    await expect(page.getByTestId("active-task-timer")).toContainText("Prepare the browser test brief");
    await expect(page.getByTestId("sprint-guide-task-input")).toHaveCount(0);
  });
});

test.describe("saved advanced-feature links through sign-in", () => {
  test.beforeEach(async ({ page }) => {
    await installLocalMemberFixture(page, { startSignedOut: true });
  });

  for (const [path, destinationTestId] of [
    ["/coach", "coach-page"],
    ["/projects", "projects-page"],
    ["/plans", "plans-page"],
  ]) {
    test(`${path} returns to its exact destination after Google sign-in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(
        new RegExp(`/auth\\?mode=login&redirect=${encodeURIComponent(path)}$`),
      );

      await page.getByTestId("google-login-btn").click();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByTestId(destinationTestId)).toBeVisible();
      await expect(page.getByTestId("authenticated-home")).toHaveCount(0);
      await expect(page.getByTestId("header")).toBeVisible();
    });
  }
});

test.describe("Mist + Coral member visual system", () => {
  test("login uses mist surfaces and coral actions without the retired amber treatment", async ({ page }) => {
    await page.route("**/api/auth/me", (route) =>
      fulfillJson(route, { detail: "Not authenticated" }, 401)
    );

    await page.goto("/auth?mode=login");
    const authSurface = page.locator(".theme-app-warm").first();
    const googleButton = page.getByTestId("google-login-btn");

    await expect(authSurface).toBeVisible();
    await expect(page.getByTestId("auth-logo-home")).toHaveAttribute(
      "src",
      "/upsprint-logo-red-dots.svg",
    );
    await expect(googleButton).toBeVisible();

    const palette = await authSurface.evaluate((node) => {
      const styles = getComputedStyle(node);
      return {
        background: styles.backgroundColor,
        action: styles.getPropertyValue("--app-action").trim(),
        googleBorder: getComputedStyle(document.querySelector('[data-testid="google-login-btn"]')).borderColor,
      };
    });

    expect(palette).toEqual({
      background: "rgb(255, 255, 255)",
      action: "#AE4F56",
      googleBorder: "rgb(174, 79, 86)",
    });
    await expect(page.locator('[class*="#C8862C"], [class*="#B57522"], [src*="gold-bloom"]')).toHaveCount(0);
  });

  test("representative authenticated pages share the light member theme", async ({ page }) => {
    await installLocalMemberFixture(page);
    await page.goto("/focus");

    const memberSurface = page.locator(".theme-app-warm").first();
    await expect(memberSurface).toBeVisible();
    await expect(page.getByTestId("focus-page")).toBeVisible();
    await expect(page.getByTestId("header")).toBeVisible();

    const palette = await memberSurface.evaluate((node) => {
      const styles = getComputedStyle(node);
      return {
        background: styles.backgroundColor,
        action: styles.getPropertyValue("--app-action").trim(),
        font: styles.fontFamily,
      };
    });

    expect(palette.background).toBe("rgb(255, 255, 255)");
    expect(palette.action).toBe("#AE4F56");
    expect(palette.font).toContain("Inter");
    await expect(page.getByTestId("header")).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(page.locator('[src*="bloom-logo"], [class*="gold-bloom"]')).toHaveCount(0);
    await expect(page.locator('[class*="bg-amber-"], [class*="text-amber-"]')).toHaveCount(0);

    const recoveryBackground = await page.evaluate(() => {
      const probe = document.createElement("div");
      probe.className = "bg-status-recovery/15";
      document.body.appendChild(probe);
      const background = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return background;
    });
    expect(recoveryBackground).toBe("rgba(62, 154, 100, 0.15)");

    await page.goto("/rooms");
    const roomsShell = page.getByTestId("rooms-page-shell");
    await expect(roomsShell).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(roomsShell).toHaveCSS("font-family", /Inter/);
    await expect(page.getByRole("heading", { name: /Drop into a room/i })).toHaveCSS(
      "color",
      "rgb(11, 11, 18)",
    );
    await expect(page.getByTestId("rooms-filter-cold_calling")).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(page.getByTestId("rooms-filter-cold_calling")).toHaveCSS(
      "border-color",
      "rgb(228, 228, 235)",
    );
    const scheduledRooms = page.getByTestId("scheduled-rooms-section");
    await expect(scheduledRooms).toBeVisible();
    const emptyRoomSurface = scheduledRooms
      .getByText("No scheduled rooms yet.")
      .locator("..");
    await expect(emptyRoomSurface).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(emptyRoomSurface).toHaveCSS(
      "border-color",
      "rgb(228, 228, 235)",
    );
  });

  test("Today keeps its primary Room action on the coral action token", async ({ page }) => {
    await installLocalMemberFixture(page);
    await page.goto("/home");
    await expect(page.getByTestId("focus-page")).toBeVisible();
    await expect(page.getByTestId("today-join-room")).toHaveCSS("background-color", "rgb(174, 79, 86)");
    await expect(page.getByTestId("today-start-sprint")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(page.locator('[src*="bloom-logo"], [class*="gold-bloom"]')).toHaveCount(0);
  });

  test("dark mode keeps its established blue action palette", async ({ page }) => {
    await installLocalMemberFixture(page, { darkMode: true });
    await page.goto("/focus");

    const darkSurface = page.locator(".theme-app-dark").first();
    await expect(darkSurface).toBeVisible();
    await expect(page.getByTestId("focus-page")).toBeVisible();

    const palette = await darkSurface.evaluate((node) => {
      const styles = getComputedStyle(node);
      return {
        background: styles.backgroundColor,
        action: styles.getPropertyValue("--app-action").trim(),
        gold: styles.getPropertyValue("--gold").trim(),
      };
    });

    expect(palette).toEqual({
      background: "rgb(32, 33, 36)",
      action: "#1A73E8",
      gold: "#1A73E8",
    });
    await expect(page.getByTestId("header")).not.toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
  });

  test("entering a room keeps the LiveKit stage host-branded dark", async ({ page }) => {
    const now = Date.now();
    // Keep this visual fixture in its connecting state instead of racing an
    // unreachable fake server. It is not a real media/signalling test.
    await page.routeWebSocket(/127\.0\.0\.1:3000/, () => {});
    await page.route("http://127.0.0.1:3000/**", (route) =>
      route.fulfill({ status: 200, body: "{}", contentType: "application/json" })
    );
    await page.route("**/api/auth/me", (route) =>
      fulfillJson(route, { detail: "Not authenticated" }, 401)
    );
    await page.route("**/api/scheduled-rooms/public/room-visual**", (route) =>
      fulfillJson(route, {
        _id: "room-visual",
        name: "Visual regression room",
        owner_first_name: "Alex",
        participant_count: 0,
        is_open: true,
        timed: false,
      })
    );
    await page.route("**/api/scheduled-rooms/join", (route) =>
      fulfillJson(route, {
        token: "fake-livekit-token",
        server_url: "ws://127.0.0.1:3000",
        display_name: "Visual Guest",
        is_guest: true,
        timed: false,
        session_start: new Date(now).toISOString(),
        session_end: new Date(now + 90 * 60 * 1000).toISOString(),
        room_meta: { name: "Visual regression room" },
      })
    );

    await page.goto("/join/room-visual");
    await page.getByTestId("room-join-guest-name").fill("Visual Guest");
    await page.getByTestId("room-join-guest-email").fill("visual@example.com");
    await page.getByTestId("room-join-guest-btn").click();

    const roomStyle = await page.getByTestId("room-join-livekit").evaluate((node) => ({
      background: getComputedStyle(node).backgroundColor,
      className: node.className,
      roomBackground: getComputedStyle(node).getPropertyValue("--room-bg").trim(),
    }));
    expect(roomStyle.className).toContain("sprint-room-theme");
    expect(roomStyle.roomBackground).toMatch(/^#[0-9a-f]{6}$/i);
    expect(roomStyle.background).not.toBe("rgb(255, 255, 255)");
    expect(roomStyle.className).not.toContain("theme-app-warm");
    const toolbar = page.getByTestId("sprint-room-control-bar");
    await expect(toolbar).toBeVisible();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 850 });
      for (const action of ["mic", "camera", "screenshare", "people", "chat", "settings", "leave"]) {
        await expect(toolbar.getByTestId(`sprint-room-${action}-btn`)).toBeVisible();
      }
      const bounds = await toolbar.boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(850);
      await toolbar.getByTestId("sprint-room-settings-btn").click();
      const settings = page.getByTestId("sprint-room-settings-popover");
      await expect(settings).toBeVisible();
      const settingsBounds = await settings.boundingBox();
      expect(settingsBounds.x).toBeGreaterThanOrEqual(0);
      expect(settingsBounds.x + settingsBounds.width).toBeLessThanOrEqual(width + 1);
      // Keep clear of the room tip's accessible close target in the corner.
      await page.mouse.click(1, 425);
      await expect(settings).toHaveCount(0);
      await page.screenshot({ path: `/tmp/upsprint-room-toolbar-${width}.png` });
    }
  });
});

test("student pricing is retired from plan selection and old verification links", async ({ page }) => {
  await installLocalMemberFixture(page);
  await page.goto("/pick-plan?tier=student");
  await expect(page.getByTestId("pick-plan-page")).toBeVisible();
  await expect(page.getByTestId("student-discount-toggle")).toHaveCount(0);
  await expect(page.getByTestId("plan-monthly")).toContainText("$29");
  await expect(page.getByTestId("plan-annual")).toContainText("$265");
  await page.goto("/verify-student");
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.getByTestId("pricing-student-section")).toHaveCount(0);
});

test("Today stays focused while Commitments remain available on desktop and mobile", async ({ page }) => {
  await installLocalMemberFixture(page);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/focus");
  await expect(page.getByTestId("focus-page")).toBeVisible();
  await expect(page.getByTestId("main-nav")).toBeVisible();
  await expect(page.getByTestId("main-nav").getByText("Today", { exact: true })).toBeVisible();
  await expect(page.getByTestId("main-nav").getByText("Ledger", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("focus-top-actions")).toHaveCount(0);
  await openMemberTab(page, "Commitments");
  await expect(page.getByTestId("commitments-page")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Commitments", exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("mobile-more-btn").click();
  await expect(page.getByTestId("mobile-nav")).toBeVisible();
  await expect(page.getByTestId("mobile-nav")).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await expect(page.getByTestId("mobile-more-sheet")).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  await expect(page.getByTestId("mobile-nav").getByText("Ledger", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("mobile-more-projects")).toBeVisible();
  await page.getByRole("button", { name: "Close menu", exact: true }).click({ position: { x: 2, y: 2 } });
  await page.getByTestId("mobile-nav-today").click();
  await expect(page.getByTestId("focus-page")).toBeVisible();
  await expect(page.getByTestId("focus-top-actions")).toHaveCount(0);
  await expect(page.getByTestId("today-start-sprint")).toBeVisible();
});

test("a new member can start and save a fixed-length first Sprint from Today", async ({ page }) => {
  await installLocalMemberFixture(page, { newMember: true, resetSession: false });
  await page.goto("/home");

  await expect(page.getByTestId("focus-page")).toBeVisible();
  await page.getByTestId("today-start-sprint").click();
  await expect(page.getByTestId("sprint-guide-task-input")).toBeVisible();
  await expect(page.getByTestId("first-run-flow")).toHaveCount(0);

  await page.getByTestId("sprint-guide-task-input").fill("Prepare the member welcome note");
  await page.getByTestId("sprint-length-options").locator("summary").click();
  await expect(page.getByTestId("sprint-guide-duration-75")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("sprint-guide-duration-20")).toHaveCount(0);
  await expect(page.getByTestId("sprint-guide-start")).toBeEnabled();
  await expect(page.getByTestId("sprint-guide-alone")).toHaveText(/On my own/);
  await expect(page.getByTestId("sprint-guide-invite")).toHaveText(/Invite others/);
  await expect(page.getByTestId("sprint-guide-community")).toHaveText(/Join a Room/);
  await page.getByTestId("sprint-guide-alone").click();
  await page.getByTestId("sprint-guide-start").click();

  await expect(page.getByTestId("first-run-flow")).toHaveCount(0);
  await expect(page.getByTestId("focus-page")).toBeVisible();
  await expect(page.getByTestId("active-task-timer")).toBeVisible();
  await expect(page.getByTestId("active-task-timer")).toContainText("Prepare the member welcome note");
  await expect(page.getByTestId("authenticated-home")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Completion must clear the timer only after the Sprint has been saved.
  // The separate Stage 2 signup test covers Done and the Circle invitation.
  await page.getByTestId("finish-sprint-btn").click();
  await expect(page.getByTestId("active-task-timer")).toHaveCount(0);

  // Refresh must not resurrect a saved timer or the retired onboarding flow.
  await page.reload();
  await expect(page.getByTestId("first-run-flow")).toHaveCount(0);
  await expect(page.getByTestId("focus-page")).toBeVisible();
});

test("a live room offer appears only for present people and joins the offered room", async ({ page }) => {
  await installLocalMemberFixture(page, {
    newMember: true,
    liveRooms: [INVITABLE_LIVE_ROOM],
    livePeek: {
      total_live: 1,
      rooms: [{ key: INVITABLE_LIVE_ROOM.key, occupancy: 1 }],
    },
  });
  await page.goto("/home");
  await page.getByTestId("today-start-sprint").click();
  await page.getByTestId("sprint-guide-task-input").fill("Join the focused room");
  await expect(page.getByTestId("sprint-guide-community")).toBeVisible();
  await expect(page.getByTestId("sprint-guide-alone")).toBeVisible();
  await page.getByTestId("sprint-guide-community").click();
  await page.getByTestId("sprint-guide-start").click();
  await expect(page).toHaveURL(/\/coworking$/);
  await expect(page.getByTestId("sprint-room-modal")).toBeVisible();
  await expect(page.getByText(`Drop into ${INVITABLE_LIVE_ROOM.name}`, { exact: true })).toBeVisible();
});

test("a zero-sprint team member skips the solo first-run flow for the shared chooser", async ({ page }) => {
  await installLocalMemberFixture(page, { newMember: true, teamMember: true });
  await page.goto("/home");

  await expect(page.getByTestId("focus-page")).toBeVisible();
  await expect(page.getByTestId("first-run-flow")).toHaveCount(0);
  await page.getByTestId("today-start-sprint").click();
  await expect(page.getByTestId("first-run-flow")).toHaveCount(0);
  await expectSharedSprintChooser(page);
});

test("a live-room invite opens its matching room chooser and clears the invite query", async ({ page }) => {
  await installLocalMemberFixture(page, { liveRooms: [INVITABLE_LIVE_ROOM] });

  await page.goto(`/coworking?room=${INVITABLE_LIVE_ROOM.key}`);

  await expect(page.getByTestId("sprint-room-modal")).toBeVisible();
  await expect(page.getByText(`Drop into ${INVITABLE_LIVE_ROOM.name}`, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/coworking$/);
  await expect(page.getByTestId("authenticated-home")).toHaveCount(0);
});

test("a sprint invite opens its requested sprint chooser and clears the invite query", async ({ page }) => {
  await installLocalMemberFixture(page);

  await page.goto("/coworking?sprint=1");

  await expect(page.getByTestId("sprint-room-modal")).toBeVisible();
  await expect(page.getByText("Joining Sprint 1", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/coworking$/);
  await expect(page.getByTestId("authenticated-home")).toHaveCount(0);
});

for (const width of [1280, 390]) {
test(`everyday navigation and remembered preferences stay explicit at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  await installLocalMemberFixture(page);
  await page.goto("/app");
  const navigation = page.getByTestId(width < 1024 ? "mobile-nav" : "main-nav");
  for (const label of ["Today", "Rooms", "Circle", "Progress"]) {
    await expect(navigation.getByRole("button", { name: label, exact: true })).toBeVisible();
  }
  await navigation.getByRole("button", { name: "Rooms", exact: true }).click();
  await expect(page.getByTestId("coworking-page")).toBeVisible();
  await navigation.getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByTestId("today-start-sprint")).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem("upsprint-sprint-preferences:local-member", JSON.stringify({ duration: 45, workMode: "community" }));
  });
  const automaticJoins = [];
  page.on("request", request => {
    if (request.method() === "POST" && /\/(join|token|create)(\/|$)/.test(new URL(request.url()).pathname)) {
      automaticJoins.push(request.url());
    }
  });
  await page.getByTestId("today-start-sprint").click();
  await expect(page.getByText("What will you work on?", { exact: true })).toBeVisible();
  await expect(page.getByTestId("sprint-guide-alone")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("sprint-length-options").locator("summary").click();
  await expect(page.getByTestId("sprint-guide-duration-75")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("sprint-guide-duration-45")).toHaveCount(0);
  await expect(page.getByTestId("active-task-timer")).toHaveCount(0);
  await expect(page.getByTestId("sprint-guide-start")).toBeDisabled();
  expect(automaticJoins).toHaveLength(0);
  await page.getByRole("button", { name: "Back to Today", exact: true }).click();
  await page.reload();
  await expect(page.getByTestId("today-start-sprint")).toBeVisible();
  await expect(page.getByTestId("active-task-timer")).toHaveCount(0);
});
}

for (const width of [1280, 390]) {
test(`Stage 2 publish: minimalist Today keeps one clear next action at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  const starts = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/sprint-days/start") {
      starts.push(request.postDataJSON());
    }
  });
  await installLocalMemberFixture(page, {
    savedCommitments: Array.from({ length: 7 }, (_, index) => ({
      id: `minimal-work-${index}`,
      title: index === 0 ? "Call five buyers" : `Prepare proposal ${index}`,
      completed: false,
      priority: index === 0 ? "High" : "Med",
    })),
  });
  await page.goto("/app");
  await expect(page.getByTestId("today-timer-countdown")).toBeVisible();
  await expect(page.getByTestId("today-start-sprint")).toBeEnabled();
  await expect(page.getByTestId("today-open-commitments").locator("li")).toHaveCount(7);
  await expect(page.getByTestId("daily-entry-popup")).toHaveCount(0);
  await expect(page.getByTestId("daily-plan-popup")).toHaveCount(0);
  await page.getByTestId("today-start-commitment-minimal-work-0").click();
  await expect(page.getByTestId("today-working-on")).toContainText("Call five buyers");
  expect(starts).toHaveLength(0);
  await page.screenshot({ path: `test-results/minimal-today-ready-${width}.png`, fullPage: true });
  const startRequest = page.waitForRequest(request => new URL(request.url()).pathname === "/api/sprint-days/start");
  await page.getByTestId("today-start-sprint").click();
  expect((await startRequest).postDataJSON()).toMatchObject({ commitment_id: "minimal-work-0", mode: "solo" });
  await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
  await expect(page.getByTestId("today-working-on")).toContainText("Call five buyers");
  await expect(page.getByTestId("active-sprint-room-actions")).toHaveCount(0);
  await expect(page.getByTestId("today-join-room")).toBeVisible();
  expect(starts).toHaveLength(1);
  await page.reload();
  await expect(page.getByTestId("today-timer-status")).toHaveText("Focusing");
  await expect(page.getByTestId("today-working-on")).toContainText("Call five buyers");
  expect(starts).toHaveLength(1);
});

test(`Today Room entry and visible Commitments work at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await installLocalMemberFixture(page, {
    savedCommitments: [
      { id: "today-work", title: "Call five buyers", completed: false, due: "Today", priority: "high" },
      { id: "older-work", title: "Send the proposal", completed: false, due: "2026-01-01" },
      { id: "finished-work", title: "Already sent", completed: true },
    ],
  });
  await page.goto("/app");
  for (const id of ["today-timer-countdown", "today-start-sprint"]) {
    const bounds = await page.getByTestId(id).boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  }
  const list = page.getByTestId("today-open-commitments");
  await expect(list).toBeVisible();
  await expect(list.locator("li").first()).toContainText("Send the proposal");
  await expect(page.getByTestId("today-commitment-older-work")).toBeVisible();
  await expect(page.getByTestId("today-commitment-finished-work")).toBeVisible();
  await expect(page.getByTestId("today-join-room")).toBeVisible();
  await expect(page.getByTestId("today-timer-status")).toHaveText("Ready");
  await page.getByTestId("today-start-commitment-older-work").click();
  await expect(page.getByTestId("today-working-on")).toContainText("Send the proposal");
  await expect(page.getByTestId("today-start-sprint")).toBeEnabled();
  let failSave = true;
  await page.route("**/api/commitments/older-work", async route => {
    if (route.request().method() === "PUT" && failSave) {
      failSave = false;
      return fulfillJson(route, { detail: "Try again" }, 503);
    }
    return route.fallback();
  });
  await page.getByTestId("today-complete-commitment-older-work").click();
  await expect(page.getByTestId("today-commitment-older-work").getByRole("alert")).toBeVisible();
  await expect(page.getByTestId("today-complete-commitment-older-work")).not.toBeChecked();
  await page.getByTestId("today-complete-commitment-older-work").click();
  await expect(page.getByTestId("today-complete-commitment-older-work")).toBeChecked();
  await page.reload();
  await expect(page.getByTestId("today-complete-commitment-older-work")).toBeChecked();
  await expect(page.getByTestId("today-commitment-today-work")).toBeVisible();
  await expect(page.getByTestId("today-commitment-finished-work")).toBeVisible();
  await page.screenshot({ path: `test-results/today-room-commitments-${width}.png` });
  await page.getByTestId("today-detailed-add").click();
  await expect(page.getByTestId("add-commitment-modal")).toBeVisible();
});
}

test("Today keeps the active Sprint primary while Commitments remain actionable", async ({ page }) => {
  await installLocalMemberFixture(page, { savedCommitments: [
    { id: "active-work", title: "Call five buyers", completed: false },
    { id: "next-work", title: "Prepare tomorrow", completed: false },
  ] });
  await page.goto("/app");
  await page.getByTestId("today-start-commitment-active-work").click();
  await page.getByTestId("sprint-guide-alone").click();
  await page.getByTestId("sprint-guide-start").click();
  await expect(page.getByTestId("active-task-timer")).toBeVisible();
  await expect(page.getByTestId("today-sprint-hero")).toHaveCount(0);
  await expect(page.getByTestId("active-join-room")).toBeVisible();
  await expect(page.getByTestId("today-start-commitment-next-work")).toBeDisabled();
  await page.getByTestId("today-complete-commitment-active-work").click();
  await expect(page.getByTestId("today-commitment-active-work")).toHaveCount(0);
  await expect(page.getByTestId("active-task-timer")).toBeVisible();
});

test("Today open list loads more without hiding older Commitments", async ({ page }) => {
  await installLocalMemberFixture(page, { savedCommitments: Array.from({ length: 21 }, (_, i) => ({
    id: `open-${i}`, title: `Follow up ${i}`, completed: false,
  })) });
  await page.goto("/app");
  const rows = page.getByTestId("today-open-commitments").locator("li");
  await expect(rows).toHaveCount(20);
  await page.getByTestId("today-load-more-commitments").click();
  await expect(rows).toHaveCount(21);
});

test("Today explains the existing loop without a feature tour on desktop and mobile", async ({ page }) => {
  await installLocalMemberFixture(page, { newMember: true });
  for (const viewport of [{ width: 1280, height: 850 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/app");
    await expect(page.getByTestId("focus-page")).toBeVisible();
    await expect(page.getByTestId("today-purpose")).toHaveText("Pick one Commitment for today. Work on it with others or on your own.");
    await expect(page.getByTestId("create-room-now-fab")).not.toBeVisible();
    await expect(page.getByTestId("upsprint-feature-guide")).toHaveCount(0);
    await expect(page.getByTestId("authenticated-home")).toHaveCount(0);
    await expect(page.getByTestId("today-start-sprint")).toBeVisible();
    const action = await page.getByTestId("today-start-sprint").boundingBox();
    expect(action.y + action.height).toBeLessThan(viewport.height);
    await expect(page.getByTestId("sprint-options")).toHaveCount(0);
    await expect(page.getByTestId("focus-top-actions-wrap")).toHaveCount(0);
    await expect(page.getByTestId("focus-schedule-options")).toHaveCount(0);
    await expect(page.getByTestId("coach-suggest-btn")).not.toBeVisible();
    await expect(page.getByTestId("today-how-it-works")).toHaveCount(0);
    await expect(page.getByTestId("focus-create-or-join-room-btn")).toHaveCount(0);
    await page.screenshot({ path: `/tmp/upsprint-today-${viewport.width}.png` });
  }
});

test("optional Commitment details remain saved when the simplified form is collapsed", async ({ page }) => {
  await installLocalMemberFixture(page);
  await page.goto("/app");
  await openTodayAddCommitment(page);
  const modal = page.getByTestId("add-commitment-modal");
  await expect(modal.getByLabel("What action will you take?")).toBeVisible();
  await expect(modal.locator("textarea")).not.toBeVisible();
  await modal.getByLabel("What action will you take?").fill("Follow up with five buyers");
  await modal.locator("summary").filter({ hasText: "More options" }).click();
  await modal.locator("textarea").fill("Buyers waiting for an appointment");
  await modal.locator("summary").filter({ hasText: "More options" }).click();
  await expect(modal.locator("textarea")).not.toBeVisible();
  const saved = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/commitments" && request.method() === "POST");
  await page.getByTestId("save-commitment-btn").click();
  expect((await saved).postDataJSON()).toMatchObject({
    title: "Follow up with five buyers",
    description: "Buyers waiting for an appointment",
  });
  await expect(modal).toHaveCount(0);
  await page.getByTestId("main-nav").getByText("Today", { exact: true }).click();
  await expect(page.getByTestId("today-saved-commitment")).toContainText("Follow up with five buyers");
  await page.getByTestId("today-start-sprint").click();
  await page.getByRole("radio", { name: "Follow up with five buyers", exact: true }).check();
  await expect(page.getByTestId("sprint-guide-task-input")).toHaveCount(0);
  await expect(page.getByTestId("sprint-selected-commitment")).toContainText("Follow up with five buyers");
  await expect(page.getByTestId("sprint-launch-guide")).not.toContainText("your first Commitment");
});

for (const width of [1280, 390]) {
test(`What's next suggests a Commitment without replacing Sprint-first entry at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  await installLocalMemberFixture(page, {
    savedCommitments: [
      { id: "suggested-commitment", title: "Follow up with five buyers", completed: false, priority: "High" },
    ],
  });
  await page.goto("/app");
  await expect(page.getByTestId("today-start-sprint")).toBeVisible();
  await expect(page.getByTestId("whats-next-button")).toBeVisible();
  await page.screenshot({ path: `/tmp/upsprint-whats-next-${width}.png` });
  await page.getByTestId("whats-next-button").click();
  await expect(page.getByTestId("sprint-selected-commitment")).toContainText("Follow up with five buyers");
  await expect(page.getByTestId("sprint-guide-task-input")).toHaveCount(0);
  await expect(page.getByTestId("sprint-commitment-picker").getByRole("radio")).toBeChecked();
  await page.getByRole("button", { name: "Back to Today", exact: true }).click();
  await page.getByTestId("today-start-sprint").click();
  await expect(page.getByTestId("sprint-guide-task-input")).toHaveCount(0);
  // Setup suggests the first open Commitment, but still requires Start.
  await expect(page.getByTestId("sprint-commitment-picker").getByRole("radio")).toBeChecked();
  await expect(page.getByTestId("active-task-timer")).toHaveCount(0);
});

test(`Sprint-first entry picks a saved Commitment, records it, and repeats at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  const fixture = await installLocalMemberFixture(page, {
    savedCommitments: [
      { id: "saved-first", title: "Call the lender", completed: false, priority: "High" },
      { id: "saved-second", title: "Call the lender", completed: false, priority: "High" },
      { id: "saved-done", title: "Finished follow-up", completed: true },
    ],
  });
  const commitmentCreates = [];
  const statusUpdates = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/commitments" && request.method() === "POST") {
      commitmentCreates.push(request.postDataJSON());
    }
    if (new URL(request.url()).pathname === "/api/commitments/saved-second" && request.method() === "PUT") {
      statusUpdates.push(request.postDataJSON());
    }
  });
  await page.goto("/app");
  await page.getByTestId("today-start-sprint").click();
  await expect(page.getByTestId("sprint-guide-task-input")).toHaveCount(0);
  await expect(page.getByTestId("create-room-now-fab")).not.toBeVisible();
  await expect(page.getByTestId("sprint-commitment-picker").getByRole("radio")).toHaveCount(2);
  await page.getByTestId("sprint-commitment-picker").getByRole("radio").nth(1).check();
  await page.getByTestId("sprint-length-options").locator("summary").click();
  await expect(page.getByTestId("sprint-guide-duration-20")).toHaveCount(0);
  await page.getByTestId("sprint-guide-duration-75").click();
  await page.screenshot({ path: `/tmp/upsprint-sprint-setup-${width}.png` });
  await expect(page.getByRole("group", { name: "How would you like to work?" })).toBeVisible();
  await expect(page.getByTestId("sprint-guide-invite")).toContainText("Invite others");
  await expect(page.getByTestId("sprint-guide-community")).toContainText("Join a Room");
  await page.screenshot({ path: `/tmp/upsprint-room-choice-${width}.png` });
  await page.getByTestId("sprint-guide-alone").click();
  await page.getByTestId("sprint-guide-start").click();
  await expect(page.getByTestId("active-task-timer")).toContainText("Call the lender");
  await expect(page.getByTestId("create-room-now-fab")).not.toBeVisible();
  await expect(page.getByTestId("active-sprint-options")).not.toHaveAttribute("open", "");
  await expect(page.getByTestId("whats-next-btn")).not.toBeVisible();
  await page.screenshot({ path: `/tmp/upsprint-focused-work-${width}.png` });
  await expect.poll(() => statusUpdates.some((body) => body.status === "in_progress")).toBe(true);
  const recorded = page.waitForRequest((request) =>
    new URL(request.url()).pathname === "/api/sprints/quick-complete" && request.method() === "POST");
  await page.getByTestId("finish-sprint-btn").click();
  expect((await recorded).postDataJSON()).toMatchObject({
    completion_event_id: expect.any(String),
    duration_minutes: expect.any(Number),
  });
  await expect(page.getByTestId("active-task-timer")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Sprint saved", exact: true })).toBeVisible();
  expect(fixture.sprintLogs.size).toBe(1);
  expect([...fixture.sprintLogs.values()][0].duration_minutes).toBeLessThanOrEqual(75);
  await expect(page.getByTestId("sprint-commitment-status")).toContainText("still open");
  await expect(page.getByTestId("sprint-checkin-card").locator("textarea")).not.toBeVisible();
  await expect(page.getByTestId("sprint-recovery-details")).not.toHaveAttribute("open", "");
  await page.screenshot({ path: `/tmp/upsprint-finish-summary-${width}.png` });
  await page.getByTestId("sprint-checkin-card").locator("summary").click();
  await page.getByTestId("sprint-checkin-card").locator("textarea").fill("Spoke with the lender and agreed on next steps.");
  const reflection = page.waitForRequest((request) =>
    new URL(request.url()).pathname === "/api/sprints/reflection" && request.method() === "POST");
  await page.getByRole("button", { name: "Log it", exact: true }).click();
  expect((await reflection).postDataJSON()).toMatchObject({
    text: "Spoke with the lender and agreed on next steps.",
    completion_event_id: expect.any(String),
  });
  await expect(page.getByTestId("sprint-checkin-card")).toContainText("Logged");
  // Preserve the existing recovery step before repeating the Sprint.
  await page.getByRole("button", { name: "Recovery done", exact: true }).click();
  await page.getByRole("button", { name: "Start next Sprint", exact: true }).click();
  await expect(page.getByTestId("sprint-commitment-picker")).toBeVisible();
  await expect(page.getByTestId("sprint-guide-task-input")).toHaveCount(0);
  await expect(page.getByTestId("sprint-guide-duration-75")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("sprint-guide-alone")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("active-task-timer")).toHaveCount(0);
  await page.reload();
  await page.getByTestId("today-start-sprint").click();
  await expect(page.getByTestId("sprint-guide-duration-75")).toHaveAttribute("aria-pressed", "true");
  expect(commitmentCreates).toHaveLength(0);
  expect(statusUpdates.some((body) => body.completed === true || body.status === "completed")).toBe(false);
});
}

for (const width of [1280, 390]) {
test(`daily choices persist and tomorrow offers yesterday's choice at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  await page.clock.setFixedTime(new Date("2026-10-27T15:00:00Z"));
  const fixture = await installLocalMemberFixture(page, { chosenToday: false });
  await page.goto("/app");
  const picker = page.getByTestId("daily-sprint-picker");
  await expect(picker.getByRole("button", { name: "2", exact: true })).toHaveAttribute("aria-pressed", "true");
  await picker.getByRole("button", { name: "4", exact: true }).click();
  await expect(picker).toContainText("300 focus minutes");
  expect(fixture.dailyChoices.get("2026-10-27")).toBe(4);
  await page.reload();
  await expect(picker).toContainText("Today: 4 Sprints");
  fixture.setDay("2026-10-28");
  await page.clock.setFixedTime(new Date("2026-10-28T15:00:00Z"));
  await page.reload();
  await expect(picker.getByRole("button", { name: "4", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(fixture.dailyChoices.has("2026-10-28")).toBe(false);
  await picker.getByRole("button", { name: "5", exact: true }).click();
  await expect(picker).toContainText("375 focus minutes");
  await expect(picker).toContainText("Most people stop at 4.");
  expect(fixture.dailyChoices.get("2026-10-28")).toBe(5);
});

test(`Commitment edits persist and deleting requires confirmation at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  const fixture = await installLocalMemberFixture(page, { savedCommitments: [
    { id: "edit-and-delete", title: "Call the buyer", completed: false, priority: "High", due: "This Week" },
  ] });
  await page.goto("/app");
  for (const tab of ["Today", "Circle", "Progress", "Rooms"]) {
    await expect(page.getByRole("button", { name: tab, exact: true })).toBeVisible();
  }
  await openMemberTab(page, "Commitments");
  await page.locator('summary[aria-label="Actions for Call the buyer"]:visible').click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit Commitment" });
  await edit.getByLabel("Commitment", { exact: true }).fill("Confirm the buyer's next step");
  await edit.getByLabel("Details", { exact: true }).fill("Agree on a time for the showing.");
  await edit.getByRole("combobox", { name: "Priority", exact: true }).selectOption("Low");
  await edit.getByLabel("Due", { exact: true }).fill("2026-10-29");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(edit).toHaveCount(0);
  expect(fixture.localCommitments[0]).toMatchObject({ title: "Confirm the buyer's next step", priority: "Low", deadline: "2026-10-29" });
  await page.reload();
  await openMemberTab(page, "Commitments");
  await page.locator(`summary[aria-label="Actions for Confirm the buyer's next step"]:visible`).click();
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  expect(fixture.localCommitments).toHaveLength(1);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => fixture.localCommitments.length).toBe(0);
  await page.reload();
  await openMemberTab(page, "Commitments");
  await expect(page.locator(`summary[aria-label="Actions for Confirm the buyer's next step"]`)).toHaveCount(0);
});
}

test("a new member starts a Sprint without a coaching detour and can return to Today", async ({ page }) => {
  await installLocalMemberFixture(page, { newMember: true });
  await page.route("**/api/coaching/status", (route) => fulfillJson(route, { status: "none" }));
  await page.goto("/app");
  await page.getByTestId("today-start-sprint").click();
  await expect(page.getByTestId("sprint-guide-task-input")).toBeVisible();
  await expect(page.getByTestId("coaching-client-question")).not.toBeVisible();
  await expect(page.getByTestId("sprint-guide-start")).toBeDisabled();
  await page.getByRole("button", { name: "Back to Today", exact: true }).click();
  await expect(page.getByTestId("today-start-sprint")).toBeVisible();
});

for (const width of [1280, 390]) {
  test(`every member navigation item opens its intended destination at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height: 900 });
    await installLocalMemberFixture(page);
    await page.goto("/app");
    const navigation = page.getByTestId(width < 1024 ? "mobile-nav" : "main-nav");
    for (const [label, destination] of [
      ["Today", "focus-page"],
      ["Circle", "circle-board"],
      ["Progress", "refresh-dashboard-btn"],
      ["Rooms", "coworking-page"],
    ]) {
      await navigation.getByRole("button", { name: label, exact: true }).click();
      if (destination) await expect(page.getByTestId(destination)).toBeVisible();
      else await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
      await expect(navigation.getByRole("button", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
    }
    for (const [key, destination] of [
      ["commitments", "commitments-page"],
      ["profile", "user-profile-page"],
      ["settings", "notification-settings"],
      ["integrations", "connected-apps-section"],
      ["billing", "billing-page"],
      ["schedule", "cowork-calendar-page"],
      ["messages", null],
      ["projects", "projects-page"],
      ["plans", "plans-page"],
    ]) {
      await page.getByTestId(width < 1024 ? "mobile-more-btn" : "settings-menu-btn").click();
      await expect(page.getByTestId("mobile-more-admin")).toHaveCount(0);
      await page.getByTestId(`mobile-more-${key}`).click();
      await expect(page.getByTestId("mobile-more-sheet")).toHaveCount(0);
      if (destination) await expect(page.getByTestId(destination)).toBeVisible();
      else await expect(page.getByRole("heading", { name: "A quiet way to stay connected.", exact: true })).toBeVisible();
      if (key === "integrations") {
        await expect(page.getByTestId("connected-apps-section")).toBeFocused();
        await expect(page.getByTestId("connected-apps-section")).toBeInViewport();
        await expect(page.getByTestId("focus-page")).toHaveCount(0);
      }
    }
    await page.getByTestId("settings-menu-btn").click();
    const darkMode = page.getByRole("button", { name: "Dark mode", exact: true });
    await darkMode.click();
    await expect(darkMode).toHaveAttribute("aria-pressed", "true");
    await darkMode.click();
    await expect(darkMode).toHaveAttribute("aria-pressed", "false");
    await page.screenshot({ path: testInfo.outputPath("member-menu.png") });
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => localStorage.getItem("token"))).toBeNull();
  });

  test(`admin navigation opens the protected Admin route at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installLocalMemberFixture(page, { adminMember: true });
    await page.route("**/api/admin/check", route => fulfillJson(route, { is_admin: true }));
    await page.goto("/app");
    await page.getByTestId("settings-menu-btn").click();
    await page.getByTestId("mobile-more-admin").click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "Admin Dashboard", exact: true })).toBeVisible();
  });
}

test("Sprint continues in the background, catches up on return, and respects manual pause", async ({ page }) => {
  await installLocalMemberFixture(page, { savedCommitments: [
    { id: "clock-work", title: "Prepare the buyer plan", completed: false },
  ] });
  await page.goto("/app");
  await page.clock.install();
  await page.getByTestId("today-start-commitment-clock-work").click();
  await page.getByTestId("sprint-guide-alone").click();
  await page.getByTestId("sprint-guide-start").click();
  const active = page.getByTestId("active-task-timer");
  await expect(active).toBeVisible();
  const checkpoint = () => page.evaluate(() => JSON.parse(localStorage.getItem('upsprint-member-sprint-v1')));
  const started = await checkpoint();
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.fastForward(120000);
  expect((await checkpoint()).timeRemaining).toBeLessThanOrEqual(started.timeRemaining - 120);
  await active.getByRole("button", { name: "Pause", exact: true }).click();
  const paused = await checkpoint();
  await page.clock.fastForward(600000);
  expect((await checkpoint()).timeRemaining).toBe(paused.timeRemaining);
  await active.getByRole("button", { name: "Resume", exact: true }).click();
  await page.clock.fastForward(60000);
  expect((await checkpoint()).timeRemaining).toBeLessThanOrEqual(paused.timeRemaining - 60);
  await page.reload();
  await expect(page.getByTestId("active-task-timer")).toBeVisible();
  await expect(page.getByTestId("active-task-timer").getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  const beforeRecovery = await checkpoint();
  await page.clock.fastForward(beforeRecovery.timeRemaining * 1000);
  expect((await checkpoint()).timerPhase).toBe("recovery");
  await page.clock.fastForward(15 * 60000);
  const ended = await checkpoint();
  expect(ended.timeRemaining).toBe(0);
  expect(ended.runningClock).toBeNull();
  expect(ended.focusSeconds).toBeLessThanOrEqual(4500);
  expect(ended.activeTask.id).toBe("clock-work");
});

test("Sprint explains background counting and keeps counting across app navigation", async ({ page }) => {
  await installLocalMemberFixture(page);
  await page.goto("/app");
  await page.getByTestId("today-start-sprint").click();
  await page.getByRole("textbox", { name: "Name a Commitment", exact: true }).fill("Prepare the buyer plan");
  await page.getByTestId("sprint-guide-alone").click();
  await page.getByTestId("sprint-guide-start").click();
  await expect(page.getByTestId("active-task-timer")).toBeVisible();
  await expect(page.getByTestId("timer-visibility-note")).toContainText("timer keeps counting");
  await openMemberTab(page, "Commitments");
  await expect(page.getByRole("heading", { name: "Commitments", exact: true })).toBeVisible();
  await page.getByTestId("main-nav").getByRole("button", { name: "Today", exact: true }).click();
  await expect(page.getByTestId("active-task-timer")).toBeVisible();
  await expect(page.getByTestId("active-task-timer").getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});

for (const width of [1280, 390]) {
  test(`public booking calendar invitation, retry and cancellation at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await installLocalMemberFixture(page);
    const cycle = 90 * 60 * 1000;
    const startMs = Math.ceil((Date.now() + 2 * 60 * 60 * 1000) / cycle) * cycle;
    const start = new Date(startMs).toISOString();
    let mine = null;
    const writes = [];
    await page.route("**/api/cowork/schedule**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname.endsWith("/calendar")) {
        expect(request.postDataJSON()).toEqual({ slot_start: start });
        mine.calendar_status = "sent";
        return fulfillJson(route, { calendar_status: "pending" });
      }
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        writes.push(body);
        mine = { room_key: body.room_key, looking_for_partner: body.looking_for_partner,
          calendar_status: writes.length === 1 ? "sent" : "retrying" };
        return fulfillJson(route, { status: "booked", booked_count: 1, calendar_status: "pending" });
      }
      if (request.method() === "DELETE") {
        expect(url.searchParams.get("slot_start")).toBe(start);
        mine = null;
        return fulfillJson(route, { status: "cancelled", calendar_status: "pending" });
      }
      return fulfillJson(route, {
        date: new Date(startMs).toISOString().slice(0, 10),
        now: new Date().toISOString(),
        rooms: [
          { key: "open-focus", name: "Open Focus" },
          { key: "body-doubling", name: "Body Doubling" },
        ],
        slots: [{
          start, focus_end: new Date(startMs + 75 * 60 * 1000).toISOString(),
          end: new Date(startMs + cycle).toISOString(),
          attendee_count: mine ? 1 : 0, attendees: [], partner_seekers: 0,
          ran_last_week: 0, mine,
        }],
      });
    });
    await page.goto("/schedule");
    await page.getByTestId(`book-slot-${start}`).click();
    await expect(page.getByText("We'll email a calendar invitation with your Room join link.", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Open Focus", exact: true }).click();
    await page.getByRole("button", { name: "Schedule Sprint", exact: true }).last().click();
    await expect(page.getByText("Calendar invitation emailed", { exact: true })).toBeVisible();
    expect(writes[0].room_key).toBe("open-focus");
    await page.reload();
    await expect(page.getByText("Calendar invitation emailed", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Change details", exact: true }).click();
    await page.getByRole("button", { name: "Body Doubling", exact: true }).click();
    await page.getByRole("button", { name: "Save Sprint", exact: true }).click();
    await page.getByRole("button", { name: "Retry calendar invitation", exact: true }).click();
    await expect(page.getByText("Calendar invitation emailed", { exact: true })).toBeVisible();
    expect(writes[1].room_key).toBe("body-doubling");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const card = await page.getByTestId(`cowork-slot-${start}`).boundingBox();
    const details = await page.getByRole("button", { name: "Change details", exact: true }).boundingBox();
    expect(details.x + details.width).toBeLessThanOrEqual(card.x + card.width);
    await page.screenshot({ path: testInfo.outputPath("calendar-booking.png") });
    await page.getByRole("button", { name: "Cancel booking", exact: true }).click();
    await expect(page.getByTestId(`book-slot-${start}`)).toBeVisible();
    await expect(page.getByText("Calendar invitation emailed", { exact: true })).toHaveCount(0);
  });
}

test.describe("authenticated Circle and room lifecycle", () => {
  for (const width of [1280, 390]) {
    test(`Today and Circle board support first-result matching at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await installLocalMemberFixture(page);
      const matchingKinds = [];
      const readAcks = [];
      let board = {
        circle: null,
        first_done: true,
        can_match: true,
        recap_enabled: false,
        members: [{
          user_id: "local-member",
          name: "Local Member",
          presence: "away",
          intentions: [{
            session_id: "done-first-sprint",
            ordinal: 1,
            intention: "Prepare the release notes",
            result: "done",
          }],
        }],
        notifications: [{ id: "room-notice-1", text: "A room member is taking a break." }],
      };

      await page.route("**/api/circle-layer/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path.endsWith("/me")) return fulfillJson(route, board);
        if (path.endsWith("/notifications/read")) {
          readAcks.push(request.postDataJSON());
          return fulfillJson(route, { ok: true });
        }
        if (path.endsWith("/match")) {
          const { kind } = request.postDataJSON();
          matchingKinds.push(kind);
          board = {
            ...board,
            circle: {
              circle_id: `circle-${kind}`,
              name: kind === "partner" ? "Your partner circle" : "Monday focus circle",
              member_count: kind === "partner" ? 1 : 2,
              kind,
            },
            waiting: kind === "partner",
            notifications: [],
          };
          return fulfillJson(route, board);
        }
        return fulfillJson(route, { ok: true });
      });
      await page.route("**/api/sprint-days/**", async route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith("/today")) {
          return fulfillJson(route, {
            date: "2026-10-27", count: 2, chosen: true, completed_count: 1,
            sessions: [], next_room: null, is_admin: false,
          });
        }
        if (path.endsWith("/schedule")) return fulfillJson(route, { times: [], is_admin: false });
        return fulfillJson(route, {});
      });

      await page.goto("/app");
      await expect(page.getByTestId("circle-board")).toHaveCount(0);
      await page.getByTestId("today-circle-link").getByRole("button").click();
      await expect(page.getByTestId("circle-board")).toBeVisible();
      await expect(page.getByTestId("circle-first-result-match")).toBeVisible();
      await expect(page.getByTestId("circle-notifications")).toContainText("A room member is taking a break.");
      await expect.poll(() => readAcks.length).toBeGreaterThan(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`circle-today-${width}.png`) });

      if (width === 1280) {
        await page.getByRole("button", { name: "Match me with one partner" }).click();
        await expect(page.getByText("Your partner circle", { exact: true })).toBeVisible();
        await expect(page.getByRole("status")).toContainText("You are first.");
        await expect(page.getByTestId("circle-member-local-member")).toBeVisible();
        expect(board.members).toHaveLength(1);
        expect(matchingKinds).toEqual(["partner"]);
      } else {
        await page.getByRole("button", { name: "Match with a small Circle instead" }).click();
        await expect(page.getByText("Monday focus circle", { exact: true })).toBeVisible();
        expect(matchingKinds).toEqual(["circle"]);
      }

      await page.goto("/circles");
      await expect(page.getByRole("heading", { name: "Your people, your pace." })).toBeVisible();
      await expect(page.getByTestId("circle-board")).toBeVisible();
      await expect(page.getByTestId("circle-first-result-match")).toHaveCount(0);
      await expect(page.getByText(board.circle.name, { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`circle-page-${width}.png`) });
    });
  }

  for (const width of [1280, 390]) {
    test(`guest room restores the server session without local storage at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await installLocalMemberFixture(page);
      await page.addInitScript(() => localStorage.removeItem("ultradia-token"));
      const session = {
        id: "server-room-session",
        user_id: "local-member",
        mode: "room",
        room_id: "restore-room",
        intention: "Finish the outline",
        ordinal: 1,
        status: "active",
        result: null,
        focus_ends_at: new Date(Date.now() + 60_000).toISOString(),
      };
      const capabilityHeaders = [];
      await page.routeWebSocket("wss://mock-livekit.test/**", socket => {
        socket.onMessage(() => {});
      });
      await page.route("**/api/scheduled-rooms/public/restore-room", route => fulfillJson(route, {
        room_id: "restore-room",
        name: "Sprint Room",
        timed: false,
        participant_count: 0,
        participants: [],
      }));
      await page.route("**/api/scheduled-rooms/join", async route => {
        const request = route.request();
        expect(request.headers().authorization).toBeUndefined();
        return fulfillJson(route, {
          token: "mock-livekit-token",
          server_url: "wss://mock-livekit.test",
          room_name: "livekit-restore-room",
          scheduled_room_id: "restore-room",
          ritual_token: "scoped-room-capability",
          timed: false,
          is_guest: true,
          display_name: "Guest Member",
          room_meta: { name: "Sprint Room" },
        });
      });
      await page.route("**/api/sprint-days/**", async route => {
        const request = route.request();
        const url = new URL(request.url());
        const path = url.pathname;
        capabilityHeaders.push(request.headers().authorization || "");
        if (path.endsWith("/active")) {
          expect(url.searchParams.get("room_id")).toBe("restore-room");
          return fulfillJson(route, { session });
        }
        if (path.endsWith("/room")) {
          return fulfillJson(route, {
            session,
            participants: [{ session_id: session.id, intention: session.intention, status: "active", result: null }],
          });
        }
        if (path.endsWith("/today")) {
          return fulfillJson(route, {
            date: "2026-10-27", count: 2, chosen: true, completed_count: 0,
            sessions: [], next_room: null, is_admin: false,
          });
        }
        return fulfillJson(route, {});
      });

      await page.goto("/join/restore-room");
      await expect(page.getByTestId("room-join-guest-name")).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBeNull();
      expect(await page.evaluate(() => localStorage.getItem("upsprint-stage1-session"))).toBeNull();
      await page.getByTestId("room-join-guest-name").fill("Guest Member");
      await page.getByTestId("room-join-guest-email").fill("guest@example.test");
      await page.getByTestId("room-join-guest-btn").click();
      await expect(page.getByTestId("stage1-room-ritual")).toContainText("Finish the outline");
      expect(capabilityHeaders).toContain("Bearer scoped-room-capability");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }

  for (const width of [1280, 390]) {
    test(`paused solo Sprint waits for server completion before its result prompt at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await installLocalMemberFixture(page, {
        savedCommitments: [{ id: "pause-aware-commitment", title: "Write the launch brief", completed: false }],
      });
      let session = null;
      const soloStates = [];
      const results = [];
      await page.route("**/api/sprint-days/**", async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path.endsWith("/today")) {
          return fulfillJson(route, {
            date: "2026-10-27", count: 2, chosen: true, completed_count: session?.result ? 1 : 0,
            sessions: session ? [session] : [], next_room: null, is_admin: false,
          });
        }
        if (path.endsWith("/schedule")) return fulfillJson(route, { times: [], is_admin: false });
        if (path.endsWith("/start")) {
          const body = request.postDataJSON();
          session = {
            id: "pause-aware-session",
            user_id: "local-member",
            commitment_id: body.commitment_id,
            mode: "solo",
            intention: body.intention,
            ordinal: 1,
            status: "active",
            result: null,
            focus_completed_at: null,
            focus_ends_at: new Date(Date.now() + 75 * 60_000).toISOString(),
          };
          return fulfillJson(route, { session });
        }
        if (path.endsWith("/solo-state")) {
          const body = request.postDataJSON();
          soloStates.push(body);
          session = { ...session, ...body };
          return fulfillJson(route, { session });
        }
        if (path.endsWith("/result")) {
          const body = request.postDataJSON();
          results.push(body);
          session = { ...session, result: body.result, status: "finished" };
          return fulfillJson(route, { session });
        }
        return fulfillJson(route, {});
      });

      await page.goto("/app");
      await page.getByTestId("stage1-choose-existing").click();
      await page.getByLabel("Choose an open Commitment").selectOption("pause-aware-commitment");
      await page.getByRole("button", { name: "Sprint solo" }).click();
      await page.getByTestId("pause-timer").waitFor();
      await page.getByTestId("pause-timer").click();
      await expect.poll(() => soloStates.some(state => state.paused === true)).toBe(true);
      const pausedState = soloStates.filter(state => state.paused === true).slice(-1)[0];
      expect(pausedState.remaining_seconds).toBeGreaterThan(0);

      // Model elapsed wall-clock time while paused; the server confirms that
      // the focus deadline moved, but completion remains unset.
      session = { ...session, focus_ends_at: "2020-01-01T00:00:00Z", paused: true, focus_completed_at: null };
      await page.reload();
      await expect(page.getByText("The result prompt appears when the 75-minute focus ends.")).toBeVisible();
      await expect(page.getByRole("button", { name: "Done", exact: true })).toHaveCount(0);

      // Only an explicit server completion marker exposes the result controls.
      session = { ...session, focus_completed_at: new Date().toISOString() };
      await page.reload();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await expect.poll(() => results.length).toBe(1);
      expect(results).toEqual([{ result: "done" }]);
    });
  }
});

for (const width of [1280, 390]) {
  test(`One-screen Today keeps everything on Today at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await installLocalMemberFixture(page, {
      savedCommitments: [{ id: "one-screen-1", title: "Call five buyers", completed: false, priority: "High" }],
      liveRooms: [INVITABLE_LIVE_ROOM, { ...INVITABLE_LIVE_ROOM, key: "second-room", name: "Second Room" }],
    });
    await page.route("**/api/me/features", route => fulfillJson(route, { features: { one_screen_today: true } }));
    await page.route("**/api/stats/today-progress", route => fulfillJson(route, {
      local_date: "2026-11-28", week_start: "2026-11-23", sprints_today: 2, focus_minutes_today: 150,
      sprints_week: 5, commitments_today: 3, commitments_week: 7, streak_days: 4, days_active_week: 3,
    }));
    await page.route("**/api/notifications/preferences", route => fulfillJson(route, route.request().method() === "PUT"
      ? { success: true } : { preferences: { daily_digest: true, digest_time: "07:00", sprint_reminders: false, weekly_summary: true } }));

    await page.goto("/home?sheet=settings");
    const sheet = page.getByTestId("today-sheet-settings");
    await expect(sheet).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Settings" })).toBeVisible();
    await expect(page.getByTestId("main-nav")).toHaveCount(0);
    await expect(page.getByTestId("mobile-nav")).toHaveCount(0);
    await page.screenshot({ path: `test-results/one-screen-sheet-${width}.png` });
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/\/home$/);

    await expect(page.getByTestId("today-progress-summary")).toHaveText("2 Sprints today · 2h 30m focus · 4-day streak");
    await page.getByTestId("today-progress-row").click();
    await expect(page).toHaveURL(/panel=progress/);
    await expect(page.getByTestId("todays-progress-sprints")).toHaveText("2");
    await expect(page.getByTestId("todays-progress-commitments")).toHaveText("3");
    await page.reload();
    await expect(page.getByTestId("today-panel-progress")).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId("today-panel-progress")).toHaveCount(0);

    await page.goto("/coworking");
    await expect(page).toHaveURL(/\/home\?panel=rooms$/);
    await expect(page.getByTestId("today-panel-rooms")).toBeVisible();
    await expect(page.getByTestId("today-panel-rooms")).toContainText("Second Room");
    await page.getByTestId("today-rooms-now-more").click();
    await expect(page.getByTestId("today-panel-rooms")).toHaveCount(0);
    await expect(page.getByTestId("today-timer-countdown")).toBeVisible();
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/home\?sheet=profile$/);
    await expect(page.getByTestId("today-sheet-profile")).toBeVisible();
    await page.keyboard.press("Escape");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/one-screen-today-${width}.png`, fullPage: true });
  });
}

const FULTON_GRACE_ORG = {
  organization_id: "partner_org_fulton_grace", slug: "fulton-grace", name: "Fulton Grace",
  program_style: "brokerage", branding_mode: "white_label", primary_color: "#043B87",
  logo_url: "/brands/fulton-grace-focus-logo.png",
};
const UPSPRINT_TEAM_ORG = {
  organization_id: "partner_org_local_team", slug: "local-team", name: "Local Team",
  program_style: "brokerage", primary_color: "#043B87",
};

async function installLeaderRoutes(page, { org, role = "admin", brand = null }) {
  // Plans and Projects check the token's expiry before fetching, so these
  // checks use a JWT-shaped token. The API stays fully mocked.
  await page.addInitScript(() => {
    if (!localStorage.getItem("ultradia-token")) return;
    const part = (value) => btoa(JSON.stringify(value)).replace(/=+$/, "");
    localStorage.setItem("ultradia-token", `${part({ alg: "none" })}.${part({ sub: "local", exp: 4102444800 })}.fixture`);
  });
  await page.route("**/api/me/features", route => fulfillJson(route, { features: { one_screen_today: true } }));
  await page.route("**/api/partner-organizations/active-brand", route => fulfillJson(route, { organization: brand }));
  await page.route("**/api/partner-organizations/mine", route => fulfillJson(route, {
    organizations: [{ organization: org, membership: { role } }],
  }));
  await page.route(`**/api/partner-organizations/${org.organization_id}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/execution-summary")) return fulfillJson(route, { agents: [] });
    if (path.endsWith("/help-requests")) return fulfillJson(route, { requests: [] });
    if (path.endsWith("/members")) return fulfillJson(route, { members: [] });
    if (path.endsWith("/cohorts")) return fulfillJson(route, { cohorts: [] });
    if (path.endsWith("/seats")) return fulfillJson(route, { active_agents: 0, soft_limit: 50 });
    return fulfillJson(route, {});
  });
  await page.route("**/api/fulton-grace/rooms", route => fulfillJson(route, { rooms: [], is_member: true, restricted: org.slug === "fulton-grace" }));
}

// Any visible element painted in UpSprint coral or the default red focus arc
// where the workspace colour belongs.
const coralElements = page => page.evaluate(() => {
  const coral = ["rgb(174, 79, 86)", "rgb(234, 67, 53)", "#ea4335"];
  return [...document.querySelectorAll("body *")].filter((el) => {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    return [style.color, style.backgroundColor, style.borderTopColor, style.fill, style.stroke, el.getAttribute("stroke")].some(v => coral.includes(v));
  }).map(el => `${el.tagName.toLowerCase()}[${el.getAttribute("data-testid") || el.className?.toString?.().slice(0, 60)}] ${el.textContent.trim().slice(0, 40)}`);
});

for (const width of [1280, 390]) {
  test(`Fulton Grace one-screen Today stays on brand at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => sessionStorage.setItem("upsprint-dev-host-fultongrace", "1"));
    await installLocalMemberFixture(page, {
      resetSession: false,
      savedCommitments: [{ id: "fg-1", title: "Call five buyers", completed: false, priority: "High" }],
    });
    await installLeaderRoutes(page, { org: FULTON_GRACE_ORG, role: "admin", brand: FULTON_GRACE_ORG });

    await page.goto("/program/fulton-grace");
    await expect(page).toHaveURL(/\/home\?panel=team$/);
    await expect(page.getByTestId("today-team")).toBeVisible();
    await expect(page.getByTestId("today-team-sprinting")).toHaveText("No agents yet. Invite your first.");
    await expect(page.getByTestId("today-panel-team")).toBeVisible();
    await expect(page.getByTestId("team-invite-agents")).toBeVisible();
    await expect(page.getByText("Agent access could not be loaded.")).toHaveCount(0);
    await expect(page.getByTestId("today-rooms-now-primary")).toContainText("Fulton Grace Focus");
    await expect(page.locator('img[src*="fulton-grace"]').first()).toBeVisible();
    expect(await coralElements(page)).toEqual([]);
    await page.screenshot({ path: `test-results/fg-today-team-${width}.png`, fullPage: true });

    // The full workspace name fits in the header without crowding the menu.
    const brandName = page.getByTestId("active-partner-brand");
    await expect(brandName).toHaveText("Fulton Grace Focus");
    const nameFit = await brandName.evaluate((element) => {
      const name = element.getBoundingClientRect();
      const rightSide = Math.min(...["header-share", "header-help", "settings-menu-btn"]
        .map((id) => document.querySelector(`[data-testid="${id}"]`))
        .filter(Boolean)
        .map((control) => control.getBoundingClientRect().left));
      const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
      return {
        clipped: element.scrollWidth > element.clientWidth + 1,
        lines: Math.round(name.height / lineHeight),
        gap: rightSide - name.right,
      };
    });
    expect(nameFit.clipped).toBe(false);
    expect(nameFit.lines).toBeLessThanOrEqual(2);
    expect(nameFit.gap).toBeGreaterThanOrEqual(8);

    // UpSprint credit sits in place, never floating over the app.
    const floatingCredit = await page.evaluate(() => Array.from(document.querySelectorAll("*"))
      .filter((element) => element.childElementCount === 0 && /Powered by/.test(element.textContent || ""))
      .filter((element) => {
        for (let node = element; node && node !== document.body; node = node.parentElement) {
          if (["fixed", "sticky"].includes(getComputedStyle(node).position)) return true;
        }
        return false;
      }).length);
    expect(floatingCredit).toBe(0);
    await expect(page.getByTestId("partner-host-attribution")).toHaveCount(0);
    if (width < 640) {
      await page.getByTestId("app-footer-attribution").scrollIntoViewIfNeeded();
      await expect(page.getByTestId("app-footer-powered-by")).toBeVisible();
    }
    await page.getByTestId("settings-menu-btn").click();
    // The shared header already removed the old menu attribution before the
    // homepage restore. Verify the current account menu and leader action.
    await expect(page.getByRole("dialog", { name: "Navigation and account" })).toBeVisible();
    await expect(page.getByTestId("account-menu-leadership")).toBeVisible();
    expect(await coralElements(page)).toEqual([]);
    await page.getByRole("button", { name: "Close account menu" }).click();

    await page.goto("/home?panel=rooms");
    await expect(page.getByTestId("today-panel-rooms")).toBeVisible();
    await expect(page.getByTestId("today-panel-rooms")).toContainText("Fulton Grace");
    expect(await coralElements(page)).toEqual([]);

    for (const sheet of ["schedule", "plans", "projects", "settings"]) {
      await page.goto(`/home?sheet=${sheet}`);
      await expect(page.getByTestId(`today-sheet-${sheet}`)).toBeVisible();
      await page.waitForTimeout(400);
      expect(await coralElements(page), sheet).toEqual([]);
      if (sheet === "plans") {
        await page.screenshot({ path: `test-results/fg-sheet-${sheet}-${width}.png` });
        // One big heading: the sheet title. Inner headings stay section-sized.
        await expect(page.getByText("Turn a goal into a work rhythm")).toHaveCount(0);
        const bigInner = await page.getByTestId("plans-page").evaluate((root) => Array.from(root.querySelectorAll("h1, h2"))
          .filter((heading) => heading.offsetParent && parseFloat(getComputedStyle(heading).fontSize) > 20).length);
        expect(bigInner).toBe(0);
      }
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test(`UpSprint leader sees Team today and planning sheets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await installLocalMemberFixture(page, {
      liveRooms: [INVITABLE_LIVE_ROOM, { ...INVITABLE_LIVE_ROOM, key: "second-room", name: "Second Room" }],
    });
    await installLeaderRoutes(page, { org: UPSPRINT_TEAM_ORG, role: "mentor" });

    await page.goto("/home");
    await expect(page.getByTestId("today-team-sprinting")).toHaveText("No agents yet. Invite your first.");
    await page.getByTestId("today-team-open").click();
    await expect(page).toHaveURL(/panel=team/);
    await expect(page.getByTestId("today-panel-team")).toBeVisible();
    await page.screenshot({ path: `test-results/upsprint-team-${width}.png`, fullPage: true });

    // Schedule, Plans and Projects live in the avatar menu as sheets.
    for (const sheet of ["schedule", "plans", "projects"]) {
      await page.goto("/home");
      await page.getByTestId("settings-menu-btn").click();
      await page.getByTestId(`account-menu-${sheet}`).click();
      await expect(page).toHaveURL(new RegExp(`sheet=${sheet}`));
      await expect(page.getByTestId(`today-sheet-${sheet}`)).toBeVisible();
      await expect(page.getByTestId(`${sheet}-sheet`)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId(`today-sheet-${sheet}`)).toHaveCount(0);
    }

    // More rooms: the full Rooms list in place, with Create.
    await page.getByTestId("today-rooms-now-more").click();
    await expect(page).toHaveURL(/panel=rooms/);
    const rooms = page.getByTestId("today-panel-rooms");
    await expect(rooms).toBeVisible();
    await expect(rooms.getByTestId("coworking-page-embedded")).toBeVisible();
    await expect(rooms).toContainText("Second Room");
    await expect(page.getByTestId("today-timer-countdown")).toBeVisible();
    await page.screenshot({ path: `test-results/upsprint-rooms-${width}.png`, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
