import {
  ATMOSPHERES,
  BOT_SKILLS,
  GRENADES,
  TRACER_STYLES,
  WEAPONS,
  type AtmosphereId,
  type GameMods,
  type MapObjectKind,
  type PlayerModOverride,
  type SpawnObjectSpec,
  type WeaponId,
  type ZoneId,
} from "./protocol";

export const DEFAULT_MODS: GameMods = {
  gravity: 1.0,
  moveSpeed: 1.0,
  jumpPower: 1.0,
  playerScale: 1.0,
  bunnyHop: false,
  damageMultiplier: 1.0,
  fireRateMultiplier: 1.0,
  infiniteAmmo: false,
  noRecoil: false,
  headshotsOnly: false,
  vampiricHealing: false,
  bigHeadMode: false,
  grenadesEnabled: true,
  grenadeKey: "G",
  grenadeType: "frag",
  grenadeCooldown: 6,
  forceWeapon: null,
  bulletTracers: "classic",
  atmosphere: "sunfall",
  botsPerTeam: 3,
  botSkill: "medium",
};

export interface ModPreset {
  id: string;
  label: string;
  description: string;
  mods: Partial<GameMods>;
}

export const MOD_PRESETS: Record<string, ModPreset> = {
  classic: {
    id: "classic",
    label: "Classic Sunfall",
    description: "Standard Counter-Strike rules under golden Mediterranean sun.",
    mods: { ...DEFAULT_MODS },
  },
  moon_snipers: {
    id: "moon_snipers",
    label: "Moon Snipers",
    description: "0.32x gravity, super jump, AWP snipers only, neon laser tracers.",
    mods: {
      gravity: 0.32,
      jumpPower: 1.75,
      bunnyHop: true,
      forceWeapon: "sniper",
      infiniteAmmo: true,
      bulletTracers: "neon_laser",
      atmosphere: "sunset",
    },
  },
  instagib_neon: {
    id: "instagib_neon",
    label: "Cyber Instagib",
    description: "Neon night grid, 4x one-shot damage, fast movement, plasma tracers.",
    mods: {
      damageMultiplier: 4.0,
      moveSpeed: 1.45,
      noRecoil: true,
      infiniteAmmo: true,
      bulletTracers: "plasma",
      atmosphere: "cyber_neon",
    },
  },
  grenade_chaos: {
    id: "grenade_chaos",
    label: "Grenade Chaos",
    description: "Cluster grenades every 1.5s, low gravity, big-head mode.",
    mods: {
      grenadesEnabled: true,
      grenadeType: "cluster",
      grenadeCooldown: 1.5,
      gravity: 0.65,
      bigHeadMode: true,
      bulletTracers: "rainbow",
    },
  },
  rocket_arena: {
    id: "rocket_arena",
    label: "Rocket Arena",
    description: "RPG-7 rocket launchers only, 0.5x gravity, bunny-hop rocket jumping!",
    mods: {
      forceWeapon: "rocket_launcher",
      gravity: 0.5,
      jumpPower: 1.4,
      bunnyHop: true,
      infiniteAmmo: true,
      atmosphere: "sunset",
    },
  },
  juggernaut_night: {
    id: "juggernaut_night",
    label: "Night Ops Spec-Ops",
    description: "Moonlit night compound, vampiric healing, flashbangs & laser tracers.",
    mods: {
      atmosphere: "night_ops",
      vampiricHealing: true,
      grenadeType: "flash",
      bulletTracers: "neon_laser",
      damageMultiplier: 1.25,
    },
  },
  speed_shotguns: {
    id: "speed_shotguns",
    label: "Hyper Shotguns",
    description: "1.7x speed, bunny hop, Nova shotguns + impulse grenades in a sandstorm.",
    mods: {
      moveSpeed: 1.7,
      bunnyHop: true,
      forceWeapon: "shotgun",
      fireRateMultiplier: 1.6,
      grenadeType: "impulse",
      grenadeCooldown: 2.5,
      atmosphere: "sandstorm",
    },
  },
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function mergeMods(current: GameMods, patch: Partial<GameMods>): GameMods {
  const next: GameMods = { ...current };
  if (typeof patch.gravity === "number" && Number.isFinite(patch.gravity))
    next.gravity = clamp(Number(patch.gravity.toFixed(2)), 0.15, 2.5);
  if (typeof patch.moveSpeed === "number" && Number.isFinite(patch.moveSpeed))
    next.moveSpeed = clamp(Number(patch.moveSpeed.toFixed(2)), 0.5, 2.5);
  if (typeof patch.jumpPower === "number" && Number.isFinite(patch.jumpPower))
    next.jumpPower = clamp(Number(patch.jumpPower.toFixed(2)), 0.5, 3.0);
  if (typeof patch.playerScale === "number" && Number.isFinite(patch.playerScale))
    next.playerScale = clamp(Number(patch.playerScale.toFixed(2)), 0.35, 2.2);
  if (typeof patch.bunnyHop === "boolean") next.bunnyHop = patch.bunnyHop;
  if (typeof patch.damageMultiplier === "number" && Number.isFinite(patch.damageMultiplier))
    next.damageMultiplier = clamp(Number(patch.damageMultiplier.toFixed(2)), 0.25, 5.0);
  if (typeof patch.fireRateMultiplier === "number" && Number.isFinite(patch.fireRateMultiplier))
    next.fireRateMultiplier = clamp(Number(patch.fireRateMultiplier.toFixed(2)), 0.5, 4.0);
  if (typeof patch.infiniteAmmo === "boolean") next.infiniteAmmo = patch.infiniteAmmo;
  if (typeof patch.noRecoil === "boolean") next.noRecoil = patch.noRecoil;
  if (typeof patch.headshotsOnly === "boolean") next.headshotsOnly = patch.headshotsOnly;
  if (typeof patch.vampiricHealing === "boolean") next.vampiricHealing = patch.vampiricHealing;
  if (typeof patch.bigHeadMode === "boolean") next.bigHeadMode = patch.bigHeadMode;
  if (typeof patch.grenadesEnabled === "boolean") next.grenadesEnabled = patch.grenadesEnabled;
  if (typeof patch.grenadeKey === "string" && /^[a-zA-Z]$/.test(patch.grenadeKey.trim()))
    next.grenadeKey = patch.grenadeKey.trim().toUpperCase();
  if (patch.grenadeType && GRENADES.includes(patch.grenadeType)) next.grenadeType = patch.grenadeType;
  if (typeof patch.grenadeCooldown === "number" && Number.isFinite(patch.grenadeCooldown))
    next.grenadeCooldown = clamp(Number(patch.grenadeCooldown.toFixed(1)), 1.0, 20.0);
  if (patch.forceWeapon === null) next.forceWeapon = null;
  else if (patch.forceWeapon && WEAPONS.includes(patch.forceWeapon)) next.forceWeapon = patch.forceWeapon;
  if (patch.bulletTracers && TRACER_STYLES.includes(patch.bulletTracers)) next.bulletTracers = patch.bulletTracers;
  if (patch.atmosphere && ATMOSPHERES.includes(patch.atmosphere)) next.atmosphere = patch.atmosphere;
  if (typeof patch.botsPerTeam === "number" && Number.isFinite(patch.botsPerTeam))
    next.botsPerTeam = Math.round(clamp(patch.botsPerTeam, 0, 5));
  if (patch.botSkill && BOT_SKILLS.includes(patch.botSkill)) next.botSkill = patch.botSkill;
  return next;
}

export function activeModChips(mods: GameMods): string[] {
  const chips: string[] = [];
  if (mods.atmosphere !== "sunfall") chips.push(mods.atmosphere.replace("_", " ").toUpperCase());
  if (Math.abs(mods.gravity - 1) > 0.05) chips.push(`GRAV ${mods.gravity}x`);
  if (Math.abs(mods.moveSpeed - 1) > 0.05) chips.push(`SPEED ${mods.moveSpeed}x`);
  if (Math.abs(mods.jumpPower - 1) > 0.05) chips.push(`JUMP ${mods.jumpPower}x`);
  if (Math.abs(mods.playerScale - 1) > 0.05) chips.push(`SCALE ${mods.playerScale}x`);
  if (mods.bunnyHop) chips.push("BHOP");
  if (Math.abs(mods.damageMultiplier - 1) > 0.05) chips.push(`DMG ${mods.damageMultiplier}x`);
  if (Math.abs(mods.fireRateMultiplier - 1) > 0.05) chips.push(`ROF ${mods.fireRateMultiplier}x`);
  if (mods.infiniteAmmo) chips.push("INF AMMO");
  if (mods.noRecoil) chips.push("NO RECOIL");
  if (mods.headshotsOnly) chips.push("HS ONLY");
  if (mods.vampiricHealing) chips.push("VAMPIRIC");
  if (mods.bigHeadMode) chips.push("BIG HEADS");
  if (mods.forceWeapon) chips.push(`${mods.forceWeapon.replace("_", " ").toUpperCase()} ONLY`);
  if (!mods.grenadesEnabled) chips.push("NO NADES");
  else if (mods.grenadeType !== "frag" || mods.grenadeKey !== "G" || mods.grenadeCooldown !== 6) {
    chips.push(`${mods.grenadeKey}: ${mods.grenadeType.toUpperCase()} (${mods.grenadeCooldown}s)`);
  }
  if (mods.bulletTracers !== "classic") chips.push(mods.bulletTracers.replace("_", " ").toUpperCase());
  return chips;
}

export type ParsedModAction =
  | { type: "patch"; patch: Partial<GameMods>; summary: string }
  | { type: "player_override"; override: PlayerModOverride; summary: string }
  | { type: "spawn"; spec: SpawnObjectSpec; summary: string }
  | { type: "clear_objects"; kind?: MapObjectKind; summary: string }
  | { type: "preset"; preset: string; summary: string }
  | { type: "undo"; summary: string }
  | { type: "reset"; summary: string };

function parseZoneExplicit(text: string): ZoneId | undefined {
  if (/\blong\s*a\b/i.test(text)) return "LONG_A";
  if (/\bcatwalk\b|\bshort\b|\bbalcony\b/i.test(text)) return "CATWALK";
  if (/\btunnels?\b/i.test(text)) return "TUNNELS";
  if (/\ba[\s-]*site\b|\bsite\s*a\b|\bon\s+a\b|\bat\s+a\b|\bin\s+a\b/i.test(text)) return "A_SITE";
  if (/\bb[\s-]*site\b|\bsite\s*b\b|\bon\s+b\b|\bat\s+b\b|\bin\s+b\b/i.test(text)) return "B_SITE";
  if (/\bwarden/i.test(text)) return "WARDENS_SPAWN";
  if (/\braider/i.test(text)) return "RAIDERS_SPAWN";
  if (/\bmid\b/i.test(text)) return "MID";
  return undefined;
}

function parseObjectKind(text: string): MapObjectKind | null {
  if (/\bjump\s*pad|trampoline|bounce\s*pad|launch\s*pad/i.test(text)) return "jump_pad";
  if (/\bstairs?|staircase|steps\b/i.test(text)) return "stairs";
  if (/\bramp|slope|bridge\b/i.test(text)) return "ramp";
  if (/\bplatform|roof\s*deck|ledge\b/i.test(text)) return "platform";
  if (/\bheal|med\s*zone|health\s*pad/i.test(text)) return "heal_zone";
  if (/\bturret|sentry/i.test(text)) return "turret";
  if (/\bbarrel|explosive/i.test(text)) return "explosive_barrel";
  if (/\bwall|barrier|cover\b/i.test(text)) return "wall";
  if (/\bcrate|box\b/i.test(text)) return "crate";
  return null;
}

function parseSingleClause(raw: string): ParsedModAction[] {
  const text = raw.trim();
  if (!text) return [];
  const low = text.toLowerCase();

  if (/^undo(\s+last|\s+mod)?$/i.test(low)) {
    return [{ type: "undo", summary: "Undid last live modification" }];
  }

  if (/^(reset|default|classic|normal)(\s+mods|\s+game|\s+all)?$/i.test(low)) {
    return [{ type: "reset", summary: "Reset to Classic Sunfall rules" }];
  }

  for (const preset of Object.values(MOD_PRESETS)) {
    if (low === preset.id || low === preset.id.replace("_", " ") || low === preset.label.toLowerCase()) {
      return [{ type: "preset", preset: preset.id, summary: `Preset: ${preset.label}` }];
    }
  }

  // Selective or full object removal ("remove turrets", "clear jump pads", "clear objects")
  if (/\b(clear|remove|delete)\b/i.test(low)) {
    const kind = parseObjectKind(low);
    if (kind) {
      return [{ type: "clear_objects", kind, summary: `Removed ${kind.replace("_", " ")}(s)` }];
    }
    if (/\b(objects?|props?|all|everything|map)\b/i.test(low)) {
      return [{ type: "clear_objects", summary: "Cleared all spawned map objects" }];
    }
  }

  const actions: ParsedModAction[] = [];

  // Personal weapon / buff requests ("give me a rocket launcher", "give me a laser sword", "make me tiny")
  if (/\b(give\s+me|equip\s+me|i\s+want|hand\s+me)\b/i.test(low)) {
    let personalWeapon: WeaponId | null = null;
    if (/\brocket\s*launcher|rpg|bazooka/i.test(low)) personalWeapon = "rocket_launcher";
    else if (/\blaser\s*sword|katana|lightsaber|plasma\s*blade|sword/i.test(low)) personalWeapon = "laser_blade";
    else if (/\bsniper|awp\b/i.test(low)) personalWeapon = "sniper";
    else if (/\bshotgun|nova\b/i.test(low)) personalWeapon = "shotgun";
    else if (/\bdeagle|desert\s*eagle\b/i.test(low)) personalWeapon = "deagle";
    else if (/\brifle|ak\b/i.test(low)) personalWeapon = "rifle";
    else if (/\bcarbine|m4\b/i.test(low)) personalWeapon = "carbine";

    if (personalWeapon) {
      actions.push({
        type: "player_override",
        override: { weapon: personalWeapon },
        summary: `Equipped personal ${personalWeapon.replace("_", " ")}`,
      });
    }
  }

  // Spawn geometry / objects (supports crosshair-relative "here", "where I'm looking", "to the roof", or explicit zone!)
  if (/\b(spawn|add|place|put|drop|build|create)\b/i.test(low)) {
    const kind = parseObjectKind(low);
    if (kind) {
      const zone = parseZoneExplicit(low);
      const wantsRoofHeight = /\broof|balcony|high|tall\b/i.test(low);
      const atCrosshair = !zone || /\bhere|looking|crosshair|in\s+front|there\b/i.test(low);
      const spec: SpawnObjectSpec = {
        kind,
        ...(zone ? { zone } : {}),
        atCrosshair,
        ...(wantsRoofHeight && (kind === "ramp" || kind === "stairs") ? { preferRoof: true, w: 3.4 } : {}),
        ...(kind === "jump_pad" && /\btrampoline|super|mega|huge/i.test(low) ? { bouncePower: 18 } : {}),
      };
      actions.push({
        type: "spawn",
        spec,
        summary: `Built ${kind.replace("_", " ")}${zone ? ` at ${zone.replace("_", " ")}` : " at crosshair"}`,
      });
    }
  }

  const patch: Partial<GameMods> = {};
  const notes: string[] = [];

  // Keybind + grenade rules: handles "make it so g throws...", "bind q to grenade", "q throws grenades"
  const keyMatch =
    /\b(?:make(?:\s+it)?(?:\s+so)?|bind|set)\s+([a-z])\s+(?:throws?|to\s+(?:throw\s+)?(?:a\s+)?(?:frag|cluster|smoke|flash|impulse|grenade)|as\s+grenade)/i.exec(
      low,
    ) ?? /\bbind\s+grenade\s+to\s+([a-z])\b/i.exec(low);
  if (keyMatch) {
    patch.grenadesEnabled = true;
    patch.grenadeKey = keyMatch[1].toUpperCase();
    notes.push(`${patch.grenadeKey} throws grenades`);
  }

  if (/\bcluster\b/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "cluster";
    notes.push("Cluster grenades");
  } else if (/\bsmoke\b/i.test(low) && !/\bspawn|build/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "smoke";
    notes.push("Smoke grenades");
  } else if (/\bflash/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "flash";
    notes.push("Flashbangs");
  } else if (/\bimpulse|shock\s*grenade/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "impulse";
    notes.push("Impulse grenades");
  } else if (/\bfrag|grenade\b/i.test(low) && !patch.grenadeType && !/\bno\s+grenade|disable\s+grenade/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "frag";
    if (!keyMatch) notes.push("HE Frag grenades");
  }
  if (/\bno\s+grenade|disable\s+grenade/i.test(low)) {
    patch.grenadesEnabled = false;
    notes.push("Grenades disabled");
  }

  // Explicit grenade cooldown ("with a 2-second cooldown", "2s cooldown", "cooldown 1.5")
  const cdMatch =
    /\b(\d+(?:\.\d+)?)\s*(?:-?\s*seconds?|s)\s+cooldown\b/i.exec(low) ??
    /\bcooldown\s*(?:of|to|=)?\s*(\d+(?:\.\d+)?)\s*s?\b/i.exec(low);
  if (cdMatch) {
    patch.grenadeCooldown = Number(cdMatch[1]);
    notes.push(`${patch.grenadeCooldown}s grenade cooldown`);
  } else if (/\bfast\s+grenade|spam\s+grenade|instant\s+grenade/i.test(low)) {
    patch.grenadeCooldown = 1.5;
    notes.push("1.5s grenade cooldown");
  }

  // Player scale ("make everyone tiny", "tiny players", "giant mode", "scale 0.5")
  const scaleNum = /\bscale\s*(?:=|to|x)?\s*(\d+(?:\.\d+)?)/i.exec(low);
  if (scaleNum) {
    patch.playerScale = Number(scaleNum[1]);
    notes.push(`Player scale ${patch.playerScale}x`);
  } else if (/\btiny|mini|ant\s*man|small\s+players|shrink/i.test(low)) {
    patch.playerScale = 0.48;
    notes.push("Tiny players (0.48x)");
  } else if (/\bgiant|huge\s+players|titan/i.test(low)) {
    patch.playerScale = 1.75;
    notes.push("Giant players (1.75x)");
  } else if (/\bnormal\s+size/i.test(low)) {
    patch.playerScale = 1.0;
    notes.push("Normal player size");
  }

  // Gravity & movement
  const gravNum = /\bgrav(?:ity)?\s*(?:=|to|at)?\s*(\d+(?:\.\d+)?)/i.exec(low);
  if (gravNum) {
    patch.gravity = Number(gravNum[1]);
    notes.push(`Gravity ${patch.gravity}x`);
  } else if (/\b(low|moon|zero)\s+grav/i.test(low)) {
    patch.gravity = 0.32;
    patch.jumpPower = 1.5;
    notes.push("Moon gravity (0.32x)");
  } else if (/\bheavy\s+grav/i.test(low)) {
    patch.gravity = 1.8;
    notes.push("Heavy gravity (1.8x)");
  } else if (/\bnormal\s+grav/i.test(low)) {
    patch.gravity = 1.0;
    notes.push("Normal gravity");
  }

  const speedNum = /\bspeed\s*(?:=|x|to)?\s*(\d+(?:\.\d+)?)/i.exec(low);
  if (speedNum) {
    patch.moveSpeed = Number(speedNum[1]);
    notes.push(`Speed ${patch.moveSpeed}x`);
  } else if (/\b(fast|turbo|hyper|super)\s+speed\b|\bfast\s+movement\b/i.test(low)) {
    patch.moveSpeed = 1.65;
    notes.push("Turbo speed (1.65x)");
  } else if (/\bslow\s*mo|slow\s+speed\b/i.test(low)) {
    patch.moveSpeed = 0.65;
    notes.push("Slow motion speed (0.65x)");
  }

  if (/\bsuper\s+jump|high\s+jump/i.test(low)) {
    patch.jumpPower = 1.9;
    notes.push("Super jump (1.9x)");
  }
  if (/\bbunny\s*hop|bhop\b/i.test(low)) {
    patch.bunnyHop = true;
    notes.push("Bunny-hop enabled");
  }

  // Global forced weapons (only when NOT a personal "give me" command)
  if (!actions.some((a) => a.type === "player_override")) {
    if (/\brockets?\s+only|rpgs?\s+only/i.test(low)) {
      patch.forceWeapon = "rocket_launcher";
      notes.push("Rocket Launchers only");
    } else if (/\bswords?\s+only|katanas?\s+only|blades?\s+only/i.test(low)) {
      patch.forceWeapon = "laser_blade";
      notes.push("Plasma Katanas only");
    } else if (/\bsnipers?\s+only|awp\s+only/i.test(low)) {
      patch.forceWeapon = "sniper";
      notes.push("Snipers only");
    } else if (/\bshotguns?\s+only/i.test(low)) {
      patch.forceWeapon = "shotgun";
      notes.push("Shotguns only");
    } else if (/\bdeagles?\s+only|pistols?\s+only/i.test(low)) {
      patch.forceWeapon = "deagle";
      notes.push("Deagles only");
    } else if (/\brifles?\s+only|ak\s+only/i.test(low)) {
      patch.forceWeapon = "rifle";
      notes.push("Rifles only");
    } else if (/\ball\s+weapons|unlock\s+weapons/i.test(low)) {
      patch.forceWeapon = null;
      notes.push("All weapons unlocked");
    }
  }

  if (/\binstagib|one\s*shot|1\s*shot/i.test(low)) {
    patch.damageMultiplier = 4.0;
    notes.push("One-shot Instagib (4x dmg)");
  }
  if (/\bhyper\s*fire|rapid\s*fire|fast\s*fire/i.test(low)) {
    patch.fireRateMultiplier = 2.2;
    notes.push("Rapid fire (2.2x)");
  }
  if (/\binfinite\s+ammo|unlimited\s+ammo/i.test(low)) {
    patch.infiniteAmmo = true;
    notes.push("Infinite ammo");
  }
  if (/\bno\s+recoil|laser\s+aim/i.test(low)) {
    patch.noRecoil = true;
    notes.push("No recoil");
  }
  if (/\bheadshots?\s+only/i.test(low)) {
    patch.headshotsOnly = true;
    notes.push("Headshots only");
  }
  if (/\bvampir|lifesteal/i.test(low)) {
    patch.vampiricHealing = true;
    notes.push("Vampiric healing");
  }
  if (/\bbig\s*heads?/i.test(low)) {
    patch.bigHeadMode = !/\boff|disable/i.test(low);
    notes.push(patch.bigHeadMode ? "Big Head mode ON" : "Big Head mode OFF");
  }

  // Tracers (don't trigger neon_laser if user asked for a laser sword!)
  if (/\brainbow/i.test(low)) {
    patch.bulletTracers = "rainbow";
    notes.push("Rainbow tracers");
  } else if (/\bplasma\s+tracer/i.test(low)) {
    patch.bulletTracers = "plasma";
    notes.push("Plasma tracers");
  } else if (/\b(?:neon\s+tracer|laser\s+tracer|laser\s+bullets?)\b/i.test(low)) {
    patch.bulletTracers = "neon_laser";
    notes.push("Neon laser tracers");
  }

  const atmoMap: [RegExp, AtmosphereId, string][] = [
    [/\bnight(\s*ops|\s*mode)?\b|\bdark\b/i, "night_ops", "Night Ops lighting"],
    [/\bcyber|neon\s+mode|synth/i, "cyber_neon", "Cyber Neon world"],
    [/\bsunset|dusk|evening/i, "sunset", "Golden Sunset lighting"],
    [/\bsandstorm|dust\s*storm|fog/i, "sandstorm", "Desert Sandstorm"],
    [/\bday(light)?|sunfall|sunny/i, "sunfall", "Sunfall daylight"],
  ];
  for (const [rx, atmo, label] of atmoMap) {
    if (rx.test(low)) {
      patch.atmosphere = atmo;
      notes.push(label);
      break;
    }
  }

  if (notes.length > 0) {
    actions.push({ type: "patch", patch, summary: notes.join(" · ") });
  }
  return actions;
}

/**
 * Multi-clause live mod parser!
 * Splits compound requests like "spawn a jump pad in Mid and a turret on A" or
 * "build a ramp here and give me a rocket launcher" so every part executes accurately.
 */
export function parseModCommands(raw: string): ParsedModAction[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];

  // Split on ";", ",", or " and " / " also " / " plus "
  const parts = cleaned.split(/\s*(?:;|,(?!\d)|\band\b|\balso\b|\bplus\b)\s*/i).filter(Boolean);

  // Preserve leading verb for ellipted second clauses like "spawn a jump pad in Mid and a turret on A"
  let leadVerb = "";
  const results: ParsedModAction[] = [];

  for (const part of parts) {
    const verbMatch = /^(spawn|add|place|put|drop|build|create|give\s+me|remove|clear)\b/i.exec(part);
    if (verbMatch) leadVerb = verbMatch[1];

    let parsed = parseSingleClause(part);
    if (parsed.length === 0 && leadVerb) {
      parsed = parseSingleClause(`${leadVerb} ${part}`);
    }
    results.push(...parsed);
  }

  return results;
}

/** Backwards-compatible single-result wrapper. */
export function parseModCommand(raw: string): ParsedModAction | null {
  return parseModCommands(raw)[0] ?? null;
}
