const { test, expect } = require("@playwright/test");

const TOKEN = "local-business-owner-token";

async function fulfillJson(route, value, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(value),
  });
}

test("an organization owner can save, resume, and review the discovery interview", async ({ page }) => {
  let setup = {
    account_id: "local-account",
    account_level: "organization",
    revision: 0,
    setup_required: true,
    setup_complete: false,
    interview_required: true,
    interview: { objective: "", daily_commitments: "", desired_results: "" },
    profile: { name: "Northstar", description: "" },
    organization_leader_user_ids: ["owner"],
    teams: [],
    groups: [],
    visibility: {
      share_individual_progress_with_group: false,
      share_group_progress_with_team: false,
      share_team_progress_with_organization: false,
    },
    members: [{ user_id: "owner", name: "Owner", email: "owner@example.test" }],
    steps: [{ key: "interview", label: "Shared direction", complete: false }],
  };

  await page.addInitScript(({ token }) => {
    localStorage.setItem("ultradia-token", token);
    localStorage.setItem("ultradia-dark-mode", "false");
  }, { token: TOKEN });

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/me") {
      return fulfillJson(route, {
        user_id: "owner",
        email: "owner@example.test",
        name: "Owner",
        account_level: "organization",
        is_account_owner: true,
        business_setup_required: true,
        business_setup_complete: false,
        requires_checkout: false,
        entitlements: { pro: true },
      });
    }
    if (path === "/api/business/setup" && request.method() === "GET") {
      return fulfillJson(route, setup);
    }
    if (path === "/api/business/setup" && request.method() === "PUT") {
      const payload = request.postDataJSON();
      if (payload.revision !== setup.revision) {
        return fulfillJson(route, { detail: "This setup changed in another tab." }, 409);
      }
      setup = {
        ...setup,
        ...payload,
        revision: setup.revision + 1,
        steps: [{
          key: "interview",
          label: "Shared direction",
          complete: Object.values(payload.interview).every((value) => String(value).trim()),
        }],
      };
      return fulfillJson(route, setup);
    }
    return fulfillJson(route, {});
  });

  await page.goto("/business/setup");
  await expect(page.getByText("What is your organization trying to accomplish?")).toBeVisible();
  await page.getByTestId("input-interview-objective").fill("Help every customer reach value sooner");
  await page.getByTestId("button-interview-next").click();
  await expect(page.getByText("Which daily Commitments should move your organization forward?")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Which daily Commitments should move your organization forward?")).toBeVisible();
  await page.getByTestId("input-interview-daily_commitments").fill("Resolve the next customer blocker");
  await page.getByTestId("button-interview-next").click();
  await page.getByTestId("input-interview-desired_results").fill("Customers launch with less friction");
  await page.getByTestId("button-interview-next").click();

  await expect(page.getByTestId("interview-review")).toBeVisible();
  await expect(page.getByTestId("text-review-objective")).toContainText("reach value sooner");
  await expect(page.getByTestId("text-review-daily_commitments")).toContainText("customer blocker");
  await expect(page.getByTestId("text-review-desired_results")).toContainText("less friction");

  await page.getByTestId("button-continue-structure").click();
  await expect(page.getByTestId("input-business-name")).toHaveValue("Northstar");
  await expect(page.getByTestId("button-review-interview")).toBeVisible();
});