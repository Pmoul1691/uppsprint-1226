const { defineConfig } = require("@playwright/test");
const base = require("./playwright.session-recovery.config");

module.exports = defineConfig({
  ...base,
  testMatch: "sprint-finish.spec.js",
  grep: /two tabs|real tabs|another tab/,
  outputDir: "../generated-artifacts/meet-room-timer/browser-output",
  reporter: [["list"]],
});
