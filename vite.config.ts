/// <reference types="vitest/config" />
import { defineConfig } from 'vite'

export default defineConfig({
  // Relative base so the built game runs from any folder (static hosts, itch-style zips, app wrappers).
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
