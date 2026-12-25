import {
  ATMOSPHERES,
  BOT_SKILLS,
  GRENADES,
  TRACER_STYLES,
  WEAPONS,
  type AtmosphereId,
  type GameMods,
  type GrenadeType,
  type MapObjectKind,
  type WeaponId,
  type ZoneId,
} from "./protocol";

export const DEFAULT_MODS: GameMods = {
  gravity: 1.0,
  moveSpeed: 1.0,
  jumpPower: 1.0,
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
  juggernaut_night: {
    id: "juggernaut_night",
    label: "Night Ops Spec-Ops",
    description: "Moonlit night compound, vampiric healing, tactical carbine focus.",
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
    description: "1.7x speed, bunny hop, Nova shotguns + impulse shock grenades in a sandstorm.",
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
  if (mods.bunnyHop) chips.push("BHOP");
  if (Math.abs(mods.damageMultiplier - 1) > 0.05) chips.push(`DMG ${mods.damageMultiplier}x`);
  if (Math.abs(mods.fireRateMultiplier - 1) > 0.05) chips.push(`ROF ${mods.fireRateMultiplier}x`);
  if (mods.infiniteAmmo) chips.push("INF AMMO");
  if (mods.noRecoil) chips.push("NO RECOIL");
  if (mods.headshotsOnly) chips.push("HS ONLY");
  if (mods.vampiricHealing) chips.push("VAMPIRIC");
  if (mods.bigHeadMode) chips.push("BIG HEADS");
  if (mods.forceWeapon) chips.push(`${mods.forceWeapon.toUpperCase()} ONLY`);
  if (!mods.grenadesEnabled) chips.push("NO NADES");
  else if (mods.grenadeType !== "frag" || mods.grenadeKey !== "G" || mods.grenadeCooldown !== 6) {
    chips.push(`${mods.grenadeKey}: ${mods.grenadeType.toUpperCase()} (${mods.grenadeCooldown}s)`);
  }
  if (mods.bulletTracers !== "classic") chips.push(`${mods.bulletTracers.replace("_", " ").toUpperCase()}`);
  return chips;
}

export type ParsedModAction =
  | { type: "patch"; patch: Partial<GameMods>; summary: string }
  | { type: "spawn"; kind: MapObjectKind; zone: ZoneId; summary: string }
  | { type: "clear_objects"; summary: string }
  | { type: "preset"; preset: string; summary: string }
  | { type: "reset"; summary: string };

function parseZone(text: string): ZoneId {
  if (/\blong\s*a\b/i.test(text)) return "LONG_A";
  if (/\bcatwalk\b|\bshort\b/i.test(text)) return "CATWALK";
  if (/\btunnels?\b/i.test(text)) return "TUNNELS";
  if (/\ba[\s-]*site\b|\bsite\s*a\b|\bon\s+a\b|\bat\s+a\b/i.test(text)) return "A_SITE";
  if (/\bb[\s-]*site\b|\bsite\s*b\b|\bon\s+b\b|\bat\s+b\b/i.test(text)) return "B_SITE";
  if (/\bwarden/i.test(text)) return "WARDENS_SPAWN";
  if (/\braider/i.test(text)) return "RAIDERS_SPAWN";
  return "MID";
}

/**
 * Natural-language live mod parser for the in-game Mod Console.
 * Handles commands like:
 * - "make it so g throws a grenade" / "make q throw cluster grenades"
 * - "low gravity" / "moon gravity" / "gravity 0.3"
 * - "night mode" / "cyber neon" / "sunset" / "sandstorm"
 * - "spawn jump pad mid" / "spawn turret on a" / "spawn heal zone b" / "spawn barrel mid"
 * - "snipers only" / "instagib" / "big heads" / "infinite ammo" / "bunny hop" / "reset"
 */
export function parseModCommand(raw: string): ParsedModAction | null {
  const text = raw.trim();
  if (!text) return null;
  const low = text.toLowerCase();

  if (/^(reset|default|classic|normal)(\s+mods|\s+game)?$/i.test(low)) {
    return { type: "reset", summary: "Reset to Classic Sunfall rules" };
  }

  for (const preset of Object.values(MOD_PRESETS)) {
    if (low === preset.id || low.includes(preset.id.replace("_", " ")) || low.includes(preset.label.toLowerCase())) {
      return { type: "preset", preset: preset.id, summary: `Preset: ${preset.label}` };
    }
  }

  if (/\b(clear|remove)\b.*\b(objects|props|crates|walls|turrets|pads)\b/i.test(low)) {
    return { type: "clear_objects", summary: "Cleared all spawned map objects" };
  }

  if (/\b(spawn|add|place|put|drop)\b/i.test(low)) {
    const zone = parseZone(low);
    let kind: MapObjectKind | null = null;
    if (/jump\s*pad|bounce|launch/i.test(low)) kind = "jump_pad";
    else if (/heal|med|health/i.test(low)) kind = "heal_zone";
    else if (/turret|sentry/i.test(low)) kind = "turret";
    else if (/barrel|explosive/i.test(low)) kind = "explosive_barrel";
    else if (/wall|barrier|cover/i.test(low)) kind = "wall";
    else if (/crate|box/i.test(low)) kind = "crate";
    if (kind) {
      return { type: "spawn", kind, zone, summary: `Spawned ${kind.replace("_", " ")} at ${zone.replace("_", " ")}` };
    }
  }

  const patch: Partial<GameMods> = {};
  const notes: string[] = [];

  // Keybind + grenade rules (honoring the tweet: "make it so g throws a grenade")
  const keyMatch = /\b(?:make(?:\s+it)?(?:\s+so)?|bind)\s+([a-z])\s+(?:throws?|to\s+throw)\b/i.exec(low);
  if (keyMatch) {
    patch.grenadesEnabled = true;
    patch.grenadeKey = keyMatch[1].toUpperCase();
    notes.push(`${patch.grenadeKey} throws grenades`);
  }
  if (/\bcluster\b/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "cluster";
    notes.push("Cluster grenades");
  } else if (/\bsmoke\b/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "smoke";
    notes.push("Smoke grenades");
  } else if (/\bflash/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "flash";
    notes.push("Flashbangs");
  } else if (/\bimpulse|shock|rocket\s*jump/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "impulse";
    notes.push("Impulse shock grenades");
  } else if (/\bfrag|grenade\b/i.test(low) && !patch.grenadeType && !/\bno\s+grenade/i.test(low)) {
    patch.grenadesEnabled = true;
    patch.grenadeType = "frag";
    if (!keyMatch) notes.push("HE Frag grenades enabled");
  }
  if (/\bno\s+grenade|disable\s+grenade/i.test(low)) {
    patch.grenadesEnabled = false;
    notes.push("Grenades disabled");
  }
  if (/\bfast\s+grenade|spam\s+grenade|instant\s+grenade/i.test(low)) {
    patch.grenadeCooldown = 1.5;
    notes.push("1.5s grenade cooldown");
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

  // Weapons & combat
  if (/\bsnipers?\s+only|awp\s+only/i.test(low)) {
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

  // Tracers & Atmosphere
  if (/\brainbow/i.test(low)) {
    patch.bulletTracers = "rainbow";
    notes.push("Rainbow tracers");
  } else if (/\bplasma/i.test(low)) {
    patch.bulletTracers = "plasma";
    notes.push("Plasma tracers");
  } else if (/\blaser|neon\s+tracer/i.test(low)) {
    patch.bulletTracers = "neon_laser";
    notes.push("Neon laser tracers");
  }

  const atmoMap: [RegExp, AtmosphereId, string][] = [
    [/\bnight(\s*ops|\s*mode)?\b|\bdark\b/i, "night_ops", "Night Ops lighting"],
    [/\bcyber|neon|synth/i, "cyber_neon", "Cyber Neon world"],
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

  if (notes.length === 0) return null;
  return { type: "patch", patch, summary: notes.join(" · ") };
}

export function isValidGrenade(g: string): g is GrenadeType {
  return (GRENADES as readonly string[]).includes(g);
}

export function isValidWeapon(w: string): w is WeaponId {
  return (WEAPONS as readonly string[]).includes(w);
}
