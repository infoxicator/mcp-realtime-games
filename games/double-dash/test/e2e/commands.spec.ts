import { expect, test } from '@playwright/test';
import { WORKER } from '../../playwright.config';
import { call, chat, openGame, startRace, type Outcome } from './helpers';

test('each tool goes through the Durable Object, lights its button, and comes back with an ACK', async ({ page }) => {
  const { race, errors } = await openGame(page, 'autopilot=1');
  const client = await chat();
  expect((await client.callTool({ name: 'join_race', arguments: { race: race.toLowerCase() } })).structuredContent).toEqual({ race });

  // The quick check for a voice call works before the race starts.
  expect(await call(client, 'check_link', { race })).toMatchObject({ applied: true });
  await expect.poll(() => page.evaluate(() => window.tandem.hud.litButtons.length)).toBe(6);
  expect(await call(client, 'use_boost', { race })).toMatchObject({ applied: false, detail: 'The race has not started.' });

  await startRace(page);
  const cases: Array<[string, Record<string, string>, string, string | null]> = [
    ['fire_item', { direction: 'forward' }, 'fire', 'comet'], ['fire_item', { direction: 'backward' }, 'drop', 'slick'], ['use_boost', {}, 'boost', 'boost'],
    ['drop_defense', {}, 'drop', 'slick'], ['swap_items', {}, 'swap', 'bouncer'], ['slide_attack', { side: 'left' }, 'left', null],
  ];
  for (const [name, input, button, item] of cases) {
    // Watches from the arrival in the page to the first frame that shows it.
    const shown = page.evaluate(([item, button]) => new Promise<number>(resolve => {
      const { race, hud } = window.tandem;
      race.ready = item as never; race.spare = null;
      const off = race.on(event => {
        if (event.type !== 'action') return;
        off();
        const start = performance.now(), look = () => { if (hud.litButtons.includes(button as never)) resolve(performance.now() - start); else requestAnimationFrame(look); };
        requestAnimationFrame(look);
      });
    }), [item, button] as const);
    // Lets the page start to watch.
    await page.evaluate(() => 0);
    const result = await call(client, name, { race, ...input });
    expect(result, name).toMatchObject({ applied: true });
    expect(result.transport_ms, name).not.toBeNull();
    expect(result.transport_ms!, name).toBeLessThan(200);
    expect(await shown, name).toBeLessThan(200);
    await expect.poll(() => page.evaluate(id => window.tandem.trace.find(line => line.id === id)?.rttMs, result.command_id), { message: name }).toBe(result.transport_ms);
  }
  expect(await page.evaluate(() => window.tandem.race.stats.backseat.calls)).toBe(cases.length + 1);
  // From now on the keys of the practice mode do nothing.
  await page.evaluate(() => { window.tandem.race.ready = 'boost'; });
  await page.keyboard.press('4');
  expect(await page.evaluate(() => window.tandem.race.ready)).toBe('boost');
  expect(errors).toEqual([]);
});

test('one command ID never fires twice', async ({ page }) => {
  const { race } = await openGame(page, 'autopilot=1'), client = await chat();
  await startRace(page);
  await page.evaluate(() => { window.tandem.race.ready = 'boost'; window.tandem.race.spare = 'boost'; });
  const [first, second] = await Promise.all([call(client, 'use_boost', { race, command_id: 'same' }), call(client, 'use_boost', { race, command_id: 'same' })]);
  const third = await call(client, 'use_boost', { race, command_id: 'same' });
  expect([first, second, third].map(({ applied }) => applied)).toEqual([true, true, true]);
  expect([first, second, third].filter(({ repeated }) => repeated)).toHaveLength(2);
  expect(await page.evaluate(() => window.tandem.race.stats.backseat.boosts)).toBe(1);
  expect(await call(client, 'swap_items', { race, command_id: 'same' })).toMatchObject({ applied: false, detail: expect.stringContaining('different action') });
});

test('a command that arrives while the page reconnects fires once', async ({ page }) => {
  // Keeps the page's own socket at hand, to cut it like a bad network does.
  await page.addInitScript(() => {
    const Real = WebSocket, sockets: WebSocket[] = [];
    window.WebSocket = class extends Real { constructor(url: string) { super(url); sockets.push(this); } } as typeof WebSocket;
    Object.assign(window, { cut: () => sockets.at(-1)!.close(4000) });
  });
  const { race } = await openGame(page, 'autopilot=1'), client = await chat();
  await startRace(page);
  await page.evaluate(() => { window.tandem.race.ready = 'boost'; window.tandem.race.spare = 'boost'; (window as unknown as { cut: () => void }).cut(); });
  expect(await call(client, 'use_boost', { race, command_id: 'late' })).toMatchObject({ applied: true });
  expect(await call(client, 'use_boost', { race, command_id: 'late' })).toMatchObject({ applied: true, repeated: true });
  expect(await page.evaluate(() => window.tandem.race.stats.backseat.boosts)).toBe(1);
});

test('without a page, a command fails and does not fire later', async ({ page }) => {
  const { race } = await openGame(page), client = await chat();
  await page.goto('about:blank');
  expect(await call(client, 'check_link', { race, command_id: 'gone' })).toMatchObject({ applied: false, detail: expect.stringContaining('not connected') });
  await openGame(page);
  expect(await page.evaluate(() => window.tandem.trace.length)).toBe(0);
  expect(await call(client, 'check_link', { race, command_id: 'gone' })).toMatchObject({ applied: false, repeated: true });
});

test('finds the race of a chat without a code, and keeps strangers out', async ({ page, request }) => {
  const { race } = await openGame(page);
  const post = async (name: string, args: object, session?: string) => {
    const response = await request.post('/mcp', { headers: { Accept: 'application/json, text/event-stream' }, data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args, ...(session ? { _meta: { 'openai/session': session } } : {}) } } });
    return (await response.json() as { result: { isError?: boolean; structuredContent?: Outcome; content: Array<{ text: string }> } }).result;
  };
  await post('join_race', { race }, 'chat-' + race);
  expect((await post('check_link', {}, 'chat-' + race)).structuredContent).toMatchObject({ applied: true });
  expect((await post('join_race', { race: 'AAAAAA' })).isError).toBe(true);
  expect((await post('check_link', { race: 'AAAAAA' })).structuredContent).toMatchObject({ applied: false });

  // Only the page with the driver's key gets the commands.
  const code = await page.evaluate(([origin, race]) => new Promise<number>(resolve => {
    const socket = new WebSocket(`${origin.replace('http', 'ws')}/api/races/${race}/ws`);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'join', key: 'guess' }));
    socket.onclose = event => resolve(event.code);
  }), [WORKER, race]);
  expect(code).toBe(4003);
  expect((await request.post('/api/races', { headers: { Origin: 'https://elsewhere.test' } })).status()).toBe(403);
});

test('answers clients from before and after the 2026 protocol', async ({ request }) => {
  const headers = { Accept: 'application/json, text/event-stream' };
  const old = await request.post('/mcp', { headers, data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'old', version: '1' } } } });
  expect((await old.json()).result.instructions).toContain('READY');
  const client = await chat(), { tools } = await client.listTools();
  expect(tools.map(({ name }) => name).sort()).toEqual(['check_link', 'drop_defense', 'fire_item', 'join_race', 'open_race', 'slide_attack', 'swap_items', 'use_boost']);
});

test('gives the app secure links behind an https tunnel', async ({ request }) => {
  const headers = { Accept: 'application/json, text/event-stream', Host: 'tunnel.test', 'X-Forwarded-Proto': 'https' };
  const answer = await request.post('/mcp', { headers, data: { jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'ui://tandem-turbo/race.html' } } });
  const [{ text, _meta }] = (await answer.json()).result.contents;
  expect(text).toContain('src="https://tunnel.test/assets/'); expect(text).not.toContain('http://');
  expect(_meta.ui.csp.connectDomains).toEqual(['https://tunnel.test', 'wss://tunnel.test']);
});
