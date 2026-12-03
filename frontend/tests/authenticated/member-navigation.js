const { expect } = require("@playwright/test");

// Follow the same visible navigation a member uses. Never fall back to a URL
// or click through the More backdrop, since either could hide a broken link.
async function openMemberTab(page, label) {
  await expect(page.getByTestId("header")).toBeVisible();
  const dismiss = page.getByRole("button", { name: "Close menu", exact: true });
  if (await dismiss.isVisible()) {
    await dismiss.click({ position: { x: 2, y: 2 } });
  }
  const desktop = page.getByTestId("main-nav");
  const navigation = await desktop.isVisible() ? desktop : page.getByTestId("mobile-nav");
  const primary = navigation.getByRole("button", { name: label, exact: true });
  if (await primary.count()) {
    await primary.click();
  } else {
    const more = await desktop.isVisible()
      ? page.getByTestId("settings-menu-btn")
      : page.getByTestId("mobile-more-btn");
    await more.click();
    await page.getByTestId("mobile-more-sheet")
      .getByRole("button", { name: label, exact: true }).click();
  }
  await expect(page.getByTestId("mobile-more-sheet")).toHaveCount(0);
}

module.exports = { openMemberTab };
