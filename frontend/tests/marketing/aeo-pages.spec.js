const { test, expect } = require("@playwright/test");
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const pages = [
  {
    path: "/focus-sprint-app-for-real-estate-agents",
    title: "Focus Sprint App for Real Estate Agents | UpSprint.io",
    description: "UpSprint.io is a focus sprint app built for real estate agents. Pick one Commitment, work it for 75 minutes, recover for 15, and let your team see it got done. 7 days free.",
    h1: "The focus sprint app built for real estate agents",
    answer: "UpSprint.io is a focus sprint app for real estate agents.",
    faqs: 6,
  },
  {
    path: "/upsprint-vs-sisu-follow-up-boss",
    title: "UpSprint.io vs Sisu and Follow Up Boss | Tracking the Work vs Doing It",
    description: "Follow Up Boss is a real estate CRM. Sisu tracks team performance. UpSprint.io is where agents do the work, in 75-minute focus sprints their team can see. Here is how they compare.",
    h1: "UpSprint.io vs Sisu and Follow Up Boss",
    answer: "Follow Up Boss is a real estate CRM.",
    faqs: 4,
  },
  {
    path: "/what-is-the-ultradian-method",
    title: "What Is the Ultradian Method? Peter Moulton's 75/15 Focus System | UpSprint.io",
    description: "The Ultradian Method is a focus and execution system created by Peter Moulton: 75 minutes of focus on one Commitment, then 15 minutes of recovery, repeated 1 to 6 times a day.",
    h1: "What is the Ultradian Method?",
    answer: "The Ultradian Method© is a focus and execution system created by Peter Moulton,",
    faqs: 6,
  },
];
let origin;
let publicServer;

test.beforeAll(async () => {
  // The API-only dev workflow intentionally has no production SPA catch-all.
  // Check the actual prerendered public files without creating frontend/build,
  // changing production flags, or exposing any provider credentials.
  const root = path.resolve(__dirname, "../../marketing-build/client");
  await fs.access(path.join(root, "index.html"));
  const contentTypes = {
    ".html": "text/html; charset=utf-8", ".css": "text/css",
    ".js": "application/javascript", ".svg": "image/svg+xml",
    ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
    ".woff2": "font/woff2", ".woff": "font/woff",
  };
  publicServer = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
      let file = path.resolve(root, "." + pathname);
      if (!path.extname(file)) file = path.join(file, "index.html");
      if (!file.startsWith(root + path.sep)) {
        response.writeHead(403).end();
        return;
      }
      const body = await fs.readFile(file);
      response.writeHead(200, { "Content-Type": contentTypes[path.extname(file)] || "application/octet-stream" });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => publicServer.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${publicServer.address().port}`;
});

test.afterAll(async () => {
  if (publicServer) {
    publicServer.closeAllConnections?.();
    await new Promise(resolve => publicServer.close(resolve));
  }
});

test.describe("AEO pages without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  for (const width of [390, 1280]) {
    for (const data of pages) {
      test(`${data.path} has answer-first HTML and matching schema at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(origin + data.path);
        expect(response.status()).toBe(200);
        await expect(page).toHaveTitle(data.title);
        const h1 = page.locator("h1");
        await expect(h1).toHaveCount(1);
        await expect(h1).toHaveText(data.h1);
        const first = (await h1.locator("xpath=following-sibling::*[1]").textContent()).trim();
        expect(first.startsWith(data.answer)).toBe(true);
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://upsprint.io" + data.path);
        await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", data.title);
        await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", data.description);
        await expect(page.locator('meta[property="og:description"]')).toHaveAttribute("content", data.description);
        await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", "https://upsprint.io" + data.path);
        await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /^https:\/\/upsprint.io\//);
        const schemas = (await page.locator('script[type="application/ld+json"]').allTextContents())
          .flatMap(text => { const value = JSON.parse(text); return value["@graph"] || [value]; });
        const faqs = schemas.filter(s => s["@type"] === "FAQPage");
        expect(faqs).toHaveLength(1);
        expect(faqs[0].mainEntity).toHaveLength(data.faqs);
        for (const question of faqs[0].mainEntity) {
          await expect(page.getByText(question.name, { exact: true })).toHaveCount(1);
          await expect(page.getByText(question.acceptedAnswer.text, { exact: true })).toHaveCount(1);
        }
        const crumbs = schemas.filter(s => s["@type"] === "BreadcrumbList");
        expect(crumbs).toHaveLength(1);
        expect(crumbs[0].itemListElement[1].item).toBe("https://upsprint.io" + data.path);
        for (const link of pages) await expect(page.locator(`footer a[href="${link.path}"]`)).toHaveCount(1);
        if (data.path === pages[1].path) {
          await expect(page.locator("thead th")).toHaveCount(4);
          await expect(page.locator("tbody tr")).toHaveCount(6);
          await expect(page.getByText("Choose Follow Up Boss if:", { exact: true })).toHaveCount(1);
        }
        if (data.path === pages[2].path) {
          const article = schemas.find(s => s["@type"] === "Article");
          expect(article.author).toEqual({
            "@type": "Person", name: "Peter Moulton",
            url: "https://ultradianpartners.com/peter-moulton",
            sameAs: ["https://www.linkedin.com/in/petemoulton/", "https://ultradianpartners.com"],
          });
          expect(schemas.find(s => s["@type"] === "DefinedTerm").name).toBe("Ultradian Method©");
          await expect(page.getByRole("link", { name: "Nathaniel Kleitman, Basic Rest-Activity Cycle" })).toHaveAttribute("href", "https://en.wikipedia.org/wiki/Basic_rest%E2%80%93activity_cycle");
        }
        expect(await page.locator("body").innerText()).not.toContain("\u2014");
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await page.screenshot({ path: `/tmp/aeo-${data.path.slice(1)}-${width}.png`, fullPage: true });
      });
    }
  }

  test("existing related links and two-column comparisons remain intact", async ({ page }) => {
    await page.goto(origin + "/for-real-estate-agents");
    for (const data of pages.slice(0, 2)) await expect(page.locator(`section a[href="${data.path}"]`)).toHaveCount(1);
    await page.goto(origin + "/the-90-minute-cycle");
    await expect(page.locator(`section a[href="${pages[2].path}"]`)).toHaveCount(1);
    await page.goto(origin + "/ultradia-vs-focusmate");
    await expect(page.locator("thead th")).toHaveCount(3);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("UpSprint.io vs Focusmate");
  });

  test("sitemap and AI index include all three pages", async ({ request }) => {
    // These crawler endpoints are generated by the backend, not static files.
    for (const path of ["/sitemap.xml", "/llms.txt"]) {
      const response = await request.get("http://127.0.0.1:8000" + path);
      expect(response.status()).toBe(200);
      const body = await response.text();
      for (const data of pages) expect(body).toContain("https://upsprint.io" + data.path);
    }
  });
});

test("new pages keep the existing signup destination", async ({ page }) => {
  for (const data of pages) {
    await page.goto(data.path);
    const button = data.path === pages[1].path
      ? page.getByTestId("comparison-nav-start-free")
      : page.getByRole("button", { name: "Start free", exact: true }).last();
    await button.click();
    await expect(page).toHaveURL(/\/auth\?mode=signup$/);
  }
});
