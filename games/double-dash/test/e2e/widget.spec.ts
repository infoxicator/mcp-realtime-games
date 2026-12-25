import { expect, test } from '@playwright/test';
import { HOST } from '../../playwright.config';
import { call, chat, type Outcome } from './helpers';

test('the app opens in an MCP host, plays, and takes commands', async ({ page }, info) => {
  const problems: string[] = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => {
    // The MCP client first asks for a stream that the server does not offer, and 405 is the right answer to that.
    if (message.type() === 'error' && !message.text().includes('405')) problems.push(message.text());
  });
  await page.goto(HOST);
  await page.waitForFunction(() => 'host' in window);
  const { race, meta, seen } = await page.evaluate(() => {
    const { host } = window as unknown as { host: { result: { structuredContent: { race: string }; content: unknown; _meta: { key: string } }; seen: unknown[] } };
    // The model may read this part, so the key must not be in it.
    return { race: host.result.structuredContent.race, meta: JSON.stringify([host.result.structuredContent, host.result.content]).includes(host.result._meta.key), seen: host.seen };
  });
  expect(meta).toBe(false);
  const app = page.frameLocator('#app');
  await expect(app.locator('.code')).toHaveText(race);
  await expect(app.locator('.seat-status')).toHaveText('Ready for ChatGPT.');
  await expect.poll(() => page.evaluate(() => (window as unknown as { host: { seen: unknown[] } }).host.seen.length)).toBeGreaterThan(0);
  expect(JSON.stringify(seen)).not.toContain('key');
  await app.locator('.go').click();
  const client = await chat();
  const result: Outcome = await call(client, 'check_link', { race });
  expect(result).toMatchObject({ applied: true });
  await expect(app.locator('.spoken')).toContainText(/link ok|go/i);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: info.outputPath('widget.png') });
  await app.locator('.corner').hover({ force: true });
  await app.locator('.full').click({ force: true });
  await expect.poll(() => page.evaluate(() => document.body.dataset.mode)).toBe('fullscreen');
  expect(problems).toEqual([]);
});
