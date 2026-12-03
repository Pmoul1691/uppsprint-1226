/* Serve actual generated files; verify CSS before JS and real hydration after. */
const { chromium, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 20000 });
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../marketing-build/client');
const output = path.resolve(__dirname, '../../../generated-artifacts/stage5-marketing/prerender');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.json': 'application/json' };
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://127.0.0.1');
    let file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
    if (file !== root && !file.startsWith(root + path.sep)) throw Error('Outside output');
    if ((await fs.stat(file)).isDirectory()) file = path.join(file, 'index.html');
    response.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
    response.end(await fs.readFile(file));
  } catch { response.writeHead(404, { 'content-type': 'application/json' }); response.end('{"detail":"Not found"}'); }
});

(async () => {
  await fs.mkdir(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim(),
    headless: true, args: ['--no-sandbox'],
  });
  const results = [];
  try {
    for (const width of [1280, 390]) {
      for (const route of ['/', '/pricing', '/features', '/blog']) {
        const states = [];
        for (const javascriptEnabled of [false, true]) {
          const context = await browser.newContext({ javascriptEnabled, viewport: { width, height: 950 },
            colorScheme: 'light', reducedMotion: 'reduce', ignoreHTTPSErrors: true });
          await context.route('**/*', async r => {
            const url = new URL(r.request().url());
            if (url.origin === origin && url.pathname.startsWith('/api/')) {
              return r.fulfill({ json: url.pathname.includes('posts') ? { posts: [] } : {} });
            }
            if (url.origin === origin) return r.continue();
            if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) {
              try { return await r.fulfill({ response: await context.request.fetch(r.request().url(), { timeout: 15000 }) }); }
              catch { return r.abort(); }
            }
            return r.abort();
          });
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', e => errors.push(e.message));
          page.on('console', m => { if (m.type() === 'error' && /hydrat|didn't match|react error/i.test(m.text())) errors.push(m.text()); });
          await page.goto(origin + route, { waitUntil: 'domcontentloaded' });
          await expect(page.locator('h1').first()).toBeVisible();
          if (javascriptEnabled) {
            await expect.poll(() => page.locator('button').first().evaluate(e =>
              Object.keys(e).some(k => k.startsWith('__reactProps$')),
            )).toBe(true);
          }
          states.push(await page.evaluate(() => {
            const css = getComputedStyle(document.body);
            const heading = getComputedStyle(document.querySelector('h1'));
            return {
              title: document.title,
              description: document.querySelector('meta[name=description]')?.content,
              canonical: document.querySelector('link[rel=canonical]')?.href,
              schema: [...document.querySelectorAll('script[type="application/ld+json"]')].map(e => JSON.parse(e.textContent)),
              canvas: css.getPropertyValue('--canvas').trim().toUpperCase(),
              paper: css.getPropertyValue('--paper').trim().toUpperCase(),
              accent: css.getPropertyValue('--accent').trim().toUpperCase(),
              bodyFont: css.fontFamily, headingFont: heading.fontFamily, headingSize: heading.fontSize,
              heading: document.querySelector('h1').textContent.replace(/\s+/g, ' ').trim(),
            };
          }));
          const latest = states[states.length - 1];
          assert.equal(latest.canvas, '#FFFFFF');
          assert.equal(latest.paper, '#F7F6F3');
          assert.equal(latest.accent, '#AE4F56');
          assert.match(latest.bodyFont, /Inter/);
          assert.match(latest.headingFont, /Inter Tight/);
          assert.equal(latest.headingSize, width === 390 ? '28px' : '40px');
          assert.equal(latest.canonical, 'https://upsprint.io' + (route === '/' ? '/' : route));
          if (javascriptEnabled && route === '/pricing') {
            await page.getByTestId('pricing-pro-annual-option').click();
            await expect(page.getByTestId('pricing-card-pro')).toContainText('$265');
            await page.getByTestId('pricing-pro-monthly-option').click();
            await expect(page.getByTestId('pricing-card-pro')).toContainText('$29');
          }
          assert.equal(errors.length, 0, errors.join('\n'));
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
          if (javascriptEnabled && route !== '/') await page.screenshot({
            path: `${output}/${route.slice(1)}-${width}.png`, fullPage: true,
          });
          await page.evaluate(() => document.documentElement.setAttribute('data-site-theme', 'dark'));
          const dark = await page.evaluate(() => {
            const css = getComputedStyle(document.body);
            return [css.getPropertyValue('--canvas').trim().toUpperCase(),
              css.getPropertyValue('--accent').trim().toUpperCase(),
              css.getPropertyValue('--app-on-action').trim().toUpperCase()];
          });
          assert.deepEqual(dark, ['#121215', '#E07A80', '#121215']);
          await context.close();
        }
        assert.deepEqual(states[1], states[0], `Hydration changed metadata or shared design at ${route}/${width}`);
        results.push({ route, width, noJS: true, hydrated: true, dark: true, metadataStable: true });
        console.log(`PASS prerender, hydration, metadata and light/dark shared tokens: ${route} ${width}px`);
      }
    }
    await fs.writeFile(path.join(output, 'evidence.json'), JSON.stringify(results, null, 2));
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(e => { console.error(e); server.close(); process.exitCode = 1; });
