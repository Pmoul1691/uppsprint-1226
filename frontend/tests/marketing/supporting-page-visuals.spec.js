const { test, expect } = require("@playwright/test");
const { returningVisitor } = require("./helpers/visitor-state");

test.beforeEach(returningVisitor);

const pages = [
  { path: "/how-it-works", headline: "hiw-headline", graphic: "hiw-journey-visual" },
  { path: "/method", headline: "method-headline", graphic: "method-cycle-visual" },
  { path: "/science", headline: "science-headline", graphic: "science-evidence-visual" },
];

for (const width of [390, 1024, 1280]) {
  test.describe(`public explanation visuals at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const { path, headline, graphic } of pages) {
      test(`${path} explains the product without clipping or invented live activity`, async ({ page }) => {
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.message));
        await page.goto(path);
        await expect(page.getByTestId(headline)).toBeVisible();

        const figure = page.getByTestId(graphic);
        await figure.scrollIntoViewIfNeeded();
        await expect(figure).toBeVisible();
        await expect(figure.locator("figcaption")).not.toBeEmpty();
        const bounds = await figure.boundingBox();
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
        expect(await page.evaluate(() =>
          document.documentElement.scrollWidth <= window.innerWidth + 1
        )).toBe(true);
        expect(await figure.evaluate((element) => Array.from(element.querySelectorAll("*"))
          .filter((child) => getComputedStyle(child).position !== "absolute"
            && getComputedStyle(child).textOverflow !== "ellipsis")
          .some((child) => child.scrollWidth > child.clientWidth + 2)
        )).toBe(false);

        if (path === "/how-it-works") {
          await expect(figure).toContainText("not live member activity");
          await expect(figure.locator(".ups-example-room")).toBeVisible();
          await expect(page.getByTestId("hiw-step-4")).toContainText("Record, recover, repeat");
        } else if (path === "/method") {
          await expect(figure).toContainText("75 min");
          await expect(figure).toContainText("15 min");
          await expect(page.getByTestId("method-day-table")).toContainText("11:00 AM");
          await expect(page.getByTestId("method-day-table")).not.toContainText("45 min");
        } else {
          await expect(page.getByRole("heading", { name: "What I do not claim" })).toBeVisible();
          await expect(page.locator('a[href="https://doi.org/10.1016/j.cognition.2010.12.007"]')).toBeVisible();
        }
        await expect(page.getByTestId("nav-link-research")).toHaveAttribute("href", "/science");
        expect(pageErrors).toEqual([]);
      });
    }
  });
}
