const { test, expect } = require("@playwright/test");
const { returningVisitor } = require("./helpers/visitor-state");

test.beforeEach(returningVisitor);

for (const width of [1280, 390]) {
  test(`shared public header and live previews follow the design at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 950 });
    await page.goto("/");
    const header = page.locator("header").first();
    const divider = header.locator('div[aria-hidden="true"]');
    await expect(header).toHaveCSS("height", "56px");
    await expect(header).toHaveCSS("border-bottom-width", "0px");
    await expect(divider).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await page.evaluate(() => window.scrollTo(0, 250));
    await expect(divider).toHaveCSS("background-color", "rgb(231, 229, 224)");
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(divider).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    if (width === 390) {
      const toggle = page.getByTestId("nav-mobile-toggle");
      const geometry = () => toggle.locator("svg path").evaluateAll(paths =>
        paths.length > 0 && paths.every(path => {
          if (!(path instanceof SVGGeometryElement)) return false;
          const box = path.getBBox();
          return box.width > 0 || box.height > 0;
        }));
      // Merely clicking the44px button did not catch invisible SVG children.
      await expect.poll(geometry).toBe(true);
      await expect(toggle.locator("svg")).toHaveAttribute("stroke-width", "1.5");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect.poll(geometry).toBe(true);
      await page.keyboard.press("Escape");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toBeFocused();
    }
    for (const id of ["product-demo-loop", "live-timer-mockup"]) {
      await expect(page.getByTestId(id)).toBeAttached();
    }
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => document.documentElement.setAttribute("data-site-theme", value), theme);
      const violations = await page.evaluate(() => {
        // These were actual independent preview roles, not image pixels.
        const retired = new Set([
          "200,134,44", "249,171,0", "26,115,232", "138,180,248",
          "32,33,36", "48,49,52", "60,64,67", "95,99,104", "154,160,166",
          "234,67,53", "15,157,88", "129,201,149",
        ]);
        const properties = ["color", "background-color", "border-color", "outline-color",
          "fill", "stroke", "stop-color", "box-shadow", "background-image"];
        const errors = [];
        for (const id of ["product-demo-loop", "live-timer-mockup"]) {
          const root = document.querySelector(`[data-testid="${id}"]`);
          for (const node of [root, ...root.querySelectorAll("*")]) {
            const css = getComputedStyle(node);
            for (const property of properties) {
              const value = css.getPropertyValue(property);
              for (const match of value.matchAll(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\s*\)/g)) {
                if (match[4] === "0") continue;
                const rgb = match.slice(1, 4).join(",");
                if (retired.has(rgb)) {
                  errors.push(`${id}: ${node.tagName}.${node.getAttribute("class") || ""} ${property}=${value}`);
                }
              }
            }
          }
        }
        return [...new Set(errors)];
      });
      expect(violations, `${theme} preview roles must use shared tokens`).toEqual([]);
    }
  });
}
