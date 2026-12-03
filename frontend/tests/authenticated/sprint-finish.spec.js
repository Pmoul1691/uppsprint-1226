const { test, expect } = require("@playwright/test");
const { openMemberTab } = require("./member-navigation");

const TOKEN = "local-sprint-finish-browser-fixture";
const TASK_TITLE = "Prepare the local sprint test brief";
const COMMITMENT_ID = "local-commitment-sprint-finish";
const NEXT_TASK_TITLE = "Review the local sprint test brief";

const MEMBER = {
  user_id: "local-sprint-member",
  id: "local-sprint-member",
  name: "Local Sprint Member",
  first_name: "Local",
  email: "sprint-member@example.test",
  onboarding_completed: true,
  entitlements: { pro: true },
  subscription_tier: "pro",
  subscription_status: "active",
  timezone: "America/Chicago",
  do_not_disturb: true,
};

const COMMITMENTS = [
  {
    id: COMMITMENT_ID,
    title: TASK_TITLE,
    priority: "high",
    category: "admin",
    sprintSlot: 1,
    estimatedMins: 45,
    completed: false,
  },
  {
    id: "local-next-commitment",
    title: NEXT_TASK_TITLE,
    priority: "medium",
    category: "admin",
    sprintSlot: 1,
    estimatedMins: 45,
    completed: false,
  },
];

async function installSprintFixture(page, { includeNextTask = false, failCommitmentDoneOnce = false, delayCommitmentDone = false, failRecoveryAdvice = false, newMember = false, failCreateOnce = false, member: memberOverride = null, oneScreenToday = true } = {}) {
  const requests = [];
  const commitmentState = structuredClone(newMember ? [] : includeNextTask ? COMMITMENTS : COMMITMENTS.slice(0, 1));
  const pendingSaves = [];
  const savedSprints = new Map();
  let resolveCommitmentDone;
  let completionPutAttempts = 0;
  let createAttempts = 0;
  const member = memberOverride || (newMember ? {
    ...MEMBER, total_sprints_completed: 0, subscription_tier: "free",
    subscription_status: "trialing", entitlements: { pro: true },
    trial_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
  } : MEMBER);

  await page.addInitScript(({ token, taskTitle }) => {
    localStorage.setItem("ultradia-token", token);
    localStorage.setItem("ultradia-dark-mode", "false");
    if (!localStorage.getItem("upsprint-member-sprint-v1") &&
        !localStorage.getItem("upsprint-member-sprint-v1:local-sprint-member")) localStorage.setItem("ultradia-autostart-sprint", JSON.stringify({
      title: taskTitle,
      duration: 75,
      commitmentKey: "browser-first-sprint-operation",
      ts: Date.now(),
    }));
    const now = new Date();
    localStorage.setItem(
      "ultradia-countdown-last-shown",
      `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`,
    );
    sessionStorage.clear();
  }, { token: TOKEN, taskTitle: TASK_TITLE });

  // All API calls are satisfied by this browser-local fixture. No real account,
  // authentication service, database, email provider, or backend is contacted.
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    requests.push({
      path,
      method,
      body: request.postDataJSON?.() || null,
    });
    const json = (body, status = 200) => route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });

    if (path === "/api/sprints/model") return json({ focus_minutes: 75, recovery_minutes: 15 });
    if (path === "/api/sprints/daily-choice") return json({
      date: "2026-10-27", count: 2, chosen: true, focus_minutes_goal: 150,
    });
    if (path === "/api/auth/me") return json(member);
    if (path === "/api/me/features") return json({ features: { one_screen_today: oneScreenToday } });
    if (path === "/api/profile/me") return json(member);
    if (path === "/api/profile/completion") {
      return json({ complete: true, fields: {}, google_prompt: { eligible: false } });
    }
    if (path === "/api/admin/check") return json({ is_admin: false });
    if (path === "/api/commitments" && method === "GET") return json(commitmentState);
    if (path === "/api/commitments" && method === "POST") {
      createAttempts += 1;
      if (failCreateOnce && createAttempts === 1) {
        return json({ detail: { code: "commitment_daily_limit", message: "You have used today’s three new Commitments." } }, 402);
      }
      if (!commitmentState.length) commitmentState.push({
        ...COMMITMENTS[0], ...request.postDataJSON(), completed: false,
      });
      return json(commitmentState[0]);
    }
    if (path === "/api/commitments/allowance") {
      return json(member.entitlements?.pro
        ? { is_pro: true, limit: null, used: 0, remaining: null }
        : { is_pro: false, limit: 0, used: 0, remaining: 0 });
    }
    if (path === `/api/commitments/${COMMITMENT_ID}` && method === "PUT") {
      const body = request.postDataJSON();
      if (body?.completed === true || body?.status === "completed") {
        completionPutAttempts += 1;
        if (failCommitmentDoneOnce && completionPutAttempts === 1) {
          return json({ detail: "Temporary Commitment write failure." }, 503);
        }
        if (delayCommitmentDone) await new Promise(resolve => { resolveCommitmentDone = resolve; });
      }
      const commitment = commitmentState.find((item) => item.id === COMMITMENT_ID);
      if (commitment) Object.assign(commitment, body);
      return json({ ...commitment, ...body });
    }
    if (path === "/api/sprints/active") return json({ sprint: null });
    if (path === "/api/sprints" && method === "POST") {
      return json({ sprint: { sprint_id: "local-unified-sprint" } }, 201);
    }
    if (path === "/api/sprints/quick-complete" && method === "POST") {
      const save = { body: request.postDataJSON(), resolve: null };
      pendingSaves.push(save);
      await new Promise((resolve) => { save.resolve = resolve; });
      if (save.result.abort) return route.abort('failed');
      return json(save.result.body, save.result.status);
    }
    if (/\/api\/sprints\/[^/]+\/end$/.test(path) && method === "POST") {
      return json({ ok: true });
    }

    // Authenticated page bootstrap reads that aren't relevant to this behavior
    // still remain fully local and deterministic.
    if (path === "/api/onboarding/checklist") return json({ complete: true, items: [] });
    if (path === "/api/demo/status") return json({ demo_mode: false });
    if (path === "/api/circles") return json([]);
    if (path === "/api/feed") return json({ items: [] });
    if (path === "/api/live-rooms/peek") return json({ rooms: [], total_live: 0 });
    if (path === "/api/live-rooms") return json({ rooms: [] });
    if (path === "/api/coworking/overview") return json({ live_rooms: [], today: [], recent: [] });
    if (path === "/api/cognitive/post-sprint-status" && failRecoveryAdvice) {
      return json({ detail: "Recovery advice unavailable." }, 503);
    }
    if (path === "/api/cognitive/post-sprint-status") return json({
      sprints_today: savedSprints.size,
      total_focus_minutes: [...savedSprints.keys()].reduce((minutes, id) => {
        const save = pendingSaves.find(item => item.body.completion_event_id === id);
        return minutes + (save?.body.duration_minutes || 0);
      }, 0),
      breaks_taken: 0,
      break_debt: 0,
      readiness: { score: 90, label: "Ready after a break", color: "var(--status-success)" },
      capacity: { label: "Moderate", tier: "moderate", description: "A steady window for focused work.", source: "population" },
      recovery: { minutes: 15 },
      next_sprint: { category: "steady", headline: "Take a break before choosing your next Commitment." },
      recovery_tip: "Step away from your screen and stretch.",
    });
    if (path === "/api/cognitive/record-break") return json({
      breaks_taken: 1, break_is_due: false, break_debt: 0,
    });
    if (path.endsWith("/config")) return json({ enabled: false });
    return json({});
  });

  return {
    requests,
    pendingSaves,
    commitmentState,
    savedSprints,
    resolveCommitmentDone() { resolveCommitmentDone(); },
    resolveSave(index, body, status = 200) {
      if (status === 200 && body?.log_id) {
        const id = pendingSaves[index].body.completion_event_id;
        if (!savedSprints.has(id)) savedSprints.set(id, body);
        body = savedSprints.get(id);
      }
      pendingSaves[index].result = { body, status };
      pendingSaves[index].resolve();
    },
    loseSaveResponse(index) {
      savedSprints.set(pendingSaves[index].body.completion_event_id, {
        log_id: "already-saved-log", total_sprints_completed: 4,
      });
      pendingSaves[index].result = { abort: true };
      pendingSaves[index].resolve();
    },
  };
}

async function launchSprint(page, options) {
  const fixture = await installSprintFixture(page, options);
  await page.goto("/focus");
  await expect(activeTimer(page)).toBeVisible();
  await expect(page.getByTestId("today-working-on")).toContainText(TASK_TITLE);
  await expect.poll(() => page.evaluate(
    () => JSON.parse(localStorage.getItem("ultradia-unified-sprint-id:local-sprint-member"))?.id,
  )).toBe("local-unified-sprint");
  return fixture;
}

function activeTimer(page) {
  return page.getByRole("complementary", { name: "Sprint timer" })
    .filter({ has: page.getByTestId("today-pause-resume") });
}
const finishButton = page => page.getByTestId("today-finish-sprint");
const pauseButton = page => page.getByRole("button", { name: "Pause", exact: true });
const resumeButton = page => page.getByRole("button", { name: "Resume", exact: true });
const doneButton = page => page.getByRole("button", { name: "Commitment done", exact: true });
const discardButton = page => page.getByRole("button", { name: "Discard Sprint", exact: true });
const savedFeedback = page => page.getByTestId("today-sprint-saved");
const idleStart = page => page.getByTestId("today-start-sprint").or(page.getByTestId("today-start-next"));
async function openSprintOptions(page) {
  const options = page.getByTestId("today-sprint-options");
  if (await options.getAttribute("open") === null) await options.locator("summary").click();
}

function requestsFor(fixture, path, method) {
  return fixture.requests.filter((request) => request.path === path && request.method === method);
}

function commitmentCompletionUpdates(fixture) {
  return requestsFor(fixture, `/api/commitments/${COMMITMENT_ID}`, "PUT")
    .filter((request) => request.body?.completed === true || request.body?.status === "completed");
}

test("a new trial member saves their first Commitment and Finish leaves it open in the list", async ({ page }) => {
  const fixture = await launchSprint(page, { newMember: true });

  const creates = requestsFor(fixture, "/api/commitments", "POST");
  expect(creates).toHaveLength(1);
  expect(creates[0].body.idempotency_key).toBe("browser-first-sprint-operation");
  expect(requestsFor(fixture, `/api/commitments/${COMMITMENT_ID}`, "PUT")[0].body.status).toBe("in_progress");
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);
  fixture.resolveSave(0, { log_id: "first-sprint-log", total_sprints_completed: 1 });
  await expect(activeTimer(page)).toHaveCount(0);
  expect(fixture.commitmentState).toHaveLength(1);
  expect(fixture.commitmentState[0].completed).toBe(false);
  expect(commitmentCompletionUpdates(fixture)).toHaveLength(0);
  await page.getByRole("button", { name: "Close Sprint saved" }).click();
  await expect(page.getByText(TASK_TITLE, { exact: true }).first()).toBeVisible();
});

test("an expired trial cannot use an autostart intent to bypass subscription", async ({ page }) => {
  const fixture = await installSprintFixture(page, { member: {
    ...MEMBER, subscription_status: "expired", subscription_tier: "free",
    trial_expires_at: "2026-01-01T00:00:00Z", requires_checkout: true,
    entitlements: { pro: false },
  } });

  await page.goto("/focus");
  await expect(page).toHaveURL(/\/pick-plan/);
  await expect(activeTimer(page)).toHaveCount(0);
  expect(requestsFor(fixture, "/api/commitments", "POST")).toHaveLength(0);
  expect(requestsFor(fixture, "/api/sprints", "POST")).toHaveLength(0);
  expect(requestsFor(fixture, `/api/commitments/${COMMITMENT_ID}`, "PUT")).toHaveLength(0);
});

test("failed Finish Sprint preserves the paused Commitment and retries the same save after opening Progress", async ({ page }) => {
  const fixture = await launchSprint(page);
  await page.evaluate(() => {
    window.__sprintCompletionEvents = 0;
    window.addEventListener("ultradia-sprint-completed", () => {
      window.__sprintCompletionEvents += 1;
    });
  });

  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);
  fixture.resolveSave(0, { detail: "temporary failure" }, 503);
  await expect(page.getByTestId("today-sprint-save-error")).toContainText("Couldn't save your Sprint");
  await expect(finishButton(page)).toHaveText("Retry saving");
  await expect(activeTimer(page)).toBeVisible();
  await expect(resumeButton(page)).toBeDisabled();
  await openSprintOptions(page);
  await expect(discardButton(page)).toBeDisabled();
  expect(commitmentCompletionUpdates(fixture)).toHaveLength(0);
  expect(requestsFor(fixture, "/api/sprints/quick-complete", "POST")).toHaveLength(1);
  expect(requestsFor(fixture, "/api/sprints/local-unified-sprint/end", "POST")).toHaveLength(0);
  expect(await page.evaluate(() => window.__sprintCompletionEvents)).toBe(0);

  const firstPayload = fixture.pendingSaves[0].body;
  await page.getByTestId("today-progress-row").click();
  await page.getByTestId("today-panel-progress").getByRole("button", { name: "Collapse", exact: true }).click();
  await expect(finishButton(page)).toHaveText("Retry saving");

  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(2);
  expect(fixture.pendingSaves[1].body).toEqual(firstPayload);
  fixture.resolveSave(1, { log_id: "local-sprint-log-1", total_sprints_completed: 4 });

  await expect(activeTimer(page)).toHaveCount(0);
  expect(fixture.commitmentState[0].completed).toBe(false);
  expect(commitmentCompletionUpdates(fixture)).toHaveLength(0);
  expect(await page.evaluate(() => window.__sprintCompletionEvents)).toBe(1);
  const saveRequests = requestsFor(fixture, "/api/sprints/quick-complete", "POST");
  expect(saveRequests).toHaveLength(2);
  expect(saveRequests[0].body.completion_event_id).toBeTruthy();
  expect(saveRequests[0].body).toEqual(saveRequests[1].body);
});

test("Finish Sprint keeps the timer while a save is delayed and ignores duplicate clicks", async ({ page }) => {
  const fixture = await launchSprint(page);
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);

  const finish = finishButton(page);
  await expect(finish).toBeDisabled();
  await expect(finish).toHaveText("Saving Sprint…");
  await expect(activeTimer(page)).toBeVisible();
  await openSprintOptions(page);
  await expect(discardButton(page)).toBeDisabled();
  await finish.click({ force: true });
  await expect.poll(() => requestsFor(fixture, "/api/sprints/quick-complete", "POST").length).toBe(1);
  expect(commitmentCompletionUpdates(fixture)).toHaveLength(0);
  expect(requestsFor(fixture, "/api/sprints/local-unified-sprint/end", "POST")).toHaveLength(0);

  fixture.resolveSave(0, { log_id: "local-sprint-log-delayed", total_sprints_completed: 4 });
  await expect(activeTimer(page)).toHaveCount(0);
  await expect.poll(() => requestsFor(fixture, "/api/sprints/local-unified-sprint/end", "POST").length).toBe(1);
  expect(requestsFor(fixture, "/api/sprints/quick-complete", "POST")).toHaveLength(1);
});

test("Commitment done advances to the next action without counting an unfinished Sprint", async ({ page }) => {
  const fixture = await launchSprint(page, { includeNextTask: true });
  const nextTitle = fixture.commitmentState[1].title;
  await openSprintOptions(page);
  await doneButton(page).click();
  await expect.poll(() => commitmentCompletionUpdates(fixture).length).toBe(1);
  await expect(page.getByTestId("today-working-on")).toContainText(nextTitle);
  await expect(activeTimer(page)).toBeVisible();
  expect(fixture.commitmentState[0].completed).toBe(true);
  expect(fixture.pendingSaves).toHaveLength(0);
  await expect(savedFeedback(page)).toHaveCount(0);
  expect(requestsFor(fixture, "/api/sprints/local-unified-sprint/end", "POST")).toHaveLength(0);
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);
  fixture.resolveSave(0, { log_id: "local-sprint-log-continue", total_sprints_completed: 4 });
  await expect(activeTimer(page)).toHaveCount(0);
  await expect(savedFeedback(page)).toContainText(nextTitle);
  const saveIndex = fixture.requests.findIndex((request) => request.path === "/api/sprints/quick-complete");
  const commitmentIndex = fixture.requests.findIndex(
    (request) => request.path === `/api/commitments/${COMMITMENT_ID}`
      && request.method === "PUT"
      && (request.body?.completed === true || request.body?.status === "completed"),
  );
  expect(saveIndex).toBeGreaterThanOrEqual(0);
  expect(commitmentIndex).toBeLessThan(saveIndex);
  expect(fixture.commitmentState[0].completed).toBe(true);
  expect(fixture.commitmentState[1].completed).toBe(false);
  expect(fixture.savedSprints.size).toBe(1);
});

test("a failed Commitment done keeps the current action and retries without a phantom Sprint", async ({ page }) => {
  const fixture = await launchSprint(page, {
    includeNextTask: true,
    failCommitmentDoneOnce: true,
  });

  await page.evaluate(() => {
    window.__sprintCompletionEvents = 0;
    window.addEventListener("ultradia-sprint-completed", () => {
      window.__sprintCompletionEvents += 1;
    });
  });

  await openSprintOptions(page);
  await doneButton(page).click();
  await expect.poll(() => commitmentCompletionUpdates(fixture).length).toBe(1);
  await expect(page.getByTestId("today-working-on")).toContainText(TASK_TITLE);
  await expect(page.getByText('Couldn’t mark that Commitment done. Try again.', { exact: true })).toBeVisible();
  await expect(activeTimer(page)).toBeVisible();
  await expect(doneButton(page)).toBeEnabled();
  expect(requestsFor(fixture, "/api/sprints/quick-complete", "POST")).toHaveLength(0);
  expect(commitmentCompletionUpdates(fixture)).toHaveLength(1);
  expect(fixture.commitmentState[0].completed).toBe(false);
  expect(await page.evaluate(() => window.__sprintCompletionEvents)).toBe(0);
  await expect(savedFeedback(page)).toHaveCount(0);
  await doneButton(page).click();
  await expect.poll(() => commitmentCompletionUpdates(fixture).length).toBe(2);
  await expect(page.getByTestId("today-working-on")).toContainText(fixture.commitmentState[1].title);
  expect(fixture.pendingSaves).toHaveLength(0);
  expect(fixture.commitmentState[0].completed).toBe(true);
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);
  fixture.resolveSave(0, { log_id: "local-sprint-log-commitment-retry", total_sprints_completed: 4 });
  await expect(activeTimer(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__sprintCompletionEvents)).toBe(1);
  await expect(savedFeedback(page)).toBeVisible();
  expect(fixture.savedSprints.size).toBe(1);
});

for (const width of [1280, 390]) {
  test(`discard asks before losing unsaved focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const fixture = await launchSprint(page);
    await openSprintOptions(page);
    page.once("dialog", dialog => dialog.dismiss());
    await discardButton(page).click();
    await expect(activeTimer(page)).toBeVisible();
    expect(requestsFor(fixture, "/api/sprints/quick-complete", "POST")).toHaveLength(0);
    page.once("dialog", dialog => dialog.accept());
    await discardButton(page).click();
    await expect(activeTimer(page)).toHaveCount(0);
    expect(fixture.commitmentState[0].completed).toBe(false);
    expect(requestsFor(fixture, "/api/sprints/quick-complete", "POST")).toHaveLength(0);
  });
}

test("reload continues a running deadline and finishes the same segment", async ({ page }) => {
  const fixture = await launchSprint(page);
  await expect.poll(async () => {
    const s = await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-member-sprint-v1:local-sprint-member")));
    return s?.focusSeconds || 0;
  }).toBeGreaterThan(0);
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-member-sprint-v1:local-sprint-member")));
  await page.reload();
  await expect(pauseButton(page)).toBeVisible();
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-member-sprint-v1:local-sprint-member")));
  expect(after.activeTask.completionEventId).toBe(before.activeTask.completionEventId);
  expect(after.focusSeconds).toBeGreaterThanOrEqual(before.focusSeconds);
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);
  expect(fixture.pendingSaves[0].body.completion_event_id).toBe(before.activeTask.completionEventId);
  fixture.resolveSave(0, { log_id: "restored-log", total_sprints_completed: 4 });
  await expect(activeTimer(page)).toHaveCount(0);
  expect(commitmentCompletionUpdates(fixture)).toHaveLength(0);
});

test("an explicitly paused Sprint stays paused after reload", async ({ page }) => {
  await launchSprint(page);
  await pauseButton(page).click();
  await expect(resumeButton(page)).toBeVisible();
  const before = await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-member-sprint-v1:local-sprint-member")));
  await page.reload();
  await expect(resumeButton(page)).toBeVisible();
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-member-sprint-v1:local-sprint-member")));
  expect(after.activeTask.completionEventId).toBe(before.activeTask.completionEventId);
  expect(after.focusSeconds).toBe(before.focusSeconds);
});

test("a lost save response keeps the original retry payload through reload", async ({ page }) => {
  const fixture = await launchSprint(page);
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);
  const original = fixture.pendingSaves[0].body;
  fixture.loseSaveResponse(0);
  await expect(page.getByTestId("today-sprint-save-error")).toContainText("Couldn't save your Sprint");
  await page.reload();
  await expect(finishButton(page)).toHaveText("Retry saving");
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(2);
  expect(fixture.pendingSaves[1].body).toEqual(original);
  fixture.resolveSave(1, { log_id: "already-saved-log", total_sprints_completed: 4 });
  await expect(activeTimer(page)).toHaveCount(0);
  expect(fixture.savedSprints.size).toBe(1);
});

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`finish choices and confirmed feedback are clear at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const fixture = await launchSprint(page);
    await openSprintOptions(page);
    await expect(activeTimer(page)).toContainText("without changing your Commitments.");
    await expect(activeTimer(page)).toContainText("Keep the Sprint running.");
    await finishButton(page).click();
    await expect.poll(() => fixture.pendingSaves.length).toBe(1);
    await expect(page.getByRole("status").filter({ hasText: "Your timer is paused" })).toBeVisible();
    await expect(savedFeedback(page)).toHaveCount(0);
    fixture.resolveSave(0, { log_id: "confirmed-finish", total_sprints_completed: 4 });
    await expect(savedFeedback(page)).toContainText(TASK_TITLE);
    await expect(page.getByText("Sprint saved", { exact: true })).toBeVisible();
    await expect(page.getByTestId("today-sprint-saved")).toHaveCSS("opacity", "1");
    await expect(page.getByTestId("today-sprint-saved").locator("..")).toHaveCSS("opacity", "1");
    await page.screenshot({ path: `/tmp/sprint-finish-success-${viewport.width}.png` });
    expect(fixture.savedSprints.size).toBe(1);
    expect(fixture.commitmentState[0].completed).toBe(false);
    await page.getByRole("button", { name: "Close Sprint saved", exact: true }).click();
    await expect(page.getByText(TASK_TITLE, { exact: true }).first()).toBeVisible();
  });
}

test("Commitment done moves on only after its delayed update is confirmed", async ({ page }) => {
  const fixture = await launchSprint(page, { delayCommitmentDone: true, includeNextTask: true });
  await openSprintOptions(page);
  await doneButton(page).click();
  await expect.poll(() => commitmentCompletionUpdates(fixture).length).toBe(1);
  await expect(page.getByTestId("today-working-on")).toContainText(TASK_TITLE);
  await expect(activeTimer(page)).toBeVisible();
  expect(fixture.pendingSaves).toHaveLength(0);
  await expect(savedFeedback(page)).toHaveCount(0);
  expect(fixture.commitmentState[0].completed).toBe(false);
  fixture.resolveCommitmentDone();
  await expect(page.getByTestId("today-working-on")).toContainText(fixture.commitmentState[1].title);
  await expect(activeTimer(page)).toBeVisible();
  await expect(savedFeedback(page)).toHaveCount(0);
  expect(fixture.commitmentState[0].completed).toBe(true);
  expect(requestsFor(fixture, "/api/sprints/local-unified-sprint/end", "POST")).toHaveLength(0);
});

test("confirmed Sprint feedback survives unavailable recovery advice", async ({ page }) => {
  const fixture = await launchSprint(page, { failRecoveryAdvice: true });
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);
  fixture.resolveSave(0, { log_id: "saved-without-advice", total_sprints_completed: 4 });
  await expect(savedFeedback(page)).toContainText(TASK_TITLE);
  await expect(page.getByRole("button", { name: "Close Sprint saved", exact: true })).toBeVisible();
});

test("an unconfirmed successful HTTP response keeps the timer and offers the same save retry", async ({ page }) => {
  const fixture = await launchSprint(page);
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(1);
  fixture.resolveSave(0, {});
  await expect(page.getByTestId("today-sprint-save-error")).toContainText("Couldn't save your Sprint");
  await expect(activeTimer(page)).toBeVisible();
  await expect(savedFeedback(page)).toHaveCount(0);
  expect(fixture.savedSprints.size).toBe(0);
  await finishButton(page).click();
  await expect.poll(() => fixture.pendingSaves.length).toBe(2);
  expect(fixture.pendingSaves[1].body).toEqual(fixture.pendingSaves[0].body);
  fixture.resolveSave(1, { log_id: "confirmed-retry", total_sprints_completed: 4 });
  await expect(savedFeedback(page)).toContainText("Sprint saved");
  expect(fixture.savedSprints.size).toBe(1);
});

test("pause, resume and discard leave the Commitment open without saving focused time", async ({ page }) => {
  const fixture = await launchSprint(page);
  await pauseButton(page).click();
  await expect(resumeButton(page)).toBeEnabled();
  await resumeButton(page).click();
  await expect(pauseButton(page)).toBeEnabled();
  await openSprintOptions(page);
  page.once("dialog", dialog => dialog.accept());
  await discardButton(page).click();
  await expect(activeTimer(page)).toHaveCount(0);
  expect(fixture.savedSprints.size).toBe(0);
  expect(fixture.pendingSaves).toHaveLength(0);
  expect(fixture.commitmentState[0].completed).toBe(false);
  await expect.poll(() => requestsFor(fixture, "/api/sprints/local-unified-sprint/end", "POST").length).toBe(1);
});

test("two tabs finishing one restored segment send the same completion identity", async ({ page, context }) => {
  const first = await launchSprint(page);
  const secondPage = await context.newPage();
  const second = await installSprintFixture(secondPage);
  await secondPage.goto("/focus");
  await expect(pauseButton(secondPage)).toBeVisible();
  await finishButton(page).click();
  await expect.poll(() => first.pendingSaves.length).toBe(1);
  await finishButton(secondPage).click();
  await expect.poll(() => second.pendingSaves.length).toBe(1);
  expect(first.pendingSaves[0].body.completion_event_id).toBe(second.pendingSaves[0].body.completion_event_id);
  const response = { log_id: "one-shared-log", total_sprints_completed: 4 };
  first.resolveSave(0, response);
  second.resolveSave(0, response);
  await expect(activeTimer(page)).toHaveCount(0);
  await expect(activeTimer(secondPage)).toHaveCount(0);
});

test("pause and resume propagate between real tabs and a reload cannot restart a pause", async ({ page, context }) => {
  const fixture = await installSprintFixture(page);
  await page.goto("/focus");
  await expect(page.getByTestId("today-pause-resume")).toHaveText("Pause");
  const secondPage = await context.newPage();
  await installSprintFixture(secondPage);
  await secondPage.goto("/focus");
  await expect(secondPage.getByTestId("today-pause-resume")).toHaveText("Pause");
  await page.getByTestId("today-pause-resume").click();
  await expect(secondPage.getByTestId("today-pause-resume")).toHaveText("Resume");
  const read = () => page.evaluate(() => JSON.parse(
    localStorage.getItem("upsprint-member-sprint-v1:local-sprint-member"),
  ));
  const paused = await read();
  await secondPage.reload();
  await expect(secondPage.getByTestId("today-pause-resume")).toHaveText("Resume");
  expect((await read()).runningClock).toBeNull();
  expect((await read()).focusSeconds).toBe(paused.focusSeconds);
  await secondPage.getByTestId("today-pause-resume").click();
  await expect(page.getByTestId("today-pause-resume")).toHaveText("Pause");
  await secondPage.getByTestId("today-pause-resume").click();
  await expect(page.getByTestId("today-pause-resume")).toHaveText("Resume");
  expect(fixture.pendingSaves).toHaveLength(0);
});

test("a late save failure in another tab cannot revive a confirmed finish", async ({ page, context }) => {
  const first = await installSprintFixture(page);
  await page.goto("/focus");
  await expect(page.getByTestId("today-pause-resume")).toHaveText("Pause");
  const secondPage = await context.newPage();
  const second = await installSprintFixture(secondPage);
  await secondPage.goto("/focus");
  await expect(secondPage.getByTestId("today-pause-resume")).toHaveText("Pause");
  await page.getByTestId("today-finish-sprint").click();
  await expect.poll(() => first.pendingSaves.length).toBe(1);
  await expect(secondPage.getByTestId("today-pause-resume")).toHaveText("Resume");
  await secondPage.getByTestId("today-finish-sprint").click();
  await expect.poll(() => second.pendingSaves.length).toBe(1);
  expect(second.pendingSaves[0].body).toEqual(first.pendingSaves[0].body);
  // Confirm the active retry, then deliver the stale error from the first.
  second.resolveSave(0, { log_id: "confirmed-from-first-tab", total_sprints_completed: 4 });
  await expect(idleStart(page)).toBeVisible();
  await expect(idleStart(secondPage)).toBeVisible();
  first.resolveSave(0, { detail: "late failure" }, 503);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem(
    "upsprint-member-sprint-v1:local-sprint-member",
  ))).toBeNull();
});

for (const lockMode of ['Web Locks', 'IndexedDB fallback']) {
 for (const oneScreenToday of [false, true]) {
  test(`two real tabs emit each phase cue once using ${lockMode}, inline recovery ${oneScreenToday}`, async ({ page, context }) => {
    await context.addInitScript(({ fallback }) => {
      if (fallback) Object.defineProperty(navigator, 'locks', { value: undefined });
      const now = Date.now.bind(Date);
      Date.now = () => Number(localStorage.getItem('sprint-test-now')) || now();
      window.__phaseNotes = 0;
      window.AudioContext = class {
        state = 'running';
        currentTime = 0;
        destination = {};
        createOscillator() {
          return { type: '', frequency: {}, connect() {}, disconnect() {},
            start() { window.__phaseNotes += 1; }, stop() {} };
        }
        createGain() {
          return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {},
            exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} };
        }
      };
    }, { fallback: lockMode === 'IndexedDB fallback' });
    const first = await installSprintFixture(page, { oneScreenToday });
    await page.goto('/focus');
    await expect(page.getByTestId('today-pause-resume')).toHaveText('Pause');
    const secondPage = await context.newPage();
    const second = await installSprintFixture(secondPage, { oneScreenToday });
    await secondPage.goto('/focus');
    await expect(secondPage.getByTestId('today-pause-resume')).toHaveText('Pause');
    for (const tab of [page, secondPage]) {
      await tab.evaluate(() => document.dispatchEvent(new Event('pointerdown')));
    }
    const jumpToDeadline = () => page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('upsprint-member-sprint-v1:local-sprint-member'));
      localStorage.setItem('sprint-test-now', String(saved.runningClock.deadline));
    });
    const notes = async () => (await page.evaluate(() => window.__phaseNotes)) +
      (await secondPage.evaluate(() => window.__phaseNotes));
    await jumpToDeadline();
    await expect.poll(notes).toBe(2); // Recovery's two soft notes, not four.
    await expect(page.getByTestId('today-skip-break')).toBeVisible();
    await expect(secondPage.getByTestId('today-skip-break')).toBeVisible();
    if (oneScreenToday) {
      // Today saves at the start of Recovery and shows an inline countdown.
      // The classic timer instead retains its second running deadline.
      await expect.poll(() => first.pendingSaves.length + second.pendingSaves.length).toBeGreaterThan(0);
      const ids = [...first.pendingSaves, ...second.pendingSaves].map(save => save.body.completion_event_id);
      expect(new Set(ids).size).toBe(1);
      for (const fixture of [first, second]) {
        fixture.pendingSaves.forEach((_, index) => fixture.resolveSave(index, {
          log_id: 'inline-recovery-save', total_sprints_completed: 4,
        }));
      }
      await expect(idleStart(page)).toBeVisible();
      await expect(idleStart(secondPage)).toBeVisible();
      expect(await notes()).toBe(2);
    } else {
      await jumpToDeadline();
      await expect.poll(notes).toBe(5); // One three-note end cue.
      await expect(page.getByTestId('today-pause-resume')).toHaveText('Resume');
      await expect(secondPage.getByTestId('today-pause-resume')).toHaveText('Resume');
      expect(first.pendingSaves).toHaveLength(0);
      expect(second.pendingSaves).toHaveLength(0);
    }
  });
 }
}

test("a pending checkpoint flush in another tab does not discard a successful Finish response", async ({ page, context }) => {
  const first = await installSprintFixture(page);
  await page.goto('/focus');
  await expect(page.getByTestId('today-pause-resume')).toHaveText('Pause');
  const secondPage = await context.newPage();
  const second = await installSprintFixture(secondPage);
  await secondPage.goto('/focus');
  await expect(secondPage.getByTestId('today-pause-resume')).toHaveText('Pause');
  await page.getByTestId('today-finish-sprint').click();
  await expect.poll(() => first.pendingSaves.length).toBe(1);
  await expect(secondPage.getByTestId('today-pause-resume')).toHaveText('Resume');
  await secondPage.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  // Acquiring the same lock ensures the flush finished before its response.
  await secondPage.evaluate(() => navigator.locks.request(
    'upsprint-member-sprint:local-sprint-member', () => {},
  ));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  first.resolveSave(0, { log_id: 'confirmed-without-retry', total_sprints_completed: 4 });
  await expect(idleStart(page)).toBeVisible();
  await expect(idleStart(secondPage)).toBeVisible();
  expect(first.pendingSaves).toHaveLength(1);
  expect(second.pendingSaves).toHaveLength(0);
});
