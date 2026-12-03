const { defineConfig } = require('@playwright/test');
const base = require('./playwright.a11y.config');

module.exports = defineConfig({
  ...base,
  grep: new RegExp(`${base.grep.source}|Work first:`),
  outputDir: '../generated-artifacts/timer-first/browser-output',
  reporter: [['list'], ['json', { outputFile: '../generated-artifacts/timer-first/browser-results.json' }]],
});
