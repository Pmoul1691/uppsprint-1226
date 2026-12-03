const { test, expect } = require("@playwright/test");

const TOKEN = "local-funnel-browser-fixture";
const MEMBER = {
  user_id: "local-funnel-member",
  id: "local-funnel-member",
  name: "Local Member",
  first_name: "Local",
  email: "member@example.test",
  entitlements: { pro: false },
  subscription_tier: "free",
  subscription_status: "active",
  total_sprints_completed: 3,
  onboarding_completed: true,
  timezone: "America/Chicago",
  do_not_disturb: true,
};

function report(days = 30) {
  return {
    days,
    period_start: "2026-09-01T00:00:00Z",
    period_end: "2026-10-01T00:00:00Z",
    cohort: {
      definition: "Recorded Free access at signup. Included and internal access stays separate.",
      free_signups: days === 7 ? 2 : 10,
      unknown_signup_plan: 4,
      excluded: { oneday: 2, complimentary: 1, team: 1, founder: 1, test: 1, other_signup_plan: 0 },
    },
    stages: [
      { key: "signed_up", label: "Signed up on Free", count: days === 7 ? 2 : 10, rate: 100 },
      { key: "first_completed_sprint", label: "First completed Sprint", count: 2, rate: days === 7 ? 100 : 20 },
      { key: "upgrade_intent", label: "Clicked an upgrade", count: 1, rate: days === 7 ? 50 : 10 },
      { key: "first_positive_invoice", label: "First paid invoice", count: 1, rate: days === 7 ? 50 : 10 },
    ],
    sources: [{ source: "direct", signups: days === 7 ? 2 : 10, first_sprint: 2, upgrade_intent: 1, paid: 1 }],
    upgrade_features: [{ feature_key: "rooms", members: 1, paid_members: 1 }],
    notes: ["Sprint completions and payments come from saved server records."],
  };
}

async function fixture(page, { admin = false, failFirstReport = false } = {}) {
  const requests = [];
  const intents = [];
  let reportsUnavailable = failFirstReport;
  await page.addInitScript(({ token }) => {
    localStorage.setItem("ultradia-token", token);
    localStorage.setItem("ultradia-dark-mode", "false");
    sessionStorage.clear();
    const now = new Date();
    localStorage.setItem("ultradia-countdown-last-shown", `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`);
  }, { token: TOKEN });
  // Every API request stays browser-local. No production or seed data is used.
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const json = (body, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
    });
    if (path === "/api/admin/check") return json({ is_admin: admin });
    if (path === "/api/auth/me") return json({ ...MEMBER, is_admin: admin });
    if (path === "/api/admin/users") return json({ users: [], total_count: 0, total: 0 });
    if (path === "/api/admin/customer-program-summary") return json({
      days: 7,
      period_start: "2026-09-24T00:00:00Z",
      period_end: "2026-10-01T00:00:00Z",
      programs: [
        { customer_program: "oneday", members: 0, new_members: 0, sprints_completed: 0, members_with_completed_sprint: 0, paid_members: 0, active_memberships: 0, inactive_memberships: 0 },
        { customer_program: "upsprint", members: 0, new_members: 0, sprints_completed: 0, members_with_completed_sprint: 0, paid_members: 0, active_memberships: null, inactive_memberships: null },
      ],
      excluded: { founder: 0, test: 0 },
      notes: [],
    });
    if (path === "/api/admin/analytics/free-to-pro-funnel") {
      requests.push({ days: url.searchParams.get("days"), authorization: req.headers().authorization });
      if (reportsUnavailable) return json({ detail: "Temporarily unavailable." }, 503);
      return json(report(Number(url.searchParams.get("days"))));
    }
    // Older admin cards aren't part of this fixture and must not render fabricated data.
    if (path.startsWith("/api/admin/") || path === "/api/analytics/registrations/by-source") {
      return json({ detail: "Not included in this local fixture." }, 503);
    }
    if (path === "/api/analytics/upgrade-intent") {
      intents.push({ body: req.postDataJSON(), authorization: req.headers().authorization });
      return json({ recorded: true });
    }
    if (path === "/api/profile/me") return json(MEMBER);
    if (path === "/api/profile/completion") return json({ complete: true, fields: {}, google_prompt: { eligible: false } });
    if (path === "/api/commitments") return json([]);
    if (path === "/api/commitments/allowance") return json({ is_pro: false, limit: 3, used: 0, remaining: 3 });
    if (path === "/api/onboarding/checklist") return json({ complete: true, items: [] });
    if (path === "/api/circles") return json([]);
    if (path === "/api/live-rooms/peek") return json({ rooms: [], total_live: 0 });
    if (path === "/api/live-rooms") return json({ rooms: [] });
    if (path === "/api/coworking/overview") return json({ live_rooms: [], today: [], recent: [] });
    if (path === "/api/demo/status") return json({ demo_mode: false });
    if (path.endsWith("/config")) return json({ enabled: false });
    return json({});
  });
  return { requests, intents, allowReports: () => { reportsUnavailable = false; } };
}

test("admin funnel shows saved milestones, exclusions and a fresh selected period", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { requests } = await fixture(page, { admin: true });
  await page.goto("/admin");
  await page.getByTestId("analytics-tab-btn").click();
  const panel = page.getByTestId("free-pro-funnel");
  await expect(panel).toContainText("10 eligible Free signups");
  await expect(panel).toContainText("First completed Sprint");
  await expect(panel).toContainText("First paid invoice");
  await expect(panel).toContainText("OneDay access 2");
  await expect(panel).toContainText("unknown access plan: 4");
  await expect(panel).not.toContainText(MEMBER.email);
  await panel.screenshot({ path: "/tmp/upsprint-free-pro-funnel.png" });
  await page.getByTestId("free-pro-funnel-period").selectOption("7");
  await expect(panel).toContainText("2 eligible Free signups");
  expect([...new Set(requests.map((request) => request.days))]).toEqual(["30", "7"]);
  expect(requests.every((request) => request.authorization === `Bearer ${TOKEN}`)).toBe(true);
  expect(errors).toEqual([]);
});

test("admin report can recover from an unavailable request", async ({ page }) => {
  const { requests, allowReports } = await fixture(page, { admin: true, failFirstReport: true });
  await page.goto("/admin");
  await page.getByTestId("analytics-tab-btn").click();
  await expect(page.getByTestId("free-to-pro-error")).toContainText("Temporarily unavailable");
  const attemptsBeforeRetry = requests.length;
  allowReports();
  await page.getByTestId("free-to-pro-retry").click();
  await expect(page.getByTestId("free-pro-funnel")).toContainText("10 eligible Free signups");
  expect(requests.length).toBeGreaterThan(attemptsBeforeRetry);
});

test("a Free upgrade records only the clicked feature and never blocks navigation", async ({ page }) => {
  const { intents } = await fixture(page);
  await page.goto("/focus");
  await expect(page.getByTestId("focus-page")).toBeVisible();
  await page.getByTestId("main-nav").getByText("Progress", { exact: true }).click();
  await expect(page.getByTestId("pro-feature-gate")).toBeVisible();
  expect(intents).toHaveLength(0);
  await page.getByTestId("pro-feature-gate").getByRole("link", { name: "Upgrade to Pro", exact: true }).click();
  await expect(page).toHaveURL(/\/pick-plan$/);
  await expect.poll(() => intents.length).toBe(1);
  expect(intents[0]).toEqual({
    body: { feature_key: "progress", surface: "feature_gate" },
    authorization: `Bearer ${TOKEN}`,
  });
});