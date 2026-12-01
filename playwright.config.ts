import { defineConfig } from '@playwright/test'

const origin = 'http://127.0.0.1:5173'
const online = process.env.AGENT_REAL_DEEPSEEK_TEST === '1' || process.env.AGENT_MOCK_DEEPSEEK_TEST === '1'
const devScript = online ? 'dev:deepseek' : 'dev'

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
    command: `${process.platform === 'win32' ? 'npm.cmd' : 'npm'} run ${devScript}`,
    url: origin,
    reuseExistingServer: false,
  },
})
