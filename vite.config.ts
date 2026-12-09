/// <reference types="vitest/config" />
import { readdirSync } from 'node:fs'
import { defineConfig } from 'vite'

// Review pages for development (art gallery, sound board, ...) live in dev/. The dev server serves them
// as they are; a build includes them only with DEV_PAGES=1 (the e2e run), never in a release build.
const input: Record<string, string> = { main: 'index.html' }
if (process.env.DEV_PAGES === '1') {
  for (const file of readdirSync('dev')) {
    if (file.endsWith('.html')) input[`dev-${file.slice(0, -5)}`] = `dev/${file}`
  }
}

export default defineConfig({
  // Relative base so the built game runs from any folder (static hosts, itch-style zips, app wrappers).
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
    rolldownOptions: { input },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
