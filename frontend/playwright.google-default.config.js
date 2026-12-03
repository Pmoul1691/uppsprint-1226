const { defineConfig } = require("@playwright/test");
const base = require("./playwright.auth.config");
module.exports = defineConfig({
  ...base,
  testMatch: "app-entry-routes.spec.js",
  grep: /Google destination default/,
  outputDir: "../generated-artifacts/tasks-default-google/browser-output",
  reporter: [["list"], ["json", { outputFile: "../generated-artifacts/tasks-default-google/browser-results.json" }]],
  use: { ...base.use, baseURL: "http://127.0.0.1:5012" },
  webServer: { command: "node tests/authenticated/google-default-built-server.cjs",
    url: "http://127.0.0.1:5012", reuseExistingServer: false, timeout: 30000 },
});
