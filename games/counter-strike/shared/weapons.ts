import type { GrenadeType, WeaponId } from "./protocol";

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  damage: number;
  headshotMultiplier: number;
  fireInterval: number; // seconds between shots
  magSize: number;
  reloadTime: number; // seconds
  spread: number; // radians base bloom
  recoilPitch: number; // radians kick per shot
  pellets: number;
  range: number; // meters
  automatic: boolean;
  canScope: boolean;
  movePenalty: number; // 0..1 speed multiplier while holding
  accentColor: string;
}

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  rifle: {
    id: "rifle",
    name: "AK-47 Vandal",
    shortName: "RIFLE",
    damage: 34,
    headshotMultiplier: 3.1,
    fireInterval: 0.105,
    magSize: 30,
    reloadTime: 2.1,
    spread: 0.012,
    recoilPitch: 0.022,
    pellets: 1,
    range: 90,
    automatic: true,
    canScope: false,
    movePenalty: 0.94,
    accentColor: "#d97706",
  },
  carbine: {
    id: "carbine",
    name: "M4A1-S Phantom",
    shortName: "CARBINE",
    damage: 28,
    headshotMultiplier: 3.0,
    fireInterval: 0.088,
    magSize: 30,
    reloadTime: 1.85,
    spread: 0.008,
    recoilPitch: 0.014,
    pellets: 1,
    range: 90,
    automatic: true,
    canScope: false,
    movePenalty: 0.97,
    accentColor: "#38bdf8",
  },
  sniper: {
    id: "sniper",
    name: "AWP Sunfall",
    shortName: "SNIPER",
    damage: 108,
    headshotMultiplier: 2.4,
    fireInterval: 1.25,
    magSize: 5,
    reloadTime: 2.6,
    spread: 0.002,
    recoilPitch: 0.065,
    pellets: 1,
    range: 140,
    automatic: false,
    canScope: true,
    movePenalty: 0.85,
    accentColor: "#a855f7",
  },
  shotgun: {
    id: "shotgun",
    name: "Nova Breacher",
    shortName: "SHOTGUN",
    damage: 17,
    headshotMultiplier: 1.8,
    fireInterval: 0.78,
    magSize: 8,
    reloadTime: 2.0,
    spread: 0.065,
    recoilPitch: 0.052,
    pellets: 8,
    range: 34,
    automatic: false,
    canScope: false,
    movePenalty: 0.95,
    accentColor: "#ef4444",
  },
  deagle: {
    id: "deagle",
    name: "Desert Eagle",
    shortName: "DEAGLE",
    damage: 50,
    headshotMultiplier: 2.6,
    fireInterval: 0.28,
    magSize: 7,
    reloadTime: 1.5,
    spread: 0.01,
    recoilPitch: 0.038,
    pellets: 1,
    range: 75,
    automatic: false,
    canScope: false,
    movePenalty: 1.0,
    accentColor: "#facc15",
  },
};

export interface GrenadeSpec {
  id: GrenadeType;
  name: string;
  fuseTime: number;
  radius: number;
  maxDamage: number;
  throwSpeed: number;
  smokeDuration: number;
  color: string;
}

export const GRENADE_SPECS: Record<GrenadeType, GrenadeSpec> = {
  frag: {
    id: "frag",
    name: "HE Frag",
    fuseTime: 1.65,
    radius: 7.5,
    maxDamage: 92,
    throwSpeed: 19,
    smokeDuration: 0,
    color: "#f97316",
  },
  cluster: {
    id: "cluster",
    name: "Cluster Frag",
    fuseTime: 1.4,
    radius: 8.5,
    maxDamage: 88,
    throwSpeed: 19,
    smokeDuration: 0,
    color: "#ef4444",
  },
  smoke: {
    id: "smoke",
    name: "Tactical Smoke",
    fuseTime: 1.25,
    radius: 6.5,
    maxDamage: 0,
    throwSpeed: 17,
    smokeDuration: 9.0,
    color: "#94a3b8",
  },
  flash: {
    id: "flash",
    name: "Flashbang",
    fuseTime: 1.1,
    radius: 13.0,
    maxDamage: 6,
    throwSpeed: 20,
    smokeDuration: 0,
    color: "#f8fafc",
  },
  impulse: {
    id: "impulse",
    name: "Impulse Shock",
    fuseTime: 0.95,
    radius: 7.5,
    maxDamage: 22,
    throwSpeed: 19,
    smokeDuration: 0,
    color: "#22d3ee",
  },
};
