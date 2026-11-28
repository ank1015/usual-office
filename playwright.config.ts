import { defineConfig, devices } from '@playwright/test';

// PREVIEW_PORT lets several checkouts test their own builds at once.
const port = Number(process.env['PREVIEW_PORT'] ?? 4173);

// The app as it ships: built, served by `vite preview`, in Chromium. No retries: a test that
// passes only sometimes is a bug to fix, not to hide.
export default defineConfig({
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  retries: 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    // The app's own browser tests.
    { name: 'app', testDir: 'apps/web/e2e', use: { ...devices['Desktop Chrome'] } },
    // The spec's acceptance tests (spec/README.md).
    {
      name: 'spec',
      testDir: 'spec/acceptance',
      // Only the browser tests: the engine's are .test.ts, run by vitest.
      testMatch: '**/*.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `pnpm --filter @usual-office/web preview --port ${port} --strictPort --bypass-lock`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env['CI'],
  },
});
