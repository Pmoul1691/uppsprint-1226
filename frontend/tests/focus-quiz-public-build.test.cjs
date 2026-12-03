// The published homepage uses the SSG island, not CRA's authenticated providers.
// Run after build:marketing with PLAYWRIGHT_CHROMIUM_PATH=$(command -v chromium).
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium, expect } = require("@playwright/test");

test("public SSG quiz works with completely disabled browser storage", async () => {
  assert.ok(process.env.PLAYWRIGHT_CHROMIUM_PATH, "Set PLAYWRIGHT_CHROMIUM_PATH to the Nix Chromium wrapper");
  const root = path.resolve(__dirname, "../marketing-build/client");
  await fs.access(path.join(root, "index.html"));
  const types = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://local").pathname);
      const file = path.join(root, pathname.endsWith("/") ? `${pathname}index.html` : pathname);
      if (!file.startsWith(`${root}${path.sep}`)) throw new Error("Invalid path");
      const bytes = await fs.readFile(file);
      response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
      response.end(bytes);
    } catch {
      response.writeHead(404);
      response.end("Not found");
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH });
    const page = await browser.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() { throw new DOMException("Blocked", "SecurityError"); },
      });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await expect(page.getByTestId("focus-quiz-dialog")).toBeVisible();
    await expect(page.getByRole("status")).toContainText("cannot be saved");
    await page.getByTestId("focus-quiz-start").click();
    for (const [id, value] of Object.entries({
      clarity: 75, protectedTime: 75, distractions: 75, recovery: 75,
      wake: "early", sleep: "early", sharpest: "early",
    })) {
      await page.getByTestId(`focus-quiz-option-${id}-${value}`).check();
      await page.getByTestId("focus-quiz-next").click();
    }
    await page.getByTestId("focus-quiz-income-zero").click();
    await page.getByTestId("focus-quiz-next").click();
    await page.getByTestId("focus-quiz-availability-flexible").click();
    await page.getByTestId("focus-quiz-next").click();
    await expect(page.getByTestId("focus-quiz-score")).toContainText("75");
    await expect(page.getByTestId("focus-quiz-chronotype")).toContainText("Morning type");
    await page.getByTestId("focus-quiz-done").click();
    await expect(page.getByTestId("hero-start-free-btn")).toBeVisible();
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});