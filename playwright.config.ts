import { defineConfig, devices } from '@playwright/test'

// E2E_PORT lets several runs share one machine. Locally the tests drive the dev server;
// in CI (or with E2E_PREVIEW=1) they drive the production build, with the dev/ review pages built in.
const port = Number(process.env.E2E_PORT ?? 4173)
const usePreview = Boolean(process.env.CI) || process.env.E2E_PREVIEW === '1'

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  timeout: 60_000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: usePreview
      ? `npm run typecheck && DEV_PAGES=1 npx vite build && npx vite preview --host 127.0.0.1 --port ${port} --strictPort`
      : `npx vite --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
