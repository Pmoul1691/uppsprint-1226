const { test, expect } = require('@playwright/test');

test.setTimeout(60000);

for (const width of [1280, 390]) {
  test(`weekly group report handles retry and privacy suppression at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 880 });
    await page.addInitScript(() => localStorage.setItem('ultradia-token', 'local-weekly-report-fixture'));
    const user = {
      user_id: 'leader-local', name: 'Local leader', email: 'leader@example.com', team_id: 'sponsor-local',
      account_level: 'team', is_account_owner: true, business_setup_complete: true, business_setup_required: false,
      subscription_tier: 'pro', subscription_status: 'active', requires_checkout: false,
    };
    let requests = 0;
    let suppressed = false;
    const report = () => ({
      account_name: 'Local brokerage', scope_label: 'Your sponsored members',
      period: { start: '2026-10-19T05:00:00+00:00', end: '2026-10-26T05:00:00+00:00',
        label: 'Oct 19 to Oct 25, 2026', timezone: 'America/Chicago' },
      privacy: { suppressed, minimum_contributors: 5, message: 'Figures need at least five contributors.' },
      metrics: suppressed ? null : {
        sponsored_members: 12, participating_members: 8, participation_percent: 67,
        sprints_completed: 24, active_focus_minutes: 720, commitments_completed: null, repeat_participants: 6,
      },
      comparison: suppressed ? null : { participating_members_change: 1, sprints_completed_change: 3,
        commitments_completed_change: null },
      email: { enabled: true, schedule: 'Mondays at 8 AM (America/Chicago)', settings_url: '/settings/notifications' },
      definitions: ['App activity, not sales results.', 'No names or work details are included.'],
    });
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const json = body => route.fulfill({ json: body });
      if (path === '/api/auth/me' || path === '/api/profile/me') return json(user);
      if (path === '/api/business/dashboard') return json({
        account: { name: 'Local brokerage', account_level: 'team', setup_complete: true },
        viewer: { is_account_owner: true, roles: ['account_owner'] },
        dashboards: [{ scope: 'team', scope_id: 'all-local', name: 'Brokerage group',
          aggregate: { member_count: 12, open_commitments: 20, commitments_completed_today: 2,
            sprints_completed_today: 5, active_streaks: 4 } }],
      });
      if (path === '/api/business/weekly-report') {
        requests++;
        if (requests === 1) return route.fulfill({ status: 503, json: { detail: 'Please try again.' } });
        return json(report());
      }
      return json({});
    });
    await page.goto('/business');
    await expect(page.getByTestId('weekly-report-error')).toBeVisible();
    await page.getByTestId('button-retry-weekly-report').click();
    await expect(page.getByTestId('weekly-report-metrics')).toBeVisible();
    await expect(page.getByTestId('weekly-metric-sprints_completed')).toContainText('24');
    await expect(page.getByTestId('weekly-metric-commitments_completed')).toContainText('Not available');
    await expect(page.getByTestId('weekly-report-period')).toContainText('America/Chicago');
    await expect(page.getByTestId('weekly-report-email-status')).toContainText('Weekly email on');
    await expect(page.getByTestId('link-weekly-email-settings')).toHaveAttribute('href', '/settings/notifications');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    suppressed = true;
    await page.reload();
    await expect(page.getByTestId('weekly-report-suppressed')).toBeVisible();
    await expect(page.getByTestId('weekly-report-metrics')).toHaveCount(0);
    await expect(page.getByTestId('weekly-report-suppressed')).toContainText('five contributors');
  });
}
