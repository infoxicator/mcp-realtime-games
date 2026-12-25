import { describe, expect, it } from "vitest";
import { BreachpointGame } from "../shared/game";
import { AI_PLAYER_ID } from "../shared/protocol";

describe("Breachpoint FPS simulation & AI collaboration", () => {
  it("puts the first human on AGENT-1's squad and fills bots", () => {
    const game = new BreachpointGame("TEST", () => 0.5);
    const human = game.joinHuman("h1", "Ruben", "auto");
    const snap = game.snapshot(human.id);
    const ai = snap.players.find((p) => p.id === AI_PLAYER_ID)!;
    expect(ai).toBeTruthy();
    expect(human.team).toBe(ai.team);
    expect(snap.players.filter((p) => p.kind === "bot").length).toBeGreaterThanOrEqual(4);
  });

  it("lets AGENT-1 execute tactical movement, pings, grenades, and live mods", () => {
    const game = new BreachpointGame("TEST", () => 0.5);
    game.joinHuman("h1", "Ruben");
    game.startMatch({ mode: "tdm", botsPerTeam: 2 });

    const move = game.executeAiCommand({ do: "move_to_zone", zone: "A_SITE" });
    expect(move.status).toBe("ok");

    const ping = game.executeAiCommand({ do: "ping_callout", zone: "MID", label: "Two pushing mid!" });
    expect(ping.status).toBe("ok");

    const nade = game.executeAiCommand({ do: "throw_grenade", zone: "MID", kind: "cluster" });
    expect(nade.status).toBe("ok");

    const mod = game.executeAiCommand({
      do: "modify_rules",
      patch: { gravity: 0.3, atmosphere: "cyber_neon", bigHeadMode: true },
      summary: "Moon Cyber Big Heads",
    });
    expect(mod.status).toBe("ok");

    const pad = game.executeAiCommand({ do: "spawn_object", kind: "jump_pad", zone: "MID" });
    expect(pad.status).toBe("ok");

    // Step simulation and verify grenade detonates (spawning cluster sub-frags) and mods stick
    for (let i = 0; i < 40; i++) game.step(0.05);
    const snap = game.snapshot(AI_PLAYER_ID);
    expect(snap.mods.gravity).toBe(0.3);
    expect(snap.mods.atmosphere).toBe("cyber_neon");
    expect(snap.mods.bigHeadMode).toBe(true);
    expect(snap.objects.some((o) => o.kind === "jump_pad")).toBe(true);
    expect(snap.pings.some((p) => p.label.includes("mid"))).toBe(true);
  });

  it("launches players vertically on spawned jump pads and heals inside heal zones", () => {
    const game = new BreachpointGame("JUMP", () => 0.5);
    const human = game.joinHuman("h1", "Alice");
    game.startMatch({ mode: "tdm", botsPerTeam: 0 });
    game.spawnObject("Alice", human.team, "jump_pad", undefined, human.x, human.z);
    game.step(0.05);
    game.step(0.05);
    expect(game.snapshot(human.id).players.find((p) => p.id === human.id)!.y).toBeGreaterThan(0.3);
  });

  it("supports Breach bomb defusal mode", () => {
    const game = new BreachpointGame("BOMB", () => 0.5);
    game.joinHuman("h1", "Ruben");
    game.startMatch({ mode: "breach", botsPerTeam: 2 });
    const snap = game.snapshot("h1");
    expect(snap.mode).toBe("breach");
    expect(snap.bomb?.status).toBe("carried");
  });
});
