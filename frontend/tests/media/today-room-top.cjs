/* Compiled Today + disposable API/SFU only. No production or provider access. */
const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
let input = '';
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', async () => {
  const config = JSON.parse(input);
  for (const value of [config.api, config.mediaUrl, config.frontend]) {
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(value)) throw Error('Local services required');
  }
  const browser = await chromium.launch({ executablePath: config.chromium, headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required'] });
  const output = '../generated-artifacts/today-room-top/screenshots';
  const contexts = [];
  fs.mkdirSync(output, { recursive: true });
  try {
    for (const member of config.members) for (const preview of [false, true]) for (const width of [1280, 390]) {
      const origin = `https://${member.site === 'fultongrace' ? 'fultongrace.' : ''}upsprint.io`;
      const context = await browser.newContext({
        viewport: { width, height: 900 }, serviceWorkers: 'block',
        permissions: ['camera', 'microphone'],
      });
      contexts.push(context);
      await context.addInitScript(token => {
        localStorage.setItem('ultradia-token', token);
        localStorage.setItem('ultradia_pip_hint_seen', '1');
        const Native = RTCPeerConnection;
        window.roomTestPeers = [];
        window.RTCPeerConnection = class extends Native {
          constructor(...args) { super(...args); window.roomTestPeers.push(this); }
        };
      }, member.token);
      await context.route('**/*', async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin === new URL(config.mediaUrl).origin) return route.continue();
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/api/')) {
          if (/invite|send-email|broadcast|magic-link|recording/.test(url.pathname)
              && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.abort();
          const response = await context.request.fetch(config.api + url.pathname + url.search, {
            method: req.method(), data: req.postDataBuffer() || undefined,
            headers: { ...req.headers(), authorization: `Bearer ${member.token}`,
              'x-forwarded-host': new URL(origin).host, 'x-forwarded-proto': 'https' },
          });
          // Exercise both existing render paths without changing account data.
          if (url.pathname === '/api/me/features') {
            const json = await response.json();
            json.features.meet_room_layout = preview;
            return route.fulfill({ response, json });
          }
          return route.fulfill({ response });
        }
        return route.fulfill({ response: await context.request.fetch(config.frontend + url.pathname + url.search) });
      });
      await context.routeWebSocket('**/*', socket => {
        if (new URL(socket.url()).origin.replace(/^ws/, 'http') === config.mediaUrl) socket.connectToServer();
        else socket.close();
      });
      const page = await context.newPage();
      await page.goto(origin + '/home');
      const join = page.getByTestId('today-join-room');
      await expect(join).toHaveText('Join/ Start a room');
      await expect(page.getByTestId('today-with-others-toggle')).toHaveCount(0);
      await expect(page.getByTestId('today-rooms-now-primary')).toBeAttached();
      const bounds = await join.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      await join.click();
      const dock = page.getByTestId(width >= 1024 ? 'today-room-strip' : 'today-room-bar');
      await expect(dock).toBeVisible({ timeout: 30000 });
      // With no tracks, LiveKit can connect signaling without opening an RTC
      // transport. Publish a synthetic camera to exercise the native peer.
      await page.getByTestId('today-room-camera').filter({ visible: true }).click();
      await expect.poll(() => page.evaluate(() => window.roomTestPeers.some(
        pc => pc.connectionState === 'connected')), { timeout: 30000 }).toBe(true);
      await page.evaluate(() => scrollTo(0, 0));
      const position = await page.evaluate(() => {
        const dock = document.querySelector('[data-testid="today-room-dock-slot"]').getBoundingClientRect();
        const timer = document.querySelector('[data-testid="today-timer-panel"]').getBoundingClientRect();
        return { above: dock.bottom <= timer.top, atTop: dock.top >= 0 && dock.top < 160,
          overflow: document.documentElement.scrollWidth > innerWidth };
      });
      expect(position).toEqual({ above: true, atTop: true, overflow: false });
      await page.screenshot({ path: `${output}/${member.site}-${width}-${preview ? 'preview' : 'standard'}.png`, fullPage: true });
      await page.getByTestId('today-room-expand').filter({ visible: true }).click();
      await expect(page.getByTestId('sprint-room-fullscreen')).toBeVisible();
      await page.getByTestId('sprint-room-back-btn').click({ position: { x: 12, y: 22 } });
      await expect(dock).toBeVisible();
      await page.getByTestId('today-room-leave').filter({ visible: true }).click();
      await expect(page.getByTestId('today-room-dock')).toHaveCount(0);
      await expect(page.getByTestId('today-start-sprint')).toBeEnabled();
      console.log(`PASS: ${member.site} ${width}px preview ${preview}: join, connected dock above timer, expand, return, leave`);
      await context.unrouteAll({ behavior: 'ignoreErrors' });
      await context.close();
    }
  } finally {
    for (const context of contexts) await context.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await browser.close();
  }
});
