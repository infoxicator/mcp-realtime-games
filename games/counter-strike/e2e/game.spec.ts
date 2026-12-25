import { expect, test } from "@playwright/test";
import { joinPlayer, tool } from "./support";

test("multiplayer room syncs live mid-match modifications from both human players and ChatGPT MCP tools", async ({
  browser,
  baseURL,
}) => {
  const session = crypto.randomUUID();
  const opened = await tool(baseURL!, "play_breachpoint", {}, session);
  const room = opened.structuredContent.room as string;

  const ctx1 = await browser.newContext();
  const ctx2 = await browser.newContext();
  try {
    const p1 = await joinPlayer(ctx1, baseURL!, room, "Ruben");
    const p2 = await joinPlayer(ctx2, baseURL!, room, "Cristina");

    // 1. Human opens Live Mod Console (M) and modifies the game mid-match: "make it so g throws cluster grenades"
    await p1.keyboard.press("m");
    await expect(p1.locator("#mod-console")).toBeVisible();
    await p1.locator("#mod-input").fill("make it so g throws cluster grenades and low gravity");
    await p1.locator("#mod-form button[type=submit]").click();
    await p1.locator("#close-mod").click();

    // Both players see the live mod chips immediately without reload!
    await expect(p1.locator("#mod-chips")).toContainText("GRAV 0.32x");
    await expect(p2.locator("#mod-chips")).toContainText("GRAV 0.32x");
    await expect(p2.locator("#hud-nade-type")).toHaveText("CLUSTER");

    // 2. ChatGPT modifies the game live via MCP tools (Night Ops + Jump Pad + Tactical Ping)
    await tool(baseURL!, "set_atmosphere", { atmosphere: "cyber_neon" }, session);
    await tool(baseURL!, "spawn_map_object", { kind: "jump_pad", zone: "MID" }, session);
    await tool(baseURL!, "ping_callout", { zone: "A_SITE", label: "Two pushing A!" }, session);

    await expect(p1.locator("#mod-chips")).toContainText("CYBER NEON");
    await expect(p2.locator("#mod-chips")).toContainText("CYBER NEON");
    await expect(p1.locator("#radio-feed")).toContainText("Two pushing A!");
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});
