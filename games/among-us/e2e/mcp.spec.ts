import { expect, test } from "@playwright/test";
import { rpc, tool } from "./support";

const SECRETS = /impostor|crewmate|kill|vent|sabotag/i;

test("ChatGPT finds the tools, the screen and the live source", async ({ baseURL }) => {
  const base = baseURL!;
  const { result: hello } = await rpc(base, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  expect(hello.capabilities.extensions).toHaveProperty(["io.modelcontextprotocol/realtime"]);
  const { result: { tools } } = await rpc(base, "tools/list");
  expect(tools.map(({ name }: { name: string }) => name).sort()).toEqual(["call_meeting", "do_task", "follow", "kill", "play_crewline", "repair",
    "report_body", "sabotage", "send_chat", "set_patrol", "start_match", "stop", "vent_to", "vote", "walk_to"]);
  expect(tools.find(({ name }: { name: string }) => name === "play_crewline")._meta.ui.resourceUri).toBe("ui://crewline/cyan-pov.html");
  const { result: { sources } } = await rpc(base, "realtime/list");
  // Vision only: no text state, and no resource with it
  expect(sources).toEqual([expect.objectContaining({ id: "crewline-cyan-pov", profiles: ["webrtc"], media: [{ kind: "video", direction: "server-to-host" }], data: ["app"] })]);
  expect(sources[0]).not.toHaveProperty("stateResource");
});

test("a conversation keeps its seat, and nobody else gets it", async ({ baseURL }) => {
  const base = baseURL!, talk = crypto.randomUUID();
  const opened = await tool(base, "play_crewline", {}, talk), room = opened.structuredContent.room;
  expect(opened._meta["io.modelcontextprotocol/realtime"]).toEqual({ sourceId: "crewline-cyan-pov", params: { seat: opened._meta.seat } });
  expect((await tool(base, "start_match", {}, talk)).content[0].text).toContain("done");
  expect((await tool(base, "play_crewline", { room_code: room }, talk))._meta.seat).toBe(opened._meta.seat);
  expect((await tool(base, "play_crewline", { room_code: room }, "somebody else")).content[0].text).toContain("already has a ChatGPT");
  expect((await tool(base, "walk_to", { room: "reactor" })).content[0].text).toContain("no seat");
  expect((await tool(base, "walk_to", { room: "reactor", seat: `${room}-aaaaaaaaaaaa` })).content[0].text).toContain("not valid");
  expect((await tool(base, "walk_to", { room: "reactor", seat: opened._meta.seat })).structuredContent).toEqual({ status: "started" });
  const { error } = await rpc(base, "realtime/open", { sourceId: "crewline-cyan-pov", profile: "webrtc", offer: "v=0", params: { seat: `${room}-aaaaaaaaaaaa` } });
  expect(error!.message).toContain("Unknown seat");
});

test("tool results never tell the role, or why an order is not possible", async ({ baseURL }) => {
  const base = baseURL!, talk = crypto.randomUUID();
  await tool(base, "play_crewline", {}, talk);
  await tool(base, "start_match", {}, talk);
  const orders: [string, object][] = [["kill", { targetColor: "red" }], ["sabotage", { system: "o2" }], ["vent_to", { room: "admin" }], ["report_body", {}], ["do_task", {}], ["follow", { color: "blue" }]];
  for (const [name, args] of orders) {
    const result = await tool(base, name, args, talk);
    expect(result.content[0].text, name).not.toMatch(SECRETS);
    expect(Object.keys(result.structuredContent)).toEqual(["status"]);
  }
});
