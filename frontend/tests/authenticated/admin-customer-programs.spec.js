const { test, expect } = require("@playwright/test");

const TOKEN = "local-admin-program-fixture";

const fixtureUsers = [
  {
    user_id: "oneday-paid",
    name: "Maya Paid OneDay",
    email: "maya@example.test",
    customer_program: "oneday",
    oneday_membership_status: "active",
    subscription_tier: "pro",
    revenue_segment: "customer_paid",
  },
  {
    user_id: "oneday-comp",
    name: "Ari Comp OneDay",
    email: "ari@example.test",
    customer_program: "oneday",
    oneday_membership_status: "active",
    subscription_tier: "free",
    revenue_segment: "beta",
    is_oneday_free_user: true,
  },
  {
    user_id: "oneday-inactive",
    name: "Noah Inactive OneDay",
    email: "noah@example.test",
    customer_program: "oneday",
    oneday_membership_status: "inactive",
    subscription_tier: "free",
    revenue_segment: "beta",
  },
  {
    user_id: "upsprint-paid",
    name: "Sam Paid UpSprint",
    email: "sam@example.test",
    customer_program: "upsprint",
    oneday_membership_status: null,
    subscription_tier: "pro",
    revenue_segment: "customer_paid",
  },
  ...Array.from({ length: 16 }, (_, index) => ({
    user_id: `local-${index + 1}`,
    name: `Local Member ${String(index + 1).padStart(2, "0")}`,
    email: `local${index + 1}@example.test`,
    customer_program: "upsprint",
    oneday_membership_status: null,
    subscription_tier: "free",
    revenue_segment: "beta",
    is_admin: index === 0,
  })),
  {
    user_id: "cross-page",
    name: "CrossPage Needle",
    email: "needle@example.test",
    customer_program: "upsprint",
    oneday_membership_status: null,
    subscription_tier: "pro",
    revenue_segment: "customer_paid",
  },
  {
    user_id: "slow-search",
    name: "Slow Search Candidate",
    email: "slow@example.test",
    customer_program: "upsprint",
    oneday_membership_status: null,
    subscription_tier: "free",
    revenue_segment: "beta",
  },
  ...Array.from({ length: 4 }, (_, index) => ({
    user_id: `tail-${index + 1}`,
    name: `Tail Member ${index + 1}`,
    email: `tail${index + 1}@example.test`,
    customer_program: "upsprint",
    oneday_membership_status: null,
    subscription_tier: "free",
    revenue_segment: "beta",
  })),
].map((user) => ({
  auth_type: "email",
  commitment_count: 0,
  sprint_count: 0,
  circle_count: 0,
  created_at: "2025-01-01T00:00:00Z",
  ...user,
}));

const stats = {
  users: {
    total: fixtureUsers.length,
    today_signups: 0,
    recent_signups: 0,
    recent_signups_7d: 0,
    google_auth: 0,
    email_auth: fixtureUsers.length,
  },
  subscriptions: {
    stage: "revenue",
    customer_paid: 2,
    founder_paid: 0,
    general_beta: 20,
    beta: 20,
    oneday_free: 1,
    non_paying: 23,
    pro: 2,
    trial: 0,
    free: 23,
  },
  activity: { total_commitments: 0, total_sprints: 0, total_circles: 0 },
};

async function installAdminFixture(page) {
  const requests = [];
  let shouldFailNextUsersRequest = false;
  let releaseSlowSearch;
  await page.addInitScript(({ token }) => {
    localStorage.setItem("ultradia-token", token);
    localStorage.setItem("ultradia-dark-mode", "false");
  }, { token: TOKEN });

  // All API data is local to this browser test; no database or real account is used.
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const json = (body, status = 200) => route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });

    if (path === "/api/admin/check") return json({ is_admin: true });
    if (path === "/api/auth/me") return json({ user_id: "local-admin", is_admin: true });
    if (path === "/api/admin/users") {
      const params = url.searchParams;
      const query = {
        customer_program: params.get("customer_program"),
        search: params.get("search"),
        skip: Number(params.get("skip") || 0),
        limit: Number(params.get("limit") || 20),
        sort_by: params.get("sort_by"),
      };
      requests.push(query);
      if (query.search === "Slow Search") {
        await new Promise((resolve) => { releaseSlowSearch = resolve; });
      }
      if (shouldFailNextUsersRequest) {
        shouldFailNextUsersRequest = false;
        return json({ detail: "Membership lookup unavailable." }, 503);
      }
      const needle = (query.search || "").toLowerCase();
      const matching = fixtureUsers.filter((user) =>
        (!query.customer_program || user.customer_program === query.customer_program)
        && (!needle || `${user.name} ${user.email}`.toLowerCase().includes(needle))
      );
      try {
        return await json({
          users: matching.slice(query.skip, query.skip + query.limit),
          total: matching.length,
        });
      } catch {
        // The stale request may already have been aborted by the browser.
        return undefined;
      }
    }
    const detailMatch = path.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (detailMatch) {
      const user = fixtureUsers.find((item) => item.user_id === detailMatch[1]);
      if (!user) return json({ detail: "Not found" }, 404);
      return json({
        user: { timezone: "UTC", ...user },
        stats: { total_commitments: 0, completion_rate: 0, total_sprints: 0, circles_joined: 0 },
        circles: [],
        subscription_history: [],
      });
    }
    if (path === "/api/admin/stats") return json(stats);
    if (path === "/api/admin/customer-program-summary") return json({
      days: 7,
      period_start: "2026-04-02T00:00:00Z",
      period_end: "2026-04-09T00:00:00Z",
      programs: [
        { customer_program: "oneday", members: 3, new_members: 1, sprints_completed: 2, members_with_completed_sprint: 1, paid_members: 1, active_memberships: 2, inactive_memberships: 1 },
        { customer_program: "upsprint", members: 23, new_members: 4, sprints_completed: 7, members_with_completed_sprint: 5, paid_members: 2, active_memberships: null, inactive_memberships: null },
      ],
      excluded: { founder: 1, test: 2 },
      notes: [],
    });
    if (path === "/api/admin/failed-logins") return json({ events: [], total: 0 });
    if (path === "/api/admin/circle-requests") return json({ requests: [] });
    if (path === "/api/admin/circle-requests/stats") return json({ pending: 0, approved: 0 });
    if (path === "/api/admin/feedback") return json({ unread_count: 0 });
    if (path.startsWith("/api/admin/")) return json({ detail: "Not included in this local fixture." }, 503);
    return json({});
  });
  return {
    requests,
    failNextUsersRequest: () => { shouldFailNextUsersRequest = true; },
    releaseSlowSearch: () => releaseSlowSearch?.(),
  };
}

test("customer programs label both user tables and filter/search against the full population", async ({ page }) => {
  const { requests, releaseSlowSearch } = await installAdminFixture(page);
  await page.goto("/admin");

  await expect(page.getByTestId("customer-program-oneday-paid").first()).toBeVisible();
  await expect(page.getByTestId("program-summary-oneday")).toContainText("3");
  await expect(page.getByTestId("customer-program-oneday-paid").first()).toHaveText("OneDay");
  await expect(page.getByTestId("customer-program-oneday-comp").first()).toHaveText("OneDay");
  await expect(page.getByTestId("customer-program-oneday-inactive").first()).toContainText("OneDay");
  await expect(page.getByTestId("customer-program-oneday-inactive").first()).toContainText("Inactive");
  await expect(page.getByTestId("customer-program-upsprint-paid").first()).toHaveText("UpSprint");
  await expect(page.getByTestId("customer-program-oneday-paid").nth(1)).toBeVisible();
  await expect(page.getByTestId("customer-program-local-1").first()).toHaveText("UpSprint");
  await expect(page.locator("tbody tr").filter({ hasText: "Sam Paid UpSprint" }).first()).toContainText("pro");
  await expect(page.locator("tbody tr").filter({ hasText: "Sam Paid UpSprint" }).first()).toContainText("customer paid");
  await expect(page.getByText("Showing 1 - 20 of 26 users", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Next" }).first().click();
  await expect(page.getByText("Showing 21 - 26 of 26 users", { exact: true }).first()).toBeVisible();
  await expect.poll(() => requests.at(-1)?.skip).toBe(20);
  await page.getByRole("combobox").first().selectOption("created");
  await expect(page.getByText("Showing 1 - 20 of 26 users", { exact: true }).first()).toBeVisible();
  await expect.poll(() => requests.at(-1)).toMatchObject({ skip: 0, sort_by: "created" });
  await page.getByRole("button", { name: "Next" }).first().click();
  await expect(page.getByText("Showing 21 - 26 of 26 users", { exact: true }).first()).toBeVisible();

  await page.getByTestId("customer-program-filter").first().selectOption("oneday");
  await expect(page.getByText("Showing 1 - 3 of 3 users", { exact: true }).first()).toBeVisible();
  await expect.poll(() => requests.at(-1)).toMatchObject({
    customer_program: "oneday",
    skip: 0,
    limit: 20,
    sort_by: "created",
  });
  await expect(page.getByTestId("customer-program-oneday-paid").first()).toHaveText("OneDay");
  await expect(page.getByTestId("customer-program-oneday-comp").first()).toHaveText("OneDay");
  await expect(page.getByTestId("customer-program-oneday-inactive").first()).toContainText("Inactive");
  await page.screenshot({ path: "/tmp/admin-customer-programs.png", fullPage: true });

  await page.locator("tbody tr").filter({ hasText: "Maya Paid OneDay" }).first().click();
  await expect(page.getByRole("heading", { name: "Maya Paid OneDay" })).toBeVisible();
  await expect(page.getByTestId("customer-program-oneday-paid").last()).toHaveAttribute("aria-label", "OneDay");
  await page.locator("div.fixed.inset-0.z-50").click({ position: { x: 2, y: 2 } });
  await page.locator("tbody tr").filter({ hasText: "Noah Inactive OneDay" }).first().click();
  await expect(page.getByTestId("customer-program-oneday-inactive").last()).toHaveAttribute("aria-label", "OneDay, Inactive");
  await page.locator("div.fixed.inset-0.z-50").click({ position: { x: 2, y: 2 } });

  await page.getByTestId("customer-program-filter").first().selectOption("all");
  await expect(page.getByText("Showing 1 - 20 of 26 users", { exact: true }).first()).toBeVisible();
  await expect.poll(() => requests.at(-1)).toMatchObject({ customer_program: null, skip: 0 });
  await page.getByRole("button", { name: "Next" }).first().click();
  await expect(page.getByTestId("customer-program-cross-page").first()).toBeVisible();

  await page.getByLabel("Search users by name or email").first().fill("CrossPage Needle");
  await expect(page.getByText("Showing 1 - 1 of 1 users", { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("customer-program-cross-page").first()).toHaveText("UpSprint");
  await expect.poll(() => requests.at(-1)).toMatchObject({ search: "CrossPage Needle", skip: 0 });
  await expect(page.getByTestId("customer-program-cross-page").last()).toHaveAttribute("aria-label", "UpSprint");

  await page.getByLabel("Search users by name or email").first().fill("Slow Search");
  await expect.poll(() => requests.some((request) => request.search === "Slow Search")).toBe(true);
  await page.getByLabel("Search users by name or email").first().fill("CrossPage Needle");
  await expect(page.getByText("Showing 1 - 1 of 1 users", { exact: true }).first()).toBeVisible();
  releaseSlowSearch();
  await expect(page.getByTestId("customer-program-cross-page").first()).toBeVisible();
  await expect(page.getByTestId("customer-program-slow-search")).toHaveCount(0);
});

test("a failed member list request clears scoped rows and offers a retry", async ({ page }) => {
  const { requests, failNextUsersRequest } = await installAdminFixture(page);
  await page.goto("/admin");
  await expect(page.getByTestId("customer-program-oneday-paid").first()).toBeVisible();
  failNextUsersRequest();
  await page.getByTestId("customer-program-filter").first().selectOption("oneday");
  await expect(page.getByText("The member list could not be loaded. Please try again.", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Showing 0 - 0 of 0 users", { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("customer-program-oneday-paid")).toHaveCount(0);
  await expect(page.getByText("No users found.", { exact: true })).toHaveCount(0);
  await page.getByTestId("admin-legacy-details").locator("summary").click();
  await expect(page.getByTestId("admin-finance-summary")).toBeVisible();

  await page.getByRole("button", { name: "Retry member list" }).first().click();
  await expect(page.getByTestId("customer-program-oneday-paid").first()).toBeVisible();
  expect(requests.length).toBeGreaterThanOrEqual(2);
});