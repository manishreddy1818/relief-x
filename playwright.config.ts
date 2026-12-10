import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || (existsSync(edge) ? edge : undefined)
const deployedUrl = process.env.RELIEF_TEST_BASE_URL
const localUrl = 'http://127.0.0.1:5191'

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  workers: 1,
  use: { baseURL: deployedUrl || localUrl, viewport: { width: 1440, height: 1000 }, launchOptions: { executablePath } },
  webServer: deployedUrl ? undefined : {
    command: 'npm run dev -- --port 5191',
    url: localUrl,
    reuseExistingServer: false,
  },
})
