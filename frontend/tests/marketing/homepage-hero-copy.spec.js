const { test, expect } = require('@playwright/test');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { returningVisitor } = require('./helpers/visitor-state');
test.beforeEach(returningVisitor);
const headline = 'Disconnection and underperformance quietly cost businesses more than almost anything else.';
const subheadline = "That's why we built one place for virtual coworking, collaborative accountability, transparent execution and results tracking.";
const output = path.resolve(__dirname, '../../../generated-artifacts/homepage-hero-copy');

for (const site of ['upsprint', 'oneday', 'soberfounders']) {
  for (const width of [1280, 390]) {
    test(`${site} signed-out hero copy and layout at ${width}px`, async ({ page }) => {
      const origin = `https://${site === 'upsprint' ? '' : site + '.'}upsprint.io`;
      await page.setViewportSize({ width, height: 920 });
      await page.addInitScript(() => {
        window.__heroShifts = [];
        window.__heroShiftSources = [];
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) {
            window.__heroShifts.push(entry.value);
            window.__heroShiftSources.push(...(entry.sources || []).map(source => ({
              element: source.node?.outerHTML?.slice(0, 240),
              before: source.previousRect.toJSON(), after: source.currentRect.toJSON(),
            })));
          }
        }).observe({ type: 'layout-shift', buffered: true });
        localStorage.setItem('upsprint-focus-quiz-dismissed', 'true');
      });
      await page.routeWebSocket(/.*/, socket => socket.close());
      await page.route(`${origin}/**`, async route => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith('/api/')) return route.fulfill({
          status: url.pathname === '/api/auth/me' ? 401 : 200,
          json: url.pathname === '/api/auth/me' ? { detail: 'Not signed in' } : {},
        });
        const response = await route.fetch({ url: `http://127.0.0.1:5000${url.pathname}${url.search}` });
        await route.fulfill({ response });
      });
      await page.goto(origin);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText(headline);
      await expect(page.locator('h1 + p')).toHaveText(subheadline);
      await page.evaluate(async () => {
        await document.fonts.ready;
        // Below-the-fold lazy images intentionally wait for scrolling. Only
        // initial-viewport images can affect this hero's loading stability.
        await Promise.all([...document.images].filter(image => {
          const box = image.getBoundingClientRect();
          return box.top < innerHeight && box.bottom > 0;
        }).map(image => image.decode().catch(() => {})));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const layout = await page.locator('h1').evaluate(node => {
        const box = node.getBoundingClientRect(), css = getComputedStyle(node);
        return {
          scrollWidth: document.documentElement.scrollWidth, width: innerWidth,
          font: css.fontFamily, fontSize: parseFloat(css.fontSize),
          lines: Math.round(box.height / parseFloat(css.lineHeight)),
          clipped: node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth,
          cls: window.__heroShifts.reduce((sum, value) => sum + value, 0),
          shifts: window.__heroShiftSources,
        };
      });
      mkdirSync(output, { recursive: true });
      writeFileSync(path.join(output, `${site}-${width}.json`), JSON.stringify(layout, null, 2));
      expect(layout.scrollWidth).toBeLessThanOrEqual(width);
      expect(layout.clipped).toBe(false);
      expect(layout.font).toContain('Inter Tight');
      expect(layout.fontSize).toBe(width === 1280 ? 26 : 24);
      if (width === 1280) expect(layout.lines).toBeLessThanOrEqual(2);
      expect(layout.cls).toBeLessThan(0.01);
      if (site === 'upsprint') {
        await expect(page.getByTestId('hero-eyebrow')).toHaveText('Growth. Delivered. Daily.');
        await expect(page.getByTestId('hero-founder')).toContainText('Built by Pete Moulton,');
        await expect(page.getByTestId('hero-start-free-btn')).toHaveText('Start your 7-day trial');
      } else if (site === 'oneday') {
        await expect(page.getByTestId('oneday-access-create-account')).toHaveText('Join OneDay free');
        await expect(page.getByTestId('nav-signin-btn')).toHaveAttribute('href', '/auth?mode=signin&redirect=%2Foneday');
      } else {
        await expect(page.getByText('Built as a gift for the members of Sober Founders')).toBeVisible();
        await expect(page.getByTestId('button-join-sober-founders-room')).toHaveText('Join the Sober Founders Room');
        await expect(page.getByText('Free Pro access for Sober Founders. No card or access code.')).toBeVisible();
      }
      await page.screenshot({ path: path.join(output, `${site}-${width}.png`) });
    });
  }
}
