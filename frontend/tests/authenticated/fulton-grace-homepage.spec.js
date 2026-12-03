const { test, expect } = require('@playwright/test');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const origin = 'https://fultongrace.upsprint.io';
const out = path.resolve(__dirname, '../../../generated-artifacts/fg-dark-hero');
const org = {
  organization_id: 'partner_org_fulton_grace', slug: 'fulton-grace',
  name: 'Fulton Grace', program_style: 'brokerage', branding_mode: 'white_label',
  primary_color: '#043B87', logo_url: '/brands/fulton-grace-focus-logo.png',
};

for (const width of [1280, 390]) {
  test(`restored signed-out Fulton Grace homepage at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 920 });
    await page.addInitScript(() => {
      window.__homepageShifts = [];
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__homepageShifts.push(entry.value);
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.routeWebSocket(/.*/, socket => socket.close());
    await page.route(`${origin}/**`, async route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith('/api/')) {
        const body = url.pathname === '/api/partner-organizations/slug/fulton-grace'
          ? org : url.pathname === '/api/auth/me' ? { detail: 'Not signed in' } : {};
        return route.fulfill({ status: url.pathname === '/api/auth/me' ? 401 : 200, json: body });
      }
      const response = await route.fetch({ url: `${baseURL}${url.pathname}${url.search}` });
      await route.fulfill({ response });
    });
    await page.goto(origin);
    const home = page.getByTestId('fulton-grace-public-entry');
    await expect(home).toBeVisible();
    await expect(home.getByRole('heading', { level: 1 })).toHaveText('Make room for the work that grows your business.');
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByTestId('fulton-grace-sample-agent')).toHaveCount(4);
    await expect(page.getByTestId('fulton-grace-sample-leader-row')).toHaveCount(3);
    await expect(page.getByTestId('fulton-grace-preview-timer')).toHaveText('52:10 · Focus');
    for (const text of ['Call back 5 expired listings', "Follow up with Saturday's open-house leads", 'Prep the Lincoln Park CMA', 'Update 10 CRM contacts']) {
      await expect(page.getByTestId('fulton-grace-hero-room').getByText(text, { exact: true })).toBeVisible();
    }
    for (const number of ['01', '02', '03']) await expect(page.getByTestId(`fulton-grace-step-${number}`)).toBeVisible();
    await expect(page.getByTestId('fulton-grace-step-02')).toContainText('75:00');
    await expect(home).toContainText('Product preview · sample agents, not live activity');
    await expect(home).toContainText('Sample leadership view · sample agents, not live data');
    await expect(home).toContainText('Office hours:');
    await expect(home).toContainText('Your verified work email gives you Agent access automatically.');
    const geometry = await page.evaluate(async () => {
      await Promise.all([...document.images].map(img => img.complete ? null : new Promise(resolve => { img.onload = resolve; img.onerror = resolve; })));
      const button = document.querySelector('[data-testid="button-public-entry-action"]');
      const badge = document.querySelector('[data-testid="powered-by-upsprint"]');
      const b = button.getBoundingClientRect(), p = badge.getBoundingClientRect();
      const colors = [...document.querySelectorAll('main *')].flatMap(el => {
        const s = getComputedStyle(el); return [s.color, s.backgroundColor, s.borderColor, s.stroke];
      });
      return {
        width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
        buttonColor: getComputedStyle(button).backgroundColor,
        missingAlt: document.querySelectorAll('img:not([alt])').length,
        brokenImages: [...document.images].filter(img => !img.naturalWidth).length,
        overlap: b.left < p.right && b.right > p.left && b.top < p.bottom && b.bottom > p.top,
        cls: window.__homepageShifts.reduce((sum, value) => sum + value, 0),
        red: colors.filter(c => ['rgb(174, 79, 86)', 'rgb(193, 94, 95)', 'rgb(217, 107, 104)'].includes(c)),
        blueRing: [...document.querySelectorAll('[data-testid="fulton-grace-step-02"] svg *')].some(el => getComputedStyle(el).stroke === 'rgb(4, 59, 135)'),
      };
    });
    expect(geometry.scrollWidth).toBeLessThanOrEqual(width);
    expect(geometry.buttonColor).toBe('rgb(4, 59, 135)');
    expect(geometry.blueRing).toBe(true);
    expect(geometry.missingAlt).toBe(0);
    expect(geometry.brokenImages).toBe(0);
    expect(geometry.overlap).toBe(false);
    expect(geometry.red).toEqual([]);
    expect(geometry.cls).toBeLessThanOrEqual(0.01);
    const darkRoom = await page.getByTestId('fulton-grace-hero-room').evaluate(figure => {
      const parse = value => {
        const numbers = value.match(/[\d.]+/g).map(Number);
        return [...numbers.slice(0, 3), numbers[3] ?? 1];
      };
      const blend = (front, back) => front.slice(0, 3).map((c, i) => c * front[3] + back[i] * (1 - front[3]));
      const background = el => {
        if (!el) return [255, 255, 255];
        const own = parse(getComputedStyle(el).backgroundColor);
        return own[3] === 1 ? own.slice(0, 3) : blend(own, background(el.parentElement));
      };
      const luminance = rgb => rgb.map(c => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
      const card = figure.firstElementChild;
      const ratios = [...card.querySelectorAll('p, span, [aria-label="Microphone and camera off"]')].filter(el =>
        el.hasAttribute('aria-label') || [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim())
      ).map(el => {
        const bg = background(el);
        const fg = blend(parse(getComputedStyle(el).color), bg);
        const a = luminance(bg), b = luminance(fg);
        return { text: el.getAttribute('aria-label') || el.textContent, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
      });
      return {
        card: getComputedStyle(card).backgroundColor,
        tiles: [...card.querySelectorAll('[data-testid="fulton-grace-sample-agent"]')].map(el => getComputedStyle(el).backgroundColor),
        caption: getComputedStyle(figure.querySelector('figcaption')).color,
        ratios,
      };
    });
    expect(darkRoom.card).toBe('rgb(3, 44, 102)');
    expect(darkRoom.tiles).toEqual(Array(4).fill('rgb(10, 66, 150)'));
    expect(darkRoom.caption).toBe('rgb(74, 74, 90)');
    for (const item of darkRoom.ratios) expect(item.ratio, item.text).toBeGreaterThanOrEqual(4.5);
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, `checks-${width}.json`), JSON.stringify({ ...geometry, darkRoom }, null, 2));
    await page.getByTestId('fulton-grace-hero-room').screenshot({ path: path.join(out, `hero-${width}.png`) });
    await page.screenshot({ path: path.join(out, `homepage-${width}.png`), fullPage: true });
    const powered = page.getByTestId('powered-by-upsprint').getByRole('link');
    await expect(powered).toHaveAttribute('href', 'https://upsprint.io');
    await expect(powered).toHaveAttribute('target', '_blank');
    await page.getByTestId('button-public-entry-action').click();
    await expect(page).toHaveURL(/\/auth\?mode=login&redirect=/);
    await expect(page.getByRole('heading', { name: 'Sign in to Fulton Grace Focus' })).toBeVisible();
  });
}
