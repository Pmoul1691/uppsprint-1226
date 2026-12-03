// Test-only same-origin transport. No Playwright route callbacks, retries,
// credential logging, or synthetic successful API responses.
const http = require("node:http");
const fs = require("node:fs");

function localOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Journey upstreams must be IPv4 loopback HTTP origins");
  }
  return url;
}

function createJourneyProxy({ api, frontend }) {
  const targets = { api: localOrigin(api), frontend: localOrigin(frontend) };
  const failures = [];
  let pending = 0;
  let cancelled = 0;
  const server = http.createServer((req, res) => {
    // Never allow an absolute request target to override a pinned upstream.
    if (!req.url.startsWith("/") || req.url.startsWith("//")) {
      res.writeHead(400).end();
      return;
    }
    const path = req.url.split("?")[0];
    if (path === "/__journey_proxy__/status") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ pending, cancelled, failures }));
      return;
    }
    const isApi = path === "/api" || path.startsWith("/api/");
    const target = isApi ? targets.api : targets.frontend;
    pending++;
    let settled = false;
    let clientCancelled = false;
    const settle = () => {
      if (!settled) { settled = true; pending--; }
    };
    // agent:false avoids stale pooled sockets. A request is sent exactly once,
    // including writes whose caller disconnects after sending the body.
    const upstream = http.request({
      hostname: target.hostname, port: target.port, path: req.url,
      method: req.method, agent: false,
      headers: { ...req.headers, host: target.host, connection: "close" },
    }, response => {
      if (isApi && response.statusCode >= 500) {
        failures.push({ method: req.method, path, status: response.statusCode });
      }
      // Even a hardcoded provider URL in the shell cannot send credentials or
      // writes outside this test origin. Assets may still load normally.
      res.writeHead(response.statusCode, {
        ...response.headers, "content-security-policy": "connect-src 'self'",
      });
      response.pipe(res);
      response.on("error", fail);
    });
    function fail(error) {
      // Only the downstream socket's own lifecycle establishes cancellation.
      // ECONNRESET alone is NOT evidence of a cancelled browser request.
      if (!clientCancelled) {
        failures.push({ method: req.method, path, code: error.code || "UPSTREAM_ERROR" });
        if (!res.headersSent) res.writeHead(502);
        res.end();
      }
      settle();
    }
    function cancel() {
      if (settled || res.writableFinished) return;
      clientCancelled = true;
      cancelled++;
      upstream.destroy();
      settle();
    }
    upstream.on("error", fail);
    req.on("aborted", cancel);
    req.on("error", cancel);
    res.on("close", cancel);
    res.on("finish", settle);
    req.pipe(upstream);
  });
  return server;
}

module.exports = { createJourneyProxy, localOrigin };

if (require.main === module) {
  const server = createJourneyProxy({
    api: process.env.LOCAL_JOURNEY_API,
    frontend: process.env.LOCAL_JOURNEY_FRONTEND,
  });
  server.listen(0, "127.0.0.1", () => {
    fs.writeFileSync(process.argv[2], `http://127.0.0.1:${server.address().port}`);
  });
  process.on("SIGTERM", () => {
    server.close();
    server.closeAllConnections();
  });
}
