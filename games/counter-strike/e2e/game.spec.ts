import { expect, test } from "@playwright/test";
import { joinPlayer, tool } from "./support";

test("multiplayer room syncs composable live mods, undo, and never restarts match when a friend joins", async ({
  browser,
  baseURL,
}) => {
  const session = crypto.randomUUID();
  const opened = await tool(baseURL!, "play_breachpoint", {}, session);
  const room = opened.structuredContent.room as string;

  await tool(baseURL!, "start_match", { mode: "tdm", bots_per_team: 2 }, session);

  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  try {
    const p1 = await joinPlayer(ctx1, baseURL!, room, "Ruben");

    // 1. Human opens Live Mod Console (M) and runs a multi-clause composable mod
    await p1.keyboard.press("m");
    await expect(p1.locator("#mod-console")).toBeVisible();
    await p1.locator("#mod-input").fill("build a ramp here and give me a rocket launcher");
    await p1.locator("#mod-form button[type=submit]").click();
    await p1.locator("#close-mod").click();

    await expect(p1.locator("#hud-weapon")).toContainText("RPG-7");

    // 2. Second friend joins mid-match -> MUST NOT restart scores/clock or wipe live mods!
    await p1.waitForTimeout(1200);
    const p2 = await joinPlayer(ctx2, baseURL!, room, "Cristina");
    // Cristina keeps standard carbine while Ruben keeps his personal RPG-7!
    await expect(p1.locator("#hud-weapon")).toContainText("RPG-7");
    await expect(p2.locator("#hud-weapon")).toContainText("M4A1-S");

    // 3. ChatGPT modifies rules live + drops squad ping + undo works!
    await tool(baseURL!, "set_atmosphere", { atmosphere: "cyber_neon" }, session);
    await tool(baseURL!, "spawn_map_object", { kind: "jump_pad", zone: "MID" }, session);
    await tool(baseURL!, "ping_callout", { zone: "A_SITE", label: "Two on A Balcony!" }, session);

    await expect(p1.locator("#mod-chips")).toContainText("CYBER NEON");
    await expect(p2.locator("#mod-chips")).toContainText("CYBER NEON");
    await expect(p1.locator("#radio-feed")).toContainText("Two on A Balcony!");

    await tool(baseURL!, "undo_last_mod", {}, session);
    await expect(p1.locator("#mod-toast")).toContainText("Undid:");
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});
