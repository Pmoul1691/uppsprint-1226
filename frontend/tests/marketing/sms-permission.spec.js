const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

const CONSENT = "Text me Sprint reminders, nudges and check-ins from UpSprint.io (1691 Inc). Up to 10 messages per week. Message and data rates may apply. Reply STOP to stop, HELP for help. Consent is not required to use UpSprint.io.";

test("public SMS permission stays native and works without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    // Use the actual prerendered artifact, not an invented approximation of it.
    const html = fs.readFileSync(path.join(__dirname, "../../marketing-build/client/sms/index.html"), "utf8");
    await page.route("**/sms", route => route.fulfill({ contentType: "text/html", body: html }));
    let submitted = null;
    await page.route("**/api/sms/opt-in", async route => {
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["content-type"]).toContain("application/x-www-form-urlencoded");
      submitted = new URLSearchParams(route.request().postData());
      await route.fulfill({ contentType: "text/html", body: "<h1>Your text permission is saved.</h1>" });
    });
    await page.goto("http://127.0.0.1:5000/sms");
    await expect(page.getByRole("heading", { name: "Want text reminders?" })).toBeVisible();
    await expect(page.locator('label[for="sms-consent"]')).toHaveText(CONSENT);
    await expect(page.getByTestId("sms-optin-consent")).not.toBeChecked();
    await expect(page.getByTestId("sms-optin-form")).toHaveAttribute("method", "POST");
    await page.getByTestId("sms-optin-name").fill("Local Test");
    await page.getByTestId("sms-optin-email").fill("local@example.com");
    await page.getByTestId("sms-optin-phone").fill("(312) 555-0101");
    await page.getByTestId("sms-optin-submit").click();
    expect(submitted).toBeNull();
    await page.getByTestId("sms-optin-consent").check();
    await page.getByTestId("sms-optin-submit").click();
    await expect(page.getByRole("heading", { name: "Your text permission is saved." })).toBeVisible();
    expect(submitted.get("consent")).toBe("yes");
    expect(submitted.get("email")).toBe("local@example.com");
  } finally {
    await context.close();
  }
});

for (const route of ["/sms", "/terms", "/privacy"]) {
  test(`${route} explains the weekly limit and member text choices`, async ({ page }) => {
    await page.goto(route);
    await expect(page.locator("main").first()).toContainText("Up to 10 messages per week");
    await expect(page.locator("main").first()).not.toContainText("6 messages per month");
    await expect(page.locator("main").first()).toContainText("Preferences");
    await expect(page.locator("main").first()).toContainText("HELP");
    if (route === "/sms") {
      await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /Up to 10 messages per week/);
    }
  });
}
