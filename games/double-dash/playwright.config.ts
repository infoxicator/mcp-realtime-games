import { defineConfig } from '@playwright/test';

export const WORKER = 'http://127.0.0.1:8841';
export const HOST = 'http://127.0.0.1:8843';

export default defineConfig({
  testDir: 'test/e2e', timeout: 60_000, reporter: 'list', fullyParallel: true, workers: 3,
  // The full Chromium uses the graphics card without a window. A software renderer cannot show the real frame rate.
  use: { baseURL: WORKER, channel: 'chromium', viewport: { width: 1280, height: 720 }, trace: 'retain-on-failure' },
  webServer: [
    { command: 'wrangler dev --ip 127.0.0.1 --port 8841 --inspector-port 9341', url: `${WORKER}/health`, timeout: 60_000, env: { WRANGLER_SEND_METRICS: 'false' }, reuseExistingServer: !process.env.CI },
    { command: 'node test/host/server.ts', url: HOST, env: { MCP_ORIGIN: WORKER }, reuseExistingServer: !process.env.CI },
  ],
  projects: [
    { name: 'play', testIgnore: /speed/ },
    // Alone, because other tests would take its frames.
    { name: 'speed', testMatch: /speed/, dependencies: ['play'], workers: 1 },
  ],
});
