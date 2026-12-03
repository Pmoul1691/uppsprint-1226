const { test, expect, devices } = require("@playwright/test");

const { userAgent, viewport, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
test.use({ userAgent, viewport, deviceScaleFactor, isMobile, hasTouch });

const TOKEN = "local-focus-project-picker-token";
const MEMBER = {
  user_id: "local-focus-member",
  id: "local-focus-member",
  name: "Local Focus Member",
  first_name: "Local",
  email: "focus@example.test",
  total_sprints_completed: 3,
  requires_checkout: false,
  is_coach: false,
  entitlements: { pro: true },
};

const PROFILE = {
  ...MEMBER,
  onboarding_completed: true,
  current_streak: 2,
  current_streak_days: 2,
  completion_rate: 80,
  total_commitments_completed: 6,
  team_id: null,
  do_not_disturb: true,
};

const PROJECTS = [
  { project_id: "project-alpha", name: "Alpha launch", color: "#C5221F" },
  { project_id: "project-beta", name: "Beta follow-up", color: "#6F9698" },
];

const COMMITMENTS = [
  {
    id: "focus-commitment-assigned",
    title: "Prepare the launch brief",
    description: "A commitment with an existing project.",
    priority: "high",
    category: "creative",
    sprint_slot: 1,
    completed: false,
    project_id: "project-alpha",
  },
  {
    id: "focus-commitment-unassigned",
    title: "Send the follow-up",
    description: "A commitment without a project.",
    priority: "medium",
    category: "admin",
    sprint_slot: 1,
    completed: false,
    project_id: null,
  },
];

async function fulfillJson(route, value, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(value),
  });
}

async function installFocusFixture(page, projectUpdates) {
  await page.addInitScript(({ token }) => {
    localStorage.setItem("ultradia-token", token);
    localStorage.setItem("ultradia-dark-mode", "false");
    localStorage.setItem(
      "ultradia-countdown-last-shown",
      `${new Date().getFullYear()}-${new Date().getMonth() + 1}-${new Date().getDate()}`,
    );
    sessionStorage.clear();
  }, { token: TOKEN });

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;

    if (path === "/api/auth/me") return fulfillJson(route, MEMBER);
    if (path === "/api/profile/me") return fulfillJson(route, PROFILE);
    if (path === "/api/commitments" && request.method() === "GET") {
      return fulfillJson(route, COMMITMENTS);
    }
    if (path === "/api/projects") return fulfillJson(route, { projects: PROJECTS });
    if (path.startsWith("/api/commitments/") && request.method() === "PUT") {
      projectUpdates.push({
        id: path.split("/").pop(),
        body: request.postDataJSON(),
      });
      return fulfillJson(route, { ok: true });
    }
    if (path === "/api/profile/completion") return fulfillJson(route, {
      complete: true,
      fields: {
        first_name: MEMBER.first_name,
        last_name: "Member",
        occupation: "Independent professional",
        timezone: "UTC",
      },
      google_prompt: { eligible: false, connected: false },
    });
    if (path === "/api/user/preferences") return fulfillJson(route, {});
    if (path === "/api/tasks/sync") return fulfillJson(route, { status: "disabled" });
    if (path === "/api/onboarding/checklist") {
      return fulfillJson(route, { complete: true, items: [], done: 0, total: 0 });
    }
    if (path === "/api/sprint-plans/config") return fulfillJson(route, { enabled: true });
    if (path === "/api/people/config") return fulfillJson(route, { enabled: false });
    if (path === "/api/experiences/config") return fulfillJson(route, { enabled: false });
    if (path === "/api/operating-plans/config") return fulfillJson(route, { enabled: true });
    if (path === "/api/live-rooms/peek") return fulfillJson(route, { rooms: [], total_live: 0 });
    if (path === "/api/live-rooms") return fulfillJson(route, { rooms: [] });
    if (path === "/api/coworking/overview") {
      return fulfillJson(route, { live_rooms: [], today: [], recent: [] });
    }
    if (path === "/api/scheduled-rooms" || path === "/api/scheduled-rooms/history") {
      return fulfillJson(route, { scheduled_rooms: [], rooms: [] });
    }
    if (path === "/api/cowork/schedule") {
      return fulfillJson(route, { date: "2026-09-01", rooms: [], slots: [], my_slots: [], open_slots: [] });
    }
    if (request.method() !== "GET") return fulfillJson(route, { ok: true });
    return fulfillJson(route, {});
  });
}

async function dispatchTouch(page, locator, type, point = { x: 20, y: 20 }) {
  await locator.evaluate((node, { eventType, clientX, clientY }) => {
    const touch = new Touch({
      identifier: 1,
      target: node,
      clientX,
      clientY,
      pageX: clientX,
      pageY: clientY,
      screenX: clientX,
      screenY: clientY,
    });
    const touches = eventType === "touchend" || eventType === "touchcancel" ? [] : [touch];
    node.dispatchEvent(new TouchEvent(eventType, {
      bubbles: true,
      cancelable: true,
      touches,
      changedTouches: [touch],
    }));
  }, { eventType: type, clientX: point.x, clientY: point.y });
}

test("project picker taps stay out of touch drag while scrolling and long-press drag remain available", async ({ page }) => {
  const projectUpdates = [];
  await installFocusFixture(page, projectUpdates);
  await page.goto("/focus");

  const focusPage = page.getByTestId("focus-page");
  await expect(focusPage).toBeVisible();
  const assignedBadge = page.getByTestId("project-badge-focus-commitment-assigned");
  const unassignedBadge = page.getByTestId("project-add-focus-commitment-unassigned");
  await expect(assignedBadge).toBeVisible();
  await expect(unassignedBadge).toBeVisible();

  // A held touch on the project badge must not reach TouchSensor. Without the
  // touchstart guard this waits past the 200ms drag activation delay.
  await dispatchTouch(page, assignedBadge, "touchstart");
  await page.waitForTimeout(250);
  await expect(page.getByTestId("drag-overlay-focus-commitment-assigned")).toHaveCount(0);
  await dispatchTouch(page, assignedBadge, "touchend");

  // A normal phone tap opens the picker, not the card's start-task action.
  await assignedBadge.tap();
  await expect(page.getByTestId("project-picker-focus-commitment-assigned")).toBeVisible();
  await expect(page.getByTestId("active-task-timer")).toHaveCount(0);

  await page.getByTestId("project-pick-focus-commitment-assigned-project-beta").tap();
  await expect.poll(() => projectUpdates).toContainEqual({
    id: "focus-commitment-assigned",
    body: { project_id: "project-beta" },
  });

  // The unassigned affordance uses the same touch-safe path.
  await unassignedBadge.tap();
  await expect(page.getByTestId("project-picker-focus-commitment-unassigned")).toBeVisible();

  // Resting cards keep native vertical scrolling, while a long press on the
  // card itself still activates the touch drag sensor.
  const draggable = page.getByTestId("draggable-commitment-focus-commitment-unassigned");
  await expect(draggable).toHaveCSS("touch-action", "pan-y");
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollBefore);

  await dispatchTouch(page, draggable, "touchstart");
  await page.waitForTimeout(250);
  await expect(page.getByTestId("drag-overlay-focus-commitment-unassigned")).toBeVisible();
  await dispatchTouch(page, draggable, "touchend");
});
