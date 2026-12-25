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
    expect(snap.objects.some((o) => o.kind === "ramp")).toBe(true);
    expect(snap.players.find((p) => p.id === h1.id)!.weapon).toBe("rocket_launcher");
    expect(snap.players.find((p) => p.id === h2.id)!.weapon).not.toBe("rocket_launcher");

    // Undo restores BOTH the removed ramp AND Ruben's previous carbine weapon!
    const undoRpg = game.undoLastMod("Ruben");
    expect(undoRpg.ok).toBe(true);
    expect(game.objects.some((o) => o.kind === "ramp")).toBe(false);
    expect(game.snapshot(h1.id).players.find((p) => p.id === h1.id)!.weapon).toBe("carbine");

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

  it("MERGE GATE 1: aiming at the 5.4m A-site wall builds a walkable rooftop ramp that lets the player climb onto the roof", () => {
    const game = new BreachpointGame("ROOF", () => 0.5);
    const h1 = game.joinHuman("h1", "Ruben", "wardens");
    game.startMatch({ mode: "tdm", botsPerTeam: 0 });

    // Stand 10m north of the 5.4m A-site wall (a-site-wall-s: x 14..26, z -3..-1, maxY 5.4) and aim directly at it
    h1.x = 20;
    h1.y = 0;
    h1.z = -13;
    h1.yaw = Math.PI; // looking +Z toward z = -3 wall face
    h1.pitch = 0.22;

    const res = game.applyModText("Ruben", h1.id, "build a ramp here and give me a rocket launcher");
    expect(res.ok).toBe(true);
    const ramp = game.objects.find((o) => o.kind === "ramp")!;
    expect(ramp).toBeTruthy();
    expect(ramp.h).toBeCloseTo(5.4, 1);

    // Walk forward straight up the ramp and stop on top of the 5.4m rooftop (z in -3..-1)!
    let peakY = 0;
    for (let i = 0; i < 60; i++) {
      const onRoof = h1.z >= -2.4 && h1.z <= -1.4 && h1.y >= 5.2;
      game.setInput(h1.id, {
        forward: onRoof ? 0 : 1,
        right: 0,
        yaw: Math.PI,
        pitch: 0,
        jump: false,
        crouch: false,
        fire: false,
        reload: false,
        scoped: false,
        interact: false,
      });
      game.step(0.05);
      if (h1.y > peakY) peakY = h1.y;
      if (onRoof) break;
    }
    expect(peakY).toBeGreaterThanOrEqual(5.2);
    expect(h1.y).toBeGreaterThanOrEqual(5.2);
    expect(h1.z).toBeGreaterThanOrEqual(-3);
    expect(h1.z).toBeLessThanOrEqual(-1);

    // Undo removes ramp AND reverts RPG back to carbine
    game.undoLastMod("Ruben");
    expect(game.objects.some((o) => o.kind === "ramp")).toBe(false);
    expect(h1.weapon).toBe("carbine");
  });

  it("MERGE GATE 3: trajectory-validated smoke orders land accurately on MID and TUNNELS", () => {
    for (const targetZone of ["MID", "TUNNELS"] as const) {
      const game = new BreachpointGame(`SMK${targetZone[0]}`, () => 0.5);
      game.joinHuman("h1", "Ruben", "wardens");
      game.startMatch({ mode: "tdm", botsPerTeam: 0 });
      game.executeAiCommand({ do: "throw_grenade", zone: targetZone, kind: "smoke" });

      let landed: { x: number; z: number } | null = null;
      for (let i = 0; i < 360; i++) {
        game.step(0.05);
        const smoke = game.grenades.find((g) => g.kind === "smoke" && g.detonated);
        if (smoke) {
          landed = { x: smoke.x, z: smoke.z };
          break;
        }
      }
      expect(landed).not.toBeNull();
      const targetPos = targetZone === "MID" ? { x: 0, z: 0 } : { x: -24, z: 14 };
      const err = Math.hypot(landed!.x - targetPos.x, landed!.z - targetPos.z);
      expect(err).toBeLessThan(4.5);
    }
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
    expect(smokeRes.note).toContain("clear throwing angle");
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
