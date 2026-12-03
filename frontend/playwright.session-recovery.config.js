const { defineConfig } = require("@playwright/test");
const base = require("./playwright.auth.config");
module.exports = defineConfig({
  ...base,
  testMatch: "app-entry-routes.spec.js",
  grep: /Session reliability|Stage 2 publish|Sober group link joins|RG workday|RG Group link does not grant access|Room access keeps|Today Room entry/,
  outputDir: "../generated-artifacts/fg-signin/browser-output",
  reporter: [["list"], ["json", { outputFile: "../generated-artifacts/fg-signin/browser-results.json" }]],
  use: { ...base.use, baseURL: "http://127.0.0.1:5013" },
  webServer: { command: "node tests/authenticated/session-recovery-built-server.cjs",
    url: "http://127.0.0.1:5013", reuseExistingServer: false, timeout: 30000 },
});
