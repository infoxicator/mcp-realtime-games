import {
  BOMB_SITES,
  CROUCH_EYE_HEIGHT,
  EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  TEAM_SPAWNS,
  ZONE_DEFS,
  dynamicObjectBoxes,
  findPath,
  hasLineOfSight,
  raycastMap,
  resolveMovement,
  zoneAt,
  zoneCenter,
  type Box3D,
} from "./map";
import { DEFAULT_MODS, MOD_PRESETS, mergeMods, parseModCommand } from "./mods";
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
  type MapObjectKind,
  type ModAnnouncement,
  type PingEvent,
  type PlayerInput,
  type PlayerSnapshot,
  type RadioMessage,
  type ShotEvent,
  type Snapshot,
  type Team,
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

const BOT_NAMES: Record<Team, string[]> = {
  wardens: ["Rook", "Valkyrie", "Cipher", "Pulse", "Frost"],
  raiders: ["Dune", "Ash", "Bolt", "Viper", "Scorpion"],
};

const SKILL_PROFILE: Record<BotSkill, { spread: number; reaction: number; fireProb: number }> = {
  easy: { spread: 0.14, reaction: 0.45, fireProb: 0.45 },
  medium: { spread: 0.075, reaction: 0.25, fireProb: 0.72 },
  hard: { spread: 0.035, reaction: 0.12, fireProb: 0.92 },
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
  ammo: number;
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
  crouching: boolean;
  scoped: boolean;
  grounded: boolean;
  input: PlayerInput;
  // Bot & AI brain state
  path: { x: number; z: number }[];
  repathAt: number;
  strafeDir: number;
  strafeFlipAt: number;
  aiOrder?: string;
  aiGoalZone?: ZoneId;
  aiWatchZone?: ZoneId;
  aiFollowName?: string;
  aiStance: AiStance;
  aiTargetName?: string;
  lastDamagedBy?: Map<string, number>;
}

const emptyInput = (): PlayerInput => ({
  forward: 0,
  right: 0,
  yaw: 0,
  pitch: 0,
  jump: false,
  crouch: false,
  fire: false,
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
  cameraMode: CameraMode = "first_person";
  mods: GameMods = { ...DEFAULT_MODS };

  players = new Map<string, InternalPlayer>();
  objects: DynamicMapObject[] = [];
  grenades: GrenadeEntity[] = [];
  bomb: BombState | null = null;

  private shots: ShotEvent[] = [];
  private explosions: ExplosionEvent[] = [];
  private kills: KillEvent[] = [];
  private pings: PingEvent[] = [];
  private radio: RadioMessage[] = [];
  private modFeed: ModAnnouncement[] = [];
  private nextEventId = 1;
  private nextObjId = 1;
  private nextGrenadeId = 1;
  private spawnCounter: Record<Team, number> = { wardens: 0, raiders: 0 };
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
    ai.ammo = WEAPON_SPECS.carbine.magSize;
    ai.aiOrder = "Ready — awaiting orders";
    ai.aiStance = "support";
    this.players.set(AI_PLAYER_ID, ai);
    return ai;
  }

  private createPlayer(id: string, name: string, team: Team, kind: InternalPlayer["kind"]): InternalPlayer {
    const weapon: WeaponId = this.mods.forceWeapon ?? (team === "wardens" ? "carbine" : "rifle");
    const sp = this.pickSpawn(team);
    const yaw = team === "wardens" ? Math.PI : 0; // Wardens face +Z (south), Raiders face -Z (north)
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
      ammo: WEAPON_SPECS[weapon].magSize,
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
      crouching: false,
      scoped: false,
      grounded: true,
      input: { ...emptyInput(), yaw },
      path: [],
      repathAt: 0,
      strafeDir: this.rng() < 0.5 ? -1 : 1,
      strafeFlipAt: 0,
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
    if (this.mods.forceWeapon) p.weapon = this.mods.forceWeapon;
    p.ammo = WEAPON_SPECS[p.weapon].magSize;
    p.reloading = 0;
    p.fireCd = 0;
    p.grenadeCd = 0;
    p.respawnIn = 0;
    p.flashed = 0;
    p.muzzleFlash = 0;
    p.scoped = false;
    p.grounded = true;
    p.path = [];
    p.lastDamagedBy?.clear();
  }

  joinHuman(id: string, name: string, requestedTeam: Team | "auto" = "auto"): InternalPlayer {
    const cleanName = name.trim().slice(0, 20) || "Operator";
    const existing = this.players.get(id);
    if (existing) {
      existing.name = cleanName;
      existing.connected = true;
      if (requestedTeam !== "auto") existing.team = requestedTeam;
      this.syncBots();
      return existing;
    }

    const humans = [...this.players.values()].filter((p) => p.kind === "human");
    let team: Team;
    if (requestedTeam !== "auto") {
      team = requestedTeam;
    } else if (humans.length === 0) {
      // First human joins AI's squad (Wardens) for Human + AI collaboration!
      team = this.ensureAiPlayer().team;
    } else {
      const wCount = humans.filter((h) => h.team === "wardens").length;
      const rCount = humans.filter((h) => h.team === "raiders").length;
      team = wCount <= rCount ? "wardens" : "raiders";
    }

    const player = this.createPlayer(id, cleanName, team, "human");
    player.connected = true;
    this.players.set(id, player);
    this.syncBots();

    // Auto-start into playing when first human enters if still in lobby? No, let lobby show or quick-start cleanly.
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
    // If this is the only human, keep AI copilot on the same team for collaboration!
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
    const ai = this.ensureAiPlayer();
    ai.connected = connected;
  }

  setSpeaking(playerId: string, on: boolean) {
    const p = this.players.get(playerId);
    if (p) p.speaking = on;
  }

  syncBots() {
    // Remove excess bots and add missing bots so each team has `botsPerTeam` total non-empty roster
    const desired = this.mods.botsPerTeam;
    for (const team of ["wardens", "raiders"] as const) {
      const nonBots = [...this.players.values()].filter((p) => p.team === team && p.kind !== "bot");
      const bots = [...this.players.values()].filter((p) => p.team === team && p.kind === "bot");
      const targetBots = Math.max(0, desired - Math.max(0, nonBots.length - 1));
      // Keep at least desired bots when solo so the arena feels lively, capped at 5 per team total
      const neededBots = Math.min(5 - nonBots.length, Math.max(0, desired === 0 ? 0 : targetBots));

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
          bot.ammo = WEAPON_SPECS[bot.weapon].magSize;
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
    this.kills = [];
    this.pings = [];
    this.syncBots();

    for (const p of this.players.values()) {
      p.kills = 0;
      p.deaths = 0;
      p.assists = 0;
      this.respawnPlayer(p);
    }

    this.setupBombForRound();
    this.pushRadio("SYSTEM", "all", `Match live — ${this.mode === "tdm" ? "Team Deathmatch (first to 40)" : "Breach Defusal (first to 5 rounds)"}`);
  }

  private setupBombForRound() {
    if (this.mode !== "breach") {
      this.bomb = null;
      return;
    }
    const raiders = [...this.players.values()].filter((p) => p.team === "raiders" && p.alive);
    const carrier = raiders[0] ?? null;
    this.bomb = {
      status: "carried",
      site: null,
      x: carrier?.x ?? 0,
      y: 0.2,
      z: carrier?.z ?? 29,
      carrierId: carrier?.id ?? null,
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
    for (const p of this.players.values()) this.respawnPlayer(p);
    this.setupBombForRound();
  }

  setInput(playerId: string, input: PlayerInput) {
    const p = this.players.get(playerId);
    if (!p || p.kind !== "human") return;
    p.input = {
      forward: Math.max(-1, Math.min(1, Number(input.forward) || 0)),
      right: Math.max(-1, Math.min(1, Number(input.right) || 0)),
      yaw: Number.isFinite(input.yaw) ? input.yaw : p.yaw,
      pitch: Math.max(-1.42, Math.min(1.42, Number(input.pitch) || 0)),
      jump: Boolean(input.jump),
      crouch: Boolean(input.crouch),
      fire: Boolean(input.fire),
      reload: Boolean(input.reload),
      scoped: Boolean(input.scoped),
      interact: Boolean(input.interact),
    };
    p.yaw = p.input.yaw;
    p.pitch = p.input.pitch;
  }

  selectWeapon(playerId: string, weapon: WeaponId): boolean {
    const p = this.players.get(playerId);
    if (!p || !WEAPON_SPECS[weapon]) return false;
    if (this.mods.forceWeapon && this.mods.forceWeapon !== weapon) return false;
    p.weapon = weapon;
    p.ammo = WEAPON_SPECS[weapon].magSize;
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
    if (targetPos) {
      const dx = targetPos.x - p.x;
      const dz = targetPos.z - p.z;
      const dist = Math.max(1, Math.hypot(dx, dz));
      dir = { x: dx / dist, y: 0.36, z: dz / dist };
    } else {
      const look = lookDir(p.yaw, p.pitch);
      dir = { x: look.x, y: Math.max(0.18, look.y + 0.24), z: look.z };
    }
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
    const speed = spec.throwSpeed;

    this.grenades.push({
      id: `g-${this.nextGrenadeId++}`,
      kind,
      ownerId: p.id,
      team: p.team,
      x: p.x + (dir.x / len) * 0.7,
      y: p.y + EYE_HEIGHT - 0.15,
      z: p.z + (dir.z / len) * 0.7,
      vx: (dir.x / len) * speed + p.vx * 0.25,
      vy: (dir.y / len) * speed,
      vz: (dir.z / len) * speed + p.vz * 0.25,
      fuseLeft: spec.fuseTime,
      detonated: false,
      smokeLeft: 0,
    });
    p.grenadeCd = this.mods.grenadeCooldown;
    return true;
  }

  ping(playerId: string, zone?: ZoneId, label = "Enemy spotted!"): PingEvent | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    const pos = zone ? zoneCenter(zone) : { x: p.x - Math.sin(p.yaw) * 6, z: p.z - Math.cos(p.yaw) * 6 };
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
      expiresAt: this.now + 7.5,
    };
    this.pings.push(ping);
    if (this.pings.length > 8) this.pings.shift();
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
    if (this.radio.length > 14) this.radio.shift();
  }

  private announceMod(by: string, summary: string) {
    this.modFeed.push({ id: this.nextEventId++, by, summary: summary.slice(0, 120), at: this.now });
    if (this.modFeed.length > 8) this.modFeed.shift();
  }

  applyModPatch(by: string, patch: Partial<GameMods>, summary?: string): string {
    const before = this.mods;
    this.mods = mergeMods(this.mods, patch);
    if (this.mods.forceWeapon && this.mods.forceWeapon !== before.forceWeapon) {
      for (const p of this.players.values()) {
        p.weapon = this.mods.forceWeapon;
        p.ammo = WEAPON_SPECS[p.weapon].magSize;
        p.reloading = 0;
      }
    }
    if (this.mods.botsPerTeam !== before.botsPerTeam) this.syncBots();
    const label = summary || Object.keys(patch).map((k) => `${k}=${String((this.mods as unknown as Record<string, unknown>)[k])}`).join(", ");
    this.announceMod(by, label);
    return label;
  }

  applyPreset(by: string, presetId: string): { ok: boolean; note: string } {
    const preset = MOD_PRESETS[presetId];
    if (!preset) return { ok: false, note: `Unknown preset "${presetId}".` };
    this.mods = mergeMods({ ...DEFAULT_MODS }, preset.mods);
    if (this.mods.forceWeapon) {
      for (const p of this.players.values()) {
        p.weapon = this.mods.forceWeapon;
        p.ammo = WEAPON_SPECS[p.weapon].magSize;
        p.reloading = 0;
      }
    }
    this.syncBots();
    this.announceMod(by, `Preset: ${preset.label} — ${preset.description}`);
    return { ok: true, note: `Applied preset ${preset.label}: ${preset.description}` };
  }

  resetMods(by: string): string {
    this.mods = { ...DEFAULT_MODS };
    this.objects = [];
    this.syncBots();
    this.announceMod(by, "Reset all live mods & cleared spawned objects");
    return "Reset to Classic Sunfall rules and cleared spawned map objects.";
  }

  spawnObject(by: string, team: Team | undefined, kind: MapObjectKind, zone?: ZoneId, x?: number, z?: number): DynamicMapObject {
    const pos = typeof x === "number" && typeof z === "number"
      ? { x: Math.max(-32, Math.min(32, x)), z: Math.max(-32, Math.min(32, z)) }
      : zoneCenter(zone ?? "MID");
    // Avoid overlapping existing spawned objects at exact same spot
    const offset = (this.objects.length % 5) * 1.4 - 2.8;
    const fx = typeof x === "number" ? pos.x : Math.max(-32, Math.min(32, pos.x + offset * 0.6));
    const fz = typeof z === "number" ? pos.z : Math.max(-32, Math.min(32, pos.z + ((this.objects.length % 3) - 1) * 1.3));
    const maxHp = kind === "explosive_barrel" ? 45 : kind === "turret" ? 140 : 250;
    const obj: DynamicMapObject = {
      id: `obj-${this.nextObjId++}`,
      kind,
      x: Number(fx.toFixed(2)),
      y: 0,
      z: Number(fz.toFixed(2)),
      team,
      hp: maxHp,
      maxHp,
      createdBy: by,
      zone: zoneAt(fx, fz),
      lastActionAt: 0,
    };
    this.objects.push(obj);
    if (this.objects.length > 24) this.objects.shift();
    this.announceMod(by, `Spawned ${kind.replace("_", " ")} at ${ZONE_DEFS[obj.zone].shortLabel}`);
    return obj;
  }

  clearObjects(by: string, kind?: MapObjectKind): number {
    const before = this.objects.length;
    this.objects = kind ? this.objects.filter((o) => o.kind !== kind) : [];
    const removed = before - this.objects.length;
    this.announceMod(by, kind ? `Removed ${removed} ${kind.replace("_", " ")}(s)` : `Cleared ${removed} spawned objects`);
    return removed;
  }

  applyModText(by: string, team: Team | undefined, text: string): { ok: boolean; note: string } {
    const parsed = parseModCommand(text);
    if (!parsed) {
      return {
        ok: false,
        note: `Didn't recognize "${text}". Try: "low gravity", "night mode", "make g throw cluster grenades", "spawn jump pad mid", "snipers only", "instagib", or "reset".`,
      };
    }
    switch (parsed.type) {
      case "reset":
        return { ok: true, note: this.resetMods(by) };
      case "preset":
        return this.applyPreset(by, parsed.preset);
      case "clear_objects":
        this.clearObjects(by);
        return { ok: true, note: parsed.summary };
      case "spawn":
        this.spawnObject(by, team, parsed.kind, parsed.zone);
        return { ok: true, note: parsed.summary };
      case "patch":
        this.applyModPatch(by, parsed.patch, parsed.summary);
        return { ok: true, note: parsed.summary };
    }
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
        ai.aiOrder = `Following ${match.name}`;
        return { status: "ok", note: `Order accepted: sticking with ${match.name} and covering their flank.` };
      }
      case "hold_angle": {
        const dest = zoneCenter(cmd.zone);
        ai.aiGoalZone = cmd.zone;
        ai.aiWatchZone = cmd.watchZone ?? "MID";
        ai.aiFollowName = undefined;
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
        const target = cmd.zone ? zoneCenter(cmd.zone) : undefined;
        const ok = this.throwGrenade(ai.id, cmd.kind, target);
        return ok
          ? { status: "ok", note: `Threw ${cmd.kind ?? this.mods.grenadeType} grenade${cmd.zone ? ` toward ${ZONE_DEFS[cmd.zone].label}` : ""}.` }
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
        this.ping(ai.id, cmd.zone, cmd.label);
        this.pushRadio(ai.name, ai.team, `[PING ${ZONE_DEFS[cmd.zone].shortLabel}] ${cmd.label}`, ai.id);
        return { status: "ok", note: `Dropped tactical ping at ${ZONE_DEFS[cmd.zone].label}: "${cmd.label}".` };
      }
      case "send_radio": {
        this.pushRadio(ai.name, ai.team, cmd.text, ai.id);
        return { status: "ok", note: `Radio sent to squad.` };
      }
      case "set_camera_mode": {
        this.cameraMode = cmd.mode;
        return { status: "ok", note: `Camera switched to ${cmd.mode === "tactical_drone" ? "Tactical Overhead Drone" : "First-Person POV"}.` };
      }
      case "modify_rules": {
        const note = this.applyModPatch("ChatGPT", cmd.patch, cmd.summary);
        return { status: "ok", note: `Live mod applied for all players: ${note}` };
      }
      case "spawn_object": {
        const obj = this.spawnObject("ChatGPT", ai.team, cmd.kind, cmd.zone, cmd.x, cmd.z);
        return { status: "ok", note: `Spawned ${obj.kind.replace("_", " ")} live at ${ZONE_DEFS[obj.zone].label}.` };
      }
      case "clear_objects": {
        const n = this.clearObjects("ChatGPT", cmd.kind);
        return { status: "ok", note: `Removed ${n} dynamic map object(s).` };
      }
      case "apply_preset": {
        const res = this.applyPreset("ChatGPT", cmd.preset);
        return { status: res.ok ? "ok" : "refused", note: res.note };
      }
      case "reset_mods": {
        return { status: "ok", note: this.resetMods("ChatGPT") };
      }
    }
  }

  /** Advance the simulation by `dt` seconds (typically 0.05s at 20 Hz). */
  step(dt: number) {
    const clampedDt = Math.min(0.1, Math.max(0.005, dt));
    this.tick++;
    this.now += clampedDt;

    // Expire old pings & transient visual events
    this.pings = this.pings.filter((p) => p.expiresAt > this.now);
    this.shots = this.shots.filter((s) => this.now - s.at < 0.25);
    this.explosions = this.explosions.filter((e) => this.now - e.at < 0.9);

    if (this.phase === "round_end") {
      this.roundEndTimer -= clampedDt;
      if (this.roundEndTimer <= 0) this.startNextBreachRound();
      return;
    }

    if (this.phase === "match_over" || this.phase === "lobby") {
      // Still allow players in lobby to walk around and test live mods!
      if (this.phase === "lobby") {
        const extra = dynamicObjectBoxes(this.objects);
        for (const p of this.players.values()) {
          if (p.kind === "human") this.stepPlayerPhysics(p, clampedDt, extra);
        }
      }
      return;
    }

    this.timeLeft = Math.max(0, this.timeLeft - clampedDt);
    const extraBoxes = dynamicObjectBoxes(this.objects);

    // Update AI & Bot brains before physics
    for (const p of this.players.values()) {
      if (p.kind !== "human") this.stepBrain(p, clampedDt, extraBoxes);
    }

    // Step player physics, weapons, respawns, interact
    for (const p of this.players.values()) {
      if (!p.alive) {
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
          p.ammo = WEAPON_SPECS[p.weapon].magSize;
        }
      }

      this.stepPlayerPhysics(p, clampedDt, extraBoxes);

      if (p.input.reload && p.reloading <= 0 && p.ammo < WEAPON_SPECS[p.weapon].magSize) {
        p.reloading = WEAPON_SPECS[p.weapon].reloadTime;
      }

      p.scoped = p.input.scoped && WEAPON_SPECS[p.weapon].canScope;

      if (p.input.fire && p.fireCd <= 0 && p.reloading <= 0) {
        this.fireWeapon(p, extraBoxes);
      }
    }

    // Step dynamic map objects (jump pads, heal zones, auto-turrets)
    this.stepObjects(clampedDt, extraBoxes);

    // Step grenades
    this.stepGrenades(clampedDt, extraBoxes);

    // Step Breach bomb mode or TDM clock
    this.stepModeRules(clampedDt);
  }

  private stepPlayerPhysics(p: InternalPlayer, dt: number, extraBoxes: Box3D[]) {
    const spec = WEAPON_SPECS[p.weapon];
    p.crouching = p.input.crouch;
    const speed = BASE_MOVE_SPEED * this.mods.moveSpeed * spec.movePenalty * (p.crouching ? 0.56 : 1.0) * (p.scoped ? 0.65 : 1.0);

    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    // Forward is (-sin, -cos), Right is (cos, -sin)
    let wishX = -sin * p.input.forward + cos * p.input.right;
    let wishZ = -cos * p.input.forward - sin * p.input.right;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    const accel = p.grounded ? 14 : this.mods.bunnyHop ? 7.5 : 3.2;
    const targetVx = wishX * speed;
    const targetVz = wishZ * speed;
    const blend = Math.min(1, accel * dt);
    p.vx += (targetVx - p.vx) * blend;
    p.vz += (targetVz - p.vz) * blend;

    if (p.input.jump && p.grounded) {
      p.vy = BASE_JUMP_VELOCITY * this.mods.jumpPower;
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

    const resolved = resolveMovement(nextX, nextY, nextZ, PLAYER_RADIUS, PLAYER_HEIGHT, extraBoxes);
    p.x = resolved.x;
    p.z = resolved.z;

    if (nextY <= resolved.floorY + 0.001) {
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
    if (!this.mods.infiniteAmmo) {
      if (shooter.ammo <= 0) {
        shooter.reloading = spec.reloadTime;
        return;
      }
      shooter.ammo--;
      if (shooter.ammo <= 0) shooter.reloading = spec.reloadTime;
    }

    shooter.fireCd = spec.fireInterval / this.mods.fireRateMultiplier;
    shooter.muzzleFlash = 1.0;

    const eyeY = shooter.y + (shooter.crouching ? CROUCH_EYE_HEIGHT : EYE_HEIGHT);
    const origin: Vec3 = { x: shooter.x, y: eyeY, z: shooter.z };
    const moveSpeed = Math.hypot(shooter.vx, shooter.vz);
    const baseSpread = this.mods.noRecoil
      ? spec.spread * 0.15
      : spec.spread * (shooter.scoped ? 0.15 : 1 + moveSpeed * 0.12) * (shooter.grounded ? 1 : 2.1);

    for (let i = 0; i < spec.pellets; i++) {
      const sy = (this.rng() - 0.5) * 2 * baseSpread;
      const sp = (this.rng() - 0.5) * 2 * baseSpread;
      const dir = lookDir(shooter.yaw + sy, shooter.pitch + sp);
      const wallDist = raycastMap(origin, dir, spec.range, extraBoxes);

      // Check players along ray
      let hitDist = wallDist;
      let hitPlayer: InternalPlayer | null = null;
      let isHeadshot = false;
      const headRadius = this.mods.bigHeadMode ? 0.52 : 0.25;

      for (const target of this.players.values()) {
        if (!target.alive || target.id === shooter.id || target.team === shooter.team) continue;
        // Ray closest point to vertical body segment
        const bodyH = target.crouching ? 1.3 : PLAYER_HEIGHT;
        const headCenterY = target.y + (target.crouching ? 1.1 : 1.54);

        // Head sphere test first
        const hx = target.x - origin.x;
        const hy = headCenterY - origin.y;
        const hz = target.z - origin.z;
        const hProj = hx * dir.x + hy * dir.y + hz * dir.z;
        if (hProj > 0.2 && hProj < hitDist) {
          const perpSq = hx * hx + hy * hy + hz * hz - hProj * hProj;
          if (perpSq <= headRadius * headRadius) {
            hitDist = hProj;
            hitPlayer = target;
            isHeadshot = true;
            continue;
          }
        }

        // Torso cylinder test
        const tx = target.x - origin.x;
        const tz = target.z - origin.z;
        const horizLenSq = dir.x * dir.x + dir.z * dir.z;
        if (horizLenSq < 1e-6) continue;
        const t = (tx * dir.x + tz * dir.z) / horizLenSq;
        if (t > 0.2 && t < hitDist) {
          const px = origin.x + dir.x * t;
          const py = origin.y + dir.y * t;
          const pz = origin.z + dir.z * t;
          const radialSq = (px - target.x) ** 2 + (pz - target.z) ** 2;
          if (radialSq <= 0.44 * 0.44 && py >= target.y && py <= target.y + bodyH) {
            hitDist = t;
            hitPlayer = target;
            isHeadshot = false;
          }
        }
      }

      // Check damageable dynamic objects (explosive barrels & enemy turrets)
      let hitObject: DynamicMapObject | null = null;
      for (const obj of this.objects) {
        if (obj.kind !== "explosive_barrel" && obj.kind !== "turret") continue;
        if (obj.kind === "turret" && obj.team === shooter.team) continue;
        const ox = obj.x - origin.x;
        const oy = obj.y + 0.75 - origin.y;
        const oz = obj.z - origin.z;
        const proj = ox * dir.x + oy * dir.y + oz * dir.z;
        if (proj > 0.2 && proj < hitDist) {
          const perpSq = ox * ox + oy * oy + oz * oz - proj * proj;
          if (perpSq <= 0.62 * 0.62) {
            hitDist = proj;
            hitPlayer = null;
            hitObject = obj;
          }
        }
      }

      const endPoint: Vec3 = {
        x: origin.x + dir.x * hitDist,
        y: origin.y + dir.y * hitDist,
        z: origin.z + dir.z * hitDist,
      };

      if (hitPlayer) {
        const allowDamage = !this.mods.headshotsOnly || isHeadshot;
        if (allowDamage) {
          const raw = spec.damage * (isHeadshot ? spec.headshotMultiplier : 1) * this.mods.damageMultiplier;
          this.applyDamage(hitPlayer, raw, shooter, shooter.weapon, isHeadshot);
        }
      } else if (hitObject) {
        hitObject.hp -= spec.damage * this.mods.damageMultiplier;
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
    // Armor absorbs 25% of non-headshot damage
    let dmg = amount;
    if (!headshot && victim.armor > 0) {
      const absorbed = Math.min(victim.armor, dmg * 0.28);
      victim.armor = Math.max(0, victim.armor - absorbed);
      dmg -= absorbed * 0.7;
    }

    victim.hp = Math.max(0, victim.hp - Math.round(dmg));
    if (attacker && attacker.id !== victim.id) {
      victim.lastDamagedBy?.set(attacker.id, this.now);
      if (this.mods.vampiricHealing && attacker.alive) {
        attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.round(dmg * 0.35));
      }
    }

    if (victim.hp <= 0) {
      victim.alive = false;
      victim.deaths++;
      victim.respawnIn = RESPAWN_SECONDS;
      victim.scoped = false;

      // Drop bomb if carrying
      if (this.bomb && this.bomb.status === "carried" && this.bomb.carrierId === victim.id) {
        this.bomb.carrierId = null;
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

      // Assists
      for (const [aid, ts] of victim.lastDamagedBy ?? []) {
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
      if (kind === "impulse") {
        const dx = p.x - x;
        const dz = p.z - z;
        const hLen = Math.hypot(dx, dz) || 1;
        p.vx += (dx / hLen) * 14 * falloff;
        p.vz += (dz / hLen) * 14 * falloff;
        p.vy = Math.max(p.vy, 13.5 * falloff);
        p.grounded = false;
      }

      if (maxDamage > 0 && (!owner || p.team !== owner.team || p.id === owner.id)) {
        const selfFactor = owner && p.id === owner.id ? 0.35 : 1.0;
        const weaponTag: KillEvent["weapon"] = kind === "bomb" ? "bomb" : kind === "barrel" ? "barrel" : kind;
        this.applyDamage(p, maxDamage * falloff * selfFactor * this.mods.damageMultiplier, owner, weaponTag, false);
      }
    }
  }

  private stepGrenades(dt: number, extraBoxes: Box3D[]) {
    const keep: GrenadeEntity[] = [];
    for (const g of this.grenades) {
      if (g.detonated) {
        g.smokeLeft -= dt;
        if (g.smokeLeft > 0) keep.push(g);
        continue;
      }

      g.vy -= BASE_GRAVITY * this.mods.gravity * 0.8 * dt;
      const nx = g.x + g.vx * dt;
      const ny = g.y + g.vy * dt;
      const nz = g.z + g.vz * dt;
      const res = resolveMovement(nx, ny, nz, 0.22, 0.22, extraBoxes);
      if (res.hitWall) {
        g.vx *= -0.45;
        g.vz *= -0.45;
      }
      g.x = res.x;
      g.z = res.z;
      if (ny <= res.floorY + 0.12) {
        g.y = res.floorY + 0.12;
        g.vy = Math.abs(g.vy) > 1.8 ? Math.abs(g.vy) * 0.42 : 0;
        g.vx *= 0.72;
        g.vz *= 0.72;
      } else {
        g.y = ny;
      }

      g.fuseLeft -= dt;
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
            // Spawn 3 sub-frags radially!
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
      } else {
        keep.push(g);
      }
    }
    this.grenades = keep;
  }

  private stepObjects(dt: number, extraBoxes: Box3D[]) {
    for (const obj of this.objects) {
      if (obj.kind === "jump_pad") {
        for (const p of this.players.values()) {
          if (!p.alive) continue;
          if (Math.hypot(p.x - obj.x, p.z - obj.z) < 1.7 && p.y <= obj.y + 0.6) {
            p.vy = 13.8 * Math.max(0.85, this.mods.jumpPower * 0.9);
            p.grounded = false;
            obj.lastActionAt = this.now;
          }
        }
      } else if (obj.kind === "heal_zone") {
        for (const p of this.players.values()) {
          if (!p.alive || p.hp >= p.maxHp) continue;
          if (obj.team && p.team !== obj.team) continue;
          if (Math.hypot(p.x - obj.x, p.z - obj.z) < 3.6) {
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
          if (dist < bestDist && hasLineOfSight(origin, { x: p.x, y: p.y + 1.2, z: p.z }, extraBoxes)) {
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
            tracer: "neon_laser",
            at: this.now,
          });
        }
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

    // Breach (Bomb Defusal) mode
    const aliveWardens = [...this.players.values()].filter((p) => p.team === "wardens" && p.alive);
    const aliveRaiders = [...this.players.values()].filter((p) => p.team === "raiders" && p.alive);

    if (this.bomb) {
      if (this.bomb.status === "carried") {
        // Pick up dropped bomb
        if (!this.bomb.carrierId) {
          for (const r of aliveRaiders) {
            if (Math.hypot(r.x - this.bomb.x, r.z - this.bomb.z) < 2.2) {
              this.bomb.carrierId = r.id;
              break;
            }
          }
        }
        const carrier = this.bomb.carrierId ? this.players.get(this.bomb.carrierId) : null;
        if (carrier && carrier.alive) {
          this.bomb.x = carrier.x;
          this.bomb.y = carrier.y + 0.5;
          this.bomb.z = carrier.z;
          // Check plant at A or B
          for (const siteKey of ["A", "B"] as const) {
            const site = BOMB_SITES[siteKey];
            if (Math.hypot(carrier.x - site.x, carrier.z - site.z) <= site.radius) {
              if (carrier.input.interact || carrier.kind !== "human") {
                this.bomb.status = "planted";
                this.bomb.site = siteKey;
                this.bomb.carrierId = null;
                this.bomb.timer = BOMB_FUSE;
                this.pushRadio("SYSTEM", "all", `CHARGE PLANTED AT BOMBSITE ${siteKey}! 35 seconds to detonation.`);
              }
            }
          }
        }
      } else if (this.bomb.status === "planted") {
        this.bomb.timer -= dt;
        // Defuse check
        const defuser = aliveWardens.find((w) => Math.hypot(w.x - this.bomb!.x, w.z - this.bomb!.z) < 2.6 && (w.input.interact || w.kind !== "human"));
        if (defuser) {
          this.bomb.defuserId = defuser.id;
          this.bomb.defuseProgress = Math.min(1, this.bomb.defuseProgress + dt / 4.0);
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

    const eye: Vec3 = { x: p.x, y: p.y + EYE_HEIGHT, z: p.z };
    const isAi = p.kind === "ai";
    const skill = isAi ? { spread: 0.045, reaction: 0.16, fireProb: 0.86 } : SKILL_PROFILE[this.mods.botSkill];

    // 1. Find closest visible enemy
    let visibleEnemy: InternalPlayer | null = null;
    let bestEnemyDist = 55;
    for (const other of this.players.values()) {
      if (!other.alive || other.team === p.team) continue;
      if (isAi && p.aiTargetName && !other.name.toLowerCase().includes(p.aiTargetName.toLowerCase())) {
        // Still allow engaging anyone closer than 12m
        if (Math.hypot(other.x - p.x, other.z - p.z) > 12) continue;
      }
      const d = Math.hypot(other.x - p.x, other.z - p.z);
      if (d < bestEnemyDist && hasLineOfSight(eye, { x: other.x, y: other.y + 1.25, z: other.z }, extraBoxes)) {
        bestEnemyDist = d;
        visibleEnemy = other;
      }
    }

    // 2. Determine movement goal
    let goalPos: { x: number; z: number } | null = null;
    if (isAi && p.aiFollowName) {
      const target = [...this.players.values()].find((m) => m.name === p.aiFollowName && m.alive);
      if (target && Math.hypot(target.x - p.x, target.z - p.z) > 4.2) {
        goalPos = { x: target.x, z: target.z };
      }
    } else if (isAi && p.aiGoalZone) {
      const zc = zoneCenter(p.aiGoalZone);
      if (Math.hypot(zc.x - p.x, zc.z - p.z) > 3.2) goalPos = zc;
    } else if (this.mode === "breach" && this.bomb) {
      if (p.team === "raiders" && this.bomb.status === "carried" && this.bomb.carrierId === p.id) {
        goalPos = BOMB_SITES.A;
      } else if (p.team === "wardens" && this.bomb.status === "planted") {
        goalPos = { x: this.bomb.x, z: this.bomb.z };
      }
    }

    // Repath periodically
    if (this.now >= p.repathAt) {
      p.repathAt = this.now + (isAi ? 0.65 : 1.1 + this.rng() * 0.7);
      if (goalPos) {
        p.path = findPath(p.x, p.z, goalPos.x, goalPos.z);
      } else if (!p.path.length && (!isAi || !p.aiWatchZone)) {
        // Patrol active combat zones (Mid, A Site, B Site, Catwalk, Long A, Tunnels)
        const combatZones: ZoneId[] = ["MID", "A_SITE", "B_SITE", "LONG_A", "CATWALK", "TUNNELS"];
        const chosen = combatZones[Math.floor(this.rng() * combatZones.length)];
        const dest = zoneCenter(chosen);
        p.path = findPath(p.x, p.z, dest.x, dest.z);
      }
    }

    // Follow path
    let moveAngle: number | null = null;
    while (p.path.length > 0 && Math.hypot(p.path[0].x - p.x, p.path[0].z - p.z) < 1.6) {
      p.path.shift();
    }
    if (p.path.length > 0) {
      const wp = p.path[0];
      moveAngle = yawTo(wp.x - p.x, wp.z - p.z);
    }

    // 3. Aiming & Combat
    if (visibleEnemy && (!isAi || p.aiStance !== "passive")) {
      const dx = visibleEnemy.x - p.x;
      const dz = visibleEnemy.z - p.z;
      const dy = visibleEnemy.y + 1.32 - (p.y + EYE_HEIGHT);
      const dist = Math.hypot(dx, dz) || 1;
      const desiredYaw = yawTo(dx, dz) + (this.rng() - 0.5) * skill.spread;
      const desiredPitch = Math.atan2(dy, dist) + (this.rng() - 0.5) * skill.spread * 0.6;
      const turn = Math.min(1, dt * (isAi ? 12 : 8.5));
      p.yaw = normalizeAngle(p.yaw + normalizeAngle(desiredYaw - p.yaw) * turn);
      p.pitch = Math.max(-1.1, Math.min(1.1, p.pitch + (desiredPitch - p.pitch) * turn));

      const aimErr = Math.abs(normalizeAngle(desiredYaw - p.yaw));
      if (aimErr < 0.24 && this.rng() < skill.fireProb) {
        p.input.fire = true;
      }

      // Tactical strafing during gunfight
      if (this.now >= p.strafeFlipAt) {
        p.strafeDir = -p.strafeDir;
        p.strafeFlipAt = this.now + 0.6 + this.rng() * 0.9;
      }
      p.input.right = p.strafeDir * 0.7;
      if (bestEnemyDist > 16 && (!isAi || p.aiStance === "aggressive")) p.input.forward = 0.65;
      else if (bestEnemyDist < 6) p.input.forward = -0.5;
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
    }

    p.input.yaw = p.yaw;
    p.input.pitch = p.pitch;
  }

  snapshot(forPlayerId: string | null): Snapshot {
    const players: PlayerSnapshot[] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      kind: p.kind,
      connected: p.connected,
      alive: p.alive,
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      armor: Math.round(p.armor),
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      z: Number(p.z.toFixed(2)),
      vx: Number(p.vx.toFixed(2)),
      vy: Number(p.vy.toFixed(2)),
      vz: Number(p.vz.toFixed(2)),
      yaw: Number(p.yaw.toFixed(3)),
      pitch: Number(p.pitch.toFixed(3)),
      weapon: p.weapon,
      ammo: p.ammo,
      maxAmmo: WEAPON_SPECS[p.weapon].magSize,
      reloading: Number(p.reloading.toFixed(2)),
      grenadeCd: Number(p.grenadeCd.toFixed(1)),
      respawnIn: Number(p.respawnIn.toFixed(1)),
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      zone: zoneAt(p.x, p.z),
      speaking: p.speaking,
      flashed: Number(p.flashed.toFixed(2)),
      muzzleFlash: Number(p.muzzleFlash.toFixed(2)),
      crouching: p.crouching,
      scoped: p.scoped,
      aiOrder: p.aiOrder,
    }));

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
      cameraMode: this.cameraMode,
      players,
      objects: this.objects.map((o) => ({ ...o })),
      grenades: this.grenades.map((g) => ({ ...g })),
      bomb: this.bomb ? { ...this.bomb } : null,
      mods: { ...this.mods },
      shots: [...this.shots],
      explosions: [...this.explosions],
      kills: [...this.kills],
      pings: [...this.pings],
      radio: [...this.radio],
      modFeed: [...this.modFeed],
    };
  }
}

export { ZONES };
