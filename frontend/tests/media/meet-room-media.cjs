/* Compiled app + real isolated API/SFU. Synthetic camera/audio/share sources. */
const { chromium } = require('playwright');
const { expect: baseExpect } = require('@playwright/test');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const expect = baseExpect.configure({ timeout: 30000 });
let input = '';
process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', async () => {
  const c = JSON.parse(input);
  for (const url of [c.backend, c.mediaUrl, c.frontend]) assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(c.origin, /^https:\/\/(?:fultongrace\.)?upsprint\.io$/);
  assert.match(c.outputDir, /^generated-artifacts\/meet-room-audits\/(?:upsprint|fultongrace)$/);
  mkdirSync(c.outputDir, { recursive: true });
  const browser = await chromium.launch({ executablePath: c.chromium, headless: true,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const pages = [];
  let idlePage;
  const failedApi = [];
  let recoveryFixture = false;
  let stage = 'initialize';
  const pass = message => console.log(`PASS: ${message}`);
  try {
    for (const m of [...c.members, c.idleMember]) {
      const context = await browser.newContext({ serviceWorkers: 'block',
        permissions: ['camera', 'microphone'], viewport: { width: 1280, height: 900 } });
      await context.addInitScript(({ token }) => {
        localStorage.setItem('ultradia-token', token);
        // Returning-member state keeps the optional PiP primer out of captures.
        localStorage.setItem('ultradia_pip_hint_seen', '1');
        const Native = window.RTCPeerConnection;
        window.__meetPCs = [];
        window.RTCPeerConnection = class extends Native {
          constructor(...args) { super(...args); window.__meetPCs.push(this); }
        };
        // Screen-share source is synthetic, like Chromium's fake camera. The
        // real button/LiveKit publication/remote media transport are untouched.
        navigator.mediaDevices.getDisplayMedia = async () => {
          const canvas = document.createElement('canvas');
          canvas.width = 1280; canvas.height = 720;
          const ctx = canvas.getContext('2d');
          let frame = 0;
          const paint = () => {
            ctx.fillStyle = frame++ % 2 ? '#043B87' : '#032C66';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = 'white'; ctx.font = '48px sans-serif';
            ctx.fillText('Synthetic screen share', 80, 120);
          };
          paint();
          const interval = setInterval(paint, 100);
          const stream = canvas.captureStream(10);
          stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(interval));
          return stream;
        };
      }, m);
      await context.route('**/*', async route => {
        const req = route.request(), u = new URL(req.url());
        if (u.pathname.startsWith('/api/')) {
          if (/invite|recording|send-email|broadcast|magic-link/.test(u.pathname)
              && !['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.abort();
          const response = await context.request.fetch(c.backend + u.pathname + u.search, {
            method: req.method(), data: req.postDataBuffer() || undefined,
            headers: { ...req.headers(), authorization: `Bearer ${m.token}`,
              'x-forwarded-host': new URL(c.origin).host, 'x-forwarded-proto': 'https' },
          });
          if (recoveryFixture && m.id === c.members[0].id && u.pathname === '/api/sprint-days/room-clock') {
            const body = await response.json();
            body.clock.focus_ends_at = new Date(Date.now() - 60000).toISOString();
            body.clock.ends_at = new Date(Date.now() + 14 * 60000).toISOString();
            return route.fulfill({ status: 200, json: body });
          }
          return route.fulfill({ response });
        }
        if (u.origin === c.origin) {
          return route.fulfill({ response: await context.request.fetch(c.frontend + u.pathname + u.search) });
        }
        if (u.origin === c.mediaUrl) return route.continue();
        return route.abort();
      });
      await context.routeWebSocket('**/*', socket => {
        if (new URL(socket.url()).origin.replace(/^ws/, 'http') === c.mediaUrl) socket.connectToServer();
        else socket.close();
      });
      const page = await context.newPage();
      page.on('pageerror', error => console.error(`Browser error: ${error.name}: ${error.message.slice(0, 160)}`));
      page.on('response', response => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/api/') && response.status() >= 400) {
          failedApi.push({ status: response.status(), path: url.pathname });
        }
      });
      if (m.id === c.idleMember.id) idlePage = page;
      else pages.push(page);
    }
    const owner = pages[0];
    const tile = (page, m) => page.getByTestId(`sprint-room-tile-${m.id}`);
    async function join(page, m, inviteUrl = `${c.origin}/join/${c.roomId}`) {
      await page.goto(inviteUrl);
      await page.getByTestId('room-join-authed-btn').click();
      await expect(page.getByTestId('meet-room-chrome')).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.__meetPCs.some(
        pc => pc.connectionState === 'connected'))).toBe(true);
      const camera = page.getByTestId('sprint-room-camera-btn');
      if (page === owner && await page.locator('[data-testid^="sprint-room-tile-"]').count() === 1) {
        if (await camera.getAttribute('aria-pressed') === 'true') await camera.click();
        await expect(page.getByTestId('room-solo-focus')).toBeVisible();
        await expect(page.getByTestId('room-current-commitment-title')).toBeVisible();
        await layoutShots('solo-focus');
        await page.setViewportSize({ width: 1280, height: 900 });
      }
      if (await camera.getAttribute('aria-pressed') !== 'true') await camera.click();
      await expect.poll(() => tile(page, m).locator('video').evaluateAll(
        nodes => nodes.some(v => v.readyState >= 2 && v.videoWidth > 0 && !v.paused))).toBe(true);
    }
    async function inviteFrom(root) {
      await root.getByTestId('room-invite-compact-btn').filter({ visible: true }).click();
      const modal = owner.getByRole('dialog');
      await expect(modal).toBeVisible();
      if (c.fultonGrace) await expect(modal).not.toContainText('no signup required');
      const url = await modal.locator('input').inputValue();
      assert.equal(new URL(url).origin, c.origin);
      await owner.keyboard.press('Escape');
      await expect(modal).toHaveCount(0);
      return url;
    }
    async function cycleWork() {
      for (const width of [1280, 390]) {
        await owner.setViewportSize({ width, height: 900 });
        const current = owner.getByTestId('room-current-commitment-title');
        const initial = await current.textContent();
        const seen = [];
        for (let i = 0; i < 3; i++) {
          const before = await current.textContent();
          await owner.getByTestId('room-current-commitment-next').click();
          await expect(current).not.toHaveText(before);
          seen.push(await current.textContent());
        }
        assert.equal(new Set(seen).size, 3);
        assert.equal(await current.textContent(), initial, 'three tasks must wrap');
        await expect(tile(pages[1], c.members[0])).toContainText(initial.trim());
      }
      await owner.setViewportSize({ width: 1280, height: 900 });
    }
    async function counters(page, kind) {
      return page.evaluate(async kind => {
        let total = 0;
        for (const pc of window.__meetPCs) {
          if (pc.connectionState !== 'connected') continue;
          for (const r of (await pc.getStats()).values()) {
            if (r.type === 'inbound-rtp' && r.kind === kind) {
              total += kind === 'video' ? r.framesDecoded || 0 : r.packetsReceived || 0;
            }
          }
        }
        return total;
      }, kind);
    }
    async function layoutShots(label) {
      for (const width of [1280, 1440, 390]) {
        await owner.setViewportSize({ width, height: 900 });
        await expect.poll(() => owner.evaluate(() =>
          document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        const back = await owner.getByTestId('sprint-room-back-btn').boundingBox();
        assert.ok(back.width >= 44 && back.height >= 44);
        const phase = await owner.locator('.meet-room-phase').boundingBox();
        assert.ok(back.x + back.width <= phase.x + 1, 'Back and timer must not overlap');
        const vertical = await owner.evaluate(() => {
          const root = document.querySelector('[data-testid="meet-room-chrome"]');
          const footer = root.querySelector('.meet-room-footer').getBoundingClientRect();
          const ancestors = [];
          for (let n = root; n && ancestors.length < 8; n = n.parentElement) {
            const r = n.getBoundingClientRect(), s = getComputedStyle(n);
            ancestors.push({ tag: n.tagName, cls: n.className, y: r.y, h: r.height,
              margin: s.marginTop, padding: s.paddingTop, position: s.position,
              transform: s.transform });
          }
          return { top: root.getBoundingClientRect().top, bottom: footer.bottom,
            height: innerHeight, ancestors };
        });
        if (vertical.top > 1 || vertical.bottom > vertical.height + 1) {
          console.log('Room viewport bounds:', JSON.stringify(vertical));
          assert.fail('full-screen header and bottom controls must fit the viewport');
        }
        const audit = await owner.evaluate(() => {
          const root = document.querySelector('[data-testid="meet-room-chrome"]');
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          const color = value => {
            ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1);
            const p = [...ctx.getImageData(0, 0, 1, 1).data];
            return [...p.slice(0, 3), p[3] / 255];
          };
          const blend = (f, b) => f.slice(0, 3).map((n, i) => n * f[3] + b[i] * (1 - f[3]));
          const background = n => {
            if (!n) return [255, 255, 255];
            const c = color(getComputedStyle(n).backgroundColor);
            return c[3] === 1 ? c.slice(0, 3) : blend(c, background(n.parentElement));
          };
          const luminance = rgb => rgb.map(n => {
            n /= 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
          }).reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
          const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + .05)
            / (Math.min(luminance(a), luminance(b)) + .05);
          const visible = n => n.getBoundingClientRect().width > 0
            && n.getBoundingClientRect().height > 0 && !n.closest('[hidden], [aria-hidden="true"]')
            && getComputedStyle(n).visibility !== 'hidden';
          const small = [...root.querySelectorAll('button')].filter(visible).filter(n => {
            const r = n.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5;
          }).map(n => n.dataset.testid || n.getAttribute('aria-label') || 'button');
          const low = [...root.querySelectorAll('*')].filter(visible).filter(n =>
            [...n.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim())
            && !n.closest('button:disabled')).filter(n => {
            const s = getComputedStyle(n), bg = background(n);
            const foreground = blend(color(s.color), bg);
            const large = parseFloat(s.fontSize) >= 24
              || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
            return contrast(foreground, bg) < (large ? 3 : 4.5) - .01;
          }).map(n => n.dataset.testid || n.tagName);
          return { small, low };
        });
        assert.deepEqual(audit.small, [], 'room controls must have 44px targets');
        assert.deepEqual(audit.low, [], 'painted room text must meet AA contrast');
        await owner.screenshot({ path: `${c.outputDir}/${label}-${width}.png` });
      }
      await owner.setViewportSize({ width: 1280, height: 900 });
    }
    stage = 'solo join and large self-view';
    await join(owner, c.members[0]);
    const solo = await tile(owner, c.members[0]).boundingBox();
    assert.ok(solo.width > 700 && solo.height > 350, 'solo tile must fill stage');
    await layoutShots('solo');
    const privateInvite = await inviteFrom(owner.locator('.meet-header-actions'));
    stage = 'second participant and responsive grid';
    await join(pages[1], c.members[1], privateInvite);
    await expect(tile(owner, c.members[1])).toBeVisible();
    await layoutShots('two');
    await cycleWork();
    pass('header invite admitted a second account; Next cycled/wrapped and remote metadata matched at 1280/390');
    stage = 'four-account video grid';
    for (let i = 2; i < pages.length; i++) await join(pages[i], c.members[i]);
    for (const p of pages) for (const m of c.members) await expect(tile(p, m)).toBeVisible();
    for (const m of c.members) {
      await expect.poll(() => tile(owner, m).locator('video').evaluateAll(
        nodes => nodes.some(v => v.readyState >= 2 && v.videoWidth > 0 && !v.paused))).toBe(true);
    }
    await layoutShots('four');
    pass('four real participants rendered at 1280px and 390px without overflow');
    stage = 'real remote video and audio counters';
    for (const p of pages.slice(0, 2)) {
      const before = await counters(p, 'video');
      await expect.poll(() => counters(p, 'video')).toBeGreaterThan(before);
      const mic = p.getByTestId('sprint-room-mic-btn');
      if (await mic.getAttribute('aria-pressed') !== 'true') await mic.click();
    }
    for (const p of pages.slice(0, 2)) {
      const before = await counters(p, 'audio');
      await expect.poll(() => counters(p, 'audio')).toBeGreaterThan(before);
    }
    pass('remote video and audio counters increased using synthetic devices');
    stage = 'exclusive chat and people panels';
    const stageArea = owner.getByTestId('meet-stage');
    const beforePanel = await stageArea.boundingBox();
    await owner.getByTestId('sprint-room-more-btn').click();
    await owner.getByTestId('sprint-room-chat-btn').click();
    await expect(owner.getByTestId('sprint-room-rail')).toBeVisible();
    const afterPanel = await stageArea.boundingBox();
    assert.ok(afterPanel.width < beforePanel.width - 100, 'panel must shrink stage');
    await owner.getByTestId('sprint-room-more-btn').click();
    await owner.getByTestId('sprint-room-people-btn').click();
    await expect(owner.getByTestId('sprint-room-rail')).toHaveCount(1);
    await layoutShots('people-panel');
    await owner.getByTestId('sprint-room-rail-close').click();
    await expect(owner.getByTestId('sprint-room-rail')).toBeHidden();
    await owner.getByTestId('sprint-room-more-btn').click();
    await expect(owner.getByTestId('sprint-room-more-menu')).toBeVisible();
    await owner.keyboard.press('Escape');
    await expect(owner.getByTestId('sprint-room-more-menu')).toHaveCount(0);
    await expect(owner.getByTestId('sprint-room-more-btn')).toBeFocused();
    stage = 'screen share with participant strip';
    await owner.getByTestId('sprint-room-screenshare-btn').click();
    await expect(owner.getByTestId('meet-stage-screen-share')).toBeVisible();
    await expect(pages[1].getByTestId('meet-stage-screen-share')).toBeVisible();
    await layoutShots('screen-share');
    await owner.getByTestId('sprint-room-screenshare-btn').click();
    await expect(owner.getByTestId('meet-stage-screen-share')).toHaveCount(0);
    pass('screen share used the main stage and participant strip');
    stage = 'recovery Next and confirmed Done';
    recoveryFixture = true;
    await join(owner, c.members[0]);
    await expect(owner.getByTestId('room-current-commitment')).toContainText('Up next');
    await cycleWork();
    await owner.getByTestId('room-current-commitment-done').click();
    await expect(owner.getByTestId('room-current-commitment-title')).toContainText('work 2');
    recoveryFixture = false;
    pass('recovery UI cycled at 1280/390 using a simulated deadline; Done saved through the real API');
    stage = 'leave without ending the room';
    const peer = pages[3];
    await peer.getByTestId('sprint-room-leave-btn').click();
    // Existing RoomChrome two-step leave and parent owner/end semantics remain.
    if (!(await peer.getByTestId('room-join-leave-confirm').isVisible())) {
      await peer.getByTestId('sprint-room-leave-btn').click();
    }
    await peer.getByTestId('room-join-leave').click();
    await expect(tile(owner, c.members[3])).toHaveCount(0);
    stage = 'owner ends room and all transports close';
    await owner.getByTestId('sprint-room-leave-btn').click();
    if (!(await owner.getByTestId('room-join-leave-confirm').isVisible())) {
      await owner.getByTestId('sprint-room-leave-btn').click();
    }
    await owner.getByTestId('room-join-end').click();
    for (const p of pages) await expect(p.getByTestId('room-join-livekit')).toHaveCount(0);
    pass('leaving kept other members connected; ending disconnected everyone');
    stage = 'native Today dock with four participants';
    const liveKey = c.fultonGrace ? 'fulton-grace' : 'open-focus';
    let nativeInvite = `${c.origin}/home?room=${liveKey}`;
    for (const [index, p] of pages.entries()) {
      await p.goto(nativeInvite);
      await expect(p.getByTestId('today-room-dock')).toBeVisible();
      const belowWork = await p.evaluate(() => {
        const rect = id => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
        return rect('today-room-dock').top >= Math.max(rect('today-timer-panel').bottom, rect('today-commitments-panel').bottom);
      });
      assert.ok(belowWork, 'joined Room must remain below both primary Today sections');
      if (index === 0) nativeInvite = await inviteFrom(p.getByTestId('today-room-dock'));
    }
    assert.equal(new URL(nativeInvite).searchParams.get('room'), liveKey);
    stage = 'Today choices update roommates while the owner stays docked';
    await pages[1].getByTestId('today-room-expand').filter({ visible: true }).click();
    for (const width of [1280, 390]) {
      await owner.setViewportSize({ width, height: 900 });
      const title = owner.getByTestId('today-working-on').locator('span');
      for (let i = 0; i < 2; i++) {
        const before = await title.textContent();
        await owner.getByTestId('today-whats-next').click();
        await expect(title).not.toHaveText(before);
        await expect(tile(pages[1], c.members[0])).toContainText((await title.textContent()).trim());
      }
    }
    await pages[1].getByTestId('sprint-room-back-btn').click();
    pass('Today choices updated remote participant metadata while docked at 1280/390');
    stage = 'native invite signed-out organization sign-in';
    const signedOut = await browser.newContext({ serviceWorkers: 'block' });
    await signedOut.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== c.origin) return route.abort();
      const headers = { ...req.headers(), 'x-forwarded-host': new URL(c.origin).host, 'x-forwarded-proto': 'https' };
      delete headers.authorization; delete headers.cookie;
      const target = url.pathname.startsWith('/api/') ? c.backend : c.frontend;
      return route.fulfill({ response: await signedOut.request.fetch(target + url.pathname + url.search, {
        method: req.method(), data: req.postDataBuffer() || undefined, headers,
      }) });
    });
    const anonymousPage = await signedOut.newPage();
    for (const width of [1280, 390]) {
      await anonymousPage.setViewportSize({ width, height: 900 });
      await anonymousPage.goto(nativeInvite);
      await expect(anonymousPage.getByTestId('google-login-btn')).toBeVisible();
      assert.equal(new URL(anonymousPage.url()).searchParams.get('redirect'), `/home?room=${liveKey}`);
      assert.ok(await anonymousPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await signedOut.close();
    pass('native invite joined for signed-in members and preserved its Room through the branded signed-out sign-in path');
    stage = 'Your people favorite ordering, live dot and focus-safe Message';
    for (const width of [1280, 390]) {
      await owner.setViewportSize({ width, height: 900 });
      const row = owner.getByTestId('your-people-row');
      const favorite = row.getByTestId(`your-person-${c.members[1].id}`);
      await expect(row.locator('[aria-haspopup="menu"]').first()).toHaveAttribute('data-testid', `your-person-${c.members[1].id}`);
      await expect(favorite).toHaveAttribute('aria-label', /Favorite.*Sprinting now/, { timeout: 45000 });
      assert.ok((await favorite.boundingBox()).width >= 44);
      await favorite.click();
      await owner.getByRole('menuitem', { name: 'Message', exact: true }).click();
      await expect(owner.getByTestId('today-sheet-messages')).toBeVisible();
      await expect(owner.getByTestId('messages-focus-held')).toBeVisible();
      await owner.keyboard.press('Escape');
      await owner.screenshot({ path: `${c.outputDir}/your-people-${width}.png` });
      assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await owner.setViewportSize({ width: 1280, height: 900 });
    const dockPeople = owner.getByTestId('today-room-dock').getByLabel('People in the room');
    await expect(dockPeople.locator(':scope > div')).toHaveCount(4);
    const thumb = await dockPeople.locator(':scope > div').first().boundingBox();
    assert.ok(thumb.width >= 199, 'native desktop dock thumbnails must be about 200px');
    await owner.getByTestId('today-room-strip').scrollIntoViewIfNeeded();
    await owner.screenshot({ path: `${c.outputDir}/today-dock-1280.png` });
    await owner.getByTestId('today-room-expand').filter({ visible: true }).click();
    await expect(owner.getByTestId('meet-room-chrome')).toBeVisible();
    await layoutShots('native-fullscreen');
    await owner.getByTestId('sprint-room-back-btn').click();
    await expect(owner.getByTestId('today-room-dock')).toBeVisible();
    await owner.setViewportSize({ width: 390, height: 900 });
    await expect(owner.getByTestId('today-room-bar')).toBeVisible();
    assert.notEqual(await owner.getByTestId('today-room-bar').evaluate(node => getComputedStyle(node).position), 'fixed');
    await owner.getByTestId('today-room-bar').scrollIntoViewIfNeeded();
    assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await owner.screenshot({ path: `${c.outputDir}/today-dock-390.png` });
    stage = 'native Leave and Undo';
    await owner.getByTestId('today-room-leave').filter({ visible: true }).click();
    await expect(owner.getByTestId('today-room-left')).toBeVisible();
    await owner.getByTestId('today-room-undo').click();
    // The phone dock is now in normal flow below the primary work area.
    // Keep connection readiness independent of its current scroll position.
    await expect(owner.getByTestId('today-room-bar')).toBeVisible();
    await expect.poll(() => owner.evaluate(() => window.__meetPCs.some(
      pc => pc.connectionState === 'connected'))).toBe(true);
    pass('native dock used 200px thumbnails; phone bar, expansion, Leave and Undo worked');
    for (const p of pages) {
      await p.getByTestId('today-room-leave').filter({ visible: true }).click();
      await expect(p.getByTestId('today-room-dock')).toHaveCount(0);
    }
    stage = 'Your people empty state and non-focusing member Message/Sprint actions';
    // Leaving a Room does not end its underlying Sprint. Use a fifth member
    // who has never joined, rather than weakening the focus-safe inbox gate.
    await idlePage.goto(`${c.origin}/home`);
    for (const width of [1280, 390]) {
      await idlePage.setViewportSize({ width, height: 900 });
      await expect(idlePage.getByTestId('your-people-row-empty')).toContainText('People you sprint with show up here');
    }
    assert.equal(await idlePage.evaluate(async id => (await fetch(`/api/member-messages/favorites/${id}`, {
      method: 'POST', headers: { Authorization: `Bearer ${localStorage.getItem('ultradia-token')}` },
    })).status, c.members[1].id), 200);
    await idlePage.reload();
    const friend = idlePage.getByTestId(`your-person-${c.members[1].id}`);
    stage = 'idle Your people Message recipient at 1280/390';
    for (const width of [1280, 390]) {
      await idlePage.setViewportSize({ width, height: 900 });
      await friend.click();
      await idlePage.getByRole('menuitem', { name: 'Message', exact: true }).click();
      await expect(idlePage.getByTestId('today-sheet-messages')).toContainText(c.members[1].name);
      await idlePage.keyboard.press('Escape');
    }
    stage = 'Your people sends a real invitation and opens the native Room';
    await friend.click();
    await idlePage.getByRole('menuitem', { name: 'Sprint with them', exact: true }).click();
    await expect(idlePage.getByTestId('your-people-status')).toContainText('Invite sent');
    await expect(idlePage.getByTestId('today-room-bar')).toBeVisible();
    await idlePage.getByTestId('today-room-leave').filter({ visible: true }).click();
    pass('Your people kept favorites first, showed live focus, targeted Messages and sent a real in-app room invite');
  } catch (error) {
    if (idlePage && !idlePage.isClosed()) await idlePage.screenshot({ path: `${c.outputDir}/last-idle-failure.png` }).catch(() => {});
    console.error(`FAIL: ${stage}. ${error.name}. No request data or credentials logged.`);
    console.error((error.stack || '').split('\n').filter(line =>
      line.includes('at ') && line.includes('meet-room-media.cjs:')).join('\n'));
    console.error(JSON.stringify({ failedApi }));
    for (const p of pages.slice(0, 1)) console.error(JSON.stringify(await p.evaluate(() => ({
      visibleRoomElements: [...document.querySelectorAll('[data-testid]')]
        .filter(n => n.getBoundingClientRect().height > 0
          && /room|error/.test(n.dataset.testid)).map(n => n.dataset.testid),
      connections: (window.__meetPCs || []).map(pc => pc.connectionState),
    })).catch(() => ({}))));
    process.exitCode = 1;
  } finally { await browser.close(); }
});
