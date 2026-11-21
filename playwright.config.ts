import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CALENDAR_TOKEN } from './e2e/support/constants';

// Browser tests run the production build against recorded API responses
// (EVENT_SOURCES_MODE=fixtures) and a fresh JSON store, so they need no keys or network.
const port = 3211;
const baseURL = `http://127.0.0.1:${port}`;
const dataDir = process.env.E2E_DATA_DIR ?? mkdtempSync(join(tmpdir(), 'city-calendar-e2e-'));
process.env.E2E_DATA_DIR = dataDir;

export default defineConfig({
  testDir: 'e2e',
  // Specs share one store, so they run in order.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  globalTimeout: 10 * 60_000,
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, locale: 'en-US', timezoneId: 'America/Chicago', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Call Next's binary directly: on Linux, Playwright cannot stop a server started through
    // pnpm, so the run hangs after the last test until the CI job times out.
    command: `node node_modules/next/dist/bin/next start -p ${port} -H 127.0.0.1`,
    url: baseURL,
    reuseExistingServer: false,
    env: {
      EVENT_SOURCES_MODE: 'fixtures',
      DATA_DIR: dataDir,
      CALENDAR_TOKEN,
      CRON_SECRET: 'e2e-cron-secret',
      APP_PASSWORD: '',
      SUPABASE_URL: '',
      SUPABASE_SECRET_KEY: '',
    },
  },
});
