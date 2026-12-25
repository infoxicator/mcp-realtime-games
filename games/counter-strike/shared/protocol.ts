export const TEAMS = ["wardens", "raiders"] as const;
export type Team = (typeof TEAMS)[number];

export const TEAM_CHOICES = ["squad", "balanced", "wardens", "raiders"] as const;
export type TeamChoice = (typeof TEAM_CHOICES)[number];

export const WEAPONS = [
  "rifle",
  "carbine",
  "sniper",
  "shotgun",
  "deagle",
  "rocket_launcher",
  "laser_blade",
] as const;
export type WeaponId = (typeof WEAPONS)[number];

export const STANDARD_WEAPONS: readonly WeaponId[] = ["rifle", "carbine", "sniper", "shotgun", "deagle"];

export const GRENADES = ["frag", "cluster", "smoke", "flash", "impulse"] as const;
export type GrenadeType = (typeof GRENADES)[number];

export const ATMOSPHERES = ["sunfall", "sunset", "night_ops", "cyber_neon", "sandstorm"] as const;
export type AtmosphereId = (typeof ATMOSPHERES)[number];

export const TRACER_STYLES = ["classic", "neon_laser", "rainbow", "plasma"] as const;
export type TracerStyle = (typeof TRACER_STYLES)[number];

export const MAP_OBJECT_KINDS = [
  "ramp",
  "stairs",
  "platform",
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

export interface PlayerModOverride {
  weapon?: WeaponId;
  moveSpeed?: number;
  jumpPower?: number;
  scale?: number;
  damageMultiplier?: number;
  infiniteAmmo?: boolean;
}

export interface GameMods {
  gravity: number; // 0.15..2.5
  moveSpeed: number; // 0.5..2.5
  jumpPower: number; // 0.5..3.0
  playerScale: number; // 0.35..2.2
  bunnyHop: boolean;
  damageMultiplier: number; // 0.25..5.0
  fireRateMultiplier: number; // 0.5..4.0
  infiniteAmmo: boolean;
  noRecoil: boolean;
  headshotsOnly: boolean;
  vampiricHealing: boolean;
  bigHeadMode: boolean;
  grenadesEnabled: boolean;
  grenadeKey: string; // single uppercase letter, default "G"
  grenadeType: GrenadeType;
  grenadeCooldown: number; // 1..20s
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
  w: number;
  h: number;
  d: number;
  rotY: number; // radians, for oriented ramps/stairs/walls
  color?: string;
  bouncePower?: number;
  team?: Team;
  hp: number;
  maxHp: number;
  createdBy: string;
  zone: ZoneId;
  spawnedAt: number;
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
  fuseLeft: number;
  detonated: boolean;
  smokeLeft: number;
}

export interface RocketEntity {
  id: string;
  ownerId: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

export interface BombState {
  status: "carried" | "planted" | "defused" | "detonated";
  site: "A" | "B" | null;
  x: number;
  y: number;
  z: number;
  carrierId: string | null;
  carrierName: string | null;
  timer: number;
  defuseProgress: number; // 0..1
  defuserId: string | null;
}

export interface LastSeenMarker {
  playerId: string;
  name: string;
  team: Team;
  x: number;
  z: number;
  zone: ZoneId;
  at: number;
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
  scale: number;
  weapon: WeaponId;
  ammo: number;
  maxAmmo: number;
  reloading: number;
  grenadeCd: number;
  respawnIn: number;
  kills: number;
  deaths: number;
  assists: number;
  zone: ZoneId;
  speaking: boolean;
  flashed: number;
  muzzleFlash: number;
  hitFlash: number; // 0..1 visual hit feedback
  deathTime: number; // seconds since death (for falling animation)
  crouching: boolean;
  scoped: boolean;
  spotted: boolean; // whether viewer/squad currently sees this player
  seenDirectly?: boolean; // whether THIS viewer personally has direct LOS (not just squad radar)
  hidden?: boolean; // true when enemy is unspotted and coordinates are suppressed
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
  hitSurface?: "wall" | "ground" | "player" | "object";
  headshot?: boolean;
  tracer: TracerStyle;
  at: number;
}

export interface ExplosionEvent {
  id: number;
  kind: GrenadeType | "barrel" | "bomb" | "rocket";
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

export interface ModHistoryEntry {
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
  aiConnected: boolean;
  aiVisionLive: boolean;
  cameraMode: CameraMode;
  damageFromYaw: number | null; // world angle toward last attacker (for directional damage arc)
  damageFlash: number; // 0..1
  players: PlayerSnapshot[];
  lastSeen: LastSeenMarker[];
  objects: DynamicMapObject[];
  grenades: GrenadeEntity[];
  rockets: RocketEntity[];
  bomb: BombState | null;
  mods: GameMods;
  shots: ShotEvent[];
  explosions: ExplosionEvent[];
  kills: KillEvent[];
  pings: PingEvent[];
  radio: RadioMessage[];
  modFeed: ModAnnouncement[];
  modHistory: ModHistoryEntry[];
}

export interface PlayerInput {
  forward: number; // -1..1
  right: number; // -1..1
  yaw: number;
  pitch: number;
  jump: boolean;
  crouch: boolean;
  fire: boolean;
  firePressed?: boolean;
  reload: boolean;
  scoped: boolean;
  interact: boolean;
  aimPoint?: Vec3;
}

export interface SpawnObjectSpec {
  kind: MapObjectKind;
  zone?: ZoneId;
  x?: number;
  y?: number;
  z?: number;
  w?: number;
  h?: number;
  d?: number;
  rotY?: number;
  color?: string;
  bouncePower?: number;
  nearPlayer?: string;
  atCrosshair?: boolean;
  preferRoof?: boolean;
}

export type AiCommand =
  | { do: "move_to_zone"; zone: ZoneId }
  | { do: "follow_teammate"; name?: string }
  | { do: "hold_angle"; zone: ZoneId; watchZone?: ZoneId }
  | { do: "engage_combat"; stance: AiStance; targetName?: string }
  | { do: "throw_grenade"; zone?: ZoneId; kind?: GrenadeType; x?: number; z?: number }
  | { do: "select_weapon"; weapon: WeaponId }
  | { do: "ping_callout"; zone: ZoneId; label: string; x?: number; z?: number }
  | { do: "send_radio"; text: string; all?: boolean }
  | { do: "set_camera_mode"; mode: CameraMode }
  | { do: "apply_mod_text"; request: string; playerName?: string }
  | { do: "modify_rules"; patch: Partial<GameMods>; summary?: string }
  | { do: "modify_player"; playerName?: string; override: PlayerModOverride; summary?: string }
  | { do: "spawn_object"; spec: SpawnObjectSpec }
  | { do: "clear_objects"; kind?: MapObjectKind }
  | { do: "apply_preset"; preset: string }
  | { do: "undo_mod" }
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
  | { type: "join"; name: string; team?: TeamChoice; token?: string }
  | { type: "pov"; seat: string }
  | { type: "input"; input: PlayerInput }
  | { type: "weapon"; weapon: WeaponId }
  | { type: "grenade"; kind?: GrenadeType }
  | { type: "ping"; label?: string; x?: number; z?: number }
  | { type: "radio"; text: string; all?: boolean }
  | { type: "mod_text"; text: string; aimPoint?: Vec3 }
  | { type: "mod_patch"; patch: Partial<GameMods>; summary?: string }
  | { type: "spawn_object"; spec: SpawnObjectSpec }
  | { type: "apply_preset"; preset: string }
  | { type: "undo_mod" }
  | { type: "reset_mods" }
  | { type: "start"; mode?: GameMode; botsPerTeam?: number; botSkill?: BotSkill }
  | { type: "switch_team"; team: Team }
  | { type: "stream-answer"; id: string; sdp?: string; error?: string }
  | { type: "vision-live"; live: boolean }
  | { type: "voice"; on: boolean }
  | { type: "speaking"; on: boolean; ai?: boolean }
  | { type: "rtc"; to: string; signal: unknown };

export type ServerMessage =
  | { type: "welcome"; playerId: string; token: string; room: string; team: Team }
  | { type: "snapshot"; snapshot: Snapshot }
  | { type: "stream-offer"; id: string; sdp: string; iceServers?: IceServer[] }
  | { type: "trace"; trace: Trace }
  | { type: "voice-peers"; ids: string[]; iceServers?: IceServer[] }
  | { type: "rtc"; from: string; signal: unknown }
  | { type: "error"; message: string; fatal?: boolean };
