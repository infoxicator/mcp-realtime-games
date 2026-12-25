import { expect, test } from "@playwright/test";
import { mcpCall, tool } from "./support";

test("MCP server advertises Breachpoint tools and io.modelcontextprotocol/realtime source", async ({ baseURL }) => {
  const listed = await mcpCall(baseURL!, "tools/list");
  const names = listed.tools.map((t: any) => t.name);
  expect(names).toContain("play_breachpoint");
  expect(names).toContain("move_to_zone");
  expect(names).toContain("follow_teammate");
  expect(names).toContain("throw_grenade");
  expect(names).toContain("modify_game_rules");
  expect(names).toContain("spawn_map_object");
  expect(names).toContain("set_atmosphere");
  expect(names).toContain("apply_mod_preset");

  const sources = await mcpCall(baseURL!, "realtime/list");
  expect(sources.sources).toHaveLength(1);
  expect(sources.sources[0].id).toBe("breachpoint-ai-pov");
  expect(sources.sources[0].profiles).toContain("webrtc");

  const session = crypto.randomUUID();
  const opened = await tool(baseURL!, "play_breachpoint", {}, session);
  expect(opened.structuredContent.room).toMatch(/^[A-Z]{4}$/);
  expect(opened._meta["io.modelcontextprotocol/realtime"].sourceId).toBe("breachpoint-ai-pov");

  const started = await tool(baseURL!, "start_match", { mode: "tdm", bots_per_team: 2 }, session);
  expect(started.structuredContent.status).toBe("ok");

  const modded = await tool(
    baseURL!,
    "modify_game_rules",
    { gravity: 0.32, grenade_type: "cluster", grenade_key: "G", summary: "Moon Cluster Grenades" },
    session,
  );
  expect(modded.structuredContent.status).toBe("ok");

  const spawned = await tool(baseURL!, "spawn_map_object", { kind: "jump_pad", zone: "MID" }, session);
  expect(spawned.structuredContent.status).toBe("ok");
});
