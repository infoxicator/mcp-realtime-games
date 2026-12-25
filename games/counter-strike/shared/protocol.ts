export const TEAMS = ["wardens", "raiders"] as const;
export type Team = (typeof TEAMS)[number];

export const WEAPONS = ["rifle", "carbine", "sniper", "shotgun", "deagle"] as const;
export type WeaponId = (typeof WEAPONS)[number];

export const GRENADES = ["frag", "cluster", "smoke", "flash", "impulse"] as const;
export type GrenadeType = (typeof GRENADES)[number];

export const ATMOSPHERES = ["sunfall", "sunset", "night_ops", "cyber_neon", "sandstorm"] as const;
export type AtmosphereId = (typeof ATMOSPHERES)[number];

export const TRACER_STYLES = ["classic", "neon_laser", "rainbow", "plasma"] as const;
export type TracerStyle = (typeof TRACER_STYLES)[number];

export const MAP_OBJECT_KINDS = [
  "crate",
  "wall",
  "jump_pad",
  "heal_zone",
  "turret",
  "explosive_barrel",
] as const;
export type MapObjectKind = (typeof MAP_OBJECT_KINDS)[number];

export const ZONES = [
  "WARDENS_SPAWN",
  "RAIDERS_SPAWN",
  "A_SITE",
  "B_SITE",
  "MID",
  "LONG_A",
  "CATWALK",
  "TUNNELS",
] as const;
export type ZoneId = (typeof ZONES)[number];

export const BOT_SKILLS = ["easy", "medium", "hard"] as const;
export type BotSkill = (typeof BOT_SKILLS)[number];

export const GAME_MODES = ["tdm", "breach"] as const;
export type GameMode = (typeof GAME_MODES)[number];

export const AI_STANCES = ["aggressive", "defensive", "flank", "support", "passive"] as const;
export type AiStance = (typeof AI_STANCES)[number];

export const CAMERA_MODES = ["first_person", "tactical_drone"] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

export const AI_PLAYER_ID = "agent-1";
export const AI_CALLSIGN = "AGENT-1 [AI]";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface GameMods {
  gravity: number; // 0.15..2.5 (1.0 default)
  moveSpeed: number; // 0.5..2.5 (1.0 default)
  jumpPower: number; // 0.5..3.0 (1.0 default)
  bunnyHop: boolean;
  damageMultiplier: number; // 0.25..5.0 (1.0 default)
  fireRateMultiplier: number; // 0.5..4.0 (1.0 default)
  infiniteAmmo: boolean;
  noRecoil: boolean;
  headshotsOnly: boolean;
  vampiricHealing: boolean;
  bigHeadMode: boolean;
  grenadesEnabled: boolean;
  grenadeKey: string; // single uppercase letter, default "G"
  grenadeType: GrenadeType;
  grenadeCooldown: number; // seconds, 1..20
  forceWeapon: WeaponId | null;
  bulletTracers: TracerStyle;
  atmosphere: AtmosphereId;
  botsPerTeam: number; // 0..5
  botSkill: BotSkill;
}

export interface DynamicMapObject {
  id: string;
  kind: MapObjectKind;
  x: number;
  y: number;
  z: number;
  team?: Team;
  hp: number;
  maxHp: number;
  createdBy: string;
  zone: ZoneId;
  lastActionAt?: number;
}

export interface GrenadeEntity {
  id: string;
  kind: GrenadeType;
  ownerId: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuseLeft: number; // seconds
  detonated: boolean;
  smokeLeft: number; // seconds remaining for smoke cloud
}

export interface BombState {
  status: "carried" | "planted" | "defused" | "detonated";
  site: "A" | "B" | null;
  x: number;
  y: number;
  z: number;
  carrierId: string | null;
  timer: number; // countdown to detonation
  defuseProgress: number; // 0..1
  defuserId: string | null;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  team: Team;
  kind: "human" | "ai" | "bot";
  connected: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  weapon: WeaponId;
  ammo: number;
  maxAmmo: number;
  reloading: number; // seconds remaining
  grenadeCd: number; // seconds remaining
  respawnIn: number; // seconds remaining
  kills: number;
  deaths: number;
  assists: number;
  zone: ZoneId;
  speaking: boolean;
  flashed: number; // 0..1 flashbang blindness
  muzzleFlash: number; // 0..1 visual flash
  crouching: boolean;
  scoped: boolean;
  aiOrder?: string;
}

export interface ShotEvent {
  id: number;
  shooterId: string;
  team: Team;
  weapon: WeaponId;
  from: Vec3;
  to: Vec3;
  hitPlayerId?: string;
  headshot?: boolean;
  tracer: TracerStyle;
  at: number;
}

export interface ExplosionEvent {
  id: number;
  kind: GrenadeType | "barrel" | "bomb";
  x: number;
  y: number;
  z: number;
  radius: number;
  at: number;
}

export interface KillEvent {
  id: number;
  killerId: string;
  killerName: string;
  killerTeam: Team;
  victimId: string;
  victimName: string;
  victimTeam: Team;
  weapon: WeaponId | GrenadeType | "turret" | "barrel" | "bomb";
  headshot: boolean;
  at: number;
}

export interface PingEvent {
  id: number;
  authorId: string;
  authorName: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  zone: ZoneId;
  label: string;
  expiresAt: number;
}

export interface RadioMessage {
  id: number;
  fromId: string;
  fromName: string;
  team: Team | "all";
  text: string;
  at: number;
}

export interface ModAnnouncement {
  id: number;
  by: string;
  summary: string;
  at: number;
}

export interface Trace {
  id: number;
  tool: string;
  summary: string;
  status: "ok" | "refused";
  latencyMs: number;
  at: number;
}

export interface Snapshot {
  room: string;
  tick: number;
  now: number;
  phase: "lobby" | "playing" | "round_end" | "match_over";
  mode: GameMode;
  round: number;
  timeLeft: number;
  targetKills: number;
  scores: Record<Team, number>;
  winner: Team | null;
  youId: string | null;
  cameraMode: CameraMode;
  players: PlayerSnapshot[];
  objects: DynamicMapObject[];
  grenades: GrenadeEntity[];
  bomb: BombState | null;
  mods: GameMods;
  shots: ShotEvent[];
  explosions: ExplosionEvent[];
  kills: KillEvent[];
  pings: PingEvent[];
  radio: RadioMessage[];
  modFeed: ModAnnouncement[];
}

export interface PlayerInput {
  forward: number; // -1..1
  right: number; // -1..1
  yaw: number;
  pitch: number;
  jump: boolean;
  crouch: boolean;
  fire: boolean;
  reload: boolean;
  scoped: boolean;
  interact: boolean;
}

export type AiCommand =
  | { do: "move_to_zone"; zone: ZoneId }
  | { do: "follow_teammate"; name?: string }
  | { do: "hold_angle"; zone: ZoneId; watchZone?: ZoneId }
  | { do: "engage_combat"; stance: AiStance; targetName?: string }
  | { do: "throw_grenade"; zone?: ZoneId; kind?: GrenadeType }
  | { do: "select_weapon"; weapon: WeaponId }
  | { do: "ping_callout"; zone: ZoneId; label: string }
  | { do: "send_radio"; text: string }
  | { do: "set_camera_mode"; mode: CameraMode }
  | { do: "modify_rules"; patch: Partial<GameMods>; summary?: string }
  | { do: "spawn_object"; kind: MapObjectKind; zone?: ZoneId; x?: number; z?: number }
  | { do: "clear_objects"; kind?: MapObjectKind }
  | { do: "apply_preset"; preset: string }
  | { do: "reset_mods" };

export interface AiOutcome {
  status: "ok" | "refused";
  note: string;
}

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export type ClientMessage =
  | { type: "join"; name: string; team?: Team | "auto"; token?: string }
  | { type: "pov"; seat: string }
  | { type: "input"; input: PlayerInput }
  | { type: "weapon"; weapon: WeaponId }
  | { type: "grenade" }
  | { type: "ping"; label?: string }
  | { type: "radio"; text: string }
  | { type: "mod_text"; text: string }
  | { type: "mod_patch"; patch: Partial<GameMods>; summary?: string }
  | { type: "spawn_object"; kind: MapObjectKind; zone?: ZoneId; x?: number; z?: number }
  | { type: "apply_preset"; preset: string }
  | { type: "reset_mods" }
  | { type: "start"; mode?: GameMode; botsPerTeam?: number; botSkill?: BotSkill }
  | { type: "switch_team"; team: Team }
  | { type: "stream-answer"; id: string; sdp?: string; error?: string }
  | { type: "voice"; on: boolean }
  | { type: "speaking"; on: boolean; ai?: boolean }
  | { type: "rtc"; to: string; signal: unknown };

export type ServerMessage =
  | { type: "welcome"; playerId: string; token: string; room: string }
  | { type: "snapshot"; snapshot: Snapshot }
  | { type: "stream-offer"; id: string; sdp: string; iceServers?: IceServer[] }
  | { type: "trace"; trace: Trace }
  | { type: "voice-peers"; ids: string[]; iceServers?: IceServer[] }
  | { type: "rtc"; from: string; signal: unknown }
  | { type: "error"; message: string; fatal?: boolean };
