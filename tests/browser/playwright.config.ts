import { defineConfig } from "@playwright/test";

/**
 * Real-browser regression tests. They use `page.setContent` fixtures, so no
 * server is needed.
 *
 * Set PW_CHANNEL=chrome to run against an installed Chrome instead of the
 * Playwright-managed Chromium (useful when `npx playwright install` was not run).
 */
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.spec.ts",
  timeout: 15_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: {
    headless: true,
    channel: process.env.PW_CHANNEL || undefined,
    actionTimeout: 5_000,
  },
});
