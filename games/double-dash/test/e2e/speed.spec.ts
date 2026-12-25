import { expect, test } from '@playwright/test';
import { openGame, startRace } from './helpers';

test('a driver on the keyboard gets 60 frames a second, and a full race with a rematch', async ({ page }) => {
  const { errors } = await openGame(page, 'laps=1');
  await startRace(page);
  await page.keyboard.down('ArrowUp');
  const { p50, p95 } = await page.evaluate(async () => {
    const times: number[] = [];
    let last = performance.now();
    await new Promise<void>(resolve => { const tick = (now: number) => { times.push(now - last); last = now; if (times.length < 360) requestAnimationFrame(tick); else resolve(); }; requestAnimationFrame(tick); });
    times.sort((a, b) => a - b);
    return { p50: times[180], p95: times[342] };
  });
  console.log(`frame time p50 ${p50.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`);
  expect(p50).toBeLessThan(17.5); expect(p95).toBeLessThan(20);
  expect(await page.evaluate(() => window.tandem.race.player.kart.state.speed)).toBeGreaterThan(5);
  await page.keyboard.down('ArrowRight');
  await expect.poll(() => page.evaluate(() => window.tandem.race.player.lateral), { intervals: [50] }).toBeGreaterThan(1);
  await page.keyboard.up('ArrowRight');
  // The rest of the lap does not need a driver.
  await page.evaluate(() => { window.tandem.race.autopilot = true; });
  await expect(page.locator('.again')).toBeVisible({ timeout: 40_000 });
  await page.click('.again');
  await page.waitForFunction(() => window.tandem.race.phase === 'racing');
  expect(errors).toEqual([]);
});
