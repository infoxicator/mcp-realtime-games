import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { WORKER } from '../../playwright.config';
import { openGame, startRace } from './helpers';

/** Stands in for the browser extension: it opens the source over MCP, and plays the video that comes back. */
test('the race reaches a voice host as live video, with no data about the race', async ({ page, context }, info) => {
  const { race, key } = await openGame(page, 'autopilot=1');
  const host = await context.newPage();
  await host.goto('/health');
  const open = (params: object) => host.evaluate(async ([mcp, params]) => {
    const rpc = async (method: string, params: object) => (await (await fetch(mcp as string, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json());
    const { result } = await rpc('realtime/list', {});
    const peer = new RTCPeerConnection(), channel = peer.createDataChannel('mcp-realtime'), messages: Array<{ kind: string }> = [];
    channel.onmessage = ({ data }) => messages.push(JSON.parse(data));
    peer.addTransceiver('video', { direction: 'recvonly' });
    const video = document.createElement('video');
    video.muted = true;
    peer.ontrack = ({ track }) => { video.srcObject = new MediaStream([track]); void video.play(); };
    document.body.append(video);
    await peer.setLocalDescription();
    await new Promise<void>(resolve => { const check = () => { if (peer.iceGatheringState === 'complete') resolve(); }; peer.onicegatheringstatechange = check; check(); });
    const opened = await rpc('realtime/open', { sourceId: result.sources[0].id, profile: 'webrtc', offer: peer.localDescription!.sdp, params });
    if (opened.error) return { error: opened.error.message as string };
    await peer.setRemoteDescription({ type: 'answer', sdp: opened.result.answer });
    Object.assign(window, { video, messages, peer });
    return { source: result.sources[0] };
  }, [`${WORKER}/mcp`, params] as const);

  expect(await open({ race, key: 'guess' })).toEqual({ error: expect.stringContaining('Invalid race seat') });
  const { source } = await open({ race, key });
  expect(source).toMatchObject({ id: 'kart-view', profiles: ['webrtc'], data: ['app'] });
  await startRace(page);
  await host.waitForFunction(() => (window as unknown as { video: HTMLVideoElement }).video.videoWidth === 960);

  // Both pages are in the background for each other, so ask for frames and not for a time.
  const look = () => host.evaluate(() => {
    const { video } = window as unknown as { video: HTMLVideoElement }, canvas = document.createElement('canvas');
    canvas.width = 960; canvas.height = 540;
    const context = canvas.getContext('2d')!;
    context.drawImage(video, 0, 0);
    const pixels = context.getImageData(0, 0, 960, 540).data, colors = new Set<number>();
    for (let i = 0; i < pixels.length; i += 404) colors.add((pixels[i] >> 4) << 8 | (pixels[i + 1] >> 4) << 4 | pixels[i + 2] >> 4);
    // The cyan of the back seat's controller, at its title.
    const [r, g, b] = context.getImageData(693, 418, 1, 1).data;
    return { colors: colors.size, cyan: g > 150 && b > 180 && r < 120, picture: canvas.toDataURL('image/png') };
  });
  await page.bringToFront();
  await expect.poll(async () => (await look()).colors, { timeout: 15_000 }).toBeGreaterThan(150);
  await page.waitForTimeout(1500);
  const first = await look(); await page.waitForTimeout(1500); const second = await look();
  expect(first.cyan).toBe(true);
  expect(second.picture).not.toBe(first.picture);
  await writeFile(info.outputPath('voice-host.png'), Buffer.from(second.picture.split(',')[1], 'base64'));
  await expect.poll(() => page.evaluate(() => window.tandem.video.fps), { timeout: 10_000 }).toBeGreaterThanOrEqual(12);

  // Nothing but the standing brief and the check-in, which are the same in every race.
  await page.waitForTimeout(10_500);
  const messages = await host.evaluate(() => (window as unknown as { messages: Array<{ kind: string; payload: { type: string; text: string; brief?: boolean } }> }).messages);
  expect(messages.every(({ kind, payload }) => kind === 'app' && payload.type === 'voice:say')).toBe(true);
  expect(messages.filter(({ payload }) => payload.brief)).toHaveLength(1);
  const checks = messages.filter(({ payload }) => !payload.brief);
  expect(checks.length).toBeGreaterThan(0);
  expect(new Set(checks.map(({ payload }) => payload.text)).size).toBe(1);
});
