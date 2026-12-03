const { defineConfig } = require('@playwright/test');
const base = require('./playwright.session-recovery.config');
module.exports = defineConfig({
  ...base,
  testMatch: ['app-entry-routes.spec.js', 'fulton-grace-homepage.spec.js'],
  grep: new RegExp(`${base.grep.source}|restored signed-out Fulton Grace`),
  outputDir: '../generated-artifacts/small-fixes/browser-output',
  reporter: [['list']],
});
