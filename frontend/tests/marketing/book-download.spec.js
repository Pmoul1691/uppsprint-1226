const { test, expect } = require("@playwright/test");

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/api/stats/public", route => route.fulfill({ json: {} }));
});

for (const width of [1280, 390]) {
  test(`book copy and successful signup at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    let payload;
    await page.route("**/api/leads/pdf-download", route => {
      payload = route.request().postDataJSON();
      return route.fulfill({ json: { status: "success", lead_id: "local-book-test" } });
    });
    await page.goto("/book");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your First Day With Your Other Brain");
    await expect(page.getByTestId("book-page")).toContainText("FREE WITH THE 90 MINUTE BUSINESS PLAN");
    await expect(page.getByTestId("book-page")).toContainText("Pete: add your current tool picks here");
    await expect(page.getByTestId("book-page")).toContainText("Pete Moulton. 29 years helping owners grow.");
    await expect(page.getByRole("link", { name: "Try UpSprint free", exact: true })).toHaveAttribute("href", "/");
    const coaching = page.getByRole("link", { name: "Work with me one on one at ultradianpartners.com" });
    await expect(coaching).toHaveAttribute("href", "https://ultradianpartners.com");
    await expect(coaching).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.getByTestId("book-page").innerText()).not.toContain("—");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.getByLabel("First name", { exact: true }).fill("Pat");
    await page.getByLabel("Email", { exact: true }).fill("pat@example.com");
    await page.getByTestId("book-submit").click();
    await expect(page.getByTestId("book-form")).toHaveCount(0);
    await expect(page.getByTestId("book-thank-you")).toContainText("It's yours.");
    await expect(page.getByTestId("book-download")).toHaveAttribute("href", "/downloads/your-first-day-with-your-other-brain.pdf");
    expect(payload).toEqual({ name: "Pat", email: "pat@example.com", source: "book-download", pdf_name: "Your First Day With Your Other Brain" });
  });
}

test("failed submission preserves the form and can be retried", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/leads/pdf-download", route => {
    attempts++;
    return route.fulfill(attempts === 1
      ? { status: 503, json: { detail: "Unavailable" } }
      : { json: { status: "success", lead_id: "retry-test" } });
  });
  await page.goto("/book");
  await page.getByLabel("First name", { exact: true }).fill("Pat");
  await page.getByLabel("Email", { exact: true }).fill("pat@example.com");
  await page.getByTestId("book-submit").click();
  await expect(page.getByTestId("book-error")).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("pat@example.com");
  await expect(page.getByTestId("book-download")).toHaveCount(0);
  await page.getByTestId("book-submit").click();
  await expect(page.getByTestId("book-download")).toBeVisible();
  expect(attempts).toBe(2);
});
