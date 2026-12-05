import { defineConfig } from '@playwright/test'

const port = process.env.PLAYWRIGHT_PORT ? Number(process.env.PLAYWRIGHT_PORT) : 5173
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PLAYWRIGHT_PORT')
const origin = 'http://127.0.0.1:' + port
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const devScript = process.env.AGENT_REAL_DEEPSEEK_TEST === '1' ? 'dev:deepseek' : 'dev'
const command = process.env.PLAYWRIGHT_PREVIEW === '1'
  ? npm + ' exec -- vite preview --host 127.0.0.1 --strictPort --port ' + port
  : npm + ' run ' + devScript + ' -- --port ' + port

export default defineConfig({
  testDir: 'tests/e2e',
  expect: { timeout: 3_000 },
  use: {
    actionTimeout: 5_000,
    baseURL: origin,
    channel: 'chrome',
    viewport: { width: 1060, height: 840 },
  },
  webServer: {
    command,
    url: origin,
    reuseExistingServer: false,
  },
})
