import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { expect, type Page } from '@playwright/test';
import type { Hud, TraceLine } from '../../src/game/hud';
import type { Race } from '../../src/game/race';
import type { VideoStatus } from '../../src/net/video';
import { WORKER } from '../../playwright.config';

export interface Debug { race: Race; hud: Hud; trace: TraceLine[]; video: VideoStatus }
declare global { interface Window { tandem: Debug } }

export async function openGame(page: Page, query = '') {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`/?debug=1&${query}`);
  await page.waitForFunction(() => window.tandem);
  await expect(page.locator('.seat-status')).toHaveText('Ready for ChatGPT.');
  const { race, key } = await page.evaluate(() => JSON.parse(sessionStorage.getItem('tandem-turbo-seat')!)) as { race: string; key: string };
  return { race, key, errors };
}
export async function startRace(page: Page) {
  await page.click('.go');
  await page.waitForFunction(() => window.tandem.race.phase === 'racing');
}
export async function chat() {
  const client = new Client({ name: 'test chat', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${WORKER}/mcp`)));
  return client;
}
export interface Outcome { command_id: string; applied: boolean; detail: string; transport_ms: number | null; repeated?: true }
export const call = async (client: Client, name: string, input: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: input })).structuredContent as unknown as Outcome;
