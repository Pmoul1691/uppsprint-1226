const { test, expect } = require('@playwright/test');
const { returningVisitor } = require('./helpers/visitor-state');

test.setTimeout(60000);

async function fixture(page, role = 'member', options = {}) {
  await returningVisitor({ page });
  await page.addInitScript(() => {
    localStorage.setItem('ultradia-token', 'weekly-coaching-browser-fixture');
    localStorage.setItem('ultradia-sprint-durations', JSON.stringify({ 1: 90, 2: 90 }));
  });
  const userId = role === 'member' ? 'member-local' : `${role}-local`;
  const user = {
    user_id: userId, name: 'Local member', email: `${userId}@example.com`,
    is_admin: false, subscription_tier: 'pro', subscription_status: 'active',
    requires_checkout: false, total_sprints_completed: 3, do_not_disturb: true,
  };
  const proposal = { proposal_id: 'cw-local:0', title: 'Call five prospects', due: '2026-10-30', status: 'pending', needs_help: false };
  const week = {
    week_id: 'cw-local', session_date: '2026-10-27', next_session_date: '2026-11-03',
    objective_title: 'Build a follow-up practice', shared_priority: 'Client follow-through',
    report_text: role === 'leader' ? null : 'Private progress report for this member.',
    proposals: [proposal],
  };
  const commitments = [];
  const state = { saves: [], accepts: [], failAccept: !!options.failAccept, context: {
    enabled: true, is_platform_admin: false, organization: { organization_id: 'rg-local', name: 'The RG Group' },
    role, self_user_id: userId, members: [{ user_id: 'member-local', name: 'Local member' }],
  } };
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const json = body => route.fulfill({ json: body });
    if (path === '/api/auth/me') return json(user);
    if (path === '/api/profile/completion') return json({
      complete: true, google_connected: true,
      fields: {
        first_name: 'Local', last_name: 'Member', occupation: 'Real estate agent',
        timezone: 'America/Chicago',
      },
    });
    if (path === '/api/profile/me') return json({ ...user, preferences: {}, stats: { total_sprints: 3 } });
    if (path === '/api/coaching-week/context') return json(state.context);
    if (path === '/api/coaching-week/summary') return json({
      members: [{ user_id: 'member-local', name: 'Local member', accepted: commitments.length, completed: 0, needs_help: 0 }],
      totals: { accepted: commitments.length, completed: 0, needs_help: 0 }, scope: 'Accepted program-linked Commitments',
    });
    if (path === '/api/coaching-week/members/member-local' && request.method() === 'GET') return json({
      member: { user_id: 'member-local', name: 'Local member' }, weeks: [week], commitments,
      account_progress: role === 'leader' ? null : { commitments, sprints: [] },
    });
    if (path === '/api/coaching-week/members/member-local/weeks') {
      const saved = request.postDataJSON();
      state.saves.push(saved);
      return json({ week_id: 'new-week' });
    }
    if (path === '/api/coaching-week/extract-report') return json({ report_text: 'Uploaded report text for review.' });
    if (path.endsWith('/cw-local:0/accept')) {
      const body = request.postDataJSON();
      state.accepts.push(body);
      if (state.failAccept) {
        state.failAccept = false;
        return route.fulfill({ status: 503, json: { detail: 'Could not save acceptance yet.' } });
      }
      Object.assign(proposal, { status: 'accepted', accepted_title: body.title, accepted_due: body.due, commitment_id: 'accepted-local' });
      if (!commitments.length) commitments.push({
        id: 'accepted-local', user_id: 'member-local', title: body.title, due: body.due || 'This Week',
        completed: false, coaching_week_id: 'cw-local', coaching_proposal_id: proposal.proposal_id,
      });
      return json({ commitment_id: 'accepted-local' });
    }
    if (path.endsWith('/cw-local:0/decline')) { proposal.status = 'declined'; return json({ ok: true }); }
    if (path.endsWith('/cw-local:0/help')) { proposal.needs_help = request.postDataJSON().needs_help; return json({ ok: true }); }
    if (path === '/api/commitments') return json(commitments);
    if (path === '/api/feed') return json([]);
    if (path === '/api/community/benchmarks') return json({});
    if (path === '/api/member-messages/unread') return json({ unread: 0 });
    if (path.includes('/config')) return json({ enabled: false });
    return json({});
  });
  return state;
}

for (const width of [1280, 390]) {
  test(`member adjusts, accepts, reloads, and launches existing Sprint setup at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await fixture(page);
    await page.goto('/coaching-week');
    await expect(page.getByTestId('weekly-coaching-page')).toBeVisible();
    await page.getByTestId('edit-proposal-title-cw-local:0').fill('Call three prospects and record next steps');
    await page.getByTestId('accept-proposal-cw-local:0').click();
    await expect(page.getByText('Commitment accepted and ready for your work.')).toBeVisible();
    expect(state.accepts).toEqual([{ title: 'Call three prospects and record next steps', due: '2026-10-30' }]);
    await page.reload();
    await expect(page.getByTestId('accept-proposal-cw-local:0')).toHaveCount(0);
    await expect(page.getByText('Call three prospects and record next steps').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `/tmp/coaching-member-${width}.png`, fullPage: true });
    await page.getByTestId('start-coaching-sprint-accepted-local').first().click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId('sprint-launch-guide')).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Call three prospects and record next steps' })).toBeChecked();
  });
}

test('failed acceptance retains the proposal and supports an explicit retry', async ({ page }) => {
  const state = await fixture(page, 'member', { failAccept: true });
  await page.goto('/coaching-week');
  await page.getByTestId('accept-proposal-cw-local:0').click();
  await expect(page.getByRole('alert')).toContainText('Could not save acceptance yet.');
  await expect(page.getByTestId('accept-proposal-cw-local:0')).toBeVisible();
  await page.getByTestId('accept-proposal-cw-local:0').click();
  await expect(page.getByText('Commitment accepted and ready for your work.')).toBeVisible();
  expect(state.accepts).toHaveLength(2);
});

test('coach uploads a report and reviews concrete proposals before saving', async ({ page }) => {
  const state = await fixture(page, 'coach');
  await page.goto('/coaching-week');
  await page.getByTestId('coaching-report-file').setInputFiles({
    name: 'progress.txt', mimeType: 'text/plain', buffer: Buffer.from('Uploaded report text for review.'),
  });
  await expect(page.getByTestId('coaching-report-text')).toHaveValue('Uploaded report text for review.');
  await page.getByTestId('coaching-objective').fill('Improve follow-through');
  await page.getByTestId('coaching-shared-priority').fill('Client service');
  await page.getByTestId('coaching-proposal-title-0').fill('Call three prospects');
  await page.getByTestId('save-coaching-week').click();
  await expect(page.getByText('Progress report and proposals saved.')).toBeVisible();
  expect(state.saves).toHaveLength(1);
  expect(state.saves[0]).toMatchObject({
    objective_title: 'Improve follow-through', shared_priority: 'Client service',
    report_text: 'Uploaded report text for review.', proposals: [{ title: 'Call three prospects', due: null }],
  });
  expect(state.saves[0].request_id).toBeTruthy();
  await page.screenshot({ path: '/tmp/coaching-coach.png', fullPage: true });
});

test('leader sees group progress without private reports or member acceptance controls', async ({ page }) => {
  await fixture(page, 'leader');
  await page.goto('/coaching-week');
  await expect(page.getByTestId('coaching-group-summary')).toBeVisible();
  await expect(page.getByTestId('create-progress-report')).toHaveCount(0);
  await expect(page.getByTestId('accept-proposal-cw-local:0')).toHaveCount(0);
  await expect(page.getByTestId('coaching-account-work')).toHaveCount(0);
  await expect(page.getByText('Private progress report for this member.')).toHaveCount(0);
});
