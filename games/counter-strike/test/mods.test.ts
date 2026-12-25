import { describe, expect, it } from "vitest";
import { DEFAULT_MODS, activeModChips, mergeMods, parseModCommands } from "../shared/mods";

describe("Composable live modification engine", () => {
  it("clamps physics, playerScale, and combat rule patches safely", () => {
    const modded = mergeMods(DEFAULT_MODS, {
      gravity: 0.01,
      moveSpeed: 99,
      playerScale: 0.1,
      damageMultiplier: 10,
      grenadeKey: "q",
      botsPerTeam: 12,
    });
    expect(modded.gravity).toBe(0.15);
    expect(modded.moveSpeed).toBe(2.5);
    expect(modded.playerScale).toBe(0.35);
    expect(modded.damageMultiplier).toBe(5.0);
    expect(modded.grenadeKey).toBe("Q");
    expect(modded.botsPerTeam).toBe(5);
  });

  it("handles every creative player request from the product review", () => {
    // 1. Add a trampoline
    const tramp = parseModCommands("add a trampoline");
    expect(tramp[0]?.type).toBe("spawn");
    if (tramp[0]?.type === "spawn") expect(tramp[0].spec.kind).toBe("jump_pad");

    // 2. Make everyone tiny
    const tiny = parseModCommands("make everyone tiny");
    expect(tiny[0]?.type).toBe("patch");
    if (tiny[0]?.type === "patch") expect(tiny[0].patch.playerScale).toBeLessThan(0.6);

    // 3. Give me a laser sword (personal weapon, NOT tracer change!)
    const sword = parseModCommands("give me a laser sword");
    expect(sword).toHaveLength(1);
    expect(sword[0]?.type).toBe("player_override");
    if (sword[0]?.type === "player_override") expect(sword[0].override.weapon).toBe("laser_blade");

    // 4. Give me a rocket launcher
    const rpg = parseModCommands("give me a rocket launcher");
    expect(rpg[0]?.type).toBe("player_override");
    if (rpg[0]?.type === "player_override") expect(rpg[0].override.weapon).toBe("rocket_launcher");

    // 5. Put stairs to the roof
    const stairs = parseModCommands("put stairs to the roof");
    expect(stairs[0]?.type).toBe("spawn");
    if (stairs[0]?.type === "spawn") {
      expect(stairs[0].spec.kind).toBe("stairs");
      expect(stairs[0].spec.preferRoof).toBe(true);
      expect(stairs[0].spec.h).toBeUndefined();
    }

    // 6. Bind Q to grenade
    const bindQ = parseModCommands("bind q to grenade");
    expect(bindQ[0]?.type).toBe("patch");
    if (bindQ[0]?.type === "patch") expect(bindQ[0].patch.grenadeKey).toBe("Q");

    // 7. Make G throw cluster grenades with a 2-second cooldown
    const cd = parseModCommands("make g throw cluster grenades with a 2-second cooldown");
    expect(cd[0]?.type).toBe("patch");
    if (cd[0]?.type === "patch") {
      expect(cd[0].patch.grenadeKey).toBe("G");
      expect(cd[0].patch.grenadeType).toBe("cluster");
      expect(cd[0].patch.grenadeCooldown).toBe(2);
    }

    // 8. Multi-clause: spawn a jump pad in Mid and a turret on A
    const multi = parseModCommands("spawn a jump pad in Mid and a turret on A");
    expect(multi).toHaveLength(2);
    expect(multi[0]?.type === "spawn" && multi[0].spec).toMatchObject({ kind: "jump_pad", zone: "MID" });
    expect(multi[1]?.type === "spawn" && multi[1].spec).toMatchObject({ kind: "turret", zone: "A_SITE" });

    // 9. Selective removal: remove turrets
    const rem = parseModCommands("remove turrets");
    expect(rem[0]).toMatchObject({ type: "clear_objects", kind: "turret" });

    // 10. Undo
    expect(parseModCommands("undo")[0]?.type).toBe("undo");
  });

  it("produces readable HUD chips for active non-default mods", () => {
    expect(activeModChips(DEFAULT_MODS)).toEqual([]);
    const modded = mergeMods(DEFAULT_MODS, {
      gravity: 0.35,
      playerScale: 0.48,
      atmosphere: "cyber_neon",
      bigHeadMode: true,
      forceWeapon: "rocket_launcher",
    });
    const chips = activeModChips(modded);
    expect(chips).toContain("CYBER NEON");
    expect(chips).toContain("GRAV 0.35x");
    expect(chips).toContain("SCALE 0.48x");
    expect(chips).toContain("BIG HEADS");
    expect(chips).toContain("ROCKET LAUNCHER ONLY");
  });
});
