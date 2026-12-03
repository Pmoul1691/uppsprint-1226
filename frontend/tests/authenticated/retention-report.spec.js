const { test, expect } = require("@playwright/test");

const TOKEN = "local-retention-fixture";
const GROUPS = { regular: 4, occasional: 5, slipping: 3, lapsed: 2, never_started: 4 };
const ADMIN = {
  user_id: "local-retention-admin", name: "Local Admin", email: "admin@example.test",
  is_admin: true, subscription_tier: "pro", subscription_status: "active",
  onboarding_completed: true, timezone: "America/Chicago", do_not_disturb: true,
};

for (const width of [1280, 390]) {
  test(`Retention report: quiet defaults, details, date, exclusions and CSV at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let excluded = false;
    const requests = [];
    await page.addInitScript(token => {
      localStorage.setItem("ultradia-token", token);
      localStorage.setItem("ultradia-dark-mode", "false");
    }, TOKEN);
    await page.route("**/api/**", route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      const json = (body, status = 200) => route.fulfill({
        status, contentType: "application/json", body: JSON.stringify(body),
      });
      if (path.startsWith("/api/admin/analytics/retention-report")) {
        requests.push({ path, auth: req.headers().authorization });
        if (path.endsWith(".csv")) return route.fulfill({
          contentType: "text/csv",
          body: "name,email,group\nLocal Member,member@example.test,Regular\n",
        });
        if (path.endsWith("/exclusions")) {
          if (req.method() === "PUT") {
            expect(req.postDataJSON().emails).toEqual(["member@example.test"]);
            excluded = req.postDataJSON().exclude;
            return json({ matched: 1, modified: 1, not_found: [], admins_unchanged: [] });
          }
          return json({
            count: excluded ? 2 : 1, accounts: [
              { email: ADMIN.email, name: ADMIN.name, reason: "admin" },
              ...(excluded ? [{ email: "member@example.test", name: "Local Member", reason: "manual" }] : []),
            ],
          });
        }
        const asOf = url.searchParams.get("as_of") || "2026-11-20";
        return json({
          as_of: asOf, total: excluded ? 17 : 18,
          groups: { ...GROUPS, never_started: excluded ? 3 : 4 },
          active_people: 9, regular_people: 4, week4: { eligible: 9, qualifying: 3 },
          excluded_count: excluded ? 2 : 1,
          details: {
            measurements: {
              results_written: 5, completed_sprints: 10, reminder_active_days: 3, own_active_days: 6,
              week4_strict: { eligible: 9, sustained: 3, qualifying: 2 },
            },
            active_days: Array.from({ length: 7 }, (_, i) => ({ days: i + 1, count: i === 0 ? 5 : i === 2 ? 4 : 0 })),
            start_weeks: [{
              week: "2026-11-16", size: 9,
              weeks: [{ offset: 0, week: "2026-11-16", active: 9, regular: 4, partial: true }],
            }],
            room_vs_solo: [
              { label: "Room users", total: 9, groups: GROUPS, week4: { eligible: 5, qualifying: 3 } },
              { label: "Solo users", total: 9, groups: {}, week4: { eligible: 4, qualifying: 0 } },
            ],
            teams: [{ team_id: "test-team", name: "Local Team", members: 5, regular: 2, occasional: 1 }],
            team_vs_individual: [
              { label: "Team members", total: 5, groups: GROUPS },
              { label: "Individuals", total: 13, groups: GROUPS },
            ],
          }, caveats: ["Local browser test data, not production."],
        });
      }
      if (path === "/api/admin/check") return json({ is_admin: true });
      if (path === "/api/auth/me") return json(ADMIN);
      if (path === "/api/admin/users") return json({ users: [], total: 0, total_count: 0 });
      if (path.startsWith("/api/admin/")) return json({ detail: "Outside this local test." }, 503);
      if (path === "/api/profile/me") return json(ADMIN);
      if (path === "/api/profile/completion") return json({ complete: true, fields: {}, google_prompt: { eligible: false } });
      if (path === "/api/commitments" || path === "/api/circles") return json([]);
      if (path.endsWith("/config")) return json({ enabled: false });
      return json({});
    });
    await page.goto("/admin");
    await page.getByTestId("retention-tab-btn").click();
    const panel = page.getByTestId("retention-report");
    await expect(panel.getByTestId("retention-regular-sentence")).toContainText("4 of 9 active people used UpSprint on 3+ days");
    await expect(panel.getByTestId("retention-week4")).toContainText("3 of 9 people still sprinting 3+ days");
    await expect(panel.getByTestId("retention-summary")).not.toContainText("%");
    await expect(panel.getByTestId("retention-details")).not.toHaveAttribute("open", "");
    await expect(page.getByTestId("admin-legacy-details")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Circle Join Requests", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^Users \(/ })).toHaveCount(0);
    await expect(page.getByTestId("create-room-now-fab")).toBeHidden();
    await page.screenshot({ path: `/tmp/retention-report-${width}.png`, fullPage: true });
    await expect(panel.getByTestId("retention-measurements")).toBeHidden();
    await panel.getByText("Details", { exact: true }).click();
    await expect(panel.getByTestId("retention-measurements")).toContainText("Results written: 5 of 10");
    await expect(panel.getByTestId("retention-measurements")).toContainText("3 after a reminder; 6 on their own");
    await expect(panel.getByTestId("retention-measurements")).toContainText("Week 4 with written results: 2 of 3");
    await expect(panel.getByTestId("retention-start-weeks")).toContainText("Partial");
    await expect(panel.getByTestId("retention-room-solo")).toContainText("Room users");
    await expect(panel.getByTestId("retention-teams")).toContainText("Local Team");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await panel.getByTestId("retention-date-toggle").click();
    await panel.getByTestId("retention-date-input").fill("2026-10-30");
    await expect(panel.getByTestId("retention-date-toggle")).toContainText("2026-10-30");
    await panel.getByTestId("retention-exclusions-toggle").click();
    await expect(panel.getByTestId("retention-excluded-list")).toContainText("Admin, automatic");
    await panel.getByTestId("retention-exclusion-emails").fill("member@example.test");
    await panel.getByTestId("retention-exclude").click();
    await expect(panel.getByTestId("retention-excluded-list")).toContainText("Local Member");
    await expect(panel.getByTestId("retention-exclusions-toggle")).toContainText("(2)");
    await panel.getByTestId("retention-exclusion-emails").fill("member@example.test");
    await panel.getByTestId("retention-include").click();
    await expect(panel.getByTestId("retention-excluded-list")).not.toContainText("Local Member");
    const download = page.waitForEvent("download");
    await panel.getByTestId("retention-download-csv").click();
    expect((await download).suggestedFilename()).toContain("2026-10-30");
    expect(requests.every(r => r.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(errors).toEqual([]);
  });
}
