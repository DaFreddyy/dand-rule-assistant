import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 15_000,
  use: {
    baseURL: "http://localhost:4173",
    viewport: { width: 1200, height: 800 },
    // Lokal installiertes Chrome nutzen, falls gesetzt (sonst Playwright-Chromium)
    channel: process.env.PW_CHANNEL || undefined,
  },
  webServer: {
    command: "npm run build && npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
