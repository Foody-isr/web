import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/visual",
  testMatch: "assistant-ordering.spec.ts",
  outputDir: "test-results/assistant",
  workers: 1,
  timeout: 75_000,
  reporter: [["list"], ["json", { outputFile: "test-results/assistant/results.json" }]],
  use: {
    baseURL: "http://localhost:3198", hasTouch: true, viewport: { width: 390, height: 844 }, actionTimeout: 12_000,
    contextOptions: { reducedMotion: "reduce" }, serviceWorkers: "block", screenshot: "only-on-failure",
    launchOptions: { executablePath: process.env.FOODY_ASSISTANT_BROWSER_EXECUTABLE },
  },
  webServer: {
    command: "npx next dev --port 3198",
    port: 3198,
    timeout: 120_000,
    reuseExistingServer: process.env.FOODY_ASSISTANT_REUSE_WEB === "1",
    env: {
      NEXT_PUBLIC_API_BASE_URL: process.env.FOODY_ASSISTANT_TEST_API ?? "http://127.0.0.1:43249",
      NODE_OPTIONS: "--no-experimental-strip-types",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
