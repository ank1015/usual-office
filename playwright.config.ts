import { defineConfig, devices } from '@playwright/test';

// The app as it ships: built, served by `vite preview`, in Chromium. No retries: a test that
// passes only sometimes is a bug to fix, not to hide.
export default defineConfig({
  testDir: 'apps/web/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm --filter @usual-office/web preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env['CI'],
  },
});
