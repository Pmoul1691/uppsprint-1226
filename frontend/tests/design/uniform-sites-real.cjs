/* Actual signed sessions, actual local API/SFU, no mocked auth or participants. */
const { chromium, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 30000 });
const assert = require('node:assert/strict');
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const candidateAsset = require('./candidate-assets.cjs');
const allowed = new Set(['upsprint.io', 'oneday.upsprint.io', 'soberfounders.upsprint.io', 'fultongrace.upsprint.io']);
let input = '';
process.stdin.on('data', value => { input += value; });
process.stdin.on('end', async () => {
  const config = JSON.parse(input);
  assert.match(config.backend, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(config.mediaUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert(allowed.has(new URL(config.origin).hostname));
  const out = `generated-artifacts/stage5-marketing/sites/${config.site}`;
  mkdirSync(out, { recursive: true });
  const browsers = [];
  const pages = [];
  const browserErrors = [];
  const evidence = config.phase === 'room'
    ? JSON.parse(readFileSync(`${out}/evidence.json`, 'utf8'))
    : { site: config.site, origin: config.origin, capturedAt: new Date().toISOString(),
      optimizedBuild: Boolean(config.productionBuild), captures: [], media: [], fonts: [] };
  let stage = 'launch';
  async function proxy(context) {
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === config.origin && url.pathname.startsWith('/api/')) {
        if (/invite|recording|send-email|broadcast|magic-link/.test(url.pathname)
            && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.abort();
        const response = await context.request.fetch(config.backend + url.pathname + url.search, {
          method: request.method(), data: request.postDataBuffer() || undefined, maxRedirects: 0,
          headers: { ...request.headers(), 'x-forwarded-host': new URL(config.origin).hostname,
            'x-forwarded-proto': 'https' }, timeout: 25000,
        });
        // Playwright does not re-route a fulfilled HTTP redirect. Forward the
        // real server's exact one-use destination as a fresh navigation, so it
        // cannot fetch an old production HTML file outside this isolated run.
        if (response.status() === 302 && url.pathname.startsWith('/api/auth/email-link/consume/')) {
          const destination = response.headers().location;
          assert.equal(new URL(destination).origin, config.origin);
          return route.fulfill({
            status: 200, contentType: 'text/html',
            headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
            body: '<script>location.replace(' + JSON.stringify(destination).replace(/</g, '\\u003c') + ')</script>',
          });
        }
        if (url.pathname === '/api/scheduled-rooms/join' && response.ok()) {
          const joined = await response.json();
          assert.equal(new URL(joined.server_url).origin.replace(/^ws/, 'http'), config.mediaUrl);
        }
        return route.fulfill({ response });
      }
      if (url.origin === config.origin) {
        if (config.productionBuild) return candidateAsset(route, config.productionBuild, url.pathname);
        const response = await context.request.fetch('http://127.0.0.1:5000' + url.pathname + url.search, { timeout: 30000 });
        return route.fulfill({ response });
      }
      if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) {
        try {
          return await route.fulfill({ response: await context.request.fetch(request.url(), { timeout: 15000 }) });
        } catch { return route.abort(); }
      }
      if (url.origin === config.mediaUrl) return route.continue();
      return route.abort();
    });
    await context.routeWebSocket('**/*', socket => {
      const origin = new URL(socket.url()).origin.replace(/^ws/, 'http');
      if (origin === config.mediaUrl) socket.connectToServer();
      else socket.close(); // Including hot reload; no production connections.
    });
  }
  async function capture(page, view, width, locator) {
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${view} overflows at ${width}`);
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 16000))]));
    const file = `${out}/${view}-${width}.png`;
    await (locator || page).screenshot({ path: file, ...(locator ? {} : { fullPage: true }) });
    evidence.captures.push({ view, width, file });
    evidence.fonts.push({ view, width, loaded: await page.evaluate(() => {
      const families = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, ''));
      return families.includes('Inter Tight') && families.includes('Inter');
    }) });
  }
  async function closeContext(context) {
    // Stop new traffic before removing the proxy. Outstanding forwarding
    // callbacks may then be cancelled normally without becoming Node errors.
    await context.setOffline(true);
    await context.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
  }
  async function dismissOptional(page) {
    for (let i = 0; i < 5; i++) {
      const button = page.getByRole('button', { name: /^(Not now|Stay solo|Keep working|Skip|Skip for now|Maybe later)$/i }).first();
      if (await button.isVisible().catch(() => false)) await button.click();
      else break;
    }
  }
  async function inbound(page) {
    return page.evaluate(async () => {
      let decoded = 0;
      for (const pc of window.__designPCs || []) {
        if (pc.connectionState === 'closed') continue;
        for (const report of (await pc.getStats()).values()) {
          if (report.type === 'inbound-rtp' && report.kind === 'video') decoded += report.framesDecoded || 0;
        }
      }
      return decoded;
    });
  }
  try {
    for (const [index, member] of config.members.entries()) {
      const width = [1280, 390][index];
      const browser = await chromium.launch({
        executablePath: config.chromium, headless: true,
        args: ['--no-sandbox', '--use-fake-device-for-media-stream',
          '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
      });
      browsers.push(browser);
      const options = { viewport: { width, height: 950 }, colorScheme: 'light',
        reducedMotion: 'reduce', serviceWorkers: 'block', ignoreHTTPSErrors: true };
      if (config.phase === 'surfaces') {
        stage = `${width} anonymous entry`;
        const anonymous = await browser.newContext(options);
        await proxy(anonymous);
        const entry = await anonymous.newPage();
        await entry.goto(config.origin + '/', { waitUntil: 'domcontentloaded' });
        await expect(entry.locator(config.site === 'upsprint' ? '[data-testid=landing-page]' : '[data-testid=public-entry-description]')).toBeVisible();
        await capture(entry, 'entry', width);
        await closeContext(anonymous);
      }
      const context = await browser.newContext({ ...options, permissions: ['camera', 'microphone'] });
      await context.addInitScript(({ token, emailSignIn }) => {
        if (!emailSignIn) localStorage.setItem('ultradia-token', token);
        const NativePC = window.RTCPeerConnection;
        window.__designPCs = [];
        window.RTCPeerConnection = class extends NativePC {
          constructor(...args) { super(...args); window.__designPCs.push(this); }
        };
      }, { ...member, emailSignIn: config.phase === 'surfaces' && Boolean(config.magic?.[index]) });
      await proxy(context);
      const page = await context.newPage();
      page.on('pageerror', error => browserErrors.push(error.message
        .replace(/(?:https?|wss?):\/\/\S+/g, '[url]').slice(0, 200)));
      pages.push(page);
      if (config.phase === 'room') continue;
      // Fresh test accounts may receive the existing optional Room welcome.
      // Dismiss it normally, without disabling the product gate. Remove this
      // handler before starting so it cannot hide a real launch regression.
      const welcomeCancel = page.getByTestId('sprint-room-modal').getByRole('button', { name: 'Cancel', exact: true });
      await page.addLocatorHandler(welcomeCancel, async () => { await welcomeCancel.click(); });
      stage = `${width} authenticated Today`;
      await page.goto(config.magic?.[index]
        ? config.origin + '/api/auth/email-link/consume/' + config.magic[index]
        : config.origin + config.workspacePath, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('header')).toContainText(config.name);
      await dismissOptional(page);
      await expect(page.getByTestId('today-start-sprint')).toBeVisible();
      const title = 'Follow up with 5 prospective clients';
      await page.getByTestId('today-whats-next').click();
      await page.getByTestId('today-whats-next-input').fill(title);
      const saved = page.waitForResponse(r => r.url().endsWith('/api/commitments') && r.request().method() === 'POST');
      await page.getByTestId('today-whats-next-input').press('Enter');
      assert.equal((await saved).status(), 200);
      await expect(page.getByTestId('today-working-on')).toContainText(title);
      await page.removeLocatorHandler(welcomeCancel);
      await expect(page.getByTestId('sprint-room-modal')).toHaveCount(0);
      const actualAccent = await page.getByTestId('header').evaluate(e => getComputedStyle(e).getPropertyValue('--accent').trim().toUpperCase());
      assert.equal(actualAccent, config.accent);
      await capture(page, 'today', width);
      stage = `${width} start and running Sprint`;
      const withOthers = page.getByTestId('today-with-others-toggle');
      if (await withOthers.isVisible()) await withOthers.uncheck();
      const started = page.waitForResponse(r => r.url().endsWith('/api/sprint-days/start') && r.request().method() === 'POST');
      await page.getByTestId('today-start-sprint').click();
      assert.equal((await started).status(), 200);
      await expect(page.getByTestId('today-timer-status')).toHaveText('Focusing');
      await capture(page, 'timer', width);
      stage = `${width} Results`;
      await page.getByTestId('today-progress-row').click();
      const results = page.locator('#today-panel-progress');
      await expect(results).toBeVisible();
      await capture(page, 'results', width, results);
      await results.getByRole('button', { name: 'Collapse', exact: true }).click();
      await dismissOptional(page);
      if (config.site === 'fultongrace' && index === 0) {
        stage = 'Fulton Grace private invitation through the existing Room form';
        await page.getByTestId('today-rooms-now-more').click();
        const rooms = page.getByTestId('fulton-grace-rooms');
        await rooms.getByTestId('button-create-fg-private').click();
        await rooms.getByTestId('input-fg-room-type-private').check({ force: true });
        await rooms.getByTestId('input-fg-room-name').fill('A shared focus Room');
        await rooms.getByTestId(`input-fg-invite-${config.members[1].id}`).check();
        const created = page.waitForResponse(r => r.url().endsWith('/api/fulton-grace/rooms')
          && r.request().method() === 'POST');
        await rooms.getByTestId('button-save-fg-room').click();
        const response = await created;
        assert.equal(response.status(), 200);
        const { room } = await response.json();
        assert(room.invited_user_ids.includes(config.members[1].id));
        await rooms.getByTestId(`button-join-fg-scheduled-${room.id}`).click();
        await expect(page).toHaveURL(config.origin + '/join/' + room.id);
        evidence.invitation = { roomId: room.id, joinUrl: page.url(), invited: true };
      }
    }
    if (config.phase === 'surfaces') {
      assert.equal(evidence.captures.length, 8);
      writeFileSync(`${out}/evidence.json`, JSON.stringify(evidence, null, 2));
      console.log(`PASS 8 entry/Today/timer/Results captures with real auth and persistence: ${config.site}`);
      return;
    }
    const [owner, peer] = pages;
    const [ownerMember, peerMember] = config.members;
    const tile = (page, member) => page.getByTestId(`sprint-room-tile-${member.id}`);
    async function join(page, member) {
      await page.goto(config.inviteUrl || `${config.origin}/join/${config.roomId}`);
      await page.getByTestId('room-join-authed-btn').click();
      await expect(page.getByTestId('room-join-livekit')).toBeVisible();
      const camera = page.getByTestId('sprint-room-camera-btn');
      // Some join paths already enable video. An unconditional toggle can turn
      // the host's camera off while leaving the peer's camera on.
      if ((await camera.getAttribute('aria-pressed')) !== 'true') await camera.click();
      await expect(camera).toHaveAttribute('aria-pressed', 'true');
    }
    stage = 'owner joins private Room';
    await join(owner, ownerMember);
    await expect(owner.locator('[data-testid^="sprint-room-tile-"]')).toHaveCount(1);
    stage = 'second authorized account joins and switches the grid';
    await join(peer, peerMember);
    for (const [index, page] of pages.entries()) {
      const remote = index === 0 ? peerMember : ownerMember;
      stage = `${[1280, 390][index]}px remote participant video and native decode`;
      await expect(page.locator('[data-testid^="sprint-room-tile-"]')).toHaveCount(2);
      // LiveKit adaptive streaming pauses off-screen subscriptions. Exercise
      // the normal scroll instead of overriding subscription/media behavior.
      await tile(page, remote).scrollIntoViewIfNeeded();
      await expect(tile(page, remote)).toBeVisible();
      await expect.poll(() => tile(page, remote).locator('video').evaluateAll(
        videos => videos.some(v => v.readyState >= 2 && v.videoWidth > 0 && !v.paused),
      )).toBe(true);
      const before = await inbound(page);
      await expect.poll(() => inbound(page)).toBeGreaterThan(before);
      evidence.media.push({ width: [1280, 390][index], framesDecoded: await inbound(page) });
      await capture(page, 'room', [1280, 390][index]);
    }
    stage = 'end Room and disconnect both accounts';
    await owner.getByTestId('sprint-room-leave-btn').click();
    await owner.getByTestId('sprint-room-leave-btn').click();
    await owner.getByTestId('room-join-end').click();
    for (const page of pages) await expect(page.getByTestId('room-join-livekit')).toHaveCount(0);
    assert.equal(evidence.captures.length, 10);
    writeFileSync(`${out}/evidence.json`, JSON.stringify(evidence, null, 2));
    console.log(`PASS 10 authorized host captures and real two-account video: ${config.site}`);
  } catch (error) {
    console.error(`FAIL ${config.site}: ${stage}: ${String(error).replace(/eyJ[\w.-]+/g, '[redacted-session]')}`);
    for (const [index, page] of pages.entries()) {
      const state = await page.evaluate(async () => ({
        width: innerWidth,
        path: location.origin + location.pathname.replace(/eyJ[\w.-]+/g, '[redacted]'),
        hasSession: Boolean(localStorage.getItem('ultradia-token')),
        cameraPressed: document.querySelector('[data-testid="sprint-room-camera-btn"]')?.getAttribute('aria-pressed'),
        participants: [...document.querySelectorAll('[data-testid^="sprint-room-tile-"]')]
          .filter(el => !el.dataset.testid.includes('commitments'))
          .map(el => {
            let fiber = el[Object.keys(el).find(key => key.startsWith('__reactFiber$'))];
            while (fiber && !fiber.memoizedProps?.participant) fiber = fiber.return;
            const props = fiber?.memoizedProps;
            const participant = props?.participant;
            return {
              local: participant?.isLocal, showVideo: props?.showVideo,
              cameraEnabled: participant?.isCameraEnabled,
              publications: [...(participant?.videoTrackPublications?.values() || [])].map(pub => ({
                source: pub.source, kind: pub.kind, muted: pub.isMuted,
                subscribed: pub.isSubscribed, hasTrack: Boolean(pub.track),
                upstreamPaused: pub.track?.isUpstreamPaused,
                trackState: pub.track?.mediaStreamTrack?.readyState,
              })),
            };
          }),
        video: [...document.querySelectorAll('video')].map(v => ({
          ready: v.readyState, width: v.videoWidth, paused: v.paused,
          top: Math.round(v.getBoundingClientRect().top),
        })),
        peers: await Promise.all((window.__designPCs || []).map(async pc => ({
          state: pc.connectionState, ice: pc.iceConnectionState,
          senders: pc.getSenders().map(s => ({ kind: s.track?.kind, enabled: s.track?.enabled,
            muted: s.track?.muted, ready: s.track?.readyState,
            encodings: s.getParameters().encodings?.map(e => ({ active: e.active })) })),
          streams: [...(await pc.getStats()).values()]
            .filter(r => ['inbound-rtp', 'outbound-rtp'].includes(r.type))
            .map(r => ({ type: r.type, kind: r.kind, decoded: r.framesDecoded,
              encoded: r.framesEncoded, received: r.bytesReceived, sent: r.bytesSent })),
        }))),
      })).catch(() => ({ diagnosticUnavailable: true }));
      console.error(`Local media diagnostic ${index}: ${JSON.stringify(state)}`);
    }
    console.error(`Browser errors: ${JSON.stringify(browserErrors)}`);
    if (pages.length) await pages[pages.length - 1].screenshot({ path: `${out}/failure.png`, fullPage: true }).catch(() => {});
    process.exitCode = 1;
  } finally {
    for (const browser of browsers) {
      for (const context of browser.contexts()) await closeContext(context).catch(() => {});
      await browser.close().catch(() => {});
    }
  }
});
