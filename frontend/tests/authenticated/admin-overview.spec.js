const { test, expect } = require("@playwright/test");

const TOKEN = "local-admin-overview";

const programSummary = {
  days: 7,
  period_start: "2026-04-02T00:00:00Z",
  period_end: "2026-04-09T00:00:00Z",
  programs: [
    {
      customer_program: "oneday",
      members: 18,
      new_members: 3,
      sprints_completed: 27,
      members_with_completed_sprint: 12,
      paid_members: 5,
      active_memberships: 13,
      inactive_memberships: 5,
    },
    {
      customer_program: "upsprint",
      members: 74,
      new_members: 9,
      sprints_completed: 46,
      members_with_completed_sprint: 31,
      paid_members: 14,
      active_memberships: null,
      inactive_memberships: null,
    },
  ],
  excluded: { founder: 2, test: 3 },
  notes: ["Member activity uses a rolling seven day UTC window."],
};

async function installAdminFixture(page, { failFirstSummary = false } = {}) {
  const summaryRequests = [];
  const userRequests = [];
  let shouldFailSummary = failFirstSummary;

  await page.addInitScript(({ token }) => {
    localStorage.setItem("ultradia-token", token);
    localStorage.setItem("ultradia-dark-mode", "false");
  }, { token: TOKEN });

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
    if (path === "/api/admin/white-label-spaces") return json({ spaces: [] });
    if (path === "/api/admin/customer-program-summary") {
      summaryRequests.push(request.headers().authorization);
      if (shouldFailSummary) return json({ detail: "Summary temporarily unavailable." }, 503);
      return json(programSummary);
    }
    if (path === "/api/admin/users") {
      const params = url.searchParams;
      userRequests.push({
        customer_program: params.get("customer_program"),
        skip: Number(params.get("skip") || 0),
      });
      const matching = [
        { user_id: "member-one", name: "Avery OneDay", email: "avery@example.test", customer_program: "oneday", oneday_membership_status: "active" },
        { user_id: "member-sprint", name: "Riley UpSprint", email: "riley@example.test", customer_program: "upsprint" },
      ].filter((member) => !params.get("customer_program") || member.customer_program === params.get("customer_program"));
      return json({ users: matching, total: matching.length });
    }
    if (path === "/api/admin/stats") {
      return json({
        users: { total: 2, today_signups: 0, recent_signups: 0, recent_signups_7d: 0, google_auth: 0, email_auth: 2 },
        subscriptions: { stage: "revenue", customer_paid: 1, founder_paid: 0, general_beta: 1, beta: 1, oneday_free: 0, non_paying: 1, pro: 1, trial: 0, free: 1 },
        activity: { total_commitments: 0, total_sprints: 0, total_circles: 0 },
      });
    }
    if (path === "/api/admin/failed-logins") return json({ events: [], total: 0 });
    if (path === "/api/admin/circle-requests") return json({ requests: [] });
    if (path === "/api/admin/circle-requests/stats") return json({ pending: 0, approved: 0 });
    if (path === "/api/admin/feedback") return json({ unread_count: 0 });
    if (path.startsWith("/api/admin/")) return json({ detail: "Not included in this local fixture." }, 503);
    return json({});
  });
  return {
    summaryRequests,
    userRequests,
    allowSummary: () => { shouldFailSummary = false; },
  };
}

const brandedSpaces = [
  { id: "partner_org_fulton_grace", slug: "fulton-grace", name: "Fulton Grace",
    logo_url: "/brands/fulton-grace-focus-logo.png", type: "Partner Program", branding: "White label",
    public_url: "https://fultongrace.upsprint.io", active_members: 1, recent_active_members: 0,
    complimentary_pro: true, status: "Active",
    manage_url: "/admin/partner-programs?organization=partner_org_fulton_grace" },
  { id: "partner_org_oneday", slug: "oneday", name: "OneDay", type: "Partner Program",
    branding: "Co-branded", public_url: "https://oneday.upsprint.io",
    active_members: 24, recent_active_members: 0, complimentary_pro: true, status: "Active",
    manage_url: "/admin/partner-programs?organization=partner_org_oneday" },
  { id: "group_space_sober-productivity-group", slug: "sober-productivity-group", name: "Sober Founders",
    logo_url: "/brands/sober-founders.png", type: "Group Space", branding: "Co-branded",
    public_url: "https://soberfounders.upsprint.io", active_members: 0, recent_active_members: 0,
    complimentary_pro: true, status: "Active",
    manage_url: "/group-spaces/group_space_sober-productivity-group" },
].sort((a, b) => b.active_members - a.active_members);

for (const width of [1280, 375]) {
  test(`white-label inventory is read-only and fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await installAdminFixture(page);
    await page.route("**/api/admin/white-label-spaces", route => route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ spaces: brandedSpaces }),
    }));
    await page.goto("/admin");
    const list = page.getByTestId("white-label-spaces");
    await expect(list.getByRole("heading", { name: "White-label spaces" })).toBeVisible();
    await expect(list.locator("li")).toHaveCount(3);
    for (const space of brandedSpaces) {
      const row = list.getByTestId(`white-label-space-${space.slug}`);
      await expect(row.getByRole("img", { name: `${space.name} logo` })).toBeVisible();
      await expect(row.getByRole("link", { name: `Manage ${space.name}` })).toHaveAttribute("href", space.manage_url);
      await expect(row.getByRole("link", { name: space.public_url.replace("https://", "") })).toHaveAttribute("href", space.public_url);
    }
    await expect(list.getByRole("textbox")).toHaveCount(0);
    await expect(list.getByRole("button")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await list.screenshot({ path: `/tmp/white-label-spaces-${width}.png` });
  });
}

test("a non-admin cannot see or request the white-label inventory", async ({ page }) => {
  await installAdminFixture(page);
  let inventoryRequests = 0;
  await page.route("**/api/admin/check", route => route.fulfill({
    status: 403, contentType: "application/json", body: JSON.stringify({ is_admin: false }),
  }));
  await page.route("**/api/admin/white-label-spaces", route => {
    inventoryRequests += 1;
    return route.fulfill({ status: 403, contentType: "application/json", body: "{}" });
  });
  await page.goto("/admin");
  await expect(page).not.toHaveURL(/\/admin$/);
  await expect(page.getByTestId("white-label-spaces")).toHaveCount(0);
  expect(inventoryRequests).toBe(0);
});

test("admin overview compares both programs and routes member actions into the existing filter", async ({ page }) => {
  const { summaryRequests, userRequests } = await installAdminFixture(page);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/admin");

  const overview = page.getByTestId("customer-program-overview");
  await expect(overview.getByRole("heading", { name: "Member overview" })).toBeVisible();
  await expect(overview.getByTestId("program-summary-oneday")).toContainText("18");
  await expect(overview.getByTestId("program-summary-oneday")).toContainText("12 members completed a Sprint in the last 7 days.");
  await expect(overview.getByTestId("view-oneday-members")).toContainText("View members");
  await expect(overview.getByTestId("program-summary-oneday")).toContainText("13 active, 5 inactive");
  await expect(overview.getByTestId("program-summary-upsprint")).toContainText("31 members completed a Sprint in the last 7 days.");
  await expect(overview).toContainText("Last 7 days");
  await expect(overview).toContainText("Paid members have confirmed payment history");
  await expect(overview).toContainText("2 internal accounts and 3 test accounts excluded");
  expect(summaryRequests.length).toBeGreaterThanOrEqual(1);
  expect(summaryRequests.every((authorization) => authorization === `Bearer ${TOKEN}`)).toBe(true);
  await overview.screenshot({ path: "/tmp/admin-overview-desktop.png" });

  await page.getByTestId("view-oneday-members").click();
  await expect(page.getByTestId("customer-program-filter").first()).toHaveValue("oneday");
  await expect(page.getByTestId("admin-users-table").locator("tbody tr").filter({ hasText: "Avery OneDay" })).toBeVisible();
  await expect.poll(() => userRequests.at(-1)).toMatchObject({ customer_program: "oneday", skip: 0 });

  await page.setViewportSize({ width: 390, height: 844 });
  await overview.screenshot({ path: "/tmp/admin-overview-mobile.png" });
  expect(errors).toEqual([]);
});

test("program summary reports its own failure and can retry without affecting admin tools", async ({ page }) => {
  const { allowSummary, summaryRequests } = await installAdminFixture(page, { failFirstSummary: true });
  await page.goto("/admin");
  await expect(page.getByTestId("program-summary-error")).toContainText("Summary temporarily unavailable.");
  await expect(page.getByTestId("customer-program-filter").first()).toBeVisible();
  const attemptsBeforeRetry = summaryRequests.length;
  allowSummary();
  await page.getByTestId("program-summary-retry").click();
  await expect(page.getByTestId("program-summary-oneday")).toContainText("18");
  expect(summaryRequests.length).toBeGreaterThan(attemptsBeforeRetry);
  expect(summaryRequests.every((authorization) => authorization === `Bearer ${TOKEN}`)).toBe(true);
});