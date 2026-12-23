import { defineConfig } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 8937);
export default defineConfig({
  testDir: "e2e", timeout: 60_000, reporter: "list", workers: 4, fullyParallel: true, forbidOnly: Boolean(process.env.CI),
  use: { baseURL: `http://127.0.0.1:${port}`, channel: "chromium", viewport: { width: 1280, height: 800 }, trace: "retain-on-failure" },
  webServer: {
    command: `wrangler dev --ip 127.0.0.1 --port ${port} --inspector-port ${port + 1000} --env-file /dev/null --persist-to .wrangler/e2e-${port}`,
    url: `http://127.0.0.1:${port}/health`, timeout: 30_000, env: { WRANGLER_SEND_METRICS: "false" },
  },
});
