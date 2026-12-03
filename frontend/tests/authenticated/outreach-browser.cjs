/* Real compiled UI + isolated local API. No external providers or auth bypasses. */
const { chromium } = require('playwright');
const { expect: rawExpect } = require('@playwright/test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const expect = rawExpect.configure({ timeout: 20000 });
let input = '';
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', async () => {
  const c = JSON.parse(input);
  assert.match(c.backend, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(c.origin, /^https:\/\/(?:fultongrace\.)?upsprint\.io$/);
  const root = path.resolve('generated-artifacts/fg-signin/build');
  const output = `generated-artifacts/outreach/${c.site}-${c.width}`;
  fs.mkdirSync(output, { recursive: true });
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    let file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const frontend = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: c.chromium,
    args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const errors = [];
  const closing = new WeakSet();
  let lastPage;
  async function contextFor(token) {
    const context = await browser.newContext({ viewport: { width: c.width, height: 950 },
      timezoneId: 'America/Chicago' });
    await context.addInitScript(token => localStorage.setItem('ultradia-token', token), token);
    await context.route('**/*', async route => {
      const req = route.request(), u = new URL(req.url());
      try {
      if (u.pathname.startsWith('/api/')) {
        const response = await context.request.fetch(c.backend + u.pathname + u.search, {
          method: req.method(), data: req.postDataBuffer() || undefined,
          headers: { ...req.headers(), 'x-forwarded-host': new URL(c.origin).host,
            'x-forwarded-proto': 'https' } });
        return await route.fulfill({ response });
      }
      if (u.origin === c.origin) {
        return await route.fulfill({ response: await context.request.get(frontend + u.pathname + u.search) });
      }
      return await route.abort();
      } catch (error) {
        if (!closing.has(context)) throw new Error(`Local proxy failed: ${u.pathname}: ${error.message.split('Call log:')[0]}`);
      }
    });
    await context.routeWebSocket('**/*', socket => socket.close());
    return context;
  }
  const workFirst = async (page, mode) => {
    const result = await page.evaluate(() => {
      const timer = document.querySelector('[data-testid="today-timer-panel"]');
      const tasks = document.querySelector('[data-testid="today-commitments-panel"]');
      const bottom = Math.max(timer.getBoundingClientRect().bottom, tasks.getBoundingClientRect().bottom);
      const visible = node => {
        const r = node.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(node).visibility !== 'hidden';
      };
      const controls = 'button, a[href], input, textarea, select, summary';
      return {
        early: [...document.querySelector('main').querySelectorAll(controls)].filter(visible)
          .filter(node => !timer.contains(node) && !tasks.contains(node) && node.getBoundingClientRect().top < bottom - 1)
          .map(node => node.getAttribute('data-testid') || node.textContent.slice(0, 40)),
        header: [...document.querySelector('[data-testid="header"]').querySelectorAll(controls)].filter(visible).length,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    assert.deepEqual(result.early, []);
    assert.equal(result.header, 2);
    assert.equal(result.overflow, false);
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: output + `/work-first-${mode}.png` });
  };
  try {
    const context = await contextFor(c.token);
    const page = await context.newPage();
    lastPage = page;
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(c.origin + '/home', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('outreach-plan-setup')).toBeVisible();
    await workFirst(page, 'on');
    const skipSurvey = page.getByRole('button', { name: 'Skip this question', exact: true });
    if (await skipSurvey.isVisible()) await skipSurvey.click();
    await page.getByTestId('outreach-plan-setup').getByRole('checkbox', { name: 'Demo', exact: true }).check();
    await expect(page.getByTestId('outreach-plan-setup')).toContainText('24 selected');
    await expect(page.getByText(/goal will be capped at 24/)).toBeVisible();
    await page.screenshot({ path: output + '/setup.png', fullPage: true });
    await page.getByTestId('outreach-start-plan').click();
    await expect(page.getByTestId('outreach-active-plan')).toBeVisible();
    await page.getByTestId('outreach-call-length-30').click();
    await page.getByTestId('outreach-start-call-block').click();
    const timer = page.getByTestId('today-timer-panel');
    await expect(timer.getByTestId('today-timer-status')).toHaveText('Focusing');
    await expect(timer.getByTestId('today-working-on')).toContainText('Contact 00');
    for (const name of ['Contact 01', 'Contact 00', 'Contact 01']) {
      await page.getByTestId('today-whats-next').click();
      await expect(timer.getByTestId('today-working-on')).toContainText(name);
    }
    assert.match(await timer.innerText(), /29:|30:00/);
    await page.getByTestId(`outreach-done-${c.firstContact}`).click();
    const row = page.getByTestId(`outreach-contact-${c.firstContact}`);
    await row.locator('textarea').fill('Browser outreach note');
    await page.getByTestId(`outreach-action-form-${c.firstContact}`).getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByTestId('outreach-active-plan')).toContainText('1 of 2');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('outreach-active-plan')).toContainText('1 of 2');
    const second = page.locator('[data-testid^="outreach-contact-"]').first();
    const secondId = (await second.getAttribute('data-testid')).replace('outreach-contact-', '');
    await second.getByRole('button', { name: 'Note', exact: true }).click();
    await second.locator('textarea').fill('A private meeting follow-up');
    await second.locator('select').selectOption('meeting');
    await second.getByRole('button', { name: 'Save note', exact: true }).click();
    await expect(second.getByText('Last note: A private meeting follow-up')).toBeVisible();
    await page.getByTestId(`outreach-skip-${secondId}`).click();
    await expect(page.getByTestId(`outreach-contact-${secondId}`)).toHaveCount(0);
    await expect(page.getByTestId('outreach-active-plan')).toContainText('1 of 2');
    await page.getByTestId('outreach-open-notes').click();
    const sheet = page.getByTestId('outreach-notes-sheet');
    await expect(sheet).toBeVisible();
    const search = page.getByTestId('outreach-notes-search');
    await search.fill('Browser outreach note');
    await expect(sheet.getByText('Browser outreach note', { exact: true })).toBeVisible();
    await sheet.getByRole('button', { name: 'Open contact here' }).click();
    await expect(page.getByTestId('outreach-note-source-detail')).toBeVisible();
    await expect(page.getByTestId('outreach-note-source-detail')).toContainText('Contact 00');
    await search.fill('Legacy Sprint reflection');
    await expect(sheet.getByText('Legacy Sprint reflection', { exact: true }).first()).toBeVisible();
    await search.fill('Legacy private Room note');
    await expect(sheet.getByText('Legacy private Room note', { exact: true })).toBeVisible();
    await page.screenshot({ path: output + '/notes.png' });
    await page.keyboard.press('Escape');
    await expect(sheet).not.toBeVisible();
    assert.match(page.url(), /\/home/);
    await page.getByRole('button', { name: 'Account menu', exact: true }).click();
    await page.getByTestId('account-menu-outreach-notes').click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await page.screenshot({ path: output + '/today.png', fullPage: true });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    closing.add(context);
    await context.close();
    const off = await contextFor(c.outsiderToken);
    const offPage = await off.newPage();
    await offPage.goto(c.origin + '/home', { waitUntil: 'domcontentloaded' });
    await expect(offPage.getByTestId('today-timer-panel')).toBeVisible();
    await expect(offPage.getByTestId('outreach-today')).toHaveCount(0);
    await expect(offPage.getByTestId('your-people-row-empty')).toHaveCount(0);
    await workFirst(offPage, 'off');
    closing.add(off);
    await off.close();
    assert.deepEqual(errors, []);
    console.log(`PASS ${c.site} ${c.width}: plan/cap, call block/cycle, Done persistence, old notes/source, menu, flag OFF, no overflow`);
  } catch (error) {
    if (lastPage && !lastPage.isClosed()) {
      await lastPage.screenshot({ path: output + '/failure.png' }).catch(() => {});
      console.error((await lastPage.locator('body').innerText()).slice(0, 1800));
    }
    console.error(error.stack);
    process.exitCode = 1;
  } finally {
    for (const context of browser.contexts()) closing.add(context);
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
