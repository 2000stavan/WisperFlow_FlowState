import { defineConfig } from '@playwright/test';

// End-to-end tests of the full exam flow (TASKS 10.1): `npm run build -w @lekhak/web`, then `npm run e2e`.
// Uses the Chrome installed on the machine (PW_CHANNEL=msedge for Edge), so no browser download is needed.
const port = process.env.E2E_PORT ?? '8799';

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: process.env.PW_CHANNEL ?? 'chrome',
    headless: process.env.PW_HEADED !== '1',
    // The exam page speaks; with no Sarvam key it uses the browser's own voice, which is fine muted.
    launchOptions: { args: ['--mute-audio'] },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node e2e/server.mjs',
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
