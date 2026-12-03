const { test, expect } = require("@playwright/test");

const TOKEN = "local-oneday-role-token";
const STUDENT = { user_id: "student-1", email: "sam@example.test", name: "Sam Student", role: "student", is_test_account: true };
const OTHER_STUDENT = { user_id: "student-2", email: "una@example.test", name: "Una Unassigned", role: "student" };
const MENTOR = { user_id: "mentor-1", name: "Maya Mentor", role: "mentor", staff_role: "mentor" };
const COHORT = { cohort_id: "cohort-1", name: "Local OneDay cohort", member_count: 3 };

for (const width of [1280, 390]) {
  test(`OneDay Founders opens safely once per member session at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = await installOneDayFixture(page, "student", {
      showFoundersWelcome: true,
      setupCompleted: true,
      userOverrides: { subscription_status: "trial_expired", requires_checkout: false },
    });
    await page.goto("/oneday");
    await expect(page.getByTestId("sprint-room-modal")).toContainText("OneDay Founders");
    await expect(page.getByTestId("sprint-room-media-audio")).toHaveClass(/bg-\[var\(--section-tint\)\]/);
    expect(fixture.calls.filter(call => call.method === "POST" && call.path.includes("/join"))).toEqual([]);
    await page.getByTestId("sprint-room-cancel-btn").click();
    await expect(page.getByTestId("sprint-room-modal")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("workspace-room-welcome")).toContainText("Your camera and microphone start off.");
    await expect(page.getByTestId("sprint-room-modal")).toHaveCount(0);
    await page.getByTestId("button-open-workspace-room").click();
    await expect(page.getByTestId("sprint-room-modal")).toContainText("OneDay Founders");
    await expect(page).not.toHaveURL(/\/pick-plan/);
  });
}

test("a signed-in visitor joins OneDay free without a code", async ({ page }) => {
  const fixture = await installOneDayFixture(page, "student", {
    showFoundersWelcome: true,
    userOverrides: { oneday_cohort_member: false },
  });
  await page.goto("/oneday");
  expect(fixture.calls.some(call => call.path === "/api/oneday/join")).toBe(false);
  await page.getByTestId("oneday-join").click();
  await expect(page.getByTestId("workspace-room-welcome")).toBeVisible();
  await expect(page.getByTestId("sprint-room-modal")).toBeVisible();
  expect(fixture.calls.some(call => call.path === "/api/oneday/join")).toBe(true);
  expect(fixture.calls.some(call => call.path.includes("/monthly-codes"))).toBe(false);
  await expect(page.getByTestId("input-oneday-access-code")).toHaveCount(0);
});

async function fulfillJson(route, value, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(value),
  });
}

function userFor(role) {
  const isMaster = role === "master";
  return {
    user_id: `${role}-browser-user`,
    id: `${role}-browser-user`,
    email: isMaster ? "peter@1691inc.com" : `${role}@example.test`,
    name: `${role[0].toUpperCase()}${role.slice(1)} Browser`,
    first_name: role[0].toUpperCase() + role.slice(1),
    requires_checkout: false,
    total_sprints_completed: 2,
    entitlements: { pro: true },
    oneday_cohort_member: true,
    oneday_is_mentor: role === "mentor",
    oneday_is_admin: role === "admin" || isMaster,
    oneday_is_owner: isMaster,
    is_admin: isMaster,
  };
}

async function installOneDayFixture(page, role, options = {}) {
  const user = { ...userFor(role), ...options.userOverrides };
  const calls = [];
  let setupCompleted = Boolean(options.setupCompleted);
  let helpRequests = [{
    request_id: "help-1",
    student_id: STUDENT.user_id,
    student: { name: STUDENT.name },
    message: "I need a useful next step.",
    status: "open",
    created_at: "2026-09-18T12:00:00Z",
  }];
  let cohorts = [COHORT];
  let roster = [MENTOR, STUDENT];
  let members = [MENTOR, STUDENT, OTHER_STUDENT];
  let assignments = [{
    assignment_id: "assignment-1",
    mentor_id: MENTOR.user_id,
    student_id: STUDENT.user_id,
  }];
  let invites = [{
    invite_id: "invite-1",
    status: "active",
    expires_at: "2026-10-18T12:00:00Z",
  }];

  await page.addInitScript(({ token, seedToken, postAuthRedirect, returningUserId }) => {
    if (seedToken) localStorage.setItem("ultradia-token", token);
    // Role fixtures model a returning member; first-entry tests leave this unset.
    if (returningUserId) sessionStorage.setItem(`oneday-founders-opened:${returningUserId}`, "true");
    if (postAuthRedirect) localStorage.setItem("ultradia-post-auth-redirect", postAuthRedirect);
    localStorage.setItem("ultradia-dark-mode", "false");
    const now = new Date();
    localStorage.setItem(
      "ultradia-countdown-last-shown",
      `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`,
    );
  }, {
    token: TOKEN,
    seedToken: options.seedToken !== false,
    postAuthRedirect: options.postAuthRedirect || null,
    returningUserId: options.showFoundersWelcome ? null : user.user_id,
  });

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    calls.push({ method, path, body: request.postDataJSON?.() || null });

    if (path === "/api/auth/email-link/request" && method === "POST") {
      return fulfillJson(route, {
        ok: true,
        dispatched: true,
        message: "Check your email for the sign-in link.",
      });
    }
    if (path === "/api/auth/handoff" && method === "POST") {
      expect(request.postDataJSON()).toEqual({ code: "oneday-sign-in-code" });
      return fulfillJson(route, {
        token: TOKEN, auth_method: "google_oauth",
        is_new_user: options.userOverrides?.total_sprints_completed === 0,
      });
    }
    if (request.headers().authorization !== `Bearer ${TOKEN}`) {
      return fulfillJson(route, { detail: "Not authenticated" }, 401);
    }
    if (path === "/api/auth/me") return fulfillJson(route, user);
    if (path === "/api/oneday/join" && method === "POST") {
      if (options.joinError) return fulfillJson(route, { detail: "Access unavailable" }, 403);
      user.oneday_cohort_member = true;
      user.requires_checkout = false;
      return fulfillJson(route, { ok: true });
    }
    if (path === "/api/oneday/monthly-codes/redeem" && method === "POST") {
      if (request.postDataJSON().code === "INVALID-CODE") {
        return fulfillJson(route, { detail: "Invalid code" }, 400);
      }
      user.oneday_cohort_member = true;
      return fulfillJson(route, { ok: true });
    }
    if (path === "/api/profile/me") {
      return fulfillJson(route, {
        ...user,
        onboarding_completed: true,
        timezone: "UTC",
        do_not_disturb: true,
      });
    }
    if (path === "/api/profile/completion") {
      return fulfillJson(route, {
        complete: true,
        fields: { first_name: user.first_name, last_name: "Browser", occupation: "Member", timezone: "UTC" },
        google_prompt: { eligible: false, connected: false },
      });
    }
    if (path === "/api/oneday/setup" && method === "GET") {
      return fulfillJson(route, {
        eligible: role === "student",
        setup_completed: setupCompleted,
        ...(setupCompleted ? { commitment: { title: "Send the first proposal" } } : {}),
      });
    }
    if (path === "/api/oneday/setup" && method === "POST") {
      const body = request.postDataJSON();
      setupCompleted = true;
      const nextByChoice = {
        join_lounge: { kind: "join_lounge", url: "/coworking?room=oneday-lounge" },
        start_room: { kind: "start_room", url: "/join/setup-room?t=setup-token" },
        work_private: { kind: "work_private", url: "/focus" },
      };
      return fulfillJson(route, {
        setup_completed: true,
        commitment: { title: body.commitment_title },
        next: nextByChoice[body.work_choice],
      });
    }
    if (path === "/api/oneday/setup/dismiss" && method === "POST") {
      return fulfillJson(route, { ok: true, eligible: false, setup_completed: false });
    }
    if (path === "/api/oneday/scoreboard") {
      return fulfillJson(route, {
        community: { focus_minutes: 180, sprints: 4, commitments_completed: 3, room_visits: 2 },
      });
    }
    if (path === "/api/oneday/mentor/home") {
      return fulfillJson(route, {
        mentor: { name: user.name },
        students: [STUDENT],
        open_help_requests: helpRequests.filter((item) => item.status === "open").length,
      });
    }
    if (path === `/api/oneday/students/${STUDENT.user_id}/progress`) {
      return fulfillJson(route, {
        student: STUDENT,
        totals: { commitments: 2, completed_commitments: 1, completed_sprints: 3 },
        commitments: [],
        completed_sprints: [],
        open_help_requests: helpRequests,
      });
    }
    if (path === "/api/oneday/help-requests" && method === "GET") {
      const status = url.searchParams.get("status");
      const visible = role === "student"
        ? helpRequests.filter((item) => item.student_id === user.user_id)
        : helpRequests;
      return fulfillJson(route, {
        requests: status && status !== "all"
          ? visible.filter((item) => item.status === status)
          : visible,
      });
    }
    if (path === "/api/oneday/help-requests" && method === "POST") {
      const body = request.postDataJSON();
      const created = {
        request_id: "help-created",
        student_id: user.user_id,
        message: body.message,
        status: "open",
        created_at: "2026-09-18T13:00:00Z",
      };
      helpRequests.push(created);
      return fulfillJson(route, created);
    }
    if (path.startsWith("/api/oneday/help-requests/") && method === "PATCH") {
      const id = path.split("/").pop();
      const body = request.postDataJSON();
      helpRequests = helpRequests.map((item) => item.request_id === id
        ? { ...item, status: body.status, mentor_response: body.response || item.mentor_response }
        : item);
      return fulfillJson(route, helpRequests.find((item) => item.request_id === id));
    }
    if (path === "/api/oneday/cohorts" && method === "GET") {
      return role === "admin"
        ? fulfillJson(route, { cohorts })
        : fulfillJson(route, { detail: "Administrator access required" }, 403);
    }
    if (path === "/api/oneday/cohorts" && method === "POST") {
      const created = { cohort_id: "cohort-created", name: request.postDataJSON().name, member_count: 0 };
      cohorts.push(created);
      return fulfillJson(route, created);
    }
    if (path === "/api/oneday/members") {
      return fulfillJson(route, { members });
    }
    if (path === `/api/oneday/members/${STUDENT.user_id}/delete-preview` && method === "GET") {
      return fulfillJson(route, {
        user_id: STUDENT.user_id,
        name: STUDENT.name,
        email: STUDENT.email,
        eligible: true,
        category: "test_account",
        reason: "Marked as a test account.",
        counts: {
          sprints_completed: 3,
          commitments_total: 2,
          commitments_open: 1,
          cowork_bookings: 0,
          plans: 0,
          circles: 0,
        },
      });
    }
    if (path === `/api/oneday/members/${STUDENT.user_id}/delete` && method === "POST") {
      roster = roster.filter((person) => person.user_id !== STUDENT.user_id);
      members = members.filter((person) => person.user_id !== STUDENT.user_id);
      assignments = assignments.filter((item) => item.student_id !== STUDENT.user_id);
      return fulfillJson(route, { ok: true, category: "test_account" });
    }
    if (path === `/api/oneday/cohorts/${COHORT.cohort_id}/roster` && method === "GET") {
      return fulfillJson(route, { members: roster });
    }
    if (path === `/api/oneday/cohorts/${COHORT.cohort_id}/roster` && method === "POST") {
      const person = [MENTOR, STUDENT, OTHER_STUDENT].find(
        (candidate) => candidate.user_id === request.postDataJSON().user_id,
      );
      roster.push({ ...person, role: request.postDataJSON().role });
      return fulfillJson(route, person);
    }
    if (path === "/api/oneday/assignments" && method === "GET") {
      return fulfillJson(route, { assignments });
    }
    if (path === "/api/oneday/assignments" && method === "POST") {
      const created = { assignment_id: "assignment-created", ...request.postDataJSON() };
      assignments.push(created);
      return fulfillJson(route, created);
    }
    if (path === "/api/oneday/mentor-invites" && method === "GET") {
      return role === "admin"
        ? fulfillJson(route, { invites })
        : fulfillJson(route, { detail: "Administrator access required" }, 403);
    }
    if (path === "/api/oneday/mentor-invites" && method === "POST") {
      const created = { invite_id: "invite-created", status: "active", url: "https://example.test/invite/local" };
      invites.push(created);
      return fulfillJson(route, created);
    }
    if (path === "/api/oneday/monthly-codes" && method === "GET") {
      return role === "master"
        ? fulfillJson(route, {
          period: "2026-09",
          timezone: "America/Chicago",
          expires_at: "2026-10-01T05:00:00Z",
          codes: [
            { kind: "member", code: "OD-MEMBER-202609-LOCAL", max_uses: 200, remaining_uses: 200 },
            { kind: "mentor", code: "OD-MENTOR-202609-LOCAL", max_uses: 200, remaining_uses: 199 },
            { kind: "admin", code: "OD-ADMIN-202609-LOCAL", max_uses: 200, remaining_uses: 198 },
          ],
        })
        : fulfillJson(route, { detail: "Owner account required" }, 403);
    }
    if (path === "/api/presence/heartbeat") return fulfillJson(route, { ok: true });
    if (method !== "GET") return fulfillJson(route, { ok: true });
    return fulfillJson(route, {});
  });

  return { calls, user };
}

for (const width of [1280, 390]) {
  test(`mentor invitation keeps explicit acceptance and the OneDay return path at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = await installOneDayFixture(page, 'mentor', {
      setupCompleted: true,
      userOverrides: { oneday_cohort_member: false },
    });
    let accepted = 0;
    await page.route('**/api/oneday/mentor-invites/review-invitation', route => fulfillJson(route, {
      valid: true, expires_at: '2026-12-31T23:59:59Z',
    }));
    await page.route('**/api/oneday/mentor-invites/review-invitation/accept', route => {
      expect(route.request().method()).toBe('POST');
      expect(route.request().headers().authorization).toBe(`Bearer ${TOKEN}`);
      accepted += 1;
      fixture.user.oneday_cohort_member = true;
      return fulfillJson(route, { ok: true });
    });
    await page.goto('/mentor/review-invitation');
    await expect(page.getByRole('heading', { name: 'Join as a mentor.' })).toBeVisible();
    expect(accepted).toBe(0);
    await page.getByRole('button', { name: 'Accept mentor invitation' }).click();
    await expect(page).toHaveURL(/\/oneday$/);
    await expect(page.getByTestId('today-timer-panel')).toBeVisible();
    expect(accepted).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(fixture.calls.some(call => /\/oneday\/(mentor\/home|admin\/home|cohorts|assignments|monthly-codes)/.test(call.path))).toBe(false);
  });
}

test("the OneDay mobile hero keeps its account action in the first viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/me") {
      return fulfillJson(route, { detail: "Not authenticated" }, 401);
    }
    if (path === "/api/stats/public") {
      return fulfillJson(route, { total_sprints: 0 });
    }
    return fulfillJson(route, {});
  });
  await page.goto("/oneday");

  await expect(page.locator("h1")).toContainText("Disconnection and underperformance quietly cost businesses more than almost anything else.");
  const createAccount = page.getByTestId("oneday-access-create-account");
  await expect(createAccount).toBeVisible();
  const box = await createAccount.boundingBox();
  expect(box).toBeTruthy();
  expect(box.y + box.height).toBeLessThanOrEqual(844);
});

test("a student creates and closes only their own help request without staff controls", async ({ page }) => {
  const fixture = await installOneDayFixture(page, "student");
  await page.goto("/oneday");

  await expect(page.getByTestId("community-summary")).toBeVisible();
  await expect(page.getByTestId("today-timer-panel")).toBeVisible();
  await expect(page.getByTestId("button-open-rooms")).toBeVisible();
  await expect(page.getByTestId("admin-controls")).toHaveCount(0);
  await expect(page.getByText("Your students", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("button-create-mentor-invite")).toHaveCount(0);
  await page.getByRole("button", { name: "More navigation and account", exact: true }).click();
  await expect(page.getByTestId("oneday-admin-dashboard-btn")).toHaveCount(0);
  await expect(page.getByTestId("mobile-more-admin")).toHaveCount(0);
  await page.getByRole("button", { name: "Close menu", exact: true }).click({ position: { x: 2, y: 2 } });

  await page.getByTestId("input-help-message").fill("Please help me choose the next Commitment.");
  await page.getByTestId("button-create-help-request").click();
  await expect(page.getByTestId("help-request-help-created")).toBeVisible();
  await page.getByTestId("button-close-own-request-help-created").click();
  await expect(page.getByText("Request closed.", { exact: true })).toBeVisible();

  expect(fixture.calls).toEqual(expect.arrayContaining([
    expect.objectContaining({ method: "POST", path: "/api/oneday/help-requests" }),
    expect.objectContaining({ method: "PATCH", path: "/api/oneday/help-requests/help-created" }),
  ]));
  expect(fixture.calls.find((call) => call.path === "/api/oneday/cohorts")).toBeUndefined();
  await page.getByTestId("button-open-rooms").click();
  await expect(page).toHaveURL(/\/oneday$/);
  await expect(page.getByTestId("coworking-hero")).toBeVisible();
});

test("a first-time student can name focused work and choose a OneDay room", async ({ page }) => {
  const fixture = await installOneDayFixture(page, "student");
  await page.goto("/oneday");

  await expect(page.getByTestId("oneday-first-login-setup")).toBeVisible();
  await page.getByTestId("input-oneday-commitment-title").fill("Send the first proposal");
  await expect(page.getByTestId("oneday-setup-next-step")).toContainText(
    "Next, choose how you want to work.",
  );
  await expect(page.getByTestId("oneday-setup-next-step")).toContainText(
    "Send the first proposal",
  );
  await page.getByTestId("select-oneday-work-context").selectOption("building_business");
  await page.getByTestId("choice-oneday-work-join_lounge").click();
  await expect(page.getByTestId("button-submit-oneday-setup")).toHaveText(
    "Continue to OneDay Founders",
  );
  await page.getByTestId("button-submit-oneday-setup").click();

  expect(fixture.calls).toEqual(expect.arrayContaining([
    expect.objectContaining({
      method: "POST",
      path: "/api/oneday/setup",
      body: {
        commitment_title: "Send the first proposal",
        work_choice: "join_lounge",
        work_context: "building_business",
      },
    }),
  ]));
  await expect(page).toHaveURL(/\/coworking\?room=oneday-lounge$/);
});

test("a returning completed student sees the community without setup", async ({ page }) => {
  await installOneDayFixture(page, "student", { setupCompleted: true });
  await page.goto("/oneday");

  await expect(page.getByTestId("oneday-first-login-setup")).toHaveCount(0);
  await expect(page.getByTestId("community-summary")).toBeVisible();
});

test("a first-time student can start private focus without another setup screen", async ({ page }) => {
  const fixture = await installOneDayFixture(page, "student");
  await page.goto("/oneday");

  await page.getByTestId("input-oneday-commitment-title").fill("Finish the customer interview outline");
  await page.getByTestId("choice-oneday-work-work_private").click();
  await page.getByTestId("button-submit-oneday-setup").click();

  await expect(page).toHaveURL(/\/focus$/);
  const handoff = await page.evaluate(() => JSON.parse(localStorage.getItem("ultradia-autostart-sprint")));
  expect(handoff).toEqual(expect.objectContaining({
    title: "Finish the customer interview outline",
    duration: 45,
  }));
  expect(fixture.calls.find((call) => call.path === "/api/profile/completion")).toBeUndefined();
});

test("a first-time student can create their own room and go straight to its join page", async ({ page }) => {
  await installOneDayFixture(page, "student");
  await page.goto("/oneday");

  await page.getByTestId("input-oneday-commitment-title").fill("Prepare tomorrow's product demo");
  await page.getByTestId("choice-oneday-work-start_room").click();
  await page.getByTestId("button-submit-oneday-setup").click();

  await expect(page).toHaveURL(/\/join\/setup-room\?t=setup-token$/);
  const handoff = await page.evaluate(() => JSON.parse(localStorage.getItem("upsprint-room-commitment-intent")));
  expect(handoff).toEqual(expect.objectContaining({
    title: "Prepare tomorrow's product demo",
  }));
});

test("dismissing first-time setup persists without hiding the OneDay workspace", async ({ page }) => {
  const fixture = await installOneDayFixture(page, "student");
  await page.goto("/oneday");

  await page.getByTestId("button-dismiss-oneday-setup").click();
  await expect(page.getByTestId("oneday-first-login-setup")).toHaveCount(0);
  await expect(page.getByTestId("community-summary")).toBeVisible();
  await expect.poll(() => fixture.calls.some((call) => (
    call.method === "POST" && call.path === "/api/oneday/setup/dismiss"
  ))).toBe(true);
});

for (const role of ["student", "mentor", "admin", "master"]) {
  for (const width of [390, 1280]) {
    test(`${role} gets the shared OneDay work experience without staff controls at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const fixture = await installOneDayFixture(page, role, { setupCompleted: true });
      await page.goto("/oneday");
      await expect(page.getByTestId("today-timer-panel")).toBeVisible();
      await expect(page.getByTestId("community-summary")).toBeVisible();
      for (const id of ["admin-controls", "button-create-cohort", "button-create-mentor-invite",
        "oneday-monthly-codes", "dashboard-switcher", "button-delete-account-student-browser-user"]) {
        await expect(page.getByTestId(id)).toHaveCount(0);
      }
      await page.getByRole("button", { name: "More navigation and account", exact: true }).click();
      await expect(page.getByTestId("oneday-admin-dashboard-btn")).toHaveCount(0);
      await expect(page.getByTestId("mobile-more-admin")).toHaveCount(0);
      expect(fixture.calls.some(call => /\/oneday\/(mentor\/home|admin\/home|cohorts|assignments|monthly-codes)/.test(call.path))).toBe(false);
    });
  }
}

test("an unavailable enrollment stays signed in and offers retry instead of codes", async ({ page }) => {
  await installOneDayFixture(page, "student", {
    joinError: true, userOverrides: { oneday_cohort_member: false },
  });
  await page.goto("/oneday");
  await page.getByTestId("oneday-join").click();
  await expect(page.getByTestId("oneday-join-retry")).toBeVisible();
  await expect(page.getByTestId("input-oneday-access-code")).toHaveCount(0);
  await expect(page.getByTestId("community-summary")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBe(TOKEN);
});

test("platform administration stays available on UpSprint, not the OneDay workspace", async ({ page }) => {
  await installOneDayFixture(page, "master");
  await page.goto("/app");
  await expect(page.getByTestId("dashboard-switcher")).toBeVisible();
  await page.getByRole("button", { name: "More navigation and account", exact: true }).click();
  await expect(page.getByTestId("mobile-more-admin")).toBeVisible();
});

test("OneDay email sign-in returns and joins without a code", async ({ page }) => {
  const fixture = await installOneDayFixture(page, "student", {
    seedToken: false, userOverrides: { oneday_cohort_member: false },
  });
  await page.goto("/oneday");

  await page.getByTestId("nav-signin-btn").click();
  await expect(page).toHaveURL(/\/auth\?.*redirect=/);
  await expect(page.getByTestId("auth-promo-toggle")).not.toBeVisible();
  await page.getByTestId("auth-email-link-input").fill("invited-student@example.test");
  await page.getByTestId("auth-email-link-submit").click();
  await expect(page.getByTestId("auth-email-link-sent")).toBeVisible();

  const request = fixture.calls.find(
    (call) => call.method === "POST" && call.path === "/api/auth/email-link/request",
  );
  expect(request).toBeTruthy();
  const destination = new URL(request.body.final_destination);
  expect(destination.pathname).toBe("/oneday");
  expect(destination.searchParams.get("promo")).toBeNull();

  // The magic-link consumer returns an HTML bootstrap that stores the session
  // and redirects to final_destination. It does not use the Google callback.
  // Delivery and token verification are covered separately by API checks.
  await page.evaluate(token => localStorage.setItem("ultradia-token", token), TOKEN);
  await page.goto(destination.pathname + destination.search);
  await expect(page).toHaveURL(/\/oneday(?:\?|$)/);
  expect(fixture.calls.some(call => call.path === "/api/oneday/join")).toBe(false);
  await page.getByTestId("oneday-join").click();
  await expect(page.getByTestId("community-summary")).toBeVisible();
  await expect(page).not.toHaveURL(/\/pick-plan/);
});

test("Google sign-in returns a OneDay member to the OneDay experience", async ({ page }) => {
  await installOneDayFixture(page, "mentor", {
    seedToken: false,
    postAuthRedirect: "/oneday",
  });

  await page.goto("/auth/callback#code=oneday-sign-in-code");

  await expect(page).toHaveURL(/\/oneday$/);
  await expect(page.getByTestId("today-timer-panel")).toBeVisible();
  await expect(page.getByTestId("community-summary")).toBeVisible();
});

test("a new Google account stays signed in while activating OneDay access", async ({ page }) => {
  const fixture = await installOneDayFixture(page, "student", {
    seedToken: false,
    postAuthRedirect: "/oneday",
    setupCompleted: true,
    userOverrides: { oneday_cohort_member: false, total_sprints_completed: 0 },
  });

  await page.goto("/auth/callback#code=oneday-sign-in-code");
  await expect(page).toHaveURL(/\/oneday$/);
  expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBe(TOKEN);
  // Signing in is not enrollment. The current OneDay entry requires an
  // explicit Join choice before granting membership.
  expect(fixture.calls.some(call => call.path === "/api/oneday/join")).toBe(false);
  await page.getByTestId("oneday-join").click();
  await expect(page.getByTestId("today-timer-panel")).toBeVisible();
  await expect(page.getByTestId("input-oneday-access-code")).toHaveCount(0);
  expect(fixture.calls).toEqual(expect.arrayContaining([
    expect.objectContaining({ method: "POST", path: "/api/oneday/join" }),
  ]));
  expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBe(TOKEN);
});