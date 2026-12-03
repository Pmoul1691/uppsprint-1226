const { test, expect } = require('@playwright/test');

test('an expired standard account goes to subscription selection instead of the timer', async ({ page }) => {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const user = {
      user_id: 'expired-trial-browser-fixture',
      name: 'Trial member',
      email: 'trial-browser@example.com',
      requires_checkout: true,
      subscription_status: 'expired',
      subscription_tier: 'free',
      oneday_cohort_member: false,
      entitlements: { pro: false },
    };
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(path === '/api/auth/me' ? user : {}),
    });
  });
  await page.goto('/app');
  await expect(page).toHaveURL(/\/pick-plan(?:\?|$)/);
  await expect(page.getByTestId('pick-plan-page')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your trial has ended.' })).toBeVisible();
  await expect(page.getByTestId('plan-monthly')).toContainText('$29');
  await expect(page.getByTestId('plan-annual')).toContainText('$265');
  await expect(page.getByTestId('pick-plan-back')).toBeVisible();
  await expect(page.getByTestId('pick-plan-page')).toContainText('Choose a subscription to keep sprinting');
  await expect(page.getByTestId('pick-plan-page')).not.toContainText('Solo Sprints stay free');
});
