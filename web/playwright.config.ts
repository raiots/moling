import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:18173'

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  use: { baseURL, browserName: 'chromium' },
  webServer: {
    command: 'KB_ADDR=127.0.0.1:18173 ./bin/kb',
    cwd: '..',
    env: { KB_DATA_DIR: process.env.KB_E2E_DATA_DIR ?? 'web/test-results/isolated-data' },
    url: baseURL + '/healthz',
    reuseExistingServer: false,
    timeout: 15_000,
  },
})
