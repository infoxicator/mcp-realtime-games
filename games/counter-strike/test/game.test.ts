import { describe, expect, it } from "vitest";
import { BreachpointGame } from "../shared/game";
import { AI_PLAYER_ID } from "../shared/protocol";

describe("Breachpoint v2 simulation, zero-cheat vision, composable mods & AI co-op", () => {
  it("puts all co-op squad friends on AGENT-1's team", () => {
    const game = new BreachpointGame("TEST", () => 0.5);
    const h1 = game.joinHuman("h1", "Ruben", "squad");
    const h2 = game.joinHuman("h2", "Cristina", "squad");
    const ai = game.snapshot(h1.id).players.find((p) => p.id === AI_PLAYER_ID)!;
    expect(h1.team).toBe(ai.team);
    expect(h2.team).toBe(ai.team);
  });

  it("supports crosshair ramps, personal rocket launchers, selective remove, and undo", () => {
    const game = new BreachpointGame("MODS", () => 0.5);
    const h1 = game.joinHuman("h1", "Ruben", "squad");
    const h2 = game.joinHuman("h2", "Cristina", "squad");
    game.startMatch({ mode: "tdm", botsPerTeam: 0 });

    // Multi-clause command: build a ramp at crosshair + give ONLY Ruben a rocket launcher
    const res = game.applyModText("Ruben", h1.id, "build a ramp here and give me a rocket launcher", {
      x: 2,
      y: 0,
      z: -18,
    });
    expect(res.ok).toBe(true);

    const snap = game.snapshot(h1.id);
    expect(snap.objects.some((o) => o.kind === "ramp" && o.x === 2 && o.z === -18)).toBe(true);
    expect(snap.players.find((p) => p.id === h1.id)!.weapon).toBe("rocket_launcher");
    expect(snap.players.find((p) => p.id === h2.id)!.weapon).not.toBe("rocket_launcher");

    // Spawn jump pad + turret, then remove ONLY turrets
    game.applyModText("Ruben", h1.id, "spawn a jump pad in Mid and a turret on A");
    expect(game.objects.some((o) => o.kind === "jump_pad")).toBe(true);
    expect(game.objects.some((o) => o.kind === "turret")).toBe(true);

    game.applyModText("Ruben", h1.id, "remove turrets");
    expect(game.objects.some((o) => o.kind === "turret")).toBe(false);
    expect(game.objects.some((o) => o.kind === "jump_pad")).toBe(true);

    // Undo restores the turret!
    const undo = game.undoLastMod("Ruben");
    expect(undo.ok).toBe(true);
    expect(game.objects.some((o) => o.kind === "turret")).toBe(true);
  });

  it("enforces zero-cheat visibility (wall + smoke occlusion) and team-scoped pings/radio", () => {
    const game = new BreachpointGame("LOS", () => 0.5);
    const warden = game.joinHuman("w1", "Ruben", "wardens");
    const raider = game.joinHuman("r1", "Opponent", "raiders");
    game.startMatch({ mode: "tdm", botsPerTeam: 0 });

    // Place enemy behind solid sandstone wall (A_SITE vs WARDENS_SPAWN) -> NOT spotted!
    warden.x = -2;
    warden.z = -28;
    warden.yaw = Math.PI;
    raider.x = 24;
    raider.z = 12;
    game.step(0.05);
    expect(game.snapshot(warden.id).players.find((p) => p.id === raider.id)!.spotted).toBe(false);

    // Move enemy into open Mid sightline -> spotted!
    raider.x = -2;
    raider.z = -16;
    game.step(0.05);
    expect(game.snapshot(warden.id).players.find((p) => p.id === raider.id)!.spotted).toBe(true);

    // Drop active volumetric smoke between them -> occluded again!
    game.grenades.push({
      id: "smoke-test",
      kind: "smoke",
      ownerId: warden.id,
      team: "wardens",
      x: -2,
      y: 0.2,
      z: -22,
      vx: 0,
      vy: 0,
      vz: 0,
      fuseLeft: 0,
      detonated: true,
      smokeLeft: 8,
    });
    for (let i = 0; i < 10; i++) game.step(0.05);
    expect(game.snapshot(warden.id).players.find((p) => p.id === raider.id)!.spotted).toBe(false);

    // Team-scoped pings & radio stay hidden from opponents
    game.executeAiCommand({ do: "ping_callout", zone: "A_SITE", label: "Secret squad push" });
    expect(game.snapshot(warden.id).pings.length).toBe(1);
    expect(game.snapshot(raider.id).pings.length).toBe(0);
    expect(game.snapshot(raider.id).radio.some((r) => r.text.includes("Secret squad push"))).toBe(false);
  });

  it("prevents free magazine refills on weapon re-select and runs auto-range grenade throws", () => {
    const game = new BreachpointGame("AMMO", () => 0.5);
    const h1 = game.joinHuman("h1", "Ruben", "wardens");
    game.startMatch({ mode: "tdm", botsPerTeam: 0 });
    game.selectWeapon(h1.id, "carbine");
    game.setInput(h1.id, {
      forward: 0,
      right: 0,
      yaw: Math.PI,
      pitch: 0,
      jump: false,
      crouch: false,
      fire: true,
      firePressed: true,
      reload: false,
      scoped: false,
      interact: false,
    });
    game.step(0.05);
    const ammoAfterShot = game.snapshot(h1.id).players.find((p) => p.id === h1.id)!.ammo;
    expect(ammoAfterShot).toBe(29);
    game.selectWeapon(h1.id, "rifle");
    game.selectWeapon(h1.id, "carbine");
    expect(game.snapshot(h1.id).players.find((p) => p.id === h1.id)!.ammo).toBe(29);

    // Ordering AGENT-1 to smoke A_SITE from spawn queues auto-range move instead of throwing short
    const smokeRes = game.executeAiCommand({ do: "throw_grenade", zone: "A_SITE", kind: "smoke" });
    expect(smokeRes.status).toBe("ok");
    expect(smokeRes.note).toContain("moving closer");
  });

  it("keeps follow_teammate anchored when the human stands still and avoids empty-team Breach wins", () => {
    const game = new BreachpointGame("BREACH", () => 0.5);
    game.joinHuman("h1", "Ruben", "wardens");
    game.startMatch({ mode: "breach", botsPerTeam: 0 });
    game.executeAiCommand({ do: "follow_teammate", name: "Ruben" });

    for (let i = 0; i < 60; i++) game.step(0.05);
    const snap = game.snapshot("h1");
    // Must NOT auto-award rounds when Raiders have 0 players!
    expect(snap.scores.wardens).toBe(0);
    expect(snap.phase).toBe("playing");
    const human = snap.players.find((p) => p.id === "h1")!;
    const ai = snap.players.find((p) => p.id === AI_PLAYER_ID)!;
    expect(Math.hypot(ai.x - human.x, ai.z - human.z)).toBeLessThan(6.0);
  });
});
