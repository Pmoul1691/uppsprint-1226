const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { createJourneyProxy, localOrigin } = require("./local-journey-proxy.cjs");

async function listen(server, t) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function setup(t, handler) {
  const upstream = http.createServer(handler);
  const origin = await listen(upstream, t);
  const proxy = await listen(createJourneyProxy({ api: origin, frontend: origin }), t);
  const status = async () => (await fetch(`${proxy}/__journey_proxy__/status`)).json();
  return { proxy, status };
}

async function waitFor(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail("Proxy did not settle");
}

test("upstreams cannot select a remote host or smuggle credentials", () => {
  for (const value of ["https://127.0.0.1", "http://example.com", "http://user:pass@127.0.0.1",
    "http://127.0.0.1/api", "http://127.0.0.1/?remote=1"]) {
    assert.throws(() => localOrigin(value), /loopback/);
  }
});

test("forwards authentication, bodies and real error responses without replay", async t => {
  const seen = [];
  const { proxy, status } = await setup(t, async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization,
      body: Buffer.concat(parts).toString() });
    res.writeHead(401, { "content-type": "application/json" });
    res.end('{"detail":"Invalid session"}');
  });
  const response = await fetch(`${proxy}/api/commitments?one=two`, {
    method: "POST", headers: { Authorization: "Bearer test-only" }, body: '{"title":"Call"}',
  });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("content-security-policy"), "connect-src 'self'");
  assert.deepEqual(await response.json(), { detail: "Invalid session" });
  assert.deepEqual(seen, [{ method: "POST", url: "/api/commitments?one=two",
    auth: "Bearer test-only", body: '{"title":"Call"}' }]);
  assert.deepEqual((await status()).failures, []);
});

for (const method of ["GET", "POST"]) {
  test(`${method} cancellation disconnects the upstream without retry or unhandled callbacks`, async t => {
    let arrived;
    const received = new Promise(resolve => { arrived = resolve; });
    let calls = 0;
    let disconnected = false;
    const { proxy, status } = await setup(t, (req, res) => {
      calls++;
      req.resume();
      res.on("close", () => { disconnected = true; });
      arrived();
      // Deliberately remain in flight until the browser navigates/closes.
    });
    const client = http.request(`${proxy}/api/background`, { method });
    client.on("error", () => {}); // This client deliberately destroys its socket.
    client.end(method === "POST" ? '{"write":"once"}' : undefined);
    await received;
    client.destroy();
    await waitFor(async () => disconnected && (await status()).pending === 0);
    assert.equal(calls, 1);
    const final = await status();
    assert.equal(final.cancelled, 1);
    assert.deepEqual(final.failures, []);
    // A new request must still work after the abandoned one.
    assert.equal((await fetch(`${proxy}/__journey_proxy__/status`)).status, 200);
  });
}

test("an upstream reset with a live client is a recorded failure, never a retry", async t => {
  let calls = 0;
  const { proxy, status } = await setup(t, req => {
    calls++;
    req.socket.destroy();
  });
  assert.equal((await fetch(`${proxy}/api/commitments`, { method: "POST" })).status, 502);
  assert.equal(calls, 1);
  assert.deepEqual((await status()).failures,
    [{ method: "POST", path: "/api/commitments", code: "ECONNRESET" }]);
});

test("an application 500 is preserved and recorded without query strings", async t => {
  const { proxy, status } = await setup(t, (req, res) => {
    res.writeHead(500).end("real failure");
  });
  const response = await fetch(`${proxy}/api/background?token=do-not-log`);
  assert.equal(response.status, 500);
  assert.equal(await response.text(), "real failure");
  assert.deepEqual((await status()).failures,
    [{ method: "GET", path: "/api/background", status: 500 }]);
});

test("cancelling a partially streamed response closes the upstream", async t => {
  let disconnected = false;
  const { proxy, status } = await setup(t, (req, res) => {
    res.on("close", () => { disconnected = true; });
    res.writeHead(200);
    res.write("first chunk");
  });
  const controller = new AbortController();
  const response = await fetch(`${proxy}/api/background`, { signal: controller.signal });
  const reader = response.body.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), "first chunk");
  controller.abort();
  await waitFor(async () => disconnected && (await status()).pending === 0);
  assert.deepEqual((await status()).failures, []);
});

test("the API never falls through to the frontend upstream", async t => {
  const api = await listen(http.createServer((req, res) => res.writeHead(404).end("real API missing")), t);
  const frontend = await listen(http.createServer((req, res) => res.end("frontend shell")), t);
  const proxy = await listen(createJourneyProxy({ api, frontend }), t);
  assert.equal(await (await fetch(`${proxy}/app`)).text(), "frontend shell");
  const missing = await fetch(`${proxy}/api/missing`);
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), "real API missing");
});
