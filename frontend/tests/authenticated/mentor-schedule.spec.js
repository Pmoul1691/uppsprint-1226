const { test, expect } = require("@playwright/test");

for (const width of [1280, 390]) {
  test(`RG workspace links open the right coaching section and return at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page, "member");
    const space = { space_id: "rg", name: "The RG Group", is_member: true, can_manage: false };
    await page.route("**/api/group-spaces**", async route => {
      const result = new URL(route.request().url()).pathname === "/api/group-spaces"
        ? { spaces: [space], can_setup: false }
        : { space, is_member: true, can_manage: false,
          week: { start: "2026-10-26", end: "2026-11-02", is_current: true },
          members: [], my_commitments: [] };
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(result) });
    });
    await page.goto("/group-spaces/rg");
    const navigation = page.getByRole("navigation", { name: "Room navigation" });
    await expect(navigation.getByRole("link", { name: "Shared progress" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("workspace-navigation.png"), fullPage: true });
    await navigation.getByRole("link", { name: "Classroom", exact: true }).click();
    await expect(page).toHaveURL(/\/coaching-week\?space=rg#classroom$/);
    await expect(page.locator("#classroom")).toBeFocused();
    await expect(page.getByTestId("rg-classroom")).toBeVisible();
    await page.getByTestId("coaching-back-space").click();
    await expect(page).toHaveURL(/\/group-spaces\/rg$/);
    await navigation.getByRole("link", { name: "Mentors", exact: true }).click();
    await expect(page).toHaveURL(/\/coaching-week\?space=rg#mentors$/);
    await expect(page.locator("#mentors")).toBeFocused();
    await expect(page.getByTestId("request-mentor-booking-mentor")).toBeVisible();
    await page.reload();
    await expect(page.locator("#mentors")).toBeFocused();
    await page.getByTestId("coaching-back-space").click();
    await navigation.getByRole("link", { name: "Shared progress", exact: true }).click();
    await expect(page.getByTestId("group-week-summary")).toBeInViewport();
  });
}

async function fixture(page, role) {
  const state = { url: "", sessions: [], revoked: false, bookings: 0, joins: 0,
    syncEnabled: false, appointments: [], checkedAt: null, syncFails: false };
  const current = Date.now();
  const live = {
    session_id: "office-live", mentor_id: "mentor", mentor_name: "Assigned Mentor",
    starts_at: new Date(current - 60000).toISOString(),
    ends_at: new Date(current + 3600000).toISOString(), joined: false,
  };
  await page.addInitScript(() => {
    localStorage.setItem("ultradia-token", "local-mentor-fixture");
    localStorage.setItem("ultradia-dark-mode", "false");
  });
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const json = (value, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/api/auth/me") return json({ user_id: role, name: "Pilot Member" });
    if (path === "/api/profile/completion") return json({
      complete: true,
      fields: { first_name: "Pilot", last_name: "Member", occupation: "Agent", timezone: "UTC" },
      google_prompt: { eligible: false, connected: false },
    });
    if (path === "/api/admin/check") return json({ is_admin: false });
    if (path === "/api/coaching-week/context") return json({
      enabled: true, role, self_user_id: role, is_platform_admin: false,
      organization: { name: "RG Group", organization_id: "rg" }, members: [],
    });
    if (path === "/api/coaching-week/summary") return json({ members: [], totals: {} });
    if (path === "/api/coaching-week/mentors/schedule") {
      if (state.revoked) return json({ detail: "Your pilot membership has ended." }, 403);
      return json({
        can_manage: role === "coach",
        own_settings: role === "coach" ? { calendly_url: state.url, sync_enabled: state.syncEnabled } : null,
        own_sessions: role === "coach" ? state.sessions : [],
        mentors: role === "member" ? [{ mentor_id: "mentor", name: "Assigned Mentor", booking_available: true,
          sync_enabled: state.syncEnabled, appointments: state.appointments, checked_at: state.checkedAt }] : [],
        office_hours: role === "member" ? [live] : [],
        participation: role === "leader" ? { office_hour_joins: 3, booking_requests: 2,
          verified_bookings: { booked: 2, canceled: 1, rescheduled: 1 } } : null,
      });
    }
    if (path === "/api/coaching-week/mentors/settings" && method === "PUT") {
      state.url = route.request().postDataJSON().calendly_url;
      state.syncEnabled = false;
      return json({ ok: true });
    }
    if (path === "/api/coaching-week/mentors/calendly/authorize") {
      state.syncEnabled = method === "POST";
      return json({ ok: true });
    }
    if (path === "/api/coaching-week/mentors/mentor/sync" && method === "POST") {
      if (state.syncFails) return json({ detail: "Calendly could not be checked. Your last verified state is unchanged." }, 502);
      state.checkedAt = new Date().toISOString();
      state.appointments = [{ state: "booked", starts_at: new Date(current + 3600000).toISOString(),
        ends_at: new Date(current + 5400000).toISOString(), previous_time: false }];
      return json({ ok: true });
    }
    if (path === "/api/coaching-week/mentors/office-hours" && method === "POST") {
      const body = route.request().postDataJSON();
      state.sessions.push({ ...body, session_id: "new-office", status: "active" });
      return json({ session_id: "new-office" });
    }
    if (path === "/api/coaching-week/mentors/office-hours/new-office" && method === "DELETE") {
      state.sessions = [];
      return json({ ok: true });
    }
    if (path === "/api/coaching-week/mentors/mentor/booking") {
      state.bookings += 1;
      return json({ url: "https://calendly.com/pilot/mentor" });
    }
    if (path === "/api/coaching-week/mentors/office-hours/office-live/join") {
      state.joins += 1;
      return json({ url: "https://meet.google.com/pilot-office" });
    }
    return json({});
  });
  // Never contact an external calendar or meeting during a fixture UI test.
  await page.route("https://calendly.com/**", (route) => route.fulfill({ body: "<h1>Calendly booking</h1>", contentType: "text/html" }));
  await page.route("https://meet.google.com/**", (route) => route.fulfill({ body: "<h1>Office hour</h1>", contentType: "text/html" }));
  return state;
}

test("mentor saves availability, reloads it, and creates and cancels office hours", async ({ page }) => {
  const state = await fixture(page, "coach");
  await page.goto("/coaching-week");
  await page.getByTestId("mentor-calendly-url").fill("https://calendly.com/pilot/mentor");
  await page.getByTestId("save-mentor-settings").click();
  await expect.poll(() => state.url).toBe("https://calendly.com/pilot/mentor");
  await page.reload();
  await expect(page.getByTestId("mentor-calendly-url")).toHaveValue(state.url);
  await page.getByTestId("mentor-office-hour-start").fill("2026-12-01T10:00");
  await page.getByTestId("mentor-office-hour-end").fill("2026-12-01T11:00");
  await page.getByTestId("mentor-office-hour-link").fill("https://meet.google.com/private-room");
  await page.getByTestId("add-mentor-office-hour").click();
  await expect(page.getByTestId("mentor-own-session-new-office")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("mentor-own-session-new-office")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByTestId("cancel-mentor-session-new-office").click();
  await expect(page.getByTestId("mentor-own-session-new-office")).toHaveCount(0);
});

test("mobile member can open authorized booking and live office hours", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await fixture(page, "member");
  await page.goto("/coaching-week");
  await expect(page.getByTestId("mentor-card-mentor").getByText("Assigned Mentor", { exact: true })).toBeVisible();
  await expect(page.getByTestId("join-mentor-office-hour-office-live")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("member-mobile.png"), fullPage: true });
  await page.getByTestId("request-mentor-booking-mentor").click();
  await expect(page).toHaveURL("https://calendly.com/pilot/mentor");
  expect(state.bookings).toBe(1);
  await page.goto("/coaching-week");
  await page.getByTestId("join-mentor-office-hour-office-live").click();
  await expect(page).toHaveURL("https://meet.google.com/pilot-office");
  expect(state.joins).toBe(1);
});

test("leader sees counts and no booking or meeting controls", async ({ page }) => {
  await fixture(page, "leader");
  await page.goto("/coaching-week");
  await expect(page.getByTestId("mentor-office-hour-join-count")).toHaveText("3");
  await expect(page.getByTestId("mentor-booking-request-count")).toHaveText("2");
  await expect(page.getByTestId("mentor-settings-form")).toHaveCount(0);
  await expect(page.locator('a[href*="calendly"], a[href*="meet.google"]')).toHaveCount(0);
  await expect(page.getByText("Assigned Mentor", { exact: true })).toHaveCount(0);
});

test("a failed access refresh clears private mentor settings and sessions", async ({ page }) => {
  const state = await fixture(page, "coach");
  state.url = "https://calendly.com/pilot/private";
  await page.goto("/coaching-week");
  await expect(page.getByTestId("mentor-calendly-url")).toHaveValue(state.url);
  state.revoked = true;
  await page.getByTestId("refresh-mentor-schedule").click();
  await expect(page.getByTestId("mentor-schedule-error")).toBeVisible();
  await expect(page.getByTestId("mentor-settings-form")).toHaveCount(0);
  await expect(page.locator('a[href*="calendly"]')).toHaveCount(0);
});

for (const width of [1280, 390]) {
  test(`merged booking verification keeps explicit consent and revocation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await fixture(page, "coach");
    state.url = "https://calendly.com/pilot/mentor";
    await page.goto("/coaching-week");
    const consent = page.getByTestId("mentor-calendly-authorize");
    await consent.click();
    await expect.poll(() => state.syncEnabled).toBe(true);
    await expect(consent).toContainText("Turn off");
    await page.reload();
    await expect(consent).toContainText("Turn off");
    await consent.click();
    await expect.poll(() => state.syncEnabled).toBe(false);
    await expect(consent).toContainText("Authorize");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test(`merged booking verification shows saved state and survives provider failure at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await fixture(page, "member");
    state.syncEnabled = true;
    await page.goto("/coaching-week");
    const check = page.getByTestId("check-mentor-booking-mentor");
    await check.click();
    await expect(page.getByTestId("mentor-appointment-booked")).toBeVisible();
    await expect(page.getByTestId("mentor-card-mentor")).toContainText("Last checked");
    await page.reload();
    await expect(page.getByTestId("mentor-appointment-booked")).toBeVisible();
    state.syncFails = true;
    await check.click();
    await expect(page.getByTestId("mentor-schedule").getByRole("alert")).toContainText("last verified state is unchanged");
    await expect(page.getByTestId("mentor-appointment-booked")).toBeVisible();
    await expect(check).toBeEnabled();
    await expect(page.getByTestId("mentor-card-mentor")).not.toContainText("private.example");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("verified-booking.png"), fullPage: true });
  });

  test(`merged leadership booking totals stay aggregate-only at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page, "leader");
    await page.goto("/coaching-week");
    const report = page.getByTestId("mentor-schedule-participation");
    await expect(report).toContainText("Verified booked");
    await expect(report).toContainText("Verified canceled");
    await expect(report).toContainText("Verified rescheduled");
    await expect(report).toContainText("Leaders see totals only");
    await expect(page.getByTestId("mentor-card-mentor")).toHaveCount(0);
    await expect(page.getByTestId("mentor-calendly-authorize")).toHaveCount(0);
    await expect(page.locator('a[href*="calendly"], a[href*="meet.google"]')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
