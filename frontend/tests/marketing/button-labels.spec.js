const { test, expect } = require("@playwright/test");
const { returningVisitor } = require("./helpers/visitor-state");

test.beforeEach(returningVisitor);

const publicPages = [
  "/", "/method", "/science", "/how-it-works", "/pricing", "/features",
  "/faq", "/integrations", "/blog", "/privacy", "/terms", "/sms",
  "/auth?mode=signup", "/login",
];

async function assertReadableLabels(page, context) {
  // Billing toggles animate their foreground and background independently.
  // Check their settled colors, not an intermediate transition frame.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter(animation => animation.effect?.target instanceof Element &&
      animation.effect.target.closest('button, a, [role="button"], summary') &&
      Number.isFinite(animation.effect.getComputedTiming().endTime))
    .map(animation => animation.finished.catch(() => {}))));
  const failures = await page.locator('button, [role="button"], a[class*="rounded"], summary').evaluateAll(elements => {
    const rgba = value => (value.match(/[\d.]+/g) || []).map(Number);
    const blend = (foreground, background) => {
      const alpha = foreground.length > 3 ? foreground[3] : 1;
      return foreground.slice(0, 3).map((value, i) => value * alpha + background[i] * (1 - alpha));
    };
    const luminance = rgb => rgb.map(value => {
      const v = value / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }).reduce((total, value, i) => total + value * [0.2126, 0.7152, 0.0722][i], 0);
    return elements.flatMap(element => {
      const style = getComputedStyle(element);
      if (!element.getClientRects().length || style.visibility === "hidden" || Number(style.opacity) === 0) return [];
      const text = (element.innerText || "").trim();
      const labelledBy = (element.getAttribute("aria-labelledby") || "").split(/\s+/)
        .map(id => document.getElementById(id)?.textContent || "").join(" ").trim();
      const name = text || element.getAttribute("aria-label") || labelledBy ||
        element.getAttribute("title") || element.querySelector("img[alt]")?.getAttribute("alt");
      if (!name) return [{ problem: "Missing button label", html: element.outerHTML.slice(0, 350) }];
      // Icon-only controls have an accessible name rather than a text label.
      // Disabled controls intentionally use muted styling.
      if (!text || element.disabled || element.getAttribute("aria-disabled") === "true") return [];
      const ancestors = [];
      for (let node = element; node; node = node.parentElement) ancestors.unshift(node);
      const background = ancestors.reduce((color, node) =>
        blend(rgba(getComputedStyle(node).backgroundColor), color), [255, 255, 255]);
      const foreground = blend(rgba(style.color), background);
      const a = luminance(foreground);
      const b = luminance(background);
      const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      return contrast < 4.5 ? [{ problem: "Low label contrast", name, contrast: contrast.toFixed(2) }] : [];
    });
  });
  expect(failures, context).toEqual([]);
}

for (const width of [1280, 390]) {
  test(`public buttons have readable labels at ${width}px`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const path of publicPages) {
      await page.goto(path);
      await expect(page.locator("h1").first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await assertReadableLabels(page, `${path} at ${width}px`);
      if (width === 390) {
        for (const toggle of ["nav-mobile-toggle", "hamburger-menu"]) {
          if (await page.getByTestId(toggle).count()) {
            await page.getByTestId(toggle).click();
            await assertReadableLabels(page, `${path} mobile menu`);
          }
        }
      }
    }
    await page.goto("/#pricing");
    await page.getByTestId("pricing-pro-annual-option").click();
    await assertReadableLabels(page, `annual pricing at ${width}px`);
    await page.getByTestId("pricing-teams-cta").click();
    await expect(page.getByTestId("teams-checkout-modal")).toBeVisible();
    await assertReadableLabels(page, `team dialog at ${width}px`);
    await page.getByTestId("teams-billing-annual").click();
    await assertReadableLabels(page, `annual team dialog at ${width}px`);
    await page.getByTestId("teams-modal-close").click();
    await page.getByTestId("pricing-brokerages-rollout-cta").click();
    await expect(page.getByTestId("brokerage-rollout-modal")).toBeVisible();
    await assertReadableLabels(page, `organization dialog at ${width}px`);
    await page.getByTestId("brokerage-modal-close").click();
  });
}

test("homepage outline and filled buttons keep readable labels before hover, on hover, and on keyboard focus", async ({ page }) => {
  await page.goto("/");
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const id of ["landing-method-science-link", "pricing-free-cta", "pricing-pro-cta", "hero-start-free-btn"]) {
    const button = page.getByTestId(id);
    await button.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    await assertReadableLabels(page, `${id} before hover`);
    await button.hover();
    await page.waitForTimeout(300);
    await assertReadableLabels(page, `${id} on hover`);
    await page.mouse.move(0, 0);
    await button.focus();
    await page.waitForTimeout(300);
    await expect(button).toBeFocused();
    await assertReadableLabels(page, `${id} on focus`);
  }
});