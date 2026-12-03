// Loopback-only static server for the compiled-app Google destination checks.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve("../generated-artifacts/tasks-default-google/build");
const types = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".woff": "font/woff", ".woff2": "font/woff2", ".json": "application/json" };
http.createServer((req, res) => {
  let file;
  try {
    file = path.resolve(root, "." + decodeURIComponent(new URL(req.url, "http://localhost").pathname));
    if (!file.startsWith(root + path.sep) && file !== root) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) file = path.join(root, "index.html");
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  } catch { res.writeHead(404); res.end(); }
}).listen(5012, "127.0.0.1");
