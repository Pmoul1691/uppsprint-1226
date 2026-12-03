const { test, expect } = require("@playwright/test");

// Browser bootstrap contract. Backend atomicity, expiry and origin binding are
// exercised against real MongoDB/HTTP in backend/tests/test_auth_handoff.py.
test("browser exchanges a fragment code, erases it, and keeps the session after reload", async ({ page }) => {
  let exchanges = 0;
  const requestUrls = [];
  const member = {
    user_id: "test-browser-handoff", email: "test_browser_handoff@example.com",
    name: "Test Member", subscription_status: "active", subscription_tier: "pro",
    total_sprints: 5, onboarding_completed: true,
  };
  page.on("request", (request) => requestUrls.push(request.url()));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let result = {};
    if (path === "/api/auth/handoff") {
      exchanges += 1;
      expect(request.method()).toBe("POST");
      expect(request.postDataJSON()).toEqual({ code: "browser-one-use-code" });
      expect(await page.evaluate(() => location.hash)).toBe("");
      result = { token: "test-body-only-session", auth_method: "google_oauth", is_new_user: false, next_path: "/profile" };
    } else if (path === "/api/auth/me" || path === "/api/profile/me") {
      // App's initial cookie probe runs before AuthCallback's code exchange.
      if (!request.headers().authorization) {
        return route.fulfill({ status: 401, json: { detail: "Not signed in" } });
      }
      expect(request.headers().authorization).toBe("Bearer test-body-only-session");
      result = member;
    } else if (/commitments|notifications|members|invitations/.test(path)) {
      result = [];
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(result) });
  });
  await page.goto("/auth/callback#code=browser-one-use-code");
  await expect(page).toHaveURL(/\/profile$/);
  expect(exchanges).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBe("test-body-only-session");
  expect(requestUrls.every((url) => !url.includes("test-body-only-session"))).toBe(true);
  expect(requestUrls.filter((url) => url.includes("/api/auth/handoff")).every((url) => !url.includes("browser-one-use-code"))).toBe(true);
  await page.reload();
  await expect(page).toHaveURL(/\/profile$/);
  expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBe("test-body-only-session");
  expect(exchanges).toBe(1);
});

test("browser replay returns to sign-in without installing a session", async ({ page }) => {
  await page.route("**/api/auth/handoff", (route) => route.fulfill({
    status: 401, contentType: "application/json", body: JSON.stringify({ detail: "Sign-in expired" }),
  }));
  await page.route("**/api/analytics/**", (route) => route.fulfill({ json: {} }));
  await page.goto("/auth/callback#code=already-used-code");
  await expect(page).toHaveURL(/\/auth$/);
  expect(await page.evaluate(() => localStorage.getItem("ultradia-token"))).toBeNull();
  expect(await page.evaluate(() => location.hash)).toBe("");
});
