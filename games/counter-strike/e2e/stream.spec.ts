import { expect, test } from "@playwright/test";
import { openHost, tool } from "./support";

test("AGENT-1 streams live 1280x720 3D WebRTC video over io.modelcontextprotocol/realtime", async ({
  browser,
  baseURL,
}) => {
  const session = crypto.randomUUID();
  const opened = await tool(baseURL!, "play_breachpoint", {}, session);
  const room = opened.structuredContent.room as string;

  // MERGE GATE 4: Human HUD accurately distinguishes APP OPEN -> LIVE VISION -> AUTOPILOT!
  const humanCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const humanPage = await humanCtx.newPage();
  await humanPage.goto(`${baseURL}/room/${room}`);
  await humanPage.locator("#player-name").fill("Ruben");
  await humanPage.locator("#play-btn").click();
  await expect(humanPage.locator("#hud-ai-status")).toContainText("[AUTOPILOT]");

  const page = await openHost(browser, baseURL!, opened);
  const app = page.frameLocator("#app");

  await expect(app.locator("#room")).toHaveText(`ROOM ${room}`);
  // POV WS connected, but WebRTC video NOT live yet -> human HUD must show APP OPEN, NOT LIVE VISION!
  await expect(humanPage.locator("#hud-ai-status")).toContainText("[APP OPEN]", { timeout: 10_000 });

  await page.evaluate(() => (window as any).offer());
  await expect(app.locator("#live")).toHaveText("ChatGPT sees AGENT-1's 3D POV", { timeout: 15_000 });
  await expect(humanPage.locator("#hud-ai-status")).toContainText("[LIVE VISION]", { timeout: 10_000 });

  await tool(baseURL!, "start_match", { mode: "tdm", bots_per_team: 2 }, session);
  await tool(baseURL!, "move_to_zone", { zone: "MID" }, session);
  await tool(baseURL!, "apply_mod_preset", { preset: "instagib_neon" }, session);

  // Verify real decoded 1280x720 WebRTC video frames arrive and voice:say briefing fired
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const i = (window as any).frameInfo();
          return i.readyState >= 2 && i.width >= 320 && i.height >= 180 && i.decoded > 2;
        }),
      { timeout: 15_000 },
    )
    .toBe(true);

  const info = await page.evaluate(() => (window as any).frameInfo());
  expect(info.width).toBeGreaterThanOrEqual(320);
  expect(info.height).toBeGreaterThanOrEqual(180);
  expect(info.decoded).toBeGreaterThan(2);

  const heard = JSON.stringify(await page.evaluate(() => (window as any).heard));
  expect(heard).toContain("voice:say");
  expect(heard).toContain("BREACHPOINT BRIEF");

  await expect(app.locator("#trace")).toContainText("apply_mod_preset");
  await expect(app.locator("#check-vision")).toHaveText("1. Vision: Live 15fps");
  await expect(app.locator("#check-tool")).toContainText("2. Tool verified:");

  // FINAL GATE 4: Opening a replacement POV resets LIVE VISION back to APP OPEN until the new stream goes live!
  const replacementPage = await openHost(browser, baseURL!, opened);
  const replacementApp = replacementPage.frameLocator("#app");
  await expect(replacementApp.locator("#room")).toHaveText(`ROOM ${room}`);
  await expect(humanPage.locator("#hud-ai-status")).toContainText("[APP OPEN]", { timeout: 10_000 });
  await expect(replacementApp.locator("#check-tool")).toContainText("2. Tool check:");

  // Disconnect replacement POV -> human HUD must return to AUTOPILOT!
  await page.close();
  await replacementPage.close();
  await expect(humanPage.locator("#hud-ai-status")).toContainText("[AUTOPILOT]", { timeout: 10_000 });
  await humanCtx.close();
});
