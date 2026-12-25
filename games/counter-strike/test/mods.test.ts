import { describe, expect, it } from "vitest";
import { DEFAULT_MODS, activeModChips, mergeMods, parseModCommand } from "../shared/mods";

describe("Live game modification engine", () => {
  it("clamps physics and combat rule patches safely", () => {
    const modded = mergeMods(DEFAULT_MODS, {
      gravity: 0.01,
      moveSpeed: 99,
      damageMultiplier: 10,
      grenadeKey: "q",
      botsPerTeam: 12,
    });
    expect(modded.gravity).toBe(0.15);
    expect(modded.moveSpeed).toBe(2.5);
    expect(modded.damageMultiplier).toBe(5.0);
    expect(modded.grenadeKey).toBe("Q");
    expect(modded.botsPerTeam).toBe(5);
  });

  it("parses natural-language live mod requests from players", () => {
    const nade = parseModCommand("make it so q throws cluster grenades");
    expect(nade?.type).toBe("patch");
    if (nade?.type === "patch") {
      expect(nade.patch.grenadeKey).toBe("Q");
      expect(nade.patch.grenadeType).toBe("cluster");
      expect(nade.patch.grenadesEnabled).toBe(true);
    }

    const grav = parseModCommand("low gravity and night mode with snipers only");
    expect(grav?.type).toBe("patch");
    if (grav?.type === "patch") {
      expect(grav.patch.gravity).toBeLessThan(0.5);
      expect(grav.patch.atmosphere).toBe("night_ops");
      expect(grav.patch.forceWeapon).toBe("sniper");
    }

    const pad = parseModCommand("spawn jump pad on A site");
    expect(pad).toEqual({
      type: "spawn",
      kind: "jump_pad",
      zone: "A_SITE",
      summary: "Spawned jump pad at A SITE",
    });

    expect(parseModCommand("reset")?.type).toBe("reset");
    expect(parseModCommand("moon snipers")?.type).toBe("preset");
  });

  it("produces readable HUD chips for active non-default mods", () => {
    expect(activeModChips(DEFAULT_MODS)).toEqual([]);
    const modded = mergeMods(DEFAULT_MODS, {
      gravity: 0.35,
      atmosphere: "cyber_neon",
      bigHeadMode: true,
      forceWeapon: "sniper",
    });
    const chips = activeModChips(modded);
    expect(chips).toContain("CYBER NEON");
    expect(chips).toContain("GRAV 0.35x");
    expect(chips).toContain("BIG HEADS");
    expect(chips).toContain("SNIPER ONLY");
  });
});
