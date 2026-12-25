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

  it("FINAL GATE 1: Voice sequential mod tools & apply_mod_text undo in ONE step, and rooftop ramps scale to 6.2m dividers", () => {
    const game = new BreachpointGame("VUND", () => 0.5);
    const h1 = game.joinHuman("h1", "Ruben", "wardens");
    game.startMatch({ mode: "tdm", botsPerTeam: 0 });

    // Aim at the 6.2m east divider wall (div-e-lower: x 11..13, z -2..14, maxY 6.2)
    h1.x = 2;
    h1.y = 0;
    h1.z = 6;
    h1.yaw = -Math.PI / 2; // looking +X toward x = 11 divider wall
    h1.pitch = 0.25;

    // Sequential Voice tool calls: spawn_object then modify_player
    const sRes = game.executeAiCommand({ do: "spawn_object", spec: { kind: "ramp", atCrosshair: true } });
    expect(sRes.status).toBe("ok");
    const ramp = game.objects.find((o) => o.kind === "ramp")!;
    expect(ramp.h).toBeCloseTo(6.2, 1);

    const mRes = game.executeAiCommand({
      do: "modify_player",
      playerName: "Ruben",
      override: { weapon: "rocket_launcher" },
      summary: "Equipped RPG-7",
    });
    expect(mRes.status).toBe("ok");
    expect(h1.weapon).toBe("rocket_launcher");

    // ONE Voice Undo reverses BOTH the RPG AND the ramp!
    const uRes = game.executeAiCommand({ do: "undo_mod" });
    expect(uRes.status).toBe("ok");
    expect(game.objects.some((o) => o.kind === "ramp")).toBe(false);
    expect(h1.weapon).toBe("carbine");

    // Compound apply_mod_text ("put stairs to the roof and give me a rocket launcher") also hits 6.2m & undoes cleanly
    const cRes = game.executeAiCommand({
      do: "apply_mod_text",
      request: "put stairs to the roof and give me a rocket launcher",
      playerName: "Ruben",
    });
    expect(cRes.status).toBe("ok");
    expect(game.objects.find((o) => o.kind === "stairs")?.h).toBeCloseTo(6.2, 1);
    expect(h1.weapon).toBe("rocket_launcher");
    game.executeAiCommand({ do: "undo_mod" });
    expect(game.objects.length).toBe(0);
    expect(h1.weapon).toBe("carbine");
  });

  it("FINAL GATE 2: smokes stay accurate under 45/55ms jitter, succeed in active 3v3 Tunnels combat, and survive follow_teammate", () => {
    // 1. Mid smoke under alternating 45ms / 55ms tick jitter
    const gMid = new BreachpointGame("JITT", () => 0.5);
    gMid.joinHuman("h1", "Ruben", "wardens");
    gMid.startMatch({ mode: "tdm", botsPerTeam: 0 });
    gMid.executeAiCommand({ do: "throw_grenade", zone: "MID", kind: "smoke" });
    // Immediately follow with follow_teammate ("Smoke Mid and follow me") — must NOT cancel queued smoke!
    gMid.executeAiCommand({ do: "follow_teammate", name: "Ruben" });

    let midLanded: { x: number; z: number } | null = null;
    for (let i = 0; i < 360; i++) {
      gMid.step(i % 2 === 0 ? 0.045 : 0.055);
      const smoke = gMid.grenades.find((g) => g.kind === "smoke" && g.detonated);
      if (smoke) {
        midLanded = { x: smoke.x, z: smoke.z };
        break;
      }
    }
    expect(midLanded).not.toBeNull();
    expect(Math.hypot(midLanded!.x - 0, midLanded!.z - 0)).toBeLessThan(4.5);

    // 2. Tunnels smoke in active 3-bot-per-team combat within 18 seconds
    const gTun = new BreachpointGame("TUNC", () => 0.5);
    gTun.joinHuman("h1", "Ruben", "wardens");
    gTun.startMatch({ mode: "tdm", botsPerTeam: 3, botSkill: "easy" });
    gTun.executeAiCommand({ do: "throw_grenade", zone: "TUNNELS", kind: "smoke" });

    let tunLanded: { x: number; z: number } | null = null;
    for (let i = 0; i < 360; i++) {
      gTun.step(0.05);
      const smoke = gTun.grenades.find((g) => g.kind === "smoke" && g.detonated);
      if (smoke) {
        tunLanded = { x: smoke.x, z: smoke.z };
        break;
      }
    }
    expect(tunLanded).not.toBeNull();
    expect(Math.hypot(tunLanded!.x - -24, tunLanded!.z - 14)).toBeLessThan(4.5);
  });

  it("FINAL GATE 3: separates personal AI sight from squad radar and suppresses unspotted opponent coordinates", () => {
    const game = new BreachpointGame("SIGHT", () => 0.5);
    const h1 = game.joinHuman("h1", "Ruben", "wardens");
    const r1 = game.joinHuman("r1", "Bandit", "raiders");
    const r2 = game.joinHuman("r2", "Ghost", "raiders");
    game.startMatch({ mode: "tdm", botsPerTeam: 0 });

    const ai = game.players.get(AI_PLAYER_ID)!;
    // AGENT-1 is in Tunnels (no LOS to A Site)
    ai.x = -24;
    ai.z = 14;
    ai.yaw = 0;
    // Human ally Ruben is on A Site staring directly at Raider r1
    h1.x = 20;
    h1.z = -14;
    h1.yaw = 0;
    r1.x = 20;
    r1.z = -20;
    // Raider r2 is completely hidden in Raiders Spawn behind walls
    r2.x = 4;
    r2.z = 30;

    game.step(0.05);

    const aiSnap = game.snapshot(AI_PLAYER_ID);
    const r1InAi = aiSnap.players.find((p) => p.id === r1.id)!;
    const r2InAi = aiSnap.players.find((p) => p.id === r2.id)!;

    // r1 is shared by Ruben's squad radar, NOT directly seen by AGENT-1!
    expect(r1InAi.spotted).toBe(true);
    expect(r1InAi.seenDirectly).toBe(false);
    expect(r1InAi.hidden).toBe(false);

    // r2 is unspotted -> exact coordinates MUST be suppressed!
    expect(r2InAi.spotted).toBe(false);
    expect(r2InAi.hidden).toBe(true);
    expect(r2InAi.x).toBe(0);
    expect(r2InAi.y).toBe(-100);
    expect(r2InAi.z).toBe(0);
  });
});
