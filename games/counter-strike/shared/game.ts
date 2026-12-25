import {
  BOMB_SITES,
  CROUCH_EYE_HEIGHT,
  EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  TEAM_SPAWNS,
  ZONE_DEFS,
  dynamicObjectBoxes,
  dynamicObjectRamps,
  findPath,
  hasLineOfSight,
  raycastMap,
  raycastMapHit,
  resolveMovement,
  zoneAt,
  zoneCenter,
  type Box3D,
  type RampSurface,
} from "./map";
import { DEFAULT_MODS, MOD_PRESETS, mergeMods, parseModCommands } from "./mods";
import {
  AI_CALLSIGN,
  AI_PLAYER_ID,
  ZONES,
  type AiCommand,
  type AiOutcome,
  type AiStance,
  type BombState,
  type BotSkill,
  type CameraMode,
  type DynamicMapObject,
  type ExplosionEvent,
  type GameMode,
  type GameMods,
  type GrenadeEntity,
  type GrenadeType,
  type KillEvent,
  type LastSeenMarker,
  type MapObjectKind,
  type ModAnnouncement,
  type ModHistoryEntry,
  type PingEvent,
  type PlayerInput,
  type PlayerModOverride,
  type PlayerSnapshot,
  type RadioMessage,
  type RocketEntity,
  type ShotEvent,
  type Snapshot,
  type SpawnObjectSpec,
  type Team,
  type TeamChoice,
  type Vec3,
  type WeaponId,
  type ZoneId,
} from "./protocol";
import { GRENADE_SPECS, WEAPON_SPECS } from "./weapons";

const BASE_GRAVITY = 22.0;
const BASE_MOVE_SPEED = 7.4;
const BASE_JUMP_VELOCITY = 8.4;
const RESPAWN_SECONDS = 3.0;
const TDM_TARGET_KILLS = 40;
const TDM_DURATION = 12 * 60;
const BREACH_ROUND_DURATION = 110;
const BREACH_TARGET_ROUNDS = 5;
const BOMB_FUSE = 35;
const MAX_GRENADE_THROW_RANGE = 19.5;

const BOT_NAMES: Record<Team, string[]> = {
  wardens: ["Rook", "Valkyrie", "Cipher", "Pulse", "Frost"],
  raiders: ["Dune", "Ash", "Bolt", "Viper", "Scorpion"],
};

const SKILL_PROFILE: Record<BotSkill, { spread: number; fireProb: number }> = {
  easy: { spread: 0.14, fireProb: 0.45 },
  medium: { spread: 0.075, fireProb: 0.72 },
  hard: { spread: 0.035, fireProb: 0.92 },
};

interface InternalPlayer {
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
  ammoByWeapon: Partial<Record<WeaponId, number>>;
  reloading: number;
  fireCd: number;
  grenadeCd: number;
  respawnIn: number;
  kills: number;
  deaths: number;
  assists: number;
  speaking: boolean;
  flashed: number;
  muzzleFlash: number;
  hitFlash: number;
  deathTime: number;
  lastDamageFromYaw: number | null;
  damageFlash: number;
  crouching: boolean;
  scoped: boolean;
  grounded: boolean;
  prevFireHeld: boolean;
  input: PlayerInput;
  aimPoint?: Vec3;
  // Bot & AI brain state
  path: { x: number; z: number }[];
  repathAt: number;
  strafeDir: number;
  strafeFlipAt: number;
  alertUntil: number;
  alertYaw: number;
  aiOrder?: string;
  aiGoalZone?: ZoneId;
  aiWatchZone?: ZoneId;
  aiFollowName?: string;
  aiStance: AiStance;
  aiTargetName?: string;
  pendingThrow?: { x: number; z: number; zone?: ZoneId; kind?: GrenadeType };
  lastDamagedBy: Map<string, number>;
}

interface HistorySnapshot {
  entry: ModHistoryEntry;
  wallAt: number;
  mods: GameMods;
  objects: DynamicMapObject[];
  overrides: [string, PlayerModOverride][];
  weapons: [string, WeaponId][];
}

const GRENADE_FIXED_DT = 0.05;

const emptyInput = (): PlayerInput => ({
  forward: 0,
  right: 0,
  yaw: 0,
  pitch: 0,
  jump: false,
  crouch: false,
  fire: false,
  firePressed: false,
  reload: false,
  scoped: false,
  interact: false,
});

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lookDir(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

function yawTo(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

function defaultObjectDims(kind: MapObjectKind): { w: number; h: number; d: number } {
  switch (kind) {
    case "ramp":
      return { w: 3.4, h: 2.6, d: 6.2 };
    case "stairs":
      return { w: 3.2, h: 2.8, d: 5.8 };
    case "platform":
      return { w: 5.0, h: 0.45, d: 5.0 };
    case "wall":
      return { w: 4.4, h: 2.8, d: 0.9 };
    case "crate":
      return { w: 2.2, h: 2.1, d: 2.2 };
    case "explosive_barrel":
      return { w: 1.0, h: 1.35, d: 1.0 };
    case "jump_pad":
      return { w: 2.8, h: 0.25, d: 2.8 };
    case "heal_zone":
      return { w: 6.0, h: 0.2, d: 6.0 };
    case "turret":
      return { w: 1.1, h: 1.4, d: 1.1 };
  }
}

export class BreachpointGame {
  room: string;
  tick = 0;
  now = 0;
  phase: Snapshot["phase"] = "lobby";
  mode: GameMode = "tdm";
  round = 1;
  timeLeft = TDM_DURATION;
  roundEndTimer = 0;
  targetKills = TDM_TARGET_KILLS;
  scores: Record<Team, number> = { wardens: 0, raiders: 0 };
  winner: Team | null = null;
  aiConnected = false;
  aiVisionLive = false;
  cameraMode: CameraMode = "first_person";
  mods: GameMods = { ...DEFAULT_MODS };

  players = new Map<string, InternalPlayer>();
  playerOverrides = new Map<string, PlayerModOverride>();
  objects: DynamicMapObject[] = [];
  grenades: GrenadeEntity[] = [];
  rockets: RocketEntity[] = [];
  bomb: BombState | null = null;

  private lastSeenByTeam: Record<Team, Map<string, LastSeenMarker>> = {
    wardens: new Map(),
    raiders: new Map(),
  };
  private directLosByViewer = new Map<string, Set<string>>();
  private grenadeAcc = new Map<string, number>();
  private shots: ShotEvent[] = [];
  private explosions: ExplosionEvent[] = [];
  private kills: KillEvent[] = [];
  private pings: PingEvent[] = [];
  private radio: RadioMessage[] = [];
  private modFeed: ModAnnouncement[] = [];
  private history: HistorySnapshot[] = [];
  private nextEventId = 1;
  private nextObjId = 1;
  private nextGrenadeId = 1;
  private nextRocketId = 1;
  private spawnCounter: Record<Team, number> = { wardens: 0, raiders: 0 };
  private breachTargetSite: "A" | "B" = "A";
  private rng: () => number;

  constructor(room: string, rng: () => number = Math.random) {
    this.room = room;
    this.rng = rng;
    this.ensureAiPlayer();
    this.syncBots();
  }

  private ensureAiPlayer(): InternalPlayer {
    const existing = this.players.get(AI_PLAYER_ID);
    if (existing) return existing;
    const ai = this.createPlayer(AI_PLAYER_ID, AI_CALLSIGN, "wardens", "ai");
    ai.weapon = "carbine";
    ai.ammoByWeapon.carbine = WEAPON_SPECS.carbine.magSize;
    ai.aiOrder = "Ready — awaiting orders";
    ai.aiStance = "support";
    this.players.set(AI_PLAYER_ID, ai);
    return ai;
  }

  private effectiveScale(p: InternalPlayer): number {
    return this.playerOverrides.get(p.id)?.scale ?? this.mods.playerScale;
  }

  private effectiveSpeed(p: InternalPlayer): number {
    return this.playerOverrides.get(p.id)?.moveSpeed ?? this.mods.moveSpeed;
  }

  private effectiveJump(p: InternalPlayer): number {
    return this.playerOverrides.get(p.id)?.jumpPower ?? this.mods.jumpPower;
  }

  private effectiveDamageMult(p: InternalPlayer): number {
    return this.playerOverrides.get(p.id)?.damageMultiplier ?? this.mods.damageMultiplier;
  }

  private hasInfiniteAmmo(p: InternalPlayer): boolean {
    return Boolean(this.playerOverrides.get(p.id)?.infiniteAmmo || this.mods.infiniteAmmo);
  }

  private getAmmo(p: InternalPlayer, w: WeaponId = p.weapon): number {
    if (p.ammoByWeapon[w] === undefined) p.ammoByWeapon[w] = WEAPON_SPECS[w].magSize;
    return p.ammoByWeapon[w]!;
  }

  private setAmmo(p: InternalPlayer, amount: number, w: WeaponId = p.weapon) {
    p.ammoByWeapon[w] = Math.max(0, Math.min(WEAPON_SPECS[w].magSize, amount));
  }

  private createPlayer(id: string, name: string, team: Team, kind: InternalPlayer["kind"]): InternalPlayer {
    const weapon: WeaponId = this.mods.forceWeapon ?? (team === "wardens" ? "carbine" : "rifle");
    const sp = this.pickSpawn(team);
    const yaw = team === "wardens" ? Math.PI : 0;
    return {
      id,
      name,
      team,
      kind,
      connected: kind !== "human",
      alive: true,
      hp: 100,
      maxHp: 100,
      armor: 100,
      x: sp.x,
      y: sp.y,
      z: sp.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw,
      pitch: 0,
      weapon,
      ammoByWeapon: { [weapon]: WEAPON_SPECS[weapon].magSize },
      reloading: 0,
      fireCd: 0,
      grenadeCd: 0,
      respawnIn: 0,
      kills: 0,
      deaths: 0,
      assists: 0,
      speaking: false,
      flashed: 0,
      muzzleFlash: 0,
      hitFlash: 0,
      deathTime: 0,
      lastDamageFromYaw: null,
      damageFlash: 0,
      crouching: false,
      scoped: false,
      grounded: true,
      prevFireHeld: false,
      input: { ...emptyInput(), yaw },
      path: [],
      repathAt: 0,
      strafeDir: this.rng() < 0.5 ? -1 : 1,
      strafeFlipAt: 0,
      alertUntil: 0,
      alertYaw: yaw,
      aiStance: "aggressive",
      lastDamagedBy: new Map(),
    };
  }

  private pickSpawn(team: Team): Vec3 {
    const list = TEAM_SPAWNS[team];
    const idx = this.spawnCounter[team]++ % list.length;
    const base = list[idx];
    return { x: base.x + (this.rng() - 0.5) * 0.8, y: base.y, z: base.z + (this.rng() - 0.5) * 0.8 };
  }

  private respawnPlayer(p: InternalPlayer) {
    const sp = this.pickSpawn(p.team);
    p.alive = true;
    p.hp = p.maxHp;
    p.armor = 100;
    p.x = sp.x;
    p.y = sp.y;
    p.z = sp.z;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.yaw = p.team === "wardens" ? Math.PI : 0;
    p.pitch = 0;
    const personalWeapon = this.playerOverrides.get(p.id)?.weapon;
    if (personalWeapon) p.weapon = personalWeapon;
    else if (this.mods.forceWeapon) p.weapon = this.mods.forceWeapon;
    p.ammoByWeapon = { [p.weapon]: WEAPON_SPECS[p.weapon].magSize };
    p.reloading = 0;
    p.fireCd = 0;
    p.grenadeCd = 0;
    p.respawnIn = 0;
    p.flashed = 0;
    p.muzzleFlash = 0;
    p.hitFlash = 0;
    p.deathTime = 0;
    p.damageFlash = 0;
    p.scoped = false;
    p.grounded = true;
    p.path = [];
    p.lastDamagedBy.clear();
  }

  joinHuman(id: string, name: string, requestedTeam: TeamChoice = "squad"): InternalPlayer {
    const cleanName = name.trim().slice(0, 20) || "Operator";
    const existing = this.players.get(id);
    if (existing) {
      existing.name = cleanName;
      existing.connected = true;
      if (requestedTeam === "wardens" || requestedTeam === "raiders") existing.team = requestedTeam;
      else if (requestedTeam === "squad") existing.team = this.ensureAiPlayer().team;
      this.syncBots();
      return existing;
    }

    const aiTeam = this.ensureAiPlayer().team;
    const humans = [...this.players.values()].filter((p) => p.kind === "human");
    let team: Team;
    if (requestedTeam === "wardens" || requestedTeam === "raiders") {
      team = requestedTeam;
    } else if (requestedTeam === "squad") {
      // Co-op squad: EVERY friend choosing "squad" plays WITH AGENT-1!
      team = aiTeam;
    } else {
      // Balanced PvP
      const wCount = humans.filter((h) => h.team === "wardens").length;
      const rCount = humans.filter((h) => h.team === "raiders").length;
      team = wCount <= rCount ? "wardens" : "raiders";
    }

    const player = this.createPlayer(id, cleanName, team, "human");
    player.connected = true;
    this.players.set(id, player);
    this.syncBots();
    return player;
  }

  leaveHuman(id: string) {
    const p = this.players.get(id);
    if (!p || p.kind !== "human") return;
    p.connected = false;
    this.players.delete(id);
    this.syncBots();
  }

  switchTeam(id: string, team: Team) {
    const p = this.players.get(id);
    if (!p) return;
    p.team = team;
    const humans = [...this.players.values()].filter((pl) => pl.kind === "human");
    if (p.kind === "human" && humans.length === 1) {
      const ai = this.ensureAiPlayer();
      ai.team = team;
      this.respawnPlayer(ai);
    }
    this.respawnPlayer(p);
    this.syncBots();
  }

  setAiConnected(connected: boolean) {
    this.aiConnected = connected;
    if (!connected) this.aiVisionLive = false;
    const ai = this.ensureAiPlayer();
    ai.connected = connected;
    ai.name = connected ? AI_CALLSIGN : "AGENT-1 [AUTOPILOT]";
  }

  setAiVisionLive(live: boolean) {
    this.aiVisionLive = live && this.aiConnected;
  }

  setSpeaking(playerId: string, on: boolean) {
    const p = this.players.get(playerId);
    if (p) p.speaking = on;
  }

  syncBots() {
    const desired = this.mods.botsPerTeam;
    for (const team of ["wardens", "raiders"] as const) {
      const nonBots = [...this.players.values()].filter((p) => p.team === team && p.kind !== "bot");
      const bots = [...this.players.values()].filter((p) => p.team === team && p.kind === "bot");
      // Fill up to `desired` per team (keeping opposing team matched in headcount during co-op!)
      const otherTeam: Team = team === "wardens" ? "raiders" : "wardens";
      const otherNonBots = [...this.players.values()].filter((p) => p.team === otherTeam && p.kind !== "bot").length;
      const targetTeamSize = desired === 0 ? 0 : Math.max(desired, otherNonBots);
      const neededBots = desired === 0 ? 0 : Math.min(5, Math.max(0, targetTeamSize - nonBots.length));

      if (bots.length > neededBots) {
        for (const extra of bots.slice(neededBots)) this.players.delete(extra.id);
      } else if (bots.length < neededBots) {
        const usedNames = new Set([...this.players.values()].map((p) => p.name));
        let idx = 0;
        while ([...this.players.values()].filter((p) => p.team === team && p.kind === "bot").length < neededBots && idx < 10) {
          const baseName = BOT_NAMES[team][idx % BOT_NAMES[team].length];
          const botName = `${baseName} [Bot]`;
          const botId = `bot-${team}-${idx}`;
          idx++;
          if (this.players.has(botId) || usedNames.has(botName)) continue;
          const bot = this.createPlayer(botId, botName, team, "bot");
          const weapons: WeaponId[] = ["rifle", "carbine", "shotgun", "sniper"];
          bot.weapon = this.mods.forceWeapon ?? weapons[idx % weapons.length];
          bot.ammoByWeapon[bot.weapon] = WEAPON_SPECS[bot.weapon].magSize;
          this.players.set(botId, bot);
        }
      }
    }
  }

  startMatch(options?: { mode?: GameMode; botsPerTeam?: number; botSkill?: BotSkill }) {
    if (options?.mode) this.mode = options.mode;
    if (typeof options?.botsPerTeam === "number") this.mods = mergeMods(this.mods, { botsPerTeam: options.botsPerTeam });
    if (options?.botSkill) this.mods = mergeMods(this.mods, { botSkill: options.botSkill });

    this.phase = "playing";
    this.round = 1;
    this.scores = { wardens: 0, raiders: 0 };
    this.winner = null;
    this.targetKills = this.mode === "tdm" ? TDM_TARGET_KILLS : BREACH_TARGET_ROUNDS;
    this.timeLeft = this.mode === "tdm" ? TDM_DURATION : BREACH_ROUND_DURATION;
    this.grenades = [];
    this.rockets = [];
    this.kills = [];
    this.pings = [];
    this.lastSeenByTeam.wardens.clear();
    this.lastSeenByTeam.raiders.clear();
    this.syncBots();

    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      p.assists = 0;
      this.respawnPlayer(p);
    }

    this.setupBombForRound();
    this.pushRadio(
      "SYSTEM",
      "all",
      `Match live — ${this.mode === "tdm" ? "Team Deathmatch (first to 40)" : "Breach Defusal (first to 5 rounds)"}`,
    );
  }

  private setupBombForRound() {
    if (this.mode !== "breach") {
      this.bomb = null;
      return;
    }
    this.breachTargetSite = this.rng() < 0.5 ? "A" : "B";
    const raiders = [...this.players.values()].filter((p) => p.team === "raiders" && p.alive);
    const carrier = raiders[0] ?? null;
    this.bomb = {
      status: "carried",
      site: null,
      x: carrier?.x ?? 0,
      y: 0.2,
      z: carrier?.z ?? 29,
      carrierId: carrier?.id ?? null,
      carrierName: carrier?.name ?? null,
      timer: BOMB_FUSE,
      defuseProgress: 0,
      defuserId: null,
    };
  }

  private startNextBreachRound() {
    this.round++;
    this.phase = "playing";
    this.timeLeft = BREACH_ROUND_DURATION;
    this.grenades = [];
    this.rockets = [];
    this.lastSeenByTeam.wardens.clear();
    this.lastSeenByTeam.raiders.clear();
    for (const p of this.players.values()) this.respawnPlayer(p);
    this.setupBombForRound();
  }

  setInput(playerId: string, input: PlayerInput) {
    const p = this.players.get(playerId);
    if (!p || p.kind !== "human") return;
    const fireHeld = Boolean(input.fire);
    const edgePress = Boolean(input.firePressed) || (fireHeld && !p.prevFireHeld);
    p.prevFireHeld = fireHeld;
    p.input = {
      forward: Math.max(-1, Math.min(1, Number(input.forward) || 0)),
      right: Math.max(-1, Math.min(1, Number(input.right) || 0)),
      yaw: Number.isFinite(input.yaw) ? input.yaw : p.yaw,
      pitch: Math.max(-1.42, Math.min(1.42, Number(input.pitch) || 0)),
      jump: Boolean(input.jump),
      crouch: Boolean(input.crouch),
      fire: fireHeld,
      firePressed: edgePress,
      reload: Boolean(input.reload),
      scoped: Boolean(input.scoped),
      interact: Boolean(input.interact),
      aimPoint: input.aimPoint,
    };
    if (input.aimPoint && Number.isFinite(input.aimPoint.x) && Number.isFinite(input.aimPoint.z)) {
      p.aimPoint = {
        x: Math.max(-34, Math.min(34, input.aimPoint.x)),
        y: Math.max(0, Math.min(12, input.aimPoint.y)),
        z: Math.max(-34, Math.min(34, input.aimPoint.z)),
      };
    }
    p.yaw = p.input.yaw;
    p.pitch = p.input.pitch;
  }

  selectWeapon(playerId: string, weapon: WeaponId): boolean {
    const p = this.players.get(playerId);
    if (!p || !WEAPON_SPECS[weapon]) return false;
    const personalWeapon = this.playerOverrides.get(playerId)?.weapon;
    if (this.mods.forceWeapon && this.mods.forceWeapon !== weapon && personalWeapon !== weapon) return false;
    if (p.weapon === weapon) return true; // Prevent free magazine refill by reselecting!
    p.weapon = weapon;
    if (p.ammoByWeapon[weapon] === undefined) p.ammoByWeapon[weapon] = WEAPON_SPECS[weapon].magSize;
    p.reloading = 0;
    p.scoped = false;
    return true;
  }

  throwGrenade(playerId: string, overrideType?: GrenadeType, targetPos?: { x: number; z: number }): boolean {
    if (!this.mods.grenadesEnabled) return false;
    const p = this.players.get(playerId);
    if (!p || !p.alive || p.grenadeCd > 0) return false;

    const kind = overrideType ?? this.mods.grenadeType;
    const spec = GRENADE_SPECS[kind];
    let dir: Vec3;
    let throwSpeed = spec.throwSpeed;

    if (targetPos) {
      const dx = targetPos.x - p.x;
      const dz = targetPos.z - p.z;
      const dist = Math.max(1, Math.hypot(dx, dz));
      // Ballistic tuning so grenade lands right near targetPos!
      const g = BASE_GRAVITY * this.mods.gravity * 0.8;
      const flightT = Math.min(spec.fuseTime * 0.9, Math.max(0.55, dist / 14));
      const horizSpeed = Math.min(spec.throwSpeed * 1.15, dist / flightT);
      const vy = Math.max(3.2, Math.min(11.5, 0.5 * g * flightT - 0.8 / flightT));
      const len = Math.hypot(dx, dz) || 1;
      this.grenades.push({
        id: `g-${this.nextGrenadeId++}`,
        kind,
        ownerId: p.id,
        team: p.team,
        x: p.x + (dx / len) * 0.65,
        y: p.y + EYE_HEIGHT * this.effectiveScale(p) - 0.12,
        z: p.z + (dz / len) * 0.65,
        vx: (dx / len) * horizSpeed,
        vy,
        vz: (dz / len) * horizSpeed,
        fuseLeft: Math.min(spec.fuseTime, Math.max(0.7, flightT + 0.15)),
        detonated: false,
        smokeLeft: 0,
      });
      p.grenadeCd = this.mods.grenadeCooldown;
      return true;
    }

    const look = lookDir(p.yaw, p.pitch);
    dir = { x: look.x, y: Math.max(0.18, look.y + 0.24), z: look.z };
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    this.grenades.push({
      id: `g-${this.nextGrenadeId++}`,
      kind,
      ownerId: p.id,
      team: p.team,
      x: p.x + (dir.x / len) * 0.7,
      y: p.y + EYE_HEIGHT * this.effectiveScale(p) - 0.15,
      z: p.z + (dir.z / len) * 0.7,
      vx: (dir.x / len) * throwSpeed + p.vx * 0.25,
      vy: (dir.y / len) * throwSpeed,
      vz: (dir.z / len) * throwSpeed + p.vz * 0.25,
      fuseLeft: spec.fuseTime,
      detonated: false,
      smokeLeft: 0,
    });
    p.grenadeCd = this.mods.grenadeCooldown;
    return true;
  }

  ping(playerId: string, zone?: ZoneId, label = "Enemy spotted!", x?: number, z?: number): PingEvent | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    const pos =
      typeof x === "number" && typeof z === "number"
        ? { x, z }
        : zone
          ? zoneCenter(zone)
          : p.aimPoint
            ? { x: p.aimPoint.x, z: p.aimPoint.z }
            : { x: p.x - Math.sin(p.yaw) * 8, z: p.z - Math.cos(p.yaw) * 8 };
    const ping: PingEvent = {
      id: this.nextEventId++,
      authorId: p.id,
      authorName: p.name,
      team: p.team,
      x: pos.x,
      y: 0.2,
      z: pos.z,
      zone: zone ?? zoneAt(pos.x, pos.z),
      label: label.slice(0, 48),
      expiresAt: this.now + 8.5,
    };
    this.pings.push(ping);
    if (this.pings.length > 10) this.pings.shift();
    return ping;
  }

  pushRadio(fromName: string, team: Team | "all", text: string, fromId = "system") {
    this.radio.push({
      id: this.nextEventId++,
      fromId,
      fromName,
      team,
      text: text.trim().slice(0, 140),
      at: this.now,
    });
    if (this.radio.length > 18) this.radio.shift();
  }

  private pushHistory(by: string, summary: string, mergeVoiceTurn = false) {
    const cleanSummary = summary.slice(0, 120);
    const wallNow = Date.now();
    // Group sequential Voice tool calls issued in the same spoken request into ONE Undo transaction!
    if (mergeVoiceTurn && by === "ChatGPT" && this.history.length > 0) {
      const top = this.history[this.history.length - 1];
      if (top.entry.by === "ChatGPT" && Math.abs(this.now - top.entry.at) <= 6.0 && wallNow - top.wallAt <= 6000) {
        top.entry.summary = `${top.entry.summary} · ${cleanSummary}`.slice(0, 140);
        top.entry.at = this.now;
        top.wallAt = wallNow;
        return;
      }
    }
    const entry: ModHistoryEntry = { id: this.nextEventId++, by, summary: cleanSummary, at: this.now };
    this.history.push({
      entry,
      wallAt: wallNow,
      mods: { ...this.mods },
      objects: this.objects.map((o) => ({ ...o })),
      overrides: [...this.playerOverrides.entries()].map(([k, v]) => [k, { ...v }]),
      weapons: [...this.players.values()].map((p) => [p.id, p.weapon]),
    });
    if (this.history.length > 15) this.history.shift();
  }

  private announceMod(by: string, summary: string) {
    this.modFeed.push({ id: this.nextEventId++, by, summary: summary.slice(0, 120), at: this.now });
    if (this.modFeed.length > 10) this.modFeed.shift();
  }

  undoLastMod(by: string): { ok: boolean; note: string } {
    const prev = this.history.pop();
    if (!prev) return { ok: false, note: "Nothing to undo." };
    this.mods = { ...prev.mods };
    this.objects = prev.objects.map((o) => ({ ...o }));
    this.playerOverrides = new Map(prev.overrides.map(([k, v]) => [k, { ...v }]));
    for (const [pid, w] of prev.weapons) {
      const p = this.players.get(pid);
      if (p) {
        p.weapon = w;
        if (p.ammoByWeapon[w] === undefined) p.ammoByWeapon[w] = WEAPON_SPECS[w].magSize;
        p.reloading = 0;
        p.scoped = false;
      }
    }
    this.syncBots();
    const note = `Undid: ${prev.entry.summary}`;
    this.announceMod(by, note);
    return { ok: true, note };
  }

  applyModPatch(by: string, patch: Partial<GameMods>, summary?: string, recordHistory = true, mergeVoiceTurn = false): string {
    const before = this.mods;
    const label =
      summary ||
      Object.keys(patch)
        .map((k) => `${k}=${String((mergeMods(before, patch) as unknown as Record<string, unknown>)[k])}`)
        .join(", ");
    if (recordHistory) this.pushHistory(by, label, mergeVoiceTurn);

    this.mods = mergeMods(this.mods, patch);
    if (this.mods.forceWeapon && this.mods.forceWeapon !== before.forceWeapon) {
      for (const p of this.players.values()) {
        p.weapon = this.mods.forceWeapon;
        p.ammoByWeapon[p.weapon] = WEAPON_SPECS[p.weapon].magSize;
        p.reloading = 0;
      }
    }
    if (this.mods.botsPerTeam !== before.botsPerTeam) this.syncBots();
    this.announceMod(by, label);
    return label;
  }

  applyPlayerOverride(
    by: string,
    playerId: string,
    override: PlayerModOverride,
    summary?: string,
    recordHistory = true,
    mergeVoiceTurn = false,
  ): { ok: boolean; note: string } {
    const target = this.players.get(playerId);
    if (!target) return { ok: false, note: "Target player not found." };
    const note = summary || `Upgraded ${target.name}`;
    if (recordHistory) this.pushHistory(by, note, mergeVoiceTurn);
    const cur = this.playerOverrides.get(playerId) ?? {};
    const merged: PlayerModOverride = { ...cur, ...override };
    this.playerOverrides.set(playerId, merged);
    if (override.weapon && WEAPON_SPECS[override.weapon]) {
      target.weapon = override.weapon;
      target.ammoByWeapon[override.weapon] = WEAPON_SPECS[override.weapon].magSize;
      target.reloading = 0;
    }
    this.announceMod(by, note);
    return { ok: true, note };
  }

  applyPreset(by: string, presetId: string): { ok: boolean; note: string } {
    const preset = MOD_PRESETS[presetId];
    if (!preset) return { ok: false, note: `Unknown preset "${presetId}".` };
    this.pushHistory(by, `Preset: ${preset.label}`);
    this.mods = mergeMods({ ...DEFAULT_MODS }, preset.mods);
    this.playerOverrides.clear();
    if (this.mods.forceWeapon) {
      for (const p of this.players.values()) {
        p.weapon = this.mods.forceWeapon;
        p.ammoByWeapon[p.weapon] = WEAPON_SPECS[p.weapon].magSize;
        p.reloading = 0;
      }
    }
    this.syncBots();
    this.announceMod(by, `Preset: ${preset.label} — ${preset.description}`);
    return { ok: true, note: `Applied preset ${preset.label}: ${preset.description}` };
  }

  resetMods(by: string): string {
    this.pushHistory(by, "Reset all mods");
    this.mods = { ...DEFAULT_MODS };
    this.objects = [];
    this.playerOverrides.clear();
    this.syncBots();
    this.announceMod(by, "Reset all live mods & cleared spawned objects");
    return "Reset to Classic Sunfall rules and cleared spawned map objects.";
  }

  spawnObject(
    by: string,
    team: Team | undefined,
    spec: SpawnObjectSpec,
    actor?: InternalPlayer | null,
    recordHistory = true,
    mergeVoiceTurn = false,
  ): DynamicMapObject {
    const dims = defaultObjectDims(spec.kind);
    let w = Math.max(0.6, Math.min(14, spec.w ?? dims.w));
    let h = Math.max(0.2, Math.min(8, spec.h ?? (spec.preferRoof ? 5.4 : dims.h)));
    let d = Math.max(0.6, Math.min(14, spec.d ?? (spec.preferRoof ? 8.5 : dims.d)));

    const refPlayer = spec.nearPlayer
      ? [...this.players.values()].find((p) => p.name.toLowerCase().includes(spec.nearPlayer!.toLowerCase())) ?? actor
      : actor;

    let fx: number;
    let fy = Math.max(0, Math.min(10, spec.y ?? 0));
    let fz: number;
    let rotY = spec.rotY ?? 0;

    const isRamp = spec.kind === "ramp" || spec.kind === "stairs";

    if (typeof spec.x === "number" && typeof spec.z === "number") {
      fx = spec.x;
      fz = spec.z;
    } else if (spec.atCrosshair && refPlayer) {
      // Server-authoritative raycast against REAL map walls, balconies & roofs (identical for Console and MCP!)
      const eyeY = refPlayer.y + EYE_HEIGHT * this.effectiveScale(refPlayer);
      const origin: Vec3 = { x: refPlayer.x, y: eyeY, z: refPlayer.z };
      const dir = lookDir(refPlayer.yaw, refPlayer.pitch);
      const extraBoxes = dynamicObjectBoxes(this.objects);
      const hit = raycastMapHit(origin, dir, 32, extraBoxes);

      if (isRamp && hit.box && hit.box.maxY > fy + 0.8) {
        // Anchor ramp HIGH END flush to the accessible rooftop edge so players walk straight onto the roof!
        h = spec.h ?? Math.max(2.4, Math.min(7.5, hit.box.maxY - fy));
        d = spec.d ?? Math.max(5.5, Math.min(11.5, h * 1.55));
        let nx = hit.normal.x;
        let nz = hit.normal.z;
        if (Math.hypot(nx, nz) < 0.1) {
          // Aimed at top face of roof: extend ramp back toward the player
          const vx = refPlayer.x - hit.point.x;
          const vz = refPlayer.z - hit.point.z;
          const vl = Math.hypot(vx, vz) || 1;
          nx = vx / vl;
          nz = vz / vl;
        }
        // High end sits flush into the roof edge (0.05m overlap) so there is zero gap visually or physically
        const highX = hit.point.x - nx * 0.05;
        const highZ = hit.point.z - nz * 0.05;
        fx = highX + nx * (d / 2);
        fz = highZ + nz * (d / 2);
        // Ramp local +Z rises from y to y+h; rotY maps local +Z to (-nx, -nz) (into the roof edge!)
        if (spec.rotY === undefined) rotY = Math.atan2(-nx, -nz);
      } else {
        const usePt = hit.dist < 31.5 ? hit.point : refPlayer.aimPoint;
        if (usePt) {
          fx = usePt.x + hit.normal.x * (isRamp ? d * 0.5 : 0.4);
          fz = usePt.z + hit.normal.z * (isRamp ? d * 0.5 : 0.4);
          if (spec.kind === "platform") fy = Math.max(usePt.y, 2.2);
        } else {
          const look = lookDir(refPlayer.yaw, 0);
          const ahead = isRamp ? d * 0.5 + 1.4 : 4.0;
          fx = refPlayer.x + look.x * ahead;
          fz = refPlayer.z + look.z * ahead;
        }
        if (spec.rotY === undefined) rotY = refPlayer.yaw + Math.PI;
      }
    } else if (spec.zone) {
      const pos = zoneCenter(spec.zone);
      const offset = (this.objects.length % 5) * 1.2 - 2.4;
      fx = pos.x + offset * 0.55;
      fz = pos.z + ((this.objects.length % 3) - 1) * 1.2;
    } else if (refPlayer) {
      const look = lookDir(refPlayer.yaw, 0);
      fx = refPlayer.x + look.x * 4.5;
      fz = refPlayer.z + look.z * 4.5;
      if (spec.rotY === undefined) rotY = refPlayer.yaw + Math.PI;
    } else {
      const pos = zoneCenter("MID");
      fx = pos.x;
      fz = pos.z;
    }

    fx = Math.max(-32.5, Math.min(32.5, fx));
    fz = Math.max(-32.5, Math.min(32.5, fz));

    const maxHp = spec.kind === "explosive_barrel" ? 45 : spec.kind === "turret" ? 140 : 400;
    const obj: DynamicMapObject = {
      id: `obj-${this.nextObjId++}`,
      kind: spec.kind,
      x: Number(fx.toFixed(2)),
      y: Number(fy.toFixed(2)),
      z: Number(fz.toFixed(2)),
      w: Number(w.toFixed(2)),
      h: Number(h.toFixed(2)),
      d: Number(d.toFixed(2)),
      rotY: Number(rotY.toFixed(3)),
      color: spec.color,
      bouncePower: spec.bouncePower,
      team,
      hp: maxHp,
      maxHp,
      createdBy: by,
      zone: zoneAt(fx, fz),
      spawnedAt: this.now,
      lastActionAt: 0,
    };

    const summary = `Built ${spec.kind.replace("_", " ")} at ${ZONE_DEFS[obj.zone].shortLabel}`;
    if (recordHistory) this.pushHistory(by, summary, mergeVoiceTurn);
    this.objects.push(obj);
    if (this.objects.length > 32) this.objects.shift();
    this.announceMod(by, summary);
    return obj;
  }

  clearObjects(by: string, kind?: MapObjectKind, recordHistory = true, mergeVoiceTurn = false): number {
    const before = this.objects.length;
    const summary = kind ? `Removed ${kind.replace("_", " ")}(s)` : "Cleared spawned objects";
    if (recordHistory) this.pushHistory(by, summary, mergeVoiceTurn);
    this.objects = kind ? this.objects.filter((o) => o.kind !== kind) : [];
    const removed = before - this.objects.length;
    this.announceMod(by, `${summary} (${removed})`);
    return removed;
  }

  applyModText(by: string, actorId: string | null, text: string, aimPoint?: Vec3): { ok: boolean; note: string } {
    const actions = parseModCommands(text);
    if (actions.length === 0) {
      return {
        ok: false,
        note: `Didn't understand "${text}". Try: "build a ramp here", "give me a rocket launcher", "add a trampoline", "make everyone tiny", "bind q to grenade", "spawn a jump pad in mid and a turret on A", "remove turrets", or "undo".`,
      };
    }

    const actor = actorId ? this.players.get(actorId) ?? null : null;
    if (actor && aimPoint) actor.aimPoint = aimPoint;

    if (actions.length === 1 && actions[0].type === "undo") return this.undoLastMod(by);
    if (actions.length === 1 && actions[0].type === "reset") return { ok: true, note: this.resetMods(by) };
    if (actions.length === 1 && actions[0].type === "preset") return this.applyPreset(by, actions[0].preset);

    // Record a single reversible undo snapshot for the entire multi-clause request!
    this.pushHistory(by, actions.map((a) => a.summary).join(" + "));
    const notes: string[] = [];

    for (const act of actions) {
      if (act.type === "patch") {
        notes.push(this.applyModPatch(by, act.patch, act.summary, false));
      } else if (act.type === "player_override" && actor) {
        const res = this.applyPlayerOverride(by, actor.id, act.override, `${actor.name}: ${act.summary}`, false);
        notes.push(res.note);
      } else if (act.type === "spawn") {
        const obj = this.spawnObject(by, actor?.team, act.spec, actor, false);
        notes.push(`Spawned ${obj.kind.replace("_", " ")} at ${ZONE_DEFS[obj.zone].shortLabel}`);
      } else if (act.type === "clear_objects") {
        const removed = this.clearObjects(by, act.kind, false);
        notes.push(`${act.summary} (${removed})`);
      } else if (act.type === "preset") {
        const res = this.applyPreset(by, act.preset);
        notes.push(res.note);
      } else if (act.type === "reset") {
        notes.push(this.resetMods(by));
      }
    }

    return { ok: true, note: notes.join(" · ") };
  }

  /** Shared fixed-timestep grenade physics step used identically by prediction & live simulation! */
  private stepGrenadeBody(
    body: { x: number; y: number; z: number; vx: number; vy: number; vz: number },
    dt: number,
    extraBoxes: Box3D[],
    extraRamps: RampSurface[],
  ) {
    const g = BASE_GRAVITY * this.mods.gravity * 0.8;
    body.vy -= g * dt;
    const nx = body.x + body.vx * dt;
    const ny = body.y + body.vy * dt;
    const nz = body.z + body.vz * dt;
    const res = resolveMovement(nx, ny, nz, 0.22, 0.22, extraBoxes, extraRamps);
    if (res.hitWall) {
      body.vx *= -0.45;
      body.vz *= -0.45;
    }
    body.x = res.x;
    body.z = res.z;
    if (ny <= res.floorY + 0.12) {
      body.y = res.floorY + 0.12;
      body.vy = Math.abs(body.vy) > 1.8 ? Math.abs(body.vy) * 0.42 : 0;
      body.vx *= 0.72;
      body.vz *= 0.72;
    } else {
      body.y = ny;
    }
  }

  /** Predict actual grenade detonation spot using identical fixed-step physics (jitter-proof!). */
  private canThrowGrenadeCleanly(
    p: InternalPlayer,
    target: { x: number; z: number },
    overrideType: GrenadeType | undefined,
    extraBoxes: Box3D[],
    extraRamps: RampSurface[],
  ): boolean {
    const dist = Math.hypot(target.x - p.x, target.z - p.z);
    if (dist > MAX_GRENADE_THROW_RANGE) return false;
    if (dist < 4.5) return true;

    const kind = overrideType ?? this.mods.grenadeType;
    const spec = GRENADE_SPECS[kind];
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const g = BASE_GRAVITY * this.mods.gravity * 0.8;
    const flightT = Math.min(spec.fuseTime * 0.9, Math.max(0.55, dist / 14));
    const horizSpeed = Math.min(spec.throwSpeed * 1.15, dist / flightT);
    const body = {
      x: p.x + (dx / len) * 0.65,
      y: p.y + EYE_HEIGHT * this.effectiveScale(p) - 0.12,
      z: p.z + (dz / len) * 0.65,
      vx: (dx / len) * horizSpeed,
      vy: Math.max(3.2, Math.min(11.5, 0.5 * g * flightT - 0.8 / flightT)),
      vz: (dz / len) * horizSpeed,
    };
    let fuse = Math.min(spec.fuseTime, Math.max(0.7, flightT + 0.15));

    while (fuse > 0) {
      this.stepGrenadeBody(body, GRENADE_FIXED_DT, extraBoxes, extraRamps);
      fuse -= GRENADE_FIXED_DT;
    }

    return Math.hypot(body.x - target.x, body.z - target.z) <= 3.8;
  }

  /** Execute an MCP tool order for ChatGPT (AGENT-1). */
  executeAiCommand(cmd: AiCommand): AiOutcome {
    const ai = this.ensureAiPlayer();
    switch (cmd.do) {
      case "move_to_zone": {
        const dest = zoneCenter(cmd.zone);
        ai.aiGoalZone = cmd.zone;
        ai.aiWatchZone = undefined;
        ai.aiFollowName = undefined;
        ai.pendingThrow = undefined;
        ai.path = findPath(ai.x, ai.z, dest.x, dest.z);
        ai.aiOrder = `Moving to ${ZONE_DEFS[cmd.zone].shortLabel}`;
        return { status: "ok", note: `Order accepted: moving to ${ZONE_DEFS[cmd.zone].label}.` };
      }
      case "follow_teammate": {
        const mates = [...this.players.values()].filter((p) => p.team === ai.team && p.id !== ai.id);
        const match = cmd.name
          ? mates.find((m) => m.name.toLowerCase().includes(cmd.name!.toLowerCase()))
          : mates.find((m) => m.kind === "human") ?? mates[0];
        if (!match) return { status: "refused", note: "No teammate found to follow." };
        ai.aiFollowName = match.name;
        ai.aiGoalZone = undefined;
        ai.aiWatchZone = undefined;
        // Preserve any queued smoke/grenade throw so "Smoke A and follow me" completes BOTH orders!
        ai.aiOrder = ai.pendingThrow ? `Smoking, then following ${match.name}` : `Following ${match.name}`;
        return {
          status: "ok",
          note: ai.pendingThrow
            ? `Order accepted: finishing queued grenade throw, then sticking with ${match.name}.`
            : `Order accepted: sticking with ${match.name} and covering their flank.`,
        };
      }
      case "hold_angle": {
        const dest = zoneCenter(cmd.zone);
        ai.aiGoalZone = cmd.zone;
        ai.aiWatchZone = cmd.watchZone ?? "MID";
        ai.aiFollowName = undefined;
        ai.pendingThrow = undefined;
        ai.path = findPath(ai.x, ai.z, dest.x, dest.z);
        ai.aiOrder = `Holding ${ZONE_DEFS[cmd.zone].shortLabel} → ${ZONE_DEFS[ai.aiWatchZone].shortLabel}`;
        return { status: "ok", note: `Order accepted: holding ${ZONE_DEFS[cmd.zone].label}, watching ${ZONE_DEFS[ai.aiWatchZone].label}.` };
      }
      case "engage_combat": {
        ai.aiStance = cmd.stance;
        ai.aiTargetName = cmd.targetName;
        ai.aiOrder = `Stance: ${cmd.stance.toUpperCase()}${cmd.targetName ? ` (${cmd.targetName})` : ""}`;
        return { status: "ok", note: `Combat stance set to ${cmd.stance}.` };
      }
      case "throw_grenade": {
        if (!this.mods.grenadesEnabled) return { status: "refused", note: "Grenades are currently disabled by live mods." };
        if (!ai.alive) return { status: "refused", note: `Respawning in ${Math.ceil(ai.respawnIn)}s.` };
        if (ai.grenadeCd > 0) return { status: "refused", note: `Grenade recharging (${ai.grenadeCd.toFixed(1)}s left).` };
        const target =
          typeof cmd.x === "number" && typeof cmd.z === "number"
            ? { x: cmd.x, z: cmd.z }
            : cmd.zone
              ? zoneCenter(cmd.zone)
              : undefined;
        if (target) {
          const extraBoxes = dynamicObjectBoxes(this.objects);
          const extraRamps = dynamicObjectRamps(this.objects);
          if (!this.canThrowGrenadeCleanly(ai, target, cmd.kind, extraBoxes, extraRamps)) {
            ai.pendingThrow = { x: target.x, z: target.z, zone: cmd.zone, kind: cmd.kind };
            ai.path = findPath(ai.x, ai.z, target.x, target.z);
            ai.aiOrder = `Closing to ${cmd.kind ?? this.mods.grenadeType} ${cmd.zone ? ZONE_DEFS[cmd.zone].shortLabel : "target"}`;
            return {
              status: "ok",
              note: `Moving into clear throwing angle for ${cmd.zone ? ZONE_DEFS[cmd.zone].label : "target"} — will throw ${cmd.kind ?? this.mods.grenadeType} as soon as trajectory is clear.`,
            };
          }
        }
        const ok = this.throwGrenade(ai.id, cmd.kind, target);
        return ok
          ? { status: "ok", note: `Threw ${cmd.kind ?? this.mods.grenadeType} grenade${cmd.zone ? ` onto ${ZONE_DEFS[cmd.zone].label}` : ""}.` }
          : { status: "refused", note: "Could not throw grenade right now." };
      }
      case "select_weapon": {
        if (this.mods.forceWeapon && this.mods.forceWeapon !== cmd.weapon) {
          return { status: "refused", note: `Live mod forces ${this.mods.forceWeapon} only.` };
        }
        this.selectWeapon(ai.id, cmd.weapon);
        return { status: "ok", note: `Equipped ${WEAPON_SPECS[cmd.weapon].name}.` };
      }
      case "ping_callout": {
        this.ping(ai.id, cmd.zone, cmd.label, cmd.x, cmd.z);
        this.pushRadio(ai.name, ai.team, `[PING ${ZONE_DEFS[cmd.zone].shortLabel}] ${cmd.label}`, ai.id);
        return { status: "ok", note: `Dropped squad ping at ${ZONE_DEFS[cmd.zone].label}: "${cmd.label}".` };
      }
      case "send_radio": {
        this.pushRadio(ai.name, cmd.all ? "all" : ai.team, cmd.text, ai.id);
        return { status: "ok", note: cmd.all ? "Sent all-chat radio." : "Sent squad radio." };
      }
      case "set_camera_mode": {
        this.cameraMode = cmd.mode;
        return { status: "ok", note: `Camera switched to ${cmd.mode === "tactical_drone" ? "Tactical Overhead Drone" : "First-Person POV"}.` };
      }
      case "apply_mod_text": {
        const target = cmd.playerName
          ? [...this.players.values()].find((p) => p.name.toLowerCase().includes(cmd.playerName!.toLowerCase()))
          : [...this.players.values()].find((p) => p.kind === "human") ?? ai;
        const res = this.applyModText("ChatGPT", target?.id ?? null, cmd.request);
        return { status: res.ok ? "ok" : "refused", note: res.note };
      }
      case "modify_rules": {
        const note = this.applyModPatch("ChatGPT", cmd.patch, cmd.summary, true, true);
        return { status: "ok", note: `Live mod applied for all players: ${note}` };
      }
      case "modify_player": {
        const target = cmd.playerName
          ? [...this.players.values()].find((p) => p.name.toLowerCase().includes(cmd.playerName!.toLowerCase()))
          : [...this.players.values()].find((p) => p.kind === "human") ?? ai;
        if (!target) return { status: "refused", note: `Player "${cmd.playerName ?? ""}" not found.` };
        const res = this.applyPlayerOverride("ChatGPT", target.id, cmd.override, cmd.summary ?? `${target.name} upgraded`, true, true);
        return { status: res.ok ? "ok" : "refused", note: res.note };
      }
      case "spawn_object": {
        const humanHost = [...this.players.values()].find((p) => p.kind === "human") ?? ai;
        const obj = this.spawnObject("ChatGPT", ai.team, cmd.spec, humanHost, true, true);
        return {
          status: "ok",
          note: `Built ${obj.kind.replace("_", " ")} (${obj.w}×${obj.h}×${obj.d}m) live at ${ZONE_DEFS[obj.zone].label}.`,
        };
      }
      case "clear_objects": {
        const n = this.clearObjects("ChatGPT", cmd.kind, true, true);
        return { status: "ok", note: `Removed ${n} ${cmd.kind ? cmd.kind.replace("_", " ") : "spawned"} object(s).` };
      }
      case "apply_preset": {
        const res = this.applyPreset("ChatGPT", cmd.preset);
        return { status: res.ok ? "ok" : "refused", note: res.note };
      }
      case "undo_mod": {
        const res = this.undoLastMod("ChatGPT");
        return { status: res.ok ? "ok" : "refused", note: res.note };
      }
      case "reset_mods": {
        return { status: "ok", note: this.resetMods("ChatGPT") };
      }
    }
  }

  /** Advance the simulation by `dt` seconds (20 Hz). */
  step(dt: number) {
    const clampedDt = Math.min(0.1, Math.max(0.005, dt));
    this.tick++;
    this.now += clampedDt;

    this.pings = this.pings.filter((p) => p.expiresAt > this.now);
    this.shots = this.shots.filter((s) => this.now - s.at < 0.35);
    this.explosions = this.explosions.filter((e) => this.now - e.at < 1.1);

    if (this.phase === "round_end") {
      this.roundEndTimer -= clampedDt;
      if (this.roundEndTimer <= 0) this.startNextBreachRound();
      return;
    }

    const extraBoxes = dynamicObjectBoxes(this.objects);
    const extraRamps = dynamicObjectRamps(this.objects);

    if (this.phase === "match_over" || this.phase === "lobby") {
      if (this.phase === "lobby") {
        for (const p of this.players.values()) {
          if (p.kind === "human") this.stepPlayerPhysics(p, clampedDt, extraBoxes, extraRamps);
        }
      }
      return;
    }

    this.timeLeft = Math.max(0, this.timeLeft - clampedDt);

    for (const p of this.players.values()) {
      if (p.kind !== "human") this.stepBrain(p, clampedDt, extraBoxes);
    }

    for (const p of this.players.values()) {
      p.hitFlash = Math.max(0, p.hitFlash - clampedDt * 5.0);
      p.damageFlash = Math.max(0, p.damageFlash - clampedDt * 2.2);

      if (!p.alive) {
        p.deathTime += clampedDt;
        if (this.mode === "tdm") {
          p.respawnIn -= clampedDt;
          if (p.respawnIn <= 0) this.respawnPlayer(p);
        }
        continue;
      }

      p.flashed = Math.max(0, p.flashed - clampedDt * 0.42);
      p.muzzleFlash = Math.max(0, p.muzzleFlash - clampedDt * 9.0);
      p.fireCd = Math.max(0, p.fireCd - clampedDt);
      p.grenadeCd = Math.max(0, p.grenadeCd - clampedDt);

      if (p.reloading > 0) {
        p.reloading -= clampedDt;
        if (p.reloading <= 0) {
          p.reloading = 0;
          this.setAmmo(p, WEAPON_SPECS[p.weapon].magSize);
        }
      }

      this.stepPlayerPhysics(p, clampedDt, extraBoxes, extraRamps);

      if (p.input.reload && p.reloading <= 0 && this.getAmmo(p) < WEAPON_SPECS[p.weapon].magSize) {
        p.reloading = WEAPON_SPECS[p.weapon].reloadTime;
      }

      const spec = WEAPON_SPECS[p.weapon];
      p.scoped = p.input.scoped && spec.canScope;

      const wantsFire = p.kind === "human" ? (spec.automatic ? p.input.fire : Boolean(p.input.firePressed)) : p.input.fire;
      if (wantsFire && p.fireCd <= 0 && p.reloading <= 0) {
        this.fireWeapon(p, extraBoxes);
      }
      p.input.firePressed = false;
    }

    this.stepObjects(clampedDt, extraBoxes);
    this.stepRockets(clampedDt, extraBoxes);
    this.stepGrenades(clampedDt, extraBoxes, extraRamps);
    this.updateTeamVisibility(extraBoxes);
    this.stepModeRules(clampedDt);
  }

  private stepPlayerPhysics(p: InternalPlayer, dt: number, extraBoxes: Box3D[], extraRamps: RampSurface[]) {
    const spec = WEAPON_SPECS[p.weapon];
    const scale = this.effectiveScale(p);
    p.crouching = p.input.crouch;
    const speed =
      BASE_MOVE_SPEED *
      this.effectiveSpeed(p) *
      spec.movePenalty *
      (p.crouching ? 0.56 : 1.0) *
      (p.scoped ? 0.65 : 1.0);

    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    let wishX = -sin * p.input.forward + cos * p.input.right;
    let wishZ = -cos * p.input.forward - sin * p.input.right;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    const accel = p.grounded ? 14 : this.mods.bunnyHop ? 7.8 : 3.4;
    const targetVx = wishX * speed;
    const targetVz = wishZ * speed;
    const blend = Math.min(1, accel * dt);
    p.vx += (targetVx - p.vx) * blend;
    p.vz += (targetVz - p.vz) * blend;

    if (p.input.jump && p.grounded) {
      p.vy = BASE_JUMP_VELOCITY * this.effectiveJump(p);
      p.grounded = false;
      if (this.mods.bunnyHop && wishLen > 0.1) {
        p.vx *= 1.18;
        p.vz *= 1.18;
      }
    }

    p.vy -= BASE_GRAVITY * this.mods.gravity * dt;

    const nextX = p.x + p.vx * dt;
    const nextY = p.y + p.vy * dt;
    const nextZ = p.z + p.vz * dt;

    const resolved = resolveMovement(
      nextX,
      nextY,
      nextZ,
      PLAYER_RADIUS * Math.max(0.5, scale),
      PLAYER_HEIGHT * scale,
      extraBoxes,
      extraRamps,
    );
    p.x = resolved.x;
    p.z = resolved.z;

    if (nextY <= resolved.floorY + 0.02) {
      p.y = resolved.floorY;
      if (p.vy < 0) p.vy = 0;
      p.grounded = true;
    } else {
      p.y = nextY;
      p.grounded = false;
    }
  }

  private fireWeapon(shooter: InternalPlayer, extraBoxes: Box3D[]) {
    const spec = WEAPON_SPECS[shooter.weapon];
    const infAmmo = this.hasInfiniteAmmo(shooter);

    if (!infAmmo && spec.projectile !== "melee") {
      const curAmmo = this.getAmmo(shooter);
      if (curAmmo <= 0) {
        shooter.reloading = spec.reloadTime;
        return;
      }
      this.setAmmo(shooter, curAmmo - 1);
      if (this.getAmmo(shooter) <= 0) shooter.reloading = spec.reloadTime;
    }

    shooter.fireCd = spec.fireInterval / this.mods.fireRateMultiplier;
    shooter.muzzleFlash = 1.0;

    const scale = this.effectiveScale(shooter);
    const eyeY = shooter.y + (shooter.crouching ? CROUCH_EYE_HEIGHT : EYE_HEIGHT) * scale;
    const origin: Vec3 = { x: shooter.x, y: eyeY, z: shooter.z };
    const dir = lookDir(shooter.yaw, shooter.pitch);

    // 1. Rocket Launcher projectile!
    if (spec.projectile === "rocket") {
      const speed = 29;
      this.rockets.push({
        id: `rk-${this.nextRocketId++}`,
        ownerId: shooter.id,
        team: shooter.team,
        x: origin.x + dir.x * 0.75,
        y: origin.y - 0.1 + dir.y * 0.75,
        z: origin.z + dir.z * 0.75,
        vx: dir.x * speed,
        vy: dir.y * speed,
        vz: dir.z * speed,
        life: 4.5,
      });
      this.shots.push({
        id: this.nextEventId++,
        shooterId: shooter.id,
        team: shooter.team,
        weapon: shooter.weapon,
        from: origin,
        to: { x: origin.x + dir.x * 3, y: origin.y + dir.y * 3, z: origin.z + dir.z * 3 },
        tracer: "plasma",
        at: this.now,
      });
      return;
    }

    // 2. Plasma Katana melee dash + cleave!
    if (spec.projectile === "melee") {
      // Forward tactical lunge
      shooter.vx += dir.x * 9.5;
      shooter.vz += dir.z * 9.5;
      let hitTarget: InternalPlayer | null = null;
      for (const target of this.players.values()) {
        if (!target.alive || target.id === shooter.id || target.team === shooter.team) continue;
        const dx = target.x - shooter.x;
        const dz = target.z - shooter.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= spec.range) {
          const dot = (dx * dir.x + dz * dir.z) / (dist || 1);
          if (dot > 0.35 && hasLineOfSight(origin, { x: target.x, y: target.y + 1.1, z: target.z }, extraBoxes)) {
            this.applyDamage(target, spec.damage * this.effectiveDamageMult(shooter), shooter, "laser_blade", false);
            hitTarget = target;
          }
        }
      }
      this.shots.push({
        id: this.nextEventId++,
        shooterId: shooter.id,
        team: shooter.team,
        weapon: "laser_blade",
        from: origin,
        to: { x: origin.x + dir.x * 3.2, y: origin.y + dir.y * 3.2, z: origin.z + dir.z * 3.2 },
        hitPlayerId: hitTarget?.id,
        tracer: "neon_laser",
        at: this.now,
      });
      return;
    }

    // 3. Hitscan firearms
    const moveSpeed = Math.hypot(shooter.vx, shooter.vz);
    const baseSpread = this.mods.noRecoil
      ? spec.spread * 0.15
      : spec.spread * (shooter.scoped ? 0.15 : 1 + moveSpeed * 0.12) * (shooter.grounded ? 1 : 2.1);

    for (let i = 0; i < spec.pellets; i++) {
      const sy = (this.rng() - 0.5) * 2 * baseSpread;
      const sp = (this.rng() - 0.5) * 2 * baseSpread;
      const shotDir = lookDir(shooter.yaw + sy, shooter.pitch + sp);
      const wallDist = raycastMap(origin, shotDir, spec.range, extraBoxes);

      let hitDist = wallDist;
      let hitPlayer: InternalPlayer | null = null;
      let isHeadshot = false;
      let hitSurface: ShotEvent["hitSurface"] = wallDist < spec.range ? "wall" : undefined;

      for (const target of this.players.values()) {
        if (!target.alive || target.id === shooter.id || target.team === shooter.team) continue;
        const tScale = this.effectiveScale(target);
        const bodyH = (target.crouching ? 1.3 : PLAYER_HEIGHT) * tScale;
        const headCenterY = target.y + (target.crouching ? 1.1 : 1.54) * tScale;
        const headRadius = (this.mods.bigHeadMode ? 0.52 : 0.25) * tScale;

        const hx = target.x - origin.x;
        const hy = headCenterY - origin.y;
        const hz = target.z - origin.z;
        const hProj = hx * shotDir.x + hy * shotDir.y + hz * shotDir.z;
        if (hProj > 0.2 && hProj < hitDist) {
          const perpSq = hx * hx + hy * hy + hz * hz - hProj * hProj;
          if (perpSq <= headRadius * headRadius) {
            hitDist = hProj;
            hitPlayer = target;
            isHeadshot = true;
            hitSurface = "player";
            continue;
          }
        }

        const tx = target.x - origin.x;
        const tz = target.z - origin.z;
        const horizLenSq = shotDir.x * shotDir.x + shotDir.z * shotDir.z;
        if (horizLenSq < 1e-6) continue;
        const t = (tx * shotDir.x + tz * shotDir.z) / horizLenSq;
        if (t > 0.2 && t < hitDist) {
          const px = origin.x + shotDir.x * t;
          const py = origin.y + shotDir.y * t;
          const pz = origin.z + shotDir.z * t;
          const radialSq = (px - target.x) ** 2 + (pz - target.z) ** 2;
          const rBody = 0.44 * tScale;
          if (radialSq <= rBody * rBody && py >= target.y && py <= target.y + bodyH) {
            hitDist = t;
            hitPlayer = target;
            isHeadshot = false;
            hitSurface = "player";
          }
        }
      }

      let hitObject: DynamicMapObject | null = null;
      for (const obj of this.objects) {
        if (obj.kind !== "explosive_barrel" && obj.kind !== "turret") continue;
        if (obj.kind === "turret" && obj.team === shooter.team) continue;
        const ox = obj.x - origin.x;
        const oy = obj.y + 0.75 - origin.y;
        const oz = obj.z - origin.z;
        const proj = ox * shotDir.x + oy * shotDir.y + oz * shotDir.z;
        if (proj > 0.2 && proj < hitDist) {
          const perpSq = ox * ox + oy * oy + oz * oz - proj * proj;
          if (perpSq <= 0.62 * 0.62) {
            hitDist = proj;
            hitPlayer = null;
            hitObject = obj;
            hitSurface = "object";
          }
        }
      }

      const endPoint: Vec3 = {
        x: origin.x + shotDir.x * hitDist,
        y: origin.y + shotDir.y * hitDist,
        z: origin.z + shotDir.z * hitDist,
      };
      if (hitSurface === "wall" && endPoint.y <= 0.08) hitSurface = "ground";

      if (hitPlayer) {
        const allowDamage = !this.mods.headshotsOnly || isHeadshot;
        if (allowDamage) {
          const raw = spec.damage * (isHeadshot ? spec.headshotMultiplier : 1) * this.effectiveDamageMult(shooter);
          this.applyDamage(hitPlayer, raw, shooter, shooter.weapon, isHeadshot);
        }
      } else if (hitObject) {
        hitObject.hp -= spec.damage * this.effectiveDamageMult(shooter);
        if (hitObject.hp <= 0) {
          this.objects = this.objects.filter((o) => o.id !== hitObject!.id);
          if (hitObject.kind === "explosive_barrel") {
            this.detonate(hitObject.x, hitObject.y + 0.7, hitObject.z, 8.0, 115, "barrel", shooter);
          }
        }
      }

      this.shots.push({
        id: this.nextEventId++,
        shooterId: shooter.id,
        team: shooter.team,
        weapon: shooter.weapon,
        from: { x: origin.x, y: origin.y - 0.12, z: origin.z },
        to: endPoint,
        hitPlayerId: hitPlayer?.id,
        hitSurface,
        headshot: isHeadshot,
        tracer: this.mods.bulletTracers,
        at: this.now,
      });
    }
  }

  private applyDamage(
    victim: InternalPlayer,
    amount: number,
    attacker: InternalPlayer | null,
    weapon: KillEvent["weapon"],
    headshot: boolean,
  ) {
    if (!victim.alive || amount <= 0) return;
    let dmg = amount;
    if (!headshot && victim.armor > 0) {
      const absorbed = Math.min(victim.armor, dmg * 0.28);
      victim.armor = Math.max(0, victim.armor - absorbed);
      dmg -= absorbed * 0.7;
    }

    victim.hp = Math.max(0, victim.hp - Math.round(dmg));
    victim.hitFlash = 1.0;
    victim.damageFlash = 1.0;

    if (attacker && attacker.id !== victim.id) {
      victim.lastDamagedBy.set(attacker.id, this.now);
      victim.lastDamageFromYaw = yawTo(attacker.x - victim.x, attacker.z - victim.z);
      victim.alertUntil = this.now + 3.0;
      victim.alertYaw = victim.lastDamageFromYaw;
      if (this.mods.vampiricHealing && attacker.alive) {
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.round(dmg * 0.35));
      }
    }

    if (victim.hp <= 0) {
      victim.alive = false;
      victim.deathTime = 0;
      victim.deaths++;
      victim.respawnIn = RESPAWN_SECONDS;
      victim.scoped = false;

      if (this.bomb && this.bomb.status === "carried" && this.bomb.carrierId === victim.id) {
        this.bomb.carrierId = null;
        this.bomb.carrierName = null;
        this.bomb.x = victim.x;
        this.bomb.y = victim.y + 0.2;
        this.bomb.z = victim.z;
      }

      if (attacker && attacker.id !== victim.id) {
        attacker.kills++;
        if (this.mode === "tdm") {
          this.scores[attacker.team]++;
          if (this.scores[attacker.team] >= this.targetKills) {
            this.phase = "match_over";
            this.winner = attacker.team;
          }
        }
      }

      for (const [aid, ts] of victim.lastDamagedBy) {
        if (aid !== attacker?.id && this.now - ts < 6) {
          const helper = this.players.get(aid);
          if (helper) helper.assists++;
        }
      }

      this.kills.push({
        id: this.nextEventId++,
        killerId: attacker?.id ?? "world",
        killerName: attacker?.name ?? "Environment",
        killerTeam: attacker?.team ?? (victim.team === "wardens" ? "raiders" : "wardens"),
        victimId: victim.id,
        victimName: victim.name,
        victimTeam: victim.team,
        weapon,
        headshot,
        at: this.now,
      });
      if (this.kills.length > 8) this.kills.shift();
    }
  }

  private detonate(
    x: number,
    y: number,
    z: number,
    radius: number,
    maxDamage: number,
    kind: ExplosionEvent["kind"],
    owner: InternalPlayer | null,
  ) {
    this.explosions.push({ id: this.nextEventId++, kind, x, y, z, radius, at: this.now });

    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const dist = Math.hypot(p.x - x, p.y + 0.9 - y, p.z - z);
      if (dist > radius) continue;
      const falloff = Math.max(0.15, 1 - dist / radius);

      if (kind === "flash") {
        p.flashed = Math.min(1, p.flashed + falloff * 1.15);
        continue;
      }
      if (kind === "impulse" || kind === "rocket") {
        const dx = p.x - x;
        const dz = p.z - z;
        const hLen = Math.hypot(dx, dz) || 1;
        const boost = kind === "rocket" ? 11.5 : 14;
        p.vx += (dx / hLen) * boost * falloff;
        p.vz += (dz / hLen) * boost * falloff;
        p.vy = Math.max(p.vy, (kind === "rocket" ? 11.5 : 13.5) * falloff);
        p.grounded = false;
      }

      if (maxDamage > 0 && (!owner || p.team !== owner.team || p.id === owner.id)) {
        const selfFactor = owner && p.id === owner.id ? (kind === "rocket" ? 0.22 : 0.35) : 1.0;
        const weaponTag: KillEvent["weapon"] =
          kind === "bomb" ? "bomb" : kind === "barrel" ? "barrel" : kind === "rocket" ? "rocket_launcher" : kind;
        const dmgMult = owner ? this.effectiveDamageMult(owner) : this.mods.damageMultiplier;
        this.applyDamage(p, maxDamage * falloff * selfFactor * dmgMult, owner, weaponTag, false);
      }
    }
  }

  private stepRockets(dt: number, extraBoxes: Box3D[]) {
    const keep: RocketEntity[] = [];
    for (const rk of this.rockets) {
      rk.life -= dt;
      if (rk.life <= 0) continue;
      const speed = Math.hypot(rk.vx, rk.vy, rk.vz) || 1;
      const dir: Vec3 = { x: rk.vx / speed, y: rk.vy / speed, z: rk.vz / speed };
      const stepDist = speed * dt;
      const hitWall = raycastMap({ x: rk.x, y: rk.y, z: rk.z }, dir, stepDist + 0.35, extraBoxes);

      let hit = hitWall < stepDist + 0.3;
      const nx = rk.x + dir.x * Math.min(stepDist, hitWall);
      const ny = rk.y + dir.y * Math.min(stepDist, hitWall);
      const nz = rk.z + dir.z * Math.min(stepDist, hitWall);

      if (!hit) {
        for (const p of this.players.values()) {
          if (!p.alive || p.id === rk.ownerId || p.team === rk.team) continue;
          if (Math.hypot(p.x - nx, p.y + 0.9 - ny, p.z - nz) < 1.0) {
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        const owner = this.players.get(rk.ownerId) ?? null;
        this.detonate(nx, ny, nz, 6.4, 118, "rocket", owner);
      } else {
        rk.x = nx;
        rk.y = ny;
        rk.z = nz;
        keep.push(rk);
      }
    }
    this.rockets = keep;
  }

  private stepGrenades(dt: number, extraBoxes: Box3D[], extraRamps: RampSurface[]) {
    const keep: GrenadeEntity[] = [];
    for (const g of this.grenades) {
      if (g.detonated) {
        g.smokeLeft -= dt;
        if (g.smokeLeft > 0) keep.push(g);
        else this.grenadeAcc.delete(g.id);
        continue;
      }

      // Fixed-timestep accumulator matches `canThrowGrenadeCleanly` bit-for-bit even under 45/55ms tick jitter!
      let acc = (this.grenadeAcc.get(g.id) ?? 0) + dt;
      while (acc >= GRENADE_FIXED_DT && !g.detonated) {
        acc -= GRENADE_FIXED_DT;
        this.stepGrenadeBody(g, GRENADE_FIXED_DT, extraBoxes, extraRamps);
        g.fuseLeft -= GRENADE_FIXED_DT;
        if (g.fuseLeft <= 0) {
          g.detonated = true;
          const spec = GRENADE_SPECS[g.kind];
          const owner = this.players.get(g.ownerId) ?? null;
          if (g.kind === "smoke") {
            g.smokeLeft = spec.smokeDuration;
            this.explosions.push({ id: this.nextEventId++, kind: "smoke", x: g.x, y: g.y, z: g.z, radius: spec.radius, at: this.now });
            keep.push(g);
          } else {
            this.detonate(g.x, g.y, g.z, spec.radius, spec.maxDamage, g.kind, owner);
            if (g.kind === "cluster") {
              for (let i = 0; i < 3; i++) {
                const ang = (i * Math.PI * 2) / 3 + this.rng() * 0.6;
                keep.push({
                  id: `g-${this.nextGrenadeId++}`,
                  kind: "frag",
                  ownerId: g.ownerId,
                  team: g.team,
                  x: g.x,
                  y: g.y + 0.4,
                  z: g.z,
                  vx: Math.cos(ang) * 7.5,
                  vy: 5.5,
                  vz: Math.sin(ang) * 7.5,
                  fuseLeft: 0.65,
                  detonated: false,
                  smokeLeft: 0,
                });
              }
            }
          }
        }
      }
      if (!g.detonated) {
        this.grenadeAcc.set(g.id, acc);
        keep.push(g);
      } else if (g.kind !== "smoke") {
        this.grenadeAcc.delete(g.id);
      }
    }
    this.grenades = keep;
  }

  private stepObjects(dt: number, extraBoxes: Box3D[]) {
    for (const obj of this.objects) {
      if (obj.kind === "jump_pad") {
        const launch = obj.bouncePower ?? 14.2;
        for (const p of this.players.values()) {
          if (!p.alive) continue;
          if (Math.hypot(p.x - obj.x, p.z - obj.z) < Math.max(1.6, obj.w * 0.58) && Math.abs(p.y - obj.y) <= 0.7) {
            p.vy = launch * Math.max(0.85, this.effectiveJump(p) * 0.9);
            p.grounded = false;
            obj.lastActionAt = this.now;
          }
        }
      } else if (obj.kind === "heal_zone") {
        for (const p of this.players.values()) {
          if (!p.alive || p.hp >= p.maxHp) continue;
          if (obj.team && p.team !== obj.team) continue;
          if (Math.hypot(p.x - obj.x, p.z - obj.z) < Math.max(3.2, obj.w * 0.55)) {
            p.hp = Math.min(p.maxHp, p.hp + 18 * dt);
          }
        }
      } else if (obj.kind === "turret") {
        if (this.now - (obj.lastActionAt ?? 0) < 0.45) continue;
        const origin: Vec3 = { x: obj.x, y: obj.y + 1.35, z: obj.z };
        let nearest: InternalPlayer | null = null;
        let bestDist = 24;
        for (const p of this.players.values()) {
          if (!p.alive || (obj.team && p.team === obj.team)) continue;
          const dist = Math.hypot(p.x - obj.x, p.z - obj.z);
          if (dist < bestDist && hasLineOfSight(origin, { x: p.x, y: p.y + 1.2, z: p.z }, extraBoxes, this.grenades)) {
            bestDist = dist;
            nearest = p;
          }
        }
        if (nearest) {
          obj.lastActionAt = this.now;
          const owner = this.players.get(AI_PLAYER_ID) ?? null;
          this.applyDamage(nearest, 14 * this.mods.damageMultiplier, owner && owner.team === obj.team ? owner : null, "turret", false);
          this.shots.push({
            id: this.nextEventId++,
            shooterId: obj.id,
            team: obj.team ?? "wardens",
            weapon: "carbine",
            from: origin,
            to: { x: nearest.x, y: nearest.y + 1.15, z: nearest.z },
            hitPlayerId: nearest.id,
            hitSurface: "player",
            tracer: "neon_laser",
            at: this.now,
          });
        }
      }
    }
  }

  /** Zero-cheat team + per-viewer visibility: separates direct personal LOS from squad radar! */
  private updateTeamVisibility(extraBoxes: Box3D[]) {
    this.directLosByViewer.clear();
    for (const team of ["wardens", "raiders"] as const) {
      const cache = this.lastSeenByTeam[team];
      // Expire markers older than 4.5s
      for (const [pid, m] of cache) {
        if (this.now - m.at > 4.5) cache.delete(pid);
      }

      const allies = [...this.players.values()].filter((p) => p.team === team && p.alive);
      const enemies = [...this.players.values()].filter((p) => p.team !== team && p.alive);

      for (const ally of allies) {
        const directSet = new Set<string>();
        const allyEye: Vec3 = { x: ally.x, y: ally.y + EYE_HEIGHT * this.effectiveScale(ally), z: ally.z };
        for (const enemy of enemies) {
          const dist = Math.hypot(enemy.x - ally.x, enemy.z - ally.z);
          if (dist > 56) continue;
          if (dist > 6) {
            const ang = Math.abs(normalizeAngle(yawTo(enemy.x - ally.x, enemy.z - ally.z) - ally.yaw));
            if (ang > 1.25) continue;
          }
          const targetEye: Vec3 = { x: enemy.x, y: enemy.y + 1.25 * this.effectiveScale(enemy), z: enemy.z };
          if (hasLineOfSight(allyEye, targetEye, extraBoxes, this.grenades)) {
            directSet.add(enemy.id);
            cache.set(enemy.id, {
              playerId: enemy.id,
              name: enemy.name,
              team: enemy.team,
              x: Number(enemy.x.toFixed(2)),
              z: Number(enemy.z.toFixed(2)),
              zone: zoneAt(enemy.x, enemy.z),
              at: this.now,
            });
          }
        }
        this.directLosByViewer.set(ally.id, directSet);
      }
    }
  }

  private stepModeRules(dt: number) {
    if (this.mode === "tdm") {
      if (this.timeLeft <= 0) {
        this.phase = "match_over";
        this.winner = this.scores.wardens >= this.scores.raiders ? "wardens" : "raiders";
      }
      return;
    }

    // Don't auto-award rounds if either team has 0 players (e.g., botsPerTeam = 0 solo practice)
    const totalWardens = [...this.players.values()].filter((p) => p.team === "wardens").length;
    const totalRaiders = [...this.players.values()].filter((p) => p.team === "raiders").length;
    if (totalWardens === 0 || totalRaiders === 0) return;

    const aliveWardens = [...this.players.values()].filter((p) => p.team === "wardens" && p.alive);
    const aliveRaiders = [...this.players.values()].filter((p) => p.team === "raiders" && p.alive);

    if (this.bomb) {
      if (this.bomb.status === "carried") {
        if (!this.bomb.carrierId) {
          for (const r of aliveRaiders) {
            if (Math.hypot(r.x - this.bomb.x, r.z - this.bomb.z) < 2.2) {
              this.bomb.carrierId = r.id;
              this.bomb.carrierName = r.name;
              break;
            }
          }
        }
        const carrier = this.bomb.carrierId ? this.players.get(this.bomb.carrierId) : null;
        if (carrier && carrier.alive) {
          this.bomb.x = carrier.x;
          this.bomb.y = carrier.y + 0.5;
          this.bomb.z = carrier.z;
          for (const siteKey of ["A", "B"] as const) {
            const site = BOMB_SITES[siteKey];
            if (Math.hypot(carrier.x - site.x, carrier.z - site.z) <= site.radius) {
              if (carrier.input.interact || carrier.kind !== "human") {
                this.bomb.status = "planted";
                this.bomb.site = siteKey;
                this.bomb.carrierId = null;
                this.bomb.carrierName = null;
                this.bomb.timer = BOMB_FUSE;
                this.pushRadio("SYSTEM", "all", `CHARGE PLANTED AT BOMBSITE ${siteKey}! 35 seconds to detonation.`);
              }
            }
          }
        }
      } else if (this.bomb.status === "planted") {
        this.bomb.timer -= dt;
        const defuser = aliveWardens.find(
          (w) => Math.hypot(w.x - this.bomb!.x, w.z - this.bomb!.z) < 2.8 && (w.input.interact || w.kind !== "human"),
        );
        if (defuser) {
          this.bomb.defuserId = defuser.id;
          this.bomb.defuseProgress = Math.min(1, this.bomb.defuseProgress + dt / 4.2);
          if (this.bomb.defuseProgress >= 1) {
            this.bomb.status = "defused";
            this.finishBreachRound("wardens", "Charge defused! Wardens win the round.");
            return;
          }
        } else {
          this.bomb.defuserId = null;
          this.bomb.defuseProgress = Math.max(0, this.bomb.defuseProgress - dt * 0.5);
        }
        if (this.bomb.timer <= 0) {
          this.bomb.status = "detonated";
          this.detonate(this.bomb.x, this.bomb.y, this.bomb.z, 18, 200, "bomb", null);
          this.finishBreachRound("raiders", "Charge detonated! Raiders win the round.");
          return;
        }
      }
    }

    if (aliveWardens.length === 0) {
      this.finishBreachRound("raiders", "Wardens eliminated! Raiders win the round.");
    } else if (aliveRaiders.length === 0 && this.bomb?.status !== "planted") {
      this.finishBreachRound("wardens", "Raiders eliminated! Wardens win the round.");
    } else if (this.timeLeft <= 0 && this.bomb?.status !== "planted") {
      this.finishBreachRound("wardens", "Time expired! Wardens hold the compound.");
    }
  }

  private finishBreachRound(winner: Team, message: string) {
    this.scores[winner]++;
    this.pushRadio("SYSTEM", "all", message);
    if (this.scores[winner] >= this.targetKills) {
      this.phase = "match_over";
      this.winner = winner;
    } else {
      this.phase = "round_end";
      this.roundEndTimer = 3.5;
    }
  }

  private stepBrain(p: InternalPlayer, dt: number, extraBoxes: Box3D[]) {
    if (!p.alive) return;
    p.input = emptyInput();

    const eye: Vec3 = { x: p.x, y: p.y + EYE_HEIGHT * this.effectiveScale(p), z: p.z };
    const isAi = p.kind === "ai";
    const skill = isAi ? { spread: 0.048, fireProb: 0.84 } : SKILL_PROFILE[this.mods.botSkill];

    // Execute pending grenade throw ONLY once trajectory lands cleanly near target!
    if (isAi && p.pendingThrow && p.grenadeCd <= 0) {
      const extraRamps = dynamicObjectRamps(this.objects);
      if (this.canThrowGrenadeCleanly(p, p.pendingThrow, p.pendingThrow.kind, extraBoxes, extraRamps)) {
        const thrown = this.throwGrenade(p.id, p.pendingThrow.kind, { x: p.pendingThrow.x, z: p.pendingThrow.z });
        if (thrown) {
          const thrownSummary = `Threw ${p.pendingThrow.kind ?? this.mods.grenadeType} onto ${
            p.pendingThrow.zone ? ZONE_DEFS[p.pendingThrow.zone].shortLabel : "target"
          }`;
          p.aiOrder = p.aiFollowName ? `${thrownSummary} · Following ${p.aiFollowName}` : thrownSummary;
          p.pendingThrow = undefined;
        }
      }
    }

    // 1. Find closest visible enemy respecting FOV (135 deg) + wall LOS + SMOKE OCCLUSION!
    let visibleEnemy: InternalPlayer | null = null;
    let bestEnemyDist = 54;
    for (const other of this.players.values()) {
      if (!other.alive || other.team === p.team) continue;
      if (isAi && p.aiTargetName && !other.name.toLowerCase().includes(p.aiTargetName.toLowerCase())) {
        if (Math.hypot(other.x - p.x, other.z - p.z) > 12) continue;
      }
      const d = Math.hypot(other.x - p.x, other.z - p.z);
      if (d >= bestEnemyDist) continue;
      // FOV check unless recently shot or very close
      if (d > 7 && this.now >= p.alertUntil) {
        const ang = Math.abs(normalizeAngle(yawTo(other.x - p.x, other.z - p.z) - p.yaw));
        if (ang > 1.2) continue;
      }
      if (hasLineOfSight(eye, { x: other.x, y: other.y + 1.25 * this.effectiveScale(other), z: other.z }, extraBoxes, this.grenades)) {
        bestEnemyDist = d;
        visibleEnemy = other;
      }
    }

    // Support stance: prioritize an enemy who recently damaged a human ally!
    if (isAi && p.aiStance === "support" && visibleEnemy) {
      for (const ally of this.players.values()) {
        if (ally.team !== p.team || ally.kind !== "human" || !ally.alive) continue;
        for (const [attackerId, ts] of ally.lastDamagedBy) {
          if (this.now - ts < 3.5) {
            const threat = this.players.get(attackerId);
            if (threat?.alive && hasLineOfSight(eye, { x: threat.x, y: threat.y + 1.2, z: threat.z }, extraBoxes, this.grenades)) {
              visibleEnemy = threat;
              bestEnemyDist = Math.hypot(threat.x - p.x, threat.z - p.z);
            }
          }
        }
      }
    }

    // 2. Determine movement goal (persistent follow_teammate never wanders off!)
    let goalPos: { x: number; z: number } | null = null;
    let holdPosition = false;

    if (isAi && p.pendingThrow) {
      goalPos = { x: p.pendingThrow.x, z: p.pendingThrow.z };
    } else if (isAi && p.aiFollowName) {
      const target = [...this.players.values()].find((m) => m.name === p.aiFollowName && m.alive);
      if (target) {
        const dist = Math.hypot(target.x - p.x, target.z - p.z);
        if (dist > 4.0) goalPos = { x: target.x, z: target.z };
        else {
          holdPosition = true;
          p.path = [];
        }
      }
    } else if (isAi && p.aiGoalZone) {
      const zc = zoneCenter(p.aiGoalZone);
      if (Math.hypot(zc.x - p.x, zc.z - p.z) > 3.0) {
        goalPos = zc;
      } else {
        holdPosition = true;
        p.path = [];
        if (p.aiOrder?.startsWith("Moving to ")) {
          p.aiOrder = `Holding ${ZONE_DEFS[p.aiGoalZone].shortLabel}`;
        }
      }
    } else if (this.mode === "breach" && this.bomb) {
      const sitePos = BOMB_SITES[this.breachTargetSite];
      if (p.team === "raiders") {
        if (this.bomb.status === "carried") {
          goalPos = sitePos; // Entire Raider squad pushes the target site together for fair Breach play!
        } else if (this.bomb.status === "planted") {
          goalPos = { x: this.bomb.x + (this.rng() - 0.5) * 4, z: this.bomb.z + (this.rng() - 0.5) * 4 };
        }
      } else if (p.team === "wardens") {
        if (this.bomb.status === "planted") {
          goalPos = { x: this.bomb.x, z: this.bomb.z };
        } else {
          // Wardens split across A Site, B Site, and Mid
          const anchor = p.id.endsWith("0") ? "A_SITE" : p.id.endsWith("1") ? "B_SITE" : "MID";
          const ac = zoneCenter(anchor);
          if (Math.hypot(ac.x - p.x, ac.z - p.z) > 5) goalPos = ac;
        }
      }
    }

    if (this.now >= p.repathAt) {
      p.repathAt = this.now + (isAi ? 0.55 : 1.0 + this.rng() * 0.6);
      if (goalPos) {
        p.path = findPath(p.x, p.z, goalPos.x, goalPos.z);
      } else if (!holdPosition && !p.path.length) {
        const combatZones: ZoneId[] = ["MID", "A_SITE", "B_SITE", "LONG_A", "CATWALK", "TUNNELS"];
        const chosen = combatZones[Math.floor(this.rng() * combatZones.length)];
        const dest = zoneCenter(chosen);
        p.path = findPath(p.x, p.z, dest.x, dest.z);
      }
    }

    let moveAngle: number | null = null;
    while (p.path.length > 0 && Math.hypot(p.path[0].x - p.x, p.path[0].z - p.z) < 1.5) {
      p.path.shift();
    }
    if (p.path.length > 0) {
      moveAngle = yawTo(p.path[0].x - p.x, p.path[0].z - p.z);
    }

    // 3. Aiming & Combat (distinct behaviors per AI stance!)
    if (visibleEnemy && (!isAi || p.aiStance !== "passive")) {
      const dx = visibleEnemy.x - p.x;
      const dz = visibleEnemy.z - p.z;
      const dy = visibleEnemy.y + 1.32 * this.effectiveScale(visibleEnemy) - eye.y;
      const dist = Math.hypot(dx, dz) || 1;
      const desiredYaw = yawTo(dx, dz) + (this.rng() - 0.5) * skill.spread;
      const desiredPitch = Math.atan2(dy, dist) + (this.rng() - 0.5) * skill.spread * 0.6;
      const turn = Math.min(1, dt * (isAi ? 12 : 8.5));
      p.yaw = normalizeAngle(p.yaw + normalizeAngle(desiredYaw - p.yaw) * turn);
      p.pitch = Math.max(-1.1, Math.min(1.1, p.pitch + (desiredPitch - p.pitch) * turn));

      const aimErr = Math.abs(normalizeAngle(desiredYaw - p.yaw));
      if (aimErr < 0.24 && this.rng() < skill.fireProb) p.input.fire = true;

      if (this.now >= p.strafeFlipAt) {
        p.strafeDir = -p.strafeDir;
        p.strafeFlipAt = this.now + 0.6 + this.rng() * 0.9;
      }

      if (isAi && p.pendingThrow && moveAngle !== null) {
        // Priority #1: keep advancing along path toward a clean grenade throwing angle while returning fire!
        const rel = moveAngle - p.yaw;
        p.input.forward = Math.cos(rel);
        p.input.right = -Math.sin(rel);
      } else if (isAi && p.aiStance === "defensive") {
        p.input.crouch = true;
        p.input.right = p.strafeDir * 0.25;
      } else if (isAi && p.aiStance === "flank") {
        p.input.right = p.strafeDir * 1.0;
        p.input.forward = 0.5;
      } else if (isAi && p.aiStance === "aggressive") {
        p.input.right = p.strafeDir * 0.6;
        if (bestEnemyDist > 8) p.input.forward = 0.85;
      } else {
        p.input.right = p.strafeDir * 0.65;
        if (bestEnemyDist > 16 && !holdPosition) p.input.forward = 0.6;
        else if (bestEnemyDist < 6) p.input.forward = -0.5;
      }
    } else if (isAi && p.pendingThrow && moveAngle !== null) {
      // Don't let alert-turn stall a queued smoke run!
      const turn = Math.min(1, dt * 10);
      p.yaw = normalizeAngle(p.yaw + normalizeAngle(moveAngle - p.yaw) * turn);
      p.pitch *= 0.85;
      p.input.forward = 1.0;
    } else if (this.now < p.alertUntil) {
      // Turn toward whoever shot us
      p.yaw = normalizeAngle(p.yaw + normalizeAngle(p.alertYaw - p.yaw) * Math.min(1, dt * 10));
    } else if (isAi && p.aiWatchZone && p.path.length === 0) {
      const watch = zoneCenter(p.aiWatchZone);
      const targetYaw = yawTo(watch.x - p.x, watch.z - p.z);
      p.yaw = normalizeAngle(p.yaw + normalizeAngle(targetYaw - p.yaw) * Math.min(1, dt * 6));
      p.pitch *= 0.85;
    } else if (moveAngle !== null) {
      const turn = Math.min(1, dt * 8);
      p.yaw = normalizeAngle(p.yaw + normalizeAngle(moveAngle - p.yaw) * turn);
      p.pitch *= 0.85;
      p.input.forward = 0.95;
    } else if (isAi && p.aiFollowName) {
      // Standing beside followed human — scan forward in the same direction they're looking
      const mate = [...this.players.values()].find((m) => m.name === p.aiFollowName);
      if (mate) {
        p.yaw = normalizeAngle(p.yaw + normalizeAngle(mate.yaw - p.yaw) * Math.min(1, dt * 4));
      }
    }

    p.input.yaw = p.yaw;
    p.input.pitch = p.pitch;
  }

  /** Player-specific visibility-filtered snapshot! Enemies outside LOS/smoke are NOT revealed on radar. */
  snapshot(forPlayerId: string | null): Snapshot {
    const viewer = forPlayerId ? this.players.get(forPlayerId) ?? null : null;
    const viewerTeam: Team = viewer?.team ?? "wardens";
    const teamCache = this.lastSeenByTeam[viewerTeam];

    const viewerDirect = forPlayerId ? this.directLosByViewer.get(forPlayerId) : undefined;

    const players: PlayerSnapshot[] = [...this.players.values()].map((p) => {
      const isAlly = p.team === viewerTeam;
      const seenEntry = teamCache.get(p.id);
      const spotted = isAlly || Boolean(seenEntry && this.now - seenEntry.at < 0.35);
      const seenDirectly = isAlly || Boolean(viewerDirect?.has(p.id));
      // Suppress exact coordinates of unspotted living opponents so clients & drone cam cannot leak them!
      const hidden = !isAlly && p.alive && !spotted;

      return {
        id: p.id,
        name: p.name,
        team: p.team,
        kind: p.kind,
        connected: p.connected,
        alive: p.alive,
        hp: hidden ? p.maxHp : Math.round(p.hp),
        maxHp: p.maxHp,
        armor: hidden ? 100 : Math.round(p.armor),
        x: hidden ? 0 : Number(p.x.toFixed(2)),
        y: hidden ? -100 : Number(p.y.toFixed(2)),
        z: hidden ? 0 : Number(p.z.toFixed(2)),
        vx: hidden ? 0 : Number(p.vx.toFixed(2)),
        vy: hidden ? 0 : Number(p.vy.toFixed(2)),
        vz: hidden ? 0 : Number(p.vz.toFixed(2)),
        yaw: hidden ? 0 : Number(p.yaw.toFixed(3)),
        pitch: hidden ? 0 : Number(p.pitch.toFixed(3)),
        scale: Number(this.effectiveScale(p).toFixed(2)),
        weapon: p.weapon,
        ammo: this.getAmmo(p),
        maxAmmo: WEAPON_SPECS[p.weapon].magSize,
        reloading: Number(p.reloading.toFixed(2)),
        grenadeCd: Number(p.grenadeCd.toFixed(1)),
        respawnIn: Number(p.respawnIn.toFixed(1)),
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        zone: isAlly || spotted ? zoneAt(p.x, p.z) : "MID",
        speaking: isAlly ? p.speaking : false,
        flashed: hidden ? 0 : Number(p.flashed.toFixed(2)),
        muzzleFlash: hidden ? 0 : Number(p.muzzleFlash.toFixed(2)),
        hitFlash: hidden ? 0 : Number(p.hitFlash.toFixed(2)),
        deathTime: Number(p.deathTime.toFixed(2)),
        crouching: hidden ? false : p.crouching,
        scoped: hidden ? false : p.scoped,
        spotted,
        seenDirectly,
        hidden,
        aiOrder: isAlly ? p.aiOrder : undefined,
      };
    });

    // Fading last-seen markers (only for enemies NOT currently spotted)
    const lastSeen: LastSeenMarker[] = [];
    for (const m of teamCache.values()) {
      if (this.now - m.at >= 0.35 && this.now - m.at <= 4.5) {
        lastSeen.push({ ...m });
      }
    }

    // Team-scoped radio & pings (opponents don't see your tactical comms!)
    const visiblePings = this.pings.filter((pg) => pg.team === viewerTeam);
    const visibleRadio = this.radio.filter((r) => r.team === "all" || r.team === viewerTeam);

    return {
      room: this.room,
      tick: this.tick,
      now: Number(this.now.toFixed(2)),
      phase: this.phase,
      mode: this.mode,
      round: this.round,
      timeLeft: Math.ceil(this.timeLeft),
      targetKills: this.targetKills,
      scores: { ...this.scores },
      winner: this.winner,
      youId: forPlayerId,
      aiConnected: this.aiConnected,
      aiVisionLive: this.aiVisionLive,
      cameraMode: this.cameraMode,
      damageFromYaw: viewer?.lastDamageFromYaw ?? null,
      damageFlash: viewer ? Number(viewer.damageFlash.toFixed(2)) : 0,
      players,
      lastSeen,
      objects: this.objects.map((o) => ({ ...o })),
      grenades: this.grenades.map((g) => ({ ...g })),
      rockets: this.rockets.map((r) => ({ ...r })),
      bomb: this.bomb ? { ...this.bomb } : null,
      mods: { ...this.mods },
      shots: [...this.shots],
      explosions: [...this.explosions],
      kills: [...this.kills],
      pings: visiblePings,
      radio: visibleRadio,
      modFeed: [...this.modFeed],
      modHistory: this.history.map((h) => ({ ...h.entry })),
    };
  }
}

export { ZONES };
