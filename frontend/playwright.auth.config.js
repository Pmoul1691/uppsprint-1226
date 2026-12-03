const { defineConfig, devices } = require("@playwright/test");
const realJourney = Boolean(process.env.LOCAL_JOURNEY_ORIGIN);
const frontend = process.env.LOCAL_JOURNEY_FRONTEND || "http://127.0.0.1:5000";

module.exports = defineConfig({
  testDir: "./tests/authenticated",
  testIgnore: ["**/local-journey-proxy.test.cjs"],
  outputDir: "./test-results/authenticated",
  timeout: 45_000,
  expect: {
    timeout: 8_000,
  },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.LOCAL_JOURNEY_ORIGIN || frontend,
    trace: realJourney ? "off" : "retain-on-failure",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH,
    },
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: "npm start",
    url: frontend,
    reuseExistingServer: !realJourney,
    ...(realJourney ? { env: {
      // Build an isolated same-origin shell, never reuse a server compiled
      // with a workspace or production API URL.
      REACT_APP_BACKEND_URL: "", HOST: "127.0.0.1",
      PORT: new URL(frontend).port, WDS_SOCKET_PORT: "0", BROWSER: "none",
    } } : {}),
    timeout: 120_000,
  },
});