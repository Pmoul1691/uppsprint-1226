/* Real UI + real API + real loopback SFU. No response fixtures or SDK mocks. */
const { chromium } = require('playwright');
const { expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 25000 });
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');

let input = '';
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', async () => {
  const config = JSON.parse(input);
  assert.match(config.backend, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(config.mediaUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
  const fultonGrace = config.fultonGrace === true;
  const themeAudit = config.themeAudit === true;
  const brandedHost = config.origin.startsWith('https://');
  if (themeAudit) {
    assert.match(config.origin, /^https:\/\/(?:oneday\.|soberfounders\.|fultongrace\.)?upsprint\.io$/);
    assert.match(config.outputDir, /^generated-artifacts\/dark-live-rooms\/(?:upsprint|oneday|soberfounders|fultongrace)$/);
    mkdirSync(config.outputDir, { recursive: true });
  } else {
    assert.equal(config.origin, fultonGrace
      ? 'https://fultongrace.upsprint.io' : 'http://127.0.0.1:5000');
  }
  if (fultonGrace && !themeAudit) {
    assert.equal(config.outputDir, 'generated-artifacts/stage4-fulton-grace/media');
    mkdirSync(config.outputDir, { recursive: true });
  }
  const browsers = [];
  const pages = [];
  const errors = [];
  let stage = 'launch isolated browsers';
  const pass = message => console.log(`PASS: ${message}`);
  try {
    const forbidden = [];
    for (const [index, member] of config.members.entries()) {
      const browser = await chromium.launch({
        executablePath: config.chromium, headless: true,
        args: ['--no-sandbox', '--use-fake-device-for-media-stream',
          '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
      });
      browsers.push(browser);
      const context = await browser.newContext({
        permissions: ['camera', 'microphone'], serviceWorkers: 'block',
        viewport: { width: fultonGrace || themeAudit ? [1280, 390][index] : 1360, height: 950 },
      });
      await context.addInitScript(({ token }) => {
        localStorage.setItem('ultradia-token', token);
        // Observe native transport statistics only. Do not mock media or SDK.
        const NativePC = window.RTCPeerConnection;
        window.__mediaSmokePCs = [];
        window.RTCPeerConnection = class extends NativePC {
          constructor(...args) {
            super(...args);
            window.__mediaSmokePCs.push(this);
          }
        };
      }, member);
      await context.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname.startsWith('/api/')) {
          // Explicitly forbid every send/invite/record action in this run.
          if (/invite|recording|send-email|broadcast|magic-link/.test(url.pathname)
              && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
            forbidden.push('outbound or recording action');
            return route.abort();
          }
          const response = await context.request.fetch(
            config.backend + url.pathname + url.search, {
              method: request.method(), data: request.postDataBuffer() || undefined,
              headers: {
                ...request.headers(), authorization: `Bearer ${member.token}`,
                ...(fultonGrace ? {
                  'x-forwarded-host': 'fultongrace.upsprint.io',
                  'x-forwarded-proto': 'https',
                } : {}),
              },
              timeout: 20000,
            });
          if (url.pathname === '/api/scheduled-rooms/join' && response.ok()) {
            const joined = await response.json();
            assert.equal(new URL(joined.server_url).origin.replace(/^ws/, 'http'), config.mediaUrl);
          }
          return route.fulfill({ response });
        }
        if (brandedHost && url.origin === config.origin) {
          // Render the exact hostname using workspace assets only. Never make
          // an HTTP request to the published site, even for images or scripts.
          const response = await context.request.fetch(
            'http://127.0.0.1:5000' + url.pathname + url.search, { timeout: 30000 });
          return route.fulfill({ response });
        }
        if ([config.origin, config.mediaUrl].includes(url.origin)) return route.continue();
        return route.abort(); // No analytics, images, or third-party requests.
      });
      await context.routeWebSocket('**/*', socket => {
        const url = new URL(socket.url());
        if (brandedHost && url.origin.replace(/^ws/, 'http') === config.origin) {
          // Do not connect the development hot-reload socket to production.
          socket.close();
          return;
        }
        if ([config.origin, config.mediaUrl].includes(
          url.origin.replace(/^ws/, 'http'),
        )) socket.connectToServer();
        else { forbidden.push('non-local websocket'); socket.close(); }
      });
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.name + ': ' + error.message
        .replace(/(?:https?|wss?):\/\/\S+/g, '[url]')
        .replace(/eyJ[\w.-]+/g, '[token]').slice(0, 220)));
      page.on('console', message => {
        if (message.type() === 'error' && errors.length < 20) errors.push(message.text()
          .replace(/(?:https?|wss?):\/\/\S+/g, '[url]')
          .replace(/eyJ[\w.-]+/g, '[token]').slice(0, 240));
      });
      page.setDefaultTimeout(25000);
      pages.push(page);
    }
    const [owner, peer] = pages;
    const [ownerMember, peerMember] = config.members;
    const tile = (page, member) => page.getByTestId(`sprint-room-tile-${member.id}`);
    async function audit(page, label) {
      // Sonner mounts feedback at opacity zero before its entry transition.
      // Check settled, painted UI rather than an unpainted animation frame.
      await expect.poll(() => page.locator('.sprint-room-theme[data-sonner-toast]').evaluateAll(nodes =>
        nodes.every(node => node.dataset.removed === 'true' || node.dataset.visible === 'false'
          || (node.dataset.mounted === 'true' && Number(getComputedStyle(node).opacity) >= 0.99)),
      )).toBe(true);
      await page.locator('.sprint-room-theme[data-sonner-toast][data-front="true"]').evaluateAll(nodes =>
        Promise.all(nodes.flatMap(node => node.getAnimations()).map(animation => animation.finished.catch(() => {}))),
      );
      const result = await page.evaluate(() => {
        const parse = value => {
          const n = value.match(/[\d.]+/g).map(Number);
          return [...n.slice(0, 3), n[3] ?? 1];
        };
        const blend = (front, back) => front.slice(0, 3).map((c, i) => c * front[3] + back[i] * (1 - front[3]));
        const background = el => {
          if (!el) return [255, 255, 255];
          const color = parse(getComputedStyle(el).backgroundColor);
          return color[3] === 1 ? color.slice(0, 3) : blend(color, background(el.parentElement));
        };
        const luminance = rgb => rgb.map(c => {
          const v = c / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const visible = el => {
          const r = el.getBoundingClientRect();
          const toast = el.closest('[data-sonner-toast]');
          // Sonner can begin its automatic exit after the settled-state wait.
          // A fading/moving notification is not an at-rest contrast sample.
          const movingToast = toast && (Number(getComputedStyle(toast).opacity) < 0.99
            || toast.getAnimations().some(animation => animation.playState === 'running'));
          return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight
            && getComputedStyle(el).visibility !== 'hidden'
            && !movingToast
            && !el.closest('[data-sonner-toast][data-removed="true"], [data-sonner-toast][data-visible="false"], [data-sonner-toast][data-front="false"][data-expanded="false"]');
        };
        const roots = [...document.querySelectorAll('.sprint-room-theme')];
        const nodes = [...new Set(roots.flatMap(root => [...root.querySelectorAll('*')]))].filter(visible);
        const text = nodes.filter(el => [...el.childNodes].some(n =>
          n.nodeType === Node.TEXT_NODE && n.textContent.trim())).map(el => {
          const s = getComputedStyle(el), bg = background(el);
          const color = parse(s.color);
          for (let p = el; p; p = p.parentElement) color[3] *= Number(getComputedStyle(p).opacity);
          const a = luminance(blend(color, bg)), b = luminance(bg);
          const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
          return { text: el.textContent.trim().slice(0, 70),
            ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), required: large ? 3 : 4.5 };
        });
        const targets = nodes.filter(el => el.matches('button, a') && !el.disabled).map(el => {
          const r = el.getBoundingClientRect();
          return { name: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 40),
            width: r.width, height: r.height };
        });
        const main = document.querySelector('[data-testid="sprint-room-stage"]')
          || document.querySelector('.sprint-room-theme');
        return { text, targets,
          palettes: roots.filter(visible).map(root => getComputedStyle(root).getPropertyValue('--room-bg').trim().toUpperCase()),
          background: main && getComputedStyle(main).backgroundColor,
          overflow: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      writeFileSync(`${config.outputDir}/${label}-audit.json`, JSON.stringify(result, null, 2));
      assert.equal(result.overflow, false, 'room must not overflow horizontally');
      assert.deepEqual(result.text.filter(t => t.ratio + 0.01 < t.required), [], 'room text contrast');
      assert.deepEqual(result.targets.filter(t => t.width < 43.5 || t.height < 43.5), [], '44px room targets');
      assert.ok(new Set(result.palettes).size <= 1, 'portaled room surfaces must retain the host palette');
    }
    async function join(page) {
      stage = 'open authenticated private Room page';
      await page.goto(`${config.origin}/join/${config.roomId}`);
      stage = 'click authenticated join';
      await page.getByTestId('room-join-authed-btn').click();
      stage = 'enter media connection';
      await page.getByTestId('room-join-livekit').waitFor();
      // A rendered connecting screen is not SDK readiness. Observe the real
      // transport before operating capture controls, without replacing them.
      await expect.poll(() => page.evaluate(() =>
        (window.__mediaSmokePCs || []).some(pc => pc.connectionState === 'connected'),
      )).toBe(true);
      stage = 'turn camera on';
      await page.getByTestId('sprint-room-camera-btn').click();
      if (themeAudit) await liveVideo(page, config.members[pages.indexOf(page)]);
    }
    async function liveVideo(page, member) {
      await expect(tile(page, member)).toBeVisible();
      await expect.poll(() => tile(page, member).locator('video').evaluateAll(
        videos => videos.some(video => video.readyState >= 2
          && video.videoWidth > 0 && !video.paused),
      )).toBe(true);
    }
    async function inbound(page, kind) {
      return page.evaluate(async kind => {
        let total = 0;
        for (const pc of window.__mediaSmokePCs) {
          if (pc.connectionState === 'closed') continue;
          for (const report of (await pc.getStats()).values()) {
            if (report.type === 'inbound-rtp' && report.kind === kind) {
              total += kind === 'video' ? (report.framesDecoded || 0) : (report.packetsReceived || 0);
            }
          }
        }
        return total;
      }, kind);
    }
    async function increasing(page, kind) {
      const before = await inbound(page, kind);
      await expect.poll(() => inbound(page, kind)).toBeGreaterThan(before);
    }
    async function exit(page, end) {
      await page.getByTestId('sprint-room-leave-btn').click();
      await page.getByTestId('sprint-room-leave-btn').click();
      if (themeAudit) {
        await expect(page.getByTestId('room-join-leave-confirm')).toBeVisible();
        await audit(page, end ? 'owner-end-dialog' : 'peer-leave-dialog');
      }
      await page.getByTestId(end ? 'room-join-end' : 'room-join-leave').click();
      await expect(page.getByTestId('room-join-livekit')).toHaveCount(0);
    }
    stage = 'both members join the actual private Room';
    await join(owner);
    if (themeAudit) {
      // Exercise the actual authenticated invitation destination. Fulton Grace
      // private invites use this member-only URL, not a public share token.
      assert.equal(new URL(owner.url()).pathname, `/join/${config.roomId}`);
      if (!fultonGrace) {
        await owner.getByTestId('room-invite-compact-btn').click();
        await expect(owner.getByTestId('room-invite-modal')).toBeVisible();
        assert.equal(new URL(await owner.getByTestId('room-invite-link').inputValue()).pathname, `/join/${config.roomId}`);
        await audit(owner, 'invite-1280');
        await owner.getByTestId('room-invite-modal').getByRole('button', { name: 'Close', exact: true }).click();
      }
      await owner.getByTestId('sprint-room-camera-btn').click();
      await expect(tile(owner, ownerMember).locator('video')).toHaveCount(0);
      for (const width of [1280, 390]) {
        await owner.setViewportSize({ width, height: 950 });
        await owner.getByTestId('sprint-room-back-btn').scrollIntoViewIfNeeded();
        await audit(owner, `solo-${width}`);
        await owner.screenshot({ path: `${config.outputDir}/solo-${width}.png` });
        assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      }
      await owner.setViewportSize({ width: 1280, height: 950 });
      await owner.getByTestId('sprint-room-camera-btn').click();
      await liveVideo(owner, ownerMember);
      pass('solo dark room captured at desktop and phone widths; invitation destination verified');
    }
    if (fultonGrace && !themeAudit) {
      await expect(owner.locator('[data-testid^="sprint-room-tile-"]')).toHaveCount(1);
    }
    await join(peer);
    stage = 'decode remote video in both browsers';
    await liveVideo(owner, peerMember);
    await liveVideo(peer, ownerMember);
    await increasing(owner, 'video');
    await increasing(peer, 'video');
    pass('both browsers rendered one another and decoded increasing remote video frames');
    if (fultonGrace) {
      for (const [index, page] of pages.entries()) {
        await expect(page.locator('[data-testid^="sprint-room-tile-"]')).toHaveCount(2);
        await expect(page.getByTestId('room-join-livekit')).toBeVisible();
        assert.equal(await page.getByTestId('room-join-livekit').evaluate(
          node => getComputedStyle(node).getPropertyValue('--accent').trim().toUpperCase(),
        ), '#043B87');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await page.screenshot({
          path: `${config.outputDir}/room-${[1280, 390][index]}.png`, fullPage: true,
        });
      }
      pass('Fulton Grace host switched from one actual participant to two at 1280px and 390px, with blue branding and no overflow');
    }
    if (themeAudit) {
      for (const width of [1280, 390]) {
        await owner.setViewportSize({ width, height: 950 });
        await expect(owner.locator('[data-testid^="sprint-room-tile-"]')).toHaveCount(2);
        await owner.getByTestId('sprint-room-back-btn').scrollIntoViewIfNeeded();
        await audit(owner, `multi-${width}`);
        await owner.screenshot({ path: `${config.outputDir}/multi-${width}.png` });
        assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await owner.getByTestId('sprint-room-settings-btn').click();
        await expect(owner.getByTestId('sprint-room-settings-popover')).toBeVisible();
        await audit(owner, `settings-${width}`);
        await owner.mouse.click(1, 475);
        await expect(owner.getByTestId('sprint-room-settings-popover')).toHaveCount(0);
        await owner.getByTestId('sprint-room-chat-btn').click();
        await expect(owner.getByTestId('sprint-room-rail')).toBeVisible();
        await audit(owner, `chat-${width}`);
        await owner.getByTestId('sprint-room-rail-tab-people').click();
        await audit(owner, `roster-${width}`);
        await owner.getByTestId('sprint-room-rail-close').click();
      }
      await owner.setViewportSize({ width: 1280, height: 950 });
      pass('two actual participants captured in dark room at desktop and phone widths');
    }

    stage = 'microphone changes propagate and audio packets arrive in both directions';
    for (const [sender, receiver, member] of [
      [owner, peer, ownerMember], [peer, owner, peerMember],
    ]) {
      await sender.getByTestId('sprint-room-mic-btn').click();
      await expect(tile(receiver, member).locator('svg.lucide-mic-off')).toHaveCount(0);
      await increasing(receiver, 'audio');
      await sender.getByTestId('sprint-room-mic-btn').click();
      await expect(tile(receiver, member).locator('svg.lucide-mic-off')).toHaveCount(1);
    }
    pass('both microphones unmuted, sent audio packets, and showed remote mute changes');

    stage = 'camera changes propagate in both directions';
    for (const [sender, receiver, member] of [
      [owner, peer, ownerMember], [peer, owner, peerMember],
    ]) {
      await sender.getByTestId('sprint-room-camera-btn').click();
      await expect(tile(receiver, member).locator('video')).toHaveCount(0);
      await sender.getByTestId('sprint-room-camera-btn').click();
      await liveVideo(receiver, member);
      await increasing(receiver, 'video');
    }
    pass('both cameras switched off and back on in the other browser');
    stage = 'one participant leaves without ending the Room';
    await exit(peer, false);
    await expect(tile(owner, peerMember)).toHaveCount(0);
    await expect(tile(owner, ownerMember)).toBeVisible();
    pass('peer left and owner stayed connected');
    stage = 'peer rejoins before owner ends the Room';
    await join(peer);
    await liveVideo(owner, peerMember);
    await liveVideo(peer, ownerMember);
    stage = 'owner ends Room and disconnects both browsers';
    await exit(owner, true);
    await expect(peer.getByTestId('room-join-livekit')).toHaveCount(0);
    for (const page of pages) {
      await expect.poll(() => page.evaluate(() => window.__mediaSmokePCs.every(
        pc => pc.connectionState === 'closed',
      ))).toBe(true);
    }
    assert.deepEqual(forbidden, []);
    pass('owner ended Room and both browsers disconnected');
    pass('no invitation, email, recording, or external websocket action occurred');
  } catch (error) {
    // Do not print error objects: Playwright call logs can include auth data.
    console.error(`FAIL: ${stage}. No credentials or request payloads logged.`);
    console.error(error.name);
    console.error((error.stack || '').split('\n').filter(
      line => line.includes('at ') && line.includes('private-room-media.cjs:'),
    ).join('\n'));
    console.error(JSON.stringify(errors));
    for (const page of pages) {
      console.error(JSON.stringify(await page.evaluate(() => ({
        elements: Array.from(document.querySelectorAll('[data-testid]'))
          .map(node => node.dataset.testid).filter(id => /room|error/.test(id)),
        connections: (window.__mediaSmokePCs || []).map(pc => ({
          connection: pc.connectionState, ice: pc.iceConnectionState,
        })),
        videos: [...document.querySelectorAll('video')].map(video => ({
          ready: video.readyState, width: video.videoWidth, paused: video.paused,
          tracks: video.srcObject?.getTracks().map(track => ({ kind: track.kind, state: track.readyState, muted: track.muted })),
        })),
      })).catch(() => ({}))));
    }
    process.exitCode = 1;
  } finally {
    await Promise.all(browsers.map(browser => browser.close()));
  }
});
