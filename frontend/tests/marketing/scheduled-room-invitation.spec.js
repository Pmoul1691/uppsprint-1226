const { test, expect } = require('@playwright/test');

test.setTimeout(60000);

for (const width of [1280, 390]) {
  test(`host invites Steve to an existing Tuesday Room at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 880 });
    await page.addInitScript(() => localStorage.setItem('ultradia-token', 'local-invitation-fixture'));
    const user = {
      user_id: 'host-local', name: 'Host', email: 'host@example.com',
      subscription_status: 'active', subscription_tier: 'pro', requires_checkout: false,
    };
    const invites = [];
    const creations = [];
    let attempts = 0;
    await page.route('**/api/**', async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const json = body => route.fulfill({ json: body });
      if (path === '/api/auth/me') return json(user);
      if (path === '/api/scheduled-rooms' && request.method() === 'GET') return json({
        scheduled_rooms: [{
          id: 'sched-local', name: 'Tuesday with Steve', description: 'Review client follow-up',
          privacy: 'private', invitees: [], status: 'active', owner_user_id: user.user_id,
          recurrence: { kind: 'weekly', days_of_week: [1], start_local_time: '09:00',
            timezone: 'America/Chicago', duration_minutes: 60 },
          next_occurrences: ['2099-03-03T15:00:00+00:00'],
          join_url: '/join/sched-local',
        }],
      });
      if (path === '/api/scheduled-rooms' && request.method() === 'POST') {
        creations.push(request.postDataJSON());
        return json({ scheduled_room: { id: 'sched-created' }, invite_result: { sent: 1, failed: 0 } });
      }
      if (path === '/api/scheduled-rooms/sched-local/invite') {
        invites.push(request.postDataJSON());
        attempts++;
        if (attempts === 1) return json({ ok: true, sent: 0, failed: 1 });
        return json({ ok: true, sent: 1, failed: 0, already_invited: 0 });
      }
      if (path === '/api/rooms/discover') return json({ rooms: [] });
      if (path === '/api/rooms/live-count') return json({ count: 0 });
      return json({});
    });
    await page.goto('/rooms');
    await expect(page.getByTestId('scheduled-room-sched-local')).toBeVisible();
    await page.getByTestId('scheduled-room-invite-sched-local').click();
    await page.getByTestId('scheduled-room-invite-email-sched-local').fill('Steve@Example.com');
    await page.getByTestId('scheduled-room-send-invite-sched-local').click();
    await expect(page.getByTestId('scheduled-room-invite-feedback-sched-local')).toContainText('could not be sent');
    await page.getByTestId('scheduled-room-send-invite-sched-local').click();
    await expect(page.getByTestId('scheduled-room-invite-feedback-sched-local')).toContainText('1 calendar invitation sent');
    expect(invites).toEqual([{ emails: ['steve@example.com'] }, { emails: ['steve@example.com'] }]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    if (width === 1280) {
      await page.getByTestId('schedule-room-open-btn').click();
      await page.getByTestId('schedule-room-name').fill('Tuesday meeting');
      await page.getByTestId('schedule-room-dow-3').click();
      await page.getByTestId('schedule-room-invitees').fill('steve@example.com');
      await page.getByTestId('schedule-room-submit').click();
      await expect(page.getByTestId('schedule-room-modal')).toHaveCount(0);
      expect(creations).toHaveLength(1);
      expect(creations[0]).toMatchObject({
        name: 'Tuesday meeting', privacy: 'shareable', invitees: ['steve@example.com'],
        recurrence: { kind: 'weekly', days_of_week: [1], start_local_time: '09:00' },
      });
    }
  });
}
