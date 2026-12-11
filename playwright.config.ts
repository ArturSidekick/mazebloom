import { defineConfig, devices } from '@playwright/test'

// E2E_PORT lets several runs share one machine. Locally the tests drive the dev server;
// in CI (or with E2E_PREVIEW=1) they drive the production build, with the dev/ review pages built in.
// Vite allows one dev server per project folder unless told otherwise, so the test server passes
// --bypass-lock and can run next to a `npm run dev` that is already up.
// A local run reuses a dev server already up on its port. A production run never reuses a server: it
// builds and serves the build itself, and stops at once if something else holds the port (a dev server,
// or `npm run preview` of an older build, which takes 4173 too), so it can never measure a stale game.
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
      : `npx vite --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: !usePreview,
    timeout: 120_000,
  },
})
