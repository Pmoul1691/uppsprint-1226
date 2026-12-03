const { defineConfig } = require('@playwright/test');
const base = require('./playwright.small-fixes.config');
module.exports = defineConfig({
  ...base,
  grep: new RegExp(`${base.grep.source}|Accessibility:`),
  outputDir: '../generated-artifacts/a11y/browser-output',
});
