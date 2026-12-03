"""Opt-in real classroom browser round trip against the local HTTP harness.

Run with the frontend workflow and MongoDB running:
RG_CLASSROOM_BROWSER=1 env -u MONGO_URL python -m pytest tests/test_rg_classroom_browser.py -q
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from test_coaching_week import BASE, headers, pilot  # noqa: F401

pytestmark = pytest.mark.skipif(
    os.environ.get("RG_CLASSROOM_BROWSER") != "1",
    reason="Opt-in browser test needs the frontend workflow and Nix Chromium",
)


def test_real_coach_member_leader_round_trip(pilot, db):
    ids, org_id, _ = pilot
    db.partner_organizations.update_one(
        {"organization_id": org_id}, {"$set": {"group_space_enabled": True}},
    )
    script = r"""
const { chromium } = require('./frontend/node_modules/playwright');
const assert = require('node:assert/strict');
let input = '';
process.stdin.on('data', chunk => input += chunk);
process.stdin.on('end', async () => {
  const config = JSON.parse(input);
  const browser = await chromium.launch({ executablePath: config.chromium, headless: true,
    args: ['--no-sandbox'] });
  try {
    async function memberPage(role, width = 1280) {
      const context = await browser.newContext({ viewport: { width, height: 1000 } });
      await context.addInitScript(token => localStorage.setItem('ultradia-token', token),
        config.tokens[role]);
      const page = await context.newPage();
      // Forward actual requests to the isolated harness, not canned fixtures.
      await page.route('**/api/**', async route => {
        const request = route.request();
        const url = new URL(request.url());
        const response = await context.request.fetch(config.backend + url.pathname + url.search, {
          method: request.method(), data: request.postDataBuffer() || undefined,
          headers: { ...request.headers(), authorization: `Bearer ${config.tokens[role]}` },
        });
        await route.fulfill({ response });
      });
      await page.goto(config.origin + '/group-spaces/' + encodeURIComponent(config.orgId));
      // Fresh harness accounts get the one-time text reminder prompt first.
      const notNow = page.getByRole('button', { name: 'Not now', exact: true });
      await notNow.waitFor({ timeout: 8000 }).then(() => notNow.click()).catch(() => {});
      await page.getByRole('navigation', { name: 'Room navigation' })
        .getByRole('link', { name: 'Classroom', exact: true }).click();
      await page.getByTestId('rg-classroom').waitFor();
      await page.getByTestId('coaching-back-space').waitFor();
      return { page, context };
    }
    const coach = await memberPage('coach');
    await coach.page.getByTestId('classroom-add-lesson').click();
    await coach.page.getByTestId('classroom-title').fill('Browser round-trip lesson');
    await coach.page.getByTestId('classroom-source-url').fill('https://example.com/original');
    await coach.page.getByTestId('classroom-next-action').fill('Try the suggested practice');
    await coach.page.getByTestId('classroom-assignee-' + config.memberId).check();
    await coach.page.getByRole('button', { name: 'Save item', exact: true }).click();
    await coach.page.getByRole('heading', { name: 'Browser round-trip lesson', exact: true }).waitFor();
    await coach.page.reload();
    await coach.page.getByRole('heading', { name: 'Browser round-trip lesson', exact: true }).waitFor();
    const member = await memberPage('member', 390);
    const card = member.page.locator('[data-testid^="classroom-item-"]').filter({
      has: member.page.getByRole('heading', { name: 'Browser round-trip lesson', exact: true }),
    });
    await card.getByRole('button', { name: 'Mark complete', exact: true }).click();
    await card.getByRole('button', { name: 'Member marked complete', exact: true }).waitFor();
    assert.equal(await card.getByRole('button', { name: 'Start a Sprint', exact: true }).count(), 0);
    await card.locator('[data-testid^="classroom-action-title-"]').fill('My accepted browser action');
    await card.getByRole('button', { name: 'Accept action', exact: true }).click();
    await card.getByRole('button', { name: 'Start a Sprint', exact: true }).waitFor();
    await member.page.reload();
    await member.page.getByTestId('rg-classroom').getByText('My accepted browser action', { exact: false }).waitFor();
    await member.page.screenshot({ path: '/tmp/rg-classroom-mobile.png' });
    assert.equal(await member.page.evaluate(() =>
      document.documentElement.scrollWidth > window.innerWidth), false);
    const leader = await memberPage('leader');
    await leader.page.getByTestId('classroom-participation').waitFor();
    assert.equal(await leader.page.getByText('Browser round-trip lesson', { exact: true }).count(), 0);
    assert.equal(await leader.page.getByText('My accepted browser action', { exact: false }).count(), 0);
    console.log('Coach save/reload, mobile completion/acceptance/reload, and leader privacy passed.');
  } finally { await browser.close(); }
}).on('error', () => process.exit(1));
"""
    # Credentials stay in stdin and browser memory, never command lines or logs.
    config = {
        "backend": BASE, "origin": "https://" + os.environ["REPLIT_DEV_DOMAIN"],
        "chromium": shutil.which("chromium"), "memberId": ids["member"], "orgId": org_id,
        "tokens": {role: headers(ids[role])["Authorization"].split(" ", 1)[1]
                   for role in ("coach", "member", "leader")},
    }
    result = subprocess.run(
        ["node", "-e", script], input=json.dumps(config), text=True, capture_output=True,
        cwd=Path(__file__).resolve().parents[2], timeout=120,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    rows = list(db.commitments.find({"user_id": ids["member"]}))
    assert len(rows) == 1 and rows[0]["title"] == "My accepted browser action"
    assert rows[0]["classroom_organization_id"] == org_id
